export interface EscalationLevel {
  level: number;
  thresholdPercent: number;
  name: string;
  description: string;
  sendNotification: boolean;
}

export interface EscalationRecord {
  id: string;
  ticketId: string;
  fromLevel: number;
  toLevel: number;
  triggeredAt: Date;
  notificationSent: boolean;
  thresholdPercent: number;
}

export interface EscalationState {
  currentLevel: number;
  records: EscalationRecord[];
}

const escalationStates = new Map<string, EscalationState>();

export const DEFAULT_ESCALATION_LEVELS: readonly EscalationLevel[] = [
  {
    level: 1,
    thresholdPercent: 50,
    name: '预警',
    description: 'SLA 时间消耗超过 50%',
    sendNotification: false,
  },
  {
    level: 2,
    thresholdPercent: 75,
    name: '警告',
    description: 'SLA 时间消耗超过 75%',
    sendNotification: true,
  },
  {
    level: 3,
    thresholdPercent: 100,
    name: '违规',
    description: 'SLA 时间消耗达到 100%',
    sendNotification: true,
  },
] as const;

export function getEscalationLevel(percentageConsumed: number): EscalationLevel {
  if (percentageConsumed < 50) {
    return DEFAULT_ESCALATION_LEVELS[0];
  }
  if (percentageConsumed < 75) {
    return DEFAULT_ESCALATION_LEVELS[0];
  }
  if (percentageConsumed < 100) {
    return DEFAULT_ESCALATION_LEVELS[1];
  }
  return DEFAULT_ESCALATION_LEVELS[2];
}

export function shouldTriggerEscalation(
  percentageConsumed: number,
  currentLevel: number
): boolean {
  const targetLevel = getEscalationLevel(percentageConsumed);
  return targetLevel.level > currentLevel;
}

export function getLevelByThreshold(thresholdPercent: number): EscalationLevel | null {
  return (
    DEFAULT_ESCALATION_LEVELS.find((level) => level.thresholdPercent === thresholdPercent) ??
    null
  );
}

function generateRecordId(): string {
  return `esc_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

export function recordEscalation(
  ticketId: string,
  fromLevel: number,
  toLevel: number,
  thresholdPercent: number,
  sendNotification: boolean
): EscalationRecord {
  const state = escalationStates.get(ticketId) ?? {
    currentLevel: 0,
    records: [],
  };

  const record: EscalationRecord = {
    id: generateRecordId(),
    ticketId,
    fromLevel,
    toLevel,
    triggeredAt: new Date(),
    notificationSent: sendNotification,
    thresholdPercent,
  };

  state.records.push(record);
  state.currentLevel = toLevel;
  escalationStates.set(ticketId, state);

  return record;
}

export function getEscalationState(ticketId: string): EscalationState | null {
  return escalationStates.get(ticketId) ?? null;
}

export function getEscalationHistory(ticketId: string): EscalationRecord[] {
  const state = escalationStates.get(ticketId);
  return state?.records ?? [];
}

export function hasNotifiedForLevel(ticketId: string, level: number): boolean {
  const records = getEscalationHistory(ticketId);
  return records.some((record) => record.toLevel === level && record.notificationSent);
}

export function clearEscalationState(ticketId: string): boolean {
  return escalationStates.delete(ticketId);
}

export function processEscalation(
  ticketId: string,
  percentageConsumed: number
): EscalationRecord | null {
  const state = escalationStates.get(ticketId);
  const currentLevel = state?.currentLevel ?? 0;

  if (!shouldTriggerEscalation(percentageConsumed, currentLevel)) {
    return null;
  }

  const targetLevel = getEscalationLevel(percentageConsumed);

  if (hasNotifiedForLevel(ticketId, targetLevel.level)) {
    return null;
  }

  return recordEscalation(
    ticketId,
    currentLevel,
    targetLevel.level,
    targetLevel.thresholdPercent,
    targetLevel.sendNotification
  );
}

export function getPendingNotifications(ticketId: string): EscalationRecord[] {
  const state = escalationStates.get(ticketId);
  if (!state) {
    return [];
  }

  return state.records.filter((record) => record.notificationSent);
}

export function getLatestEscalation(ticketId: string): EscalationRecord | null {
  const records = getEscalationHistory(ticketId);
  if (records.length === 0) {
    return null;
  }

  return records[records.length - 1];
}
