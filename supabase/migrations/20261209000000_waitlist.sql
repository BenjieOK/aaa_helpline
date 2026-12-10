-- AnyAdvice Helpline: the AnyAdvice app waitlist.
-- Run once after 20261208000000_analytics.sql (Supabase → SQL Editor → paste → Run).
-- Safe to run again.
--
-- Server-only, like the other tables: Row Level Security on, no policies, so
-- only the server (secret key) can read or write it.

create table if not exists public.waitlist (
  email      text primary key check (char_length(email) between 5 and 254 and email = lower(email)),
  name       text not null check (char_length(name) between 1 and 60),
  first_name text check (char_length(first_name) between 1 and 30),
  last_name  text check (char_length(last_name) <= 30),
  country    text not null default 'GH' check (country ~ '^[A-Z]{2}$'),
  phone      text check (char_length(phone) <= 22),
  role       text not null default 'client' check (role in ('client', 'professional')),
  source     text not null default 'other' check (char_length(source) <= 20),
  client_id  text check (char_length(client_id) between 8 and 64),
  interests  text[] not null default '{}' check (cardinality(interests) <= 12),
  formats    text[] not null default '{}' check (cardinality(formats) <= 4),
  licence    text check (licence in ('registered', 'in_progress', 'not_yet')),
  frequency  text check (frequency in ('weekly', 'fortnightly', 'monthly', 'as_needed')),
  payment    text check (payment in ('free', 'freemium', 'subscription', 'per_session')),
  budget     integer check (budget between 100 and 500),
  age        text check (age in ('18_24', '25_34', '35_44', '45_54', '55_plus', 'under_18', 'prefer_not')),
  heard      text check (heard in ('social', 'friend', 'search', 'helpline', 'other')),
  notes      text check (char_length(notes) <= 500),
  survey_at  timestamptz,
  joined_at  timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.waitlist enable row level security;
create index if not exists waitlist_joined_idx on public.waitlist (joined_at);

-- Name, country and survey columns, for a table created by an earlier version of this file.
alter table public.waitlist add column if not exists first_name text check (char_length(first_name) between 1 and 30);
alter table public.waitlist add column if not exists last_name  text check (char_length(last_name) <= 30);
alter table public.waitlist add column if not exists country    text not null default 'GH' check (country ~ '^[A-Z]{2}$');
alter table public.waitlist add column if not exists frequency text check (frequency in ('weekly', 'fortnightly', 'monthly', 'as_needed'));
alter table public.waitlist add column if not exists payment   text check (payment in ('free', 'freemium', 'subscription', 'per_session'));
alter table public.waitlist add column if not exists budget    integer check (budget between 100 and 500);
alter table public.waitlist add column if not exists age       text check (age in ('18_24', '25_34', '35_44', '45_54', '55_plus', 'under_18', 'prefer_not'));
alter table public.waitlist add column if not exists heard     text check (heard in ('social', 'friend', 'search', 'helpline', 'other'));
alter table public.waitlist add column if not exists notes     text check (char_length(notes) <= 500);
alter table public.waitlist add column if not exists survey_at timestamptz;

-- The launch date for the countdown is saved in app_settings (key 'launch'),
-- created by 20261208000000_analytics.sql.

revoke all on public.waitlist from anon, authenticated;

-- Tell the Supabase API about the new table straight away (otherwise joining
-- can fail with "Could not find the table 'public.waitlist' in the schema cache").
notify pgrst, 'reload schema';
