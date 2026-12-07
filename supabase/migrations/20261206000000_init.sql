-- AnyAdvice Helpline: database schema for Supabase (Postgres).
--
-- Server-only tables (ratings, session_emails, reminders) have Row Level
-- Security turned on and NO policies, so the browser's publishable key can't
-- read or write them. Only the server, using the secret key, can.
--
-- mood_entries holds check-ins that signed-in people choose to back up. Each
-- person can only see and change their own rows (policies below). Private
-- notes are never stored here: they stay on the person's device.

-- ── Session ratings (from the link in the session email) ─────────────────────
create table if not exists public.ratings (
  session_id text primary key,                        -- random id of the voice session; no personal data
  score      smallint not null check (score between 1 and 5),
  comment    text check (char_length(comment) <= 1000),
  rated_at   timestamptz not null default now()
);
alter table public.ratings enable row level security;
create index if not exists ratings_rated_at_idx on public.ratings (rated_at desc);

-- ── One email per session (works across several server instances) ────────────
create table if not exists public.session_emails (
  session_id text primary key,
  claimed_at timestamptz not null default now()
);
alter table public.session_emails enable row level security;

-- ── Check-in reminders (Web Push). Only the push address and schedule. ───────
create table if not exists public.reminders (
  endpoint      text primary key check (char_length(endpoint) <= 1000),
  subscription  jsonb not null,
  every_minutes integer not null check (every_minutes between 60 and 1440),
  from_minute   integer not null check (from_minute between 0 and 1439),
  to_minute     integer not null check (to_minute between 0 and 1439),
  tz_offset     integer not null check (tz_offset between -840 and 840),
  next_at       timestamptz not null,
  sent          integer not null default 0,
  created_at    timestamptz not null default now()
);
alter table public.reminders enable row level security;
create index if not exists reminders_next_at_idx on public.reminders (next_at);

-- ── Mood check-ins backed up by signed-in people ─────────────────────────────
create table if not exists public.mood_entries (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (char_length(id) <= 64),
  kind       text not null check (kind in ('emotion', 'mood')),
  value      real not null check (value >= 0 and value <= 1),
  feelings   text[] not null default '{}' check (cardinality(feelings) <= 12),
  triggers   text[] not null default '{}' check (cardinality(triggers) <= 12),
  place      text check (char_length(place) <= 60),
  face       text check (face in ('calm', 'smiling', 'low', 'tense', 'surprised')),
  logged_at  timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.mood_entries enable row level security;
create index if not exists mood_entries_user_logged_idx on public.mood_entries (user_id, logged_at desc);

drop policy if exists "Read own check-ins" on public.mood_entries;
create policy "Read own check-ins" on public.mood_entries
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Add own check-ins" on public.mood_entries;
create policy "Add own check-ins" on public.mood_entries
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Update own check-ins" on public.mood_entries;
create policy "Update own check-ins" on public.mood_entries
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "Delete own check-ins" on public.mood_entries;
create policy "Delete own check-ins" on public.mood_entries
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Signed-out visitors get nothing; signed-in people only reach their own rows (policies above).
revoke all on public.mood_entries from anon;
grant select, insert, update, delete on public.mood_entries to authenticated;
revoke all on public.ratings, public.session_emails, public.reminders from anon, authenticated;
