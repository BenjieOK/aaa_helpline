-- AnyAdvice Helpline: professional applications, the Care Console audit log,
-- and database hardening.
-- Run once after 20261209000000_waitlist.sql (Supabase → SQL Editor → paste → Run).
-- Safe to run again.
--
-- Like the other server-only tables, these have Row Level Security on and no
-- policies: only the server (secret key) can read or write them.

-- ── Professionals who apply to offer sessions ────────────────────────────────
-- No documents are stored: ID and certificates are seen on the video
-- interview, and registration is checked with the regulator directly.
create table if not exists public.professional_applications (
  id                  uuid primary key,
  first_name          text not null check (char_length(first_name) between 1 and 30),
  last_name           text not null check (char_length(last_name) between 1 and 30),
  email               text not null check (char_length(email) between 5 and 254 and email = lower(email)),
  phone               text not null check (char_length(phone) <= 22),
  country             text not null check (country ~ '^[A-Z]{2}$'),
  city                text check (char_length(city) <= 60),
  profession          text not null check (profession in ('counsellor', 'counselling_psychologist', 'clinical_psychologist', 'psychotherapist', 'psychiatrist', 'mental_health_nurse', 'social_worker', 'coach', 'other')),
  profession_other    text check (char_length(profession_other) <= 60),
  regulator           text not null check (regulator in ('gpc', 'mdc', 'nmc', 'other_gh', 'abroad', 'none')),
  regulator_other     text check (char_length(regulator_other) <= 80),
  registration_number text check (char_length(registration_number) <= 40),
  qualification       text not null check (qualification in ('certificate', 'diploma', 'bachelors', 'masters', 'doctorate')),
  institution         text check (char_length(institution) <= 100),
  years_experience    smallint not null check (years_experience between 0 and 60),
  specialisms         text[] not null default '{}' check (cardinality(specialisms) between 1 and 12),
  languages           text[] not null default '{}' check (cardinality(languages) between 1 and 9),
  formats             text[] not null default '{}' check (cardinality(formats) between 1 and 3),
  hours               text not null check (hours in ('1_5', '6_10', '11_20', '20_plus')),
  fee                 integer check (fee between 0 and 5000),
  bio                 text not null check (char_length(bio) between 40 and 800),
  website             text check (char_length(website) <= 200 and website like 'https://%'),
  consent_at          timestamptz not null,
  status              text not null default 'new' check (status in ('new', 'reviewing', 'needs_info', 'approved', 'rejected')),
  checks              text[] not null default '{}' check (cardinality(checks) <= 6),
  notes               text check (char_length(notes) <= 2000),
  history             jsonb not null default '[]'::jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
alter table public.professional_applications enable row level security;
create index if not exists professional_applications_created_idx on public.professional_applications (created_at desc);
create index if not exists professional_applications_status_idx on public.professional_applications (status);
-- One open application per email (a declined applicant can apply again later).
create unique index if not exists professional_applications_open_email_idx
  on public.professional_applications (email) where status in ('new', 'reviewing', 'needs_info', 'approved');

-- ── Care Console audit log ────────────────────────────────────────────────────
-- Sign-ins, failed sign-ins, exports, settings changes, removals and decisions.
-- IP addresses are shortened by the server before saving (last part dropped).
create table if not exists public.admin_audit (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default now(),
  action text not null check (char_length(action) <= 40),
  target text check (char_length(target) <= 120),
  detail text check (char_length(detail) <= 300),
  ip     text check (char_length(ip) <= 45)
);
alter table public.admin_audit enable row level security;
create index if not exists admin_audit_at_idx on public.admin_audit (at desc);

-- Append-only: entries can't be edited, and can only be deleted once they are
-- more than two years old (for retention). This holds even for the server's
-- secret key, so someone who got hold of it couldn't quietly cover their tracks.
create or replace function public.admin_audit_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'admin_audit is append-only';
  end if;
  if tg_op = 'DELETE' and old.at > now() - interval '2 years' then
    raise exception 'admin_audit entries are kept for two years';
  end if;
  return old;
end $$;
drop trigger if exists admin_audit_append_only on public.admin_audit;
create trigger admin_audit_append_only before update or delete on public.admin_audit
  for each row execute function public.admin_audit_append_only();
revoke all on function public.admin_audit_append_only() from public, anon, authenticated;

-- ── Hardening ─────────────────────────────────────────────────────────────────
revoke all on public.professional_applications, public.admin_audit from anon, authenticated;
revoke all on sequence public.admin_audit_id_seq from anon, authenticated;

-- Tables created later in this schema are private by default: the browser's
-- publishable key gets nothing unless a migration grants it on purpose (as
-- 20261206000000_init.sql does for mood_entries).
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

notify pgrst, 'reload schema';
