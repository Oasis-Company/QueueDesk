import { createHash } from 'crypto';

export type EmailProvider = 'resend' | 'mailgun' | 'postmark' | 'smtp' | 'unknown';

export interface EmailAddress {
  name: string;
  email: string;
  raw: string;
}

export interface EmailHeaders {
  from: EmailAddress[];
  to: EmailAddress[];
  cc: EmailAddress[];
  subject: string;
  date: Date | null;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  rawHeaders: Record<string, string>;
}

export interface EmailBody {
  text: string | null;
  html: string | null;
  contentType: string | null;
  charset: string | null;
}

export interface EmailAttachment {
  filename: string;
  contentType: string;
  size: number;
  content: Buffer | null;
  inline: boolean;
  contentId: string | null;
}

export interface NormalizedEmail {
  headers: EmailHeaders;
  body: EmailBody;
  attachments: EmailAttachment[];
  provider: EmailProvider;
  rawEmail: string;
  dedupeKey: string;
  metadata: {
    parsedAt: Date;
    providerSpecific: Record<string, unknown>;
  };
}

interface ParsedHeaderLine {
  key: string;
  value: string;
}

const HEADER_FIELD_NAMES = [
  'From',
  'To',
  'Cc',
  'Subject',
  'Date',
  'Message-ID',
  'In-Reply-To',
  'References',
  'Content-Type',
  'Content-Transfer-Encoding',
  'Mime-Version',
  'Reply-To',
  'X-Mailer',
  'X-Priority',
] as const;

type HeaderFieldName = typeof HEADER_FIELD_NAMES[number];

function isHeaderFieldName(value: string): value is HeaderFieldName {
  return HEADER_FIELD_NAMES.includes(value as HeaderFieldName);
}

function parseContentTransferEncoding(value: string): string {
  return value.trim().toLowerCase();
}

function decodeWord(encoded: string): string {
  const match = encoded.match(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/i);
  if (!match) {
    return encoded;
  }

  const [, charset, encoding, text] = match;
  const charsetUpper = charset.toUpperCase();

  try {
    if (encoding.toUpperCase() === 'B') {
      const buffer = Buffer.from(text, 'base64');
      return decodeWithCharset(buffer, charsetUpper);
    } else if (encoding.toUpperCase() === 'Q') {
      const decoded = text
        .replace(/_/g, ' ')
        .replace(/=([0-9A-Fa-f]{2})/g, (_: string, hex: string) => {
          return String.fromCharCode(parseInt(hex, 16));
        });
      const buffer = Buffer.from(decoded, 'latin1');
      return decodeWithCharset(buffer, charsetUpper);
    }
  } catch {
    return encoded;
  }

  return encoded;
}

function decodeWithCharset(buffer: Buffer, charset: string): string {
  try {
    const decoder = new TextDecoder(charset, { fatal: false });
    return decoder.decode(buffer);
  } catch {
    return buffer.toString('utf-8');
  }
}

function decodeHeaderValue(value: string): string {
  const parts = value.split(/(=\?[^?]+\?[BQ]\?[^?]*\?=)/i);
  return parts.map(part => {
    if (part.startsWith('=?')) {
      return decodeWord(part);
    }
    return part;
  }).join('');
}

function parseAddressList(value: string): EmailAddress[] {
  const addresses: EmailAddress[] = [];
  const rawParts = value.split(',');
  let currentAddress = '';
  let inAngleBrackets = 0;

  for (const part of rawParts) {
    currentAddress += (currentAddress ? ',' : '') + part.trim();

    for (const char of part) {
      if (char === '<') inAngleBrackets++;
      else if (char === '>') inAngleBrackets--;
    }

    if (inAngleBrackets === 0 && currentAddress.trim()) {
      const parsed = parseAddress(currentAddress);
      if (parsed) {
        addresses.push(parsed);
      }
      currentAddress = '';
    }
  }

  if (currentAddress.trim()) {
    const parsed = parseAddress(currentAddress);
    if (parsed) {
      addresses.push(parsed);
    }
  }

  return addresses;
}

function parseAddress(input: string): EmailAddress | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }

  const emailMatch = trimmed.match(/<([^>]+)>/);
  const angleBracketMatch = trimmed.match(/<([^>]+)>/);

  if (angleBracketMatch) {
    const email = angleBracketMatch[1].trim();
    const name = trimmed.replace(/<[^>]+>/, '').trim();
    const displayName = name.replace(/^["']|["']$/g, '').trim();
    return {
      name: displayName ? decodeHeaderValue(displayName) : '',
      email,
      raw: trimmed,
    };
  }

  if (trimmed.includes('@')) {
    return {
      name: '',
      email: trimmed,
      raw: trimmed,
    };
  }

  return null;
}

function parseMessageId(value: string): string | null {
  const match = value.match(/<([^>]+)>/);
  return match ? match[1] : (value.trim() || null);
}

function parseReferences(value: string): string[] {
  return value
    .trim()
    .split(/\s+/)
    .map(ref => {
      const match = ref.match(/<([^>]+)>/);
      return match ? match[1] : ref.trim();
    })
    .filter(ref => ref.length > 0);
}

function parseDate(value: string): Date | null {
  const trimmed = value.trim();
  const date = new Date(trimmed);
  return isNaN(date.getTime()) ? null : date;
}

function parseHeaders(rawEmail: string): ParsedHeaderLine[] {
  const lines = rawEmail.split(/\r?\n/);
  const headers: ParsedHeaderLine[] = [];
  let currentKey = '';
  let currentValue = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const continuation = line.startsWith(' ') || line.startsWith('\t');

    if (!continuation && line.includes(':')) {
      if (currentKey) {
        headers.push({ key: currentKey, value: currentValue.trim() });
      }

      const colonIndex = line.indexOf(':');
      currentKey = line.substring(0, colonIndex).trim();
      currentValue = line.substring(colonIndex + 1);
    } else if (continuation && currentKey) {
      currentValue += ' ' + line.trim();
    } else if (!line.trim()) {
      break;
    }
  }

  if (currentKey) {
    headers.push({ key: currentKey, value: currentValue.trim() });
  }

  return headers;
}

function parseBody(
  rawEmail: string,
  headers: ParsedHeaderLine[]
): { text: string | null; html: string | null; contentType: string | null; charset: string | null } {
  const headerEndIndex = rawEmail.indexOf('\r\n\r\n');
  const headerEndIndexLf = rawEmail.indexOf('\n\n');
  
  let bodyStartIndex: number;
  if (headerEndIndex !== -1 && (headerEndIndexLf === -1 || headerEndIndex < headerEndIndexLf)) {
    bodyStartIndex = headerEndIndex + 4;
  } else if (headerEndIndexLf !== -1) {
    bodyStartIndex = headerEndIndexLf + 2;
  } else {
    return { text: null, html: null, contentType: null, charset: null };
  }

  const body = rawEmail.substring(bodyStartIndex);
  
  const contentTypeHeader = headers.find(h => h.key.toLowerCase() === 'content-type');
  const contentType = contentTypeHeader?.value.split(';')[0].trim() || null;
  
  const charsetMatch = contentTypeHeader?.value.match(/charset\s*=\s*["']?([^"';\s]+)/i);
  const charset = charsetMatch ? charsetMatch[1].trim() : null;

  const transferEncodingHeader = headers.find(h => h.key.toLowerCase() === 'content-transfer-encoding');
  const transferEncoding = transferEncodingHeader 
    ? parseContentTransferEncoding(transferEncodingHeader.value) 
    : '7bit';

  let processedBody = body;
  
  if (transferEncoding === 'base64') {
    const cleanBase64 = body.replace(/[\r\n\s]/g, '');
    try {
      processedBody = Buffer.from(cleanBase64, 'base64').toString('utf-8');
    } catch {
      processedBody = body;
    }
  } else if (transferEncoding === 'quoted-printable') {
    processedBody = body
      .replace(/=\r?\n/g, '')
      .replace(/=([0-9A-Fa-f]{2})/g, (_: string, hex: string) => {
        return String.fromCharCode(parseInt(hex, 16));
      });
  }

  const boundaryMatch = contentTypeHeader?.value.match(/boundary\s*=\s*["']?([^"';\s]+)/i);
  const boundary = boundaryMatch ? boundaryMatch[1] : null;

  if (boundary) {
    const parts = processedBody.split(new RegExp(`--${escapeRegex(boundary)}`));
    
    let text: string | null = null;
    let html: string | null = null;

    for (const part of parts) {
      if (part.trim() === '' || part.trim() === '--') {
        continue;
      }

      const partLower = part.toLowerCase();
      const partContentTypeMatch = part.match(/content-type:\s*([^;\r\n]+)/i);
      const partContentType = partContentTypeMatch ? partContentTypeMatch[1].trim().toLowerCase() : '';

      if (partContentType.includes('text/plain') && !text) {
        text = extractMultipartBody(part, charset);
      } else if (partContentType.includes('text/html') && !html) {
        html = extractMultipartBody(part, charset);
      }
    }

    return { text, html, contentType, charset };
  }

  if (contentType?.toLowerCase().includes('text/html')) {
    return { text: null, html: processedBody, contentType, charset };
  }

  if (contentType?.toLowerCase().includes('text/plain')) {
    return { text: processedBody, html: null, contentType, charset };
  }

  return { text: processedBody, html: null, contentType, charset };
}

function escapeRegex(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractMultipartBody(part: string, charset: string | null): string {
  const bodyStart = part.indexOf('\r\n\r\n');
  const bodyStartLf = part.indexOf('\n\n');
  
  let body: string;
  if (bodyStart !== -1 && (bodyStartLf === -1 || bodyStart < bodyStartLf)) {
    body = part.substring(bodyStart + 4);
  } else if (bodyStartLf !== -1) {
    body = part.substring(bodyStartLf + 2);
  } else {
    return part;
  }

  const partEncodingMatch = part.match(/content-transfer-encoding:\s*([^\r\n]+)/i);
  const partEncoding = partEncodingMatch 
    ? parseContentTransferEncoding(partEncodingMatch[1]) 
    : '7bit';

  if (partEncoding === 'base64') {
    const cleanBase64 = body.replace(/[\r\n\s]/g, '');
    try {
      return Buffer.from(cleanBase64, 'base64').toString(charset || 'utf-8');
    } catch {
      return body;
    }
  } else if (partEncoding === 'quoted-printable') {
    return body
      .replace(/=\r?\n/g, '')
      .replace(/=([0-9A-Fa-f]{2})/g, (_: string, hex: string) => {
        return String.fromCharCode(parseInt(hex, 16));
      });
  }

  return body;
}

function parseAttachments(
  rawEmail: string,
  headers: ParsedHeaderLine[]
): EmailAttachment[] {
  const attachments: EmailAttachment[] = [];
  
  const headerEndIndex = rawEmail.indexOf('\r\n\r\n');
  const headerEndIndexLf = rawEmail.indexOf('\n\n');
  
  let bodyStartIndex: number;
  if (headerEndIndex !== -1 && (headerEndIndexLf === -1 || headerEndIndex < headerEndIndexLf)) {
    bodyStartIndex = headerEndIndex + 4;
  } else if (headerEndIndexLf !== -1) {
    bodyStartIndex = headerEndIndexLf + 2;
  } else {
    return attachments;
  }

  const contentTypeHeader = headers.find(h => h.key.toLowerCase() === 'content-type');
  const boundaryMatch = contentTypeHeader?.value.match(/boundary\s*=\s*["']?([^"';\s]+)/i);
  const boundary = boundaryMatch ? boundaryMatch[1] : null;

  if (!boundary) {
    return attachments;
  }

  const body = rawEmail.substring(bodyStartIndex);
  const parts = body.split(new RegExp(`--${escapeRegex(boundary)}`));

  for (const part of parts) {
    if (part.trim() === '' || part.trim() === '--') {
      continue;
    }

    const dispositionMatch = part.match(/content-disposition:\s*([^;\r\n]+)/i);
    const disposition = dispositionMatch ? dispositionMatch[1].trim().toLowerCase() : 'inline';
    const isInline = disposition === 'inline';
    const isAttachment = disposition === 'attachment' || isInline;

    const contentTypeMatch = part.match(/content-type:\s*([^;\r\n]+)/i);
    const partContentType = contentTypeMatch ? contentTypeMatch[1].trim() : 'application/octet-stream';

    const filenameMatch = part.match(/filename\*?=\s*(?:utf-8['"]?|[\da-z-]+['"]?)?([^;\r\n]+)/i) ||
                          part.match(/name\s*=\s*([^;\r\n]+)/i);
    const filename = filenameMatch ? filenameMatch[1].replace(/^["']|["']$/g, '').trim() : 'attachment';

    const contentIdMatch = part.match(/content-id:\s*<?([^>\r\n]+)>?/i);
    const contentId = contentIdMatch ? contentIdMatch[1].trim() : null;

    let bodyStart = part.indexOf('\r\n\r\n');
    let bodyStartLf = part.indexOf('\n\n');
    
    let content: string;
    if (bodyStart !== -1 && (bodyStartLf === -1 || bodyStart < bodyStartLf)) {
      content = part.substring(bodyStart + 4);
    } else if (bodyStartLf !== -1) {
      content = part.substring(bodyStartLf + 2);
    } else {
      continue;
    }

    const partEncodingMatch = part.match(/content-transfer-encoding:\s*([^\r\n]+)/i);
    const partEncoding = partEncodingMatch 
      ? parseContentTransferEncoding(partEncodingMatch[1]) 
      : 'base64';

    let buffer: Buffer;
    if (partEncoding === 'base64') {
      const cleanBase64 = content.replace(/[\r\n\s]/g, '');
      try {
        buffer = Buffer.from(cleanBase64, 'base64');
      } catch {
        buffer = Buffer.from(content);
      }
    } else if (partEncoding === 'quoted-printable') {
      const decoded = content
        .replace(/=\r?\n/g, '')
        .replace(/=([0-9A-Fa-f]{2})/g, (_: string, hex: string) => {
          return String.fromCharCode(parseInt(hex, 16));
        });
      buffer = Buffer.from(decoded, 'utf-8');
    } else {
      buffer = Buffer.from(content, 'utf-8');
    }

    attachments.push({
      filename,
      contentType: partContentType,
      size: buffer.length,
      content: buffer,
      inline: isInline,
      contentId,
    });
  }

  return attachments;
}

function detectProvider(rawEmail: string, headers: ParsedHeaderLine[]): EmailProvider {
  const xMailer = headers.find(h => h.key.toLowerCase() === 'x-mailer')?.value.toLowerCase() || '';
  const xSender = headers.find(h => h.key.toLowerCase() === 'x-sender')?.value.toLowerCase() || '';
  const received = headers.find(h => h.key.toLowerCase() === 'received')?.value || '';

  if (xMailer.includes('resend') || xSender.includes('resend.com') || received.includes('resend')) {
    return 'resend';
  }
  if (xMailer.includes('mailgun') || xSender.includes('mailgun')) {
    return 'mailgun';
  }
  if (xMailer.includes('postmark') || xSender.includes('postmark')) {
    return 'postmark';
  }
  if (xMailer.includes('smtp') || !xMailer) {
    return 'smtp';
  }

  return 'unknown';
}

function generateDedupeKey(email: NormalizedEmail): string {
  const fromEmail = email.headers.from[0]?.email || '';
  const subject = email.headers.subject || '';
  const date = email.headers.date?.toISOString() || '';
  const messageId = email.headers.messageId || '';

  const keyData = `${fromEmail}|${subject}|${date}|${messageId}`;
  
  return createHash('sha256')
    .update(keyData)
    .digest('hex')
    .substring(0, 32);
}

function buildEmailHeaders(headers: ParsedHeaderLine[]): EmailHeaders {
  const rawHeaders: Record<string, string> = {};
  
  for (const header of headers) {
    const key = header.key.toLowerCase();
    if (!rawHeaders[key]) {
      rawHeaders[key] = header.value;
    }
  }

  const fromHeader = headers.find(h => h.key.toLowerCase() === 'from');
  const toHeader = headers.find(h => h.key.toLowerCase() === 'to');
  const ccHeader = headers.find(h => h.key.toLowerCase() === 'cc');
  const subjectHeader = headers.find(h => h.key.toLowerCase() === 'subject');
  const dateHeader = headers.find(h => h.key.toLowerCase() === 'date');
  const messageIdHeader = headers.find(h => h.key.toLowerCase() === 'message-id');
  const inReplyToHeader = headers.find(h => h.key.toLowerCase() === 'in-reply-to');
  const referencesHeader = headers.find(h => h.key.toLowerCase() === 'references');

  return {
    from: fromHeader ? parseAddressList(fromHeader.value) : [],
    to: toHeader ? parseAddressList(toHeader.value) : [],
    cc: ccHeader ? parseAddressList(ccHeader.value) : [],
    subject: subjectHeader ? decodeHeaderValue(subjectHeader.value) : '',
    date: dateHeader ? parseDate(dateHeader.value) : null,
    messageId: messageIdHeader ? parseMessageId(messageIdHeader.value) : null,
    inReplyTo: inReplyToHeader ? parseMessageId(inReplyToHeader.value) : null,
    references: referencesHeader ? parseReferences(referencesHeader.value) : [],
    rawHeaders,
  };
}

export function parseEmail(rawEmail: string): NormalizedEmail {
  const normalized = rawEmail.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const headers = parseHeaders(normalized);
  
  const emailHeaders = buildEmailHeaders(headers);
  const { text, html, contentType, charset } = parseBody(normalized, headers);
  const attachments = parseAttachments(normalized, headers);
  const provider = detectProvider(normalized, headers);

  const body: EmailBody = {
    text,
    html,
    contentType,
    charset,
  };

  const metadata: NormalizedEmail['metadata'] = {
    parsedAt: new Date(),
    providerSpecific: {},
  };

  const partialEmail: NormalizedEmail = {
    headers: emailHeaders,
    body,
    attachments,
    provider,
    rawEmail: normalized,
    dedupeKey: '',
    metadata,
  };

  partialEmail.dedupeKey = generateDedupeKey(partialEmail);

  return partialEmail;
}

export function parseResendWebhook(payload: unknown): NormalizedEmail[] {
  if (typeof payload !== 'object' || payload === null) {
    throw new Error('Invalid webhook payload: expected object');
  }

  const data = payload as Record<string, unknown>;
  
  if (!data.email || typeof data.email !== 'string') {
    throw new Error('Invalid webhook payload: missing or invalid email field');
  }

  const email = parseEmail(data.email);

  if (data.from && typeof data.from === 'object') {
    const fromData = data.from as Record<string, unknown>;
    if (fromData.email && typeof fromData.email === 'string') {
      email.metadata.providerSpecific = {
        resendFrom: fromData.email,
        resendTo: data.to,
      };
    }
  }

  return [email];
}

export function extractTextContent(email: NormalizedEmail): string {
  if (email.body.text) {
    return email.body.text;
  }

  if (email.body.html) {
    return email.body.html
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, ' ')
      .trim();
  }

  return '';
}

export function isReply(email: NormalizedEmail): boolean {
  return !!(
    email.headers.inReplyTo ||
    (email.headers.references && email.headers.references.length > 0)
  );
}

export function extractThreadId(email: NormalizedEmail): string | null {
  if (email.headers.inReplyTo) {
    return email.headers.inReplyTo;
  }

  if (email.headers.references && email.headers.references.length > 0) {
    return email.headers.references[email.headers.references.length - 1];
  }

  return null;
}
