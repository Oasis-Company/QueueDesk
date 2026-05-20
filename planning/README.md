# QueueDesk — Project Status

## Current Version: MVP v0.3

Last updated: 2026-05-14

---

## Status Overview

| Module | Status | Notes |
|--------|--------|-------|
| DB Schema + Migration | ✅ Done | `001_schema.sql` (1502L) applied; `001_initial_schema.sql` (314L) is legacy, DO NOT apply both |
| Auth (Login/Register) | ✅ Done | Supabase Auth + email |
| Route Scaffold | ✅ Done | 22 routes, all build clean |
| Agent Tickets List | ✅ Done | Real Supabase queries |
| Agent Ticket Detail | ✅ Done | Status transitions + comments + ticket_no |
| Requester Portal | ✅ Done | Tickets list, detail, new ticket form |
| Email Intake Webhook | ✅ Done | `/api/email/intake` (multi-format: Resend/Mailgun/Postmark) |
| Resend Email Integration | ✅ Done | 5 branded HTML templates + sender API + SLA cron |
| Agent Dashboard | ✅ Done | Recharts + real user info |
| Admin Console | ✅ Done | users, teams, queues, sla, roles, settings CRUD |
| Shared ShellLayout | ✅ Done | Extracted from 3 shells → `src/components/shared/ShellLayout.tsx` |
| Utility Dedup | ✅ Done | `timeAgo`/`formatDate`/`getAge` → `src/lib/utils.ts` |
| Agent Queues Page | ✅ Done | Real Supabase queries |
| Knowledge Base | ✅ Done | Search + article CRUD |
| Admin Approvals | ✅ Done | Basic UI (approver selection + flow) |
| Approval Workflow | ✅ Done | Approve/reject endpoints + UI |
| AI Features | ✅ Done | Classification + summary + draft reply |
| SLA UI | ✅ Done | Ticket detail + table badges |
| Public Ticket View | ✅ Done | HMAC-signed links |
| Audit Log | ✅ Done | Admin page + CSV export |
| Ticket Reassignment | ✅ Done | API + UI |
| Shared Avatar | ✅ Done | Extracted component |
| Resend Email Config | ⬜ TODO | Set up Resend custom domain (currently using onboarding test domain) |
| Vercel Deployment | ⬜ TODO | Connect to GitHub, deploy (optional: users handle their own deployment) |
| Slack Integration | ✅ Done | Incoming webhook + Block Kit + Admin config + interaction callbacks |

---

## Architecture

```
src/
├── app/
│   ├── (marketing)/         Landing Page + register CTA
│   ├── (auth)/              Login / Register / Invite token
│   ├── (app)/app/           Requester Portal
│   │   ├── tickets/         My tickets list + detail
│   │   ├── new/             Submit new request
│   │   └── profile/         (not yet built)
│   ├── (agent)/agent/       Agent Console
│   │   ├── dashboard/       ✅ Stats + charts (Server Component)
│   │   ├── tickets/         Tickets list + detail + new
│   │   ├── queues/          ✅ Queues view + queue picker
│   │   ├── knowledge/       ✅ KB search + articles
│   │   └── settings/        User settings + avatar
│   ├── (admin)/admin/       Admin Console
│   │   ├── users/teams/roles/queues/sla/settings/  ✅ Full CRUD
│   │   └── approvals/       ✅ Basic approval UI + flow
│   │   └── audit/           ✅ Audit log API + UI
│   ├── api/
│   │   ├── email/intake/    Email webhook (multi-format)
│   │   ├── cron/sla/        SLA breach monitoring (Vercel Cron, 1min)
│   │   ├── approvals/[id]/  ✅ Approve/reject endpoints
│   │   ├── tickets/[id]/reassign ✅ Reassign endpoint
│   │   ├── ai/suggest/[ticketId] ✅ AI suggestions endpoint
│   │   └── slack/        ✅ Test + interact webhook endpoints
│   └── page.tsx             ⚠️ Default Next.js scaffold, needs redirect
├── components/
│   ├── agent/               TicketsTable, TicketDetail
│   ├── providers/           AuthProvider
│   ├── shared/              ShellLayout, AgentShell, AppShell, AdminShell, Avatar
│   └── ui/                  button, input, label, toast, toaster, Modal
├── hooks/                   use-toast.ts
└── lib/
    ├── supabase/            client, server, middleware, types
    ├── email/               resend (client), sender, templates (5 HTML)
    ├── slack/               ✅ client, templates, notifier
    ├── ai/                  ✅ classifier, summarizer, drafter, openai client
    ├── types.ts             Full domain types + VALID_TRANSITIONS state machine
    └── utils.ts             cn(), timeAgo(), formatDate(), getAge(), token helpers
```

---

## Known Issues (Remaining)

| Issue | Impact |
|-------|--------|
| SLA unit mismatch (`_minutes` vs `_seconds`) | Frontend/Cron inconsistent |
| `001_initial_schema.sql` legacy file exists | Can be safely deleted, only use `001_schema.sql` |

---

## Next Steps (Priority Order)

1. ~~**Dashboard SSR migration**~~ — ✅ Done! Moved to Server Component
2. ~~**Accessibility improvements**~~ — ✅ Done! Aria labels, focus traps, etc.
3. **Resend custom domain** — replace onboarding@resend.dev
4. **Production deployment** — user handles their own (Vercel or other)
5. ~~**Slack Integration**~~ — ✅ Done! Admin settings > Notifications

---

## Planning Documents

| Document | Purpose |
|----------|---------|
| `planning/MVP后续实施计划.md` | Feature completion roadmap (3 phases) |
| `planning/前端质量优化计划.md` | Frontend quality improvement plan (P0/P1/P2) |
| `Prepare && Planning/` | 8 design & research reports (PRD, DB model, API spec, etc.) |

---

## Environment Variables

```bash
NEXT_PUBLIC_SUPABASE_URL=https://gdgiahevkysrdbqojwha.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_V9p0iZNsic1qWUtdCQJzbA_a-wxYf8S
# (DB password: user-managed, not in repo)
RESEND_API_KEY=              # set after Resend account creation
RESEND_WEBHOOK_SECRET=       # set after Resend inbound domain setup
OPENAI_API_KEY=              # set for AI classification/draft features
TICKET_TOKEN_SECRET=         # set for public ticket view links (use strong secret)
```
