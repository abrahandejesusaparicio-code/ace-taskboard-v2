-- ACE × ChatGPT: what the sorter and the MCP connector need (docs/ace-chatgpt-integration.md).
-- Apply in the Supabase SQL editor BEFORE deploying code that writes these columns.
-- Additive only: existing rows and the current app keep working.

alter table tasks
  add column if not exists external_id text,
  add column if not exists source text not null default 'manual'
    check (source in ('manual', 'pdf', 'moodle', 'email', 'chatgpt')),
  add column if not exists status_note text;

create unique index if not exists tasks_external_id_key on tasks (external_id) where external_id is not null;

-- Every email the sorter has handled (so nothing is processed twice) and why.
create table if not exists ingested_emails (
  id text primary key,                -- = gmail_id
  gmail_id text not null unique,
  received_at timestamptz not null,
  kind text not null,                 -- due | submitted | overdue | cancelled | feedback | opens | digest | ai | ignored
  task_id uuid references tasks (id) on delete set null,
  key text,                           -- normalized title (cancellations)
  summary text,
  processed_at timestamptz not null default now()
);

-- Every action taken through the ChatGPT connector.
create table if not exists mcp_audit (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  tool text not null,
  args jsonb,
  ok boolean not null default true,
  detail text
);

-- Only the service role (server side) touches these tables; the browser's anon key can't.
alter table ingested_emails enable row level security;
alter table mcp_audit enable row level security;
