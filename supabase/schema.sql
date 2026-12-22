-- SDWC database. Paste this whole file into Supabase > SQL Editor > New query > Run.

create extension if not exists pgcrypto;

create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  starts_at timestamptz not null,
  location text not null,
  image_url text,
  cost text,
  payment_url text,
  email_address text,      -- real address, shown only in emails
  email_notes text,        -- appended to confirmation emails
  status text not null default 'published' check (status in ('pending','published','denied')),
  created_at timestamptz not null default now()
);

create table if not exists subscribers (
  id uuid primary key default gen_random_uuid(),
  first_name text,
  email text not null unique,
  unsub_token uuid not null default gen_random_uuid(),
  source text,
  created_at timestamptz not null default now()
);

create table if not exists rsvps (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  name text not null,
  email text not null,
  phone text,
  wants_reminders boolean not null default false,
  status text not null default 'going' check (status in ('going','cancelled')),
  reminded_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists scans (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  event_id uuid references events(id) on delete set null,
  kind text not null default 'scan' check (kind in ('scan','checkin')),
  full_name text not null,
  email text,
  phone text,
  invited_by text,          -- Lindsey | Jen | Ashley | Other
  invited_other text,
  contact_pref text,
  consent boolean not null default false,
  answers jsonb,
  results jsonb,
  created_at timestamptz not null default now()
);

create table if not exists raffle_draws (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references events(id) on delete cascade,
  scan_id uuid references scans(id) on delete set null,
  prize text,
  created_at timestamptz not null default now()
);

create index if not exists rsvps_event_idx on rsvps(event_id);
create index if not exists scans_event_idx on scans(event_id);
create index if not exists events_starts_idx on events(starts_at);

-- Lock everything down: only the site's server functions (service role) can read/write.
alter table events enable row level security;
alter table subscribers enable row level security;
alter table rsvps enable row level security;
alter table scans enable row level security;
alter table raffle_draws enable row level security;

-- Public bucket for event images (uploads go through the admin function).
insert into storage.buckets (id, name, public)
values ('event-images', 'event-images', true)
on conflict (id) do nothing;
