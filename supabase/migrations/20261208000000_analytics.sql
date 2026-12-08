-- AnyAdvice Helpline: analytics, in-app reviews and Care Console settings.
-- Run once after 20261206000000_init.sql (Supabase → SQL Editor → paste → Run).
-- Safe to run again.
--
-- Like the other server-only tables, these have Row Level Security on and no
-- policies: only the server (secret key) can read or write them.

-- ── Usage records: one row per voice session, text chat or mood check-in ─────
-- When it happened, how long it took and a few fixed facts. Never conversation
-- content or private notes. Email only when the person gave it.
create table if not exists public.activity (
  id           text primary key check (char_length(id) between 8 and 64),
  kind         text not null check (kind in ('talk', 'chat', 'mood')),
  client_id    text not null check (char_length(client_id) between 8 and 64),
  email        text check (char_length(email) <= 254),
  started_at   timestamptz not null,
  duration_sec integer not null default 0 check (duration_sec between 0 and 14400),
  topic        text check (char_length(topic) <= 20),
  turns        integer check (turns between 0 and 5000),
  counsellors  integer check (counsellors between 0 and 20),
  camera       boolean,
  risk         text check (risk in ('suicide', 'self_harm', 'harm_to_others', 'abuse', 'medical')),
  mood_value   real check (mood_value >= 0 and mood_value <= 1),
  mood_kind    text check (mood_kind in ('emotion', 'mood')),
  triggers     text[] check (cardinality(triggers) <= 12),
  place        text check (char_length(place) <= 60),
  feelings     integer check (feelings between 0 and 12),
  face         text check (face in ('calm', 'smiling', 'low', 'tense', 'surprised')),
  updated_at   timestamptz not null default now()
);
alter table public.activity enable row level security;
create index if not exists activity_started_idx on public.activity (started_at desc);
create index if not exists activity_email_idx on public.activity (email) where email is not null;
create index if not exists activity_client_idx on public.activity (client_id);

-- ── Ratings: which page they came from, and who (when known) ─────────────────
alter table public.ratings add column if not exists kind text not null default 'talk';
alter table public.ratings add column if not exists client_id text check (char_length(client_id) <= 64);
alter table public.ratings add column if not exists email text check (char_length(email) <= 254);
do $$ begin
  alter table public.ratings add constraint ratings_kind_check check (kind in ('talk', 'chat', 'mood'));
exception when duplicate_object then null; end $$;

-- ── Care Console settings (AI models and voice) ──────────────────────────────
create table if not exists public.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;

revoke all on public.activity, public.app_settings from anon, authenticated;
