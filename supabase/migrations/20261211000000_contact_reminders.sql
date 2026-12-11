-- AnyAdvice Helpline: check-in reminders by email and WhatsApp.
-- Run once after 20261210000000_professionals_and_security.sql
-- (Supabase → SQL Editor → paste → Run). Safe to run again.
--
-- A row exists only after the person confirmed the address (email link or
-- WhatsApp code). No mood data: just where to send, when, and the device id
-- used to count check-ins for the weekly summary.
-- Row Level Security on, no policies: only the server (secret key) can read or write.
create table if not exists public.reminder_contacts (
  id              text primary key check (char_length(id) <= 270),
  channel         text not null check (channel in ('email', 'whatsapp')),
  address         text not null check (char_length(address) between 5 and 254),
  client_id       text check (client_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  daily           boolean not null,
  daily_minute    smallint not null check (daily_minute between 0 and 1439),
  weekly          boolean not null,
  tz_offset       smallint not null check (tz_offset between -840 and 840),
  next_daily_at   timestamptz,
  next_weekly_at  timestamptz,
  sent            integer not null default 0,
  version         integer not null default 1,
  confirmed_at    timestamptz not null,
  created_at      timestamptz not null default now(),
  check (id = channel || ':' || address),
  check (daily or weekly),
  check (channel <> 'email' or address = lower(address)),
  check (channel <> 'whatsapp' or address ~ '^[1-9][0-9]{7,14}$')
);
alter table public.reminder_contacts enable row level security;
create index if not exists reminder_contacts_daily_idx on public.reminder_contacts (next_daily_at) where next_daily_at is not null;
create index if not exists reminder_contacts_weekly_idx on public.reminder_contacts (next_weekly_at) where next_weekly_at is not null;
revoke all on public.reminder_contacts from anon, authenticated;
