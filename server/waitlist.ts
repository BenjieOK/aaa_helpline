/**
 * The AnyAdvice app waitlist (see shared/waitlist.ts for the choices).
 *
 * One entry per email. Joining again with the same email keeps the original
 * place in the queue. After joining, people can answer a short optional
 * survey, and leave with the link in their confirmation email.
 *
 * Stored in the Supabase `waitlist` table, or data/waitlist.jsonl locally.
 * The launch date for the countdown is in `app_settings` (key `launch`) or
 * data/launch.json, set in the Care Console.
 */
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  BUDGET, budgetLabel, isPhone, isWaitlistSource, NOTES_MAX, WAITLIST_AGES, WAITLIST_EMAIL, WAITLIST_FORMATS, WAITLIST_FREQUENCY,
  WAITLIST_HEARD, WAITLIST_INTERESTS, WAITLIST_LICENCE, WAITLIST_PAYMENT,
  type WaitlistAge, type WaitlistFormat, type WaitlistFrequency, type WaitlistHeard, type WaitlistInterest, type WaitlistLicence,
  type WaitlistPayment, type WaitlistRole, type WaitlistSource, type WaitlistSurvey,
} from '../shared/waitlist.js';
import { DEFAULT_LAUNCH_AT, WAITLIST_COUNT_START } from '../shared/brand.js';
import { countryName, DEFAULT_COUNTRY, isCountry, splitInternational, toInternational } from '../shared/countries.js';
import { db } from './db.js';

export type WaitlistEntry = WaitlistSurvey & {
  email: string;
  /** First and last name together, for lists and the CSV. */
  name: string;
  firstName: string;
  lastName: string;
  /** ISO 3166-1 alpha-2, e.g. GH. */
  country: string;
  phone?: string;
  role: WaitlistRole;
  source: WaitlistSource;
  /** The random device id from the app, to see whether people used Talk or Mood before joining. */
  clientId?: string;
  /** When they last saved survey answers. */
  surveyAt?: string;
  joinedAt: string;
  updatedAt: string;
};

export type WaitlistDetails = WaitlistSurvey;

const FILE = resolve(process.cwd(), process.env.WAITLIST_FILE || 'data/waitlist.jsonl');
const CLIENT_ID = /^[\w-]{8,64}$/;
const READ_LIMIT = 50_000;

const NAME_MAX = 30;
const fullName = (first: string, last: string) => `${first} ${last}`.trim().slice(0, 60);

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * The phone as "+233 241234567": from `phoneCountry` (the code picker) and
 * `phone` (the number, first 0 dropped), or a number typed with its own +code.
 * '' when left blank, null when it can't be a number.
 */
export function parsePhone(input: Record<string, unknown>, country: string): string | null {
  const raw = clean(input.phone, 22);
  if (!raw) return '';
  if (!isPhone(raw)) return null;
  const picked = typeof input.phoneCountry === 'string' ? input.phoneCountry.toUpperCase() : '';
  const code = isCountry(picked) ? picked : country;
  const split = splitInternational(raw, code);
  if (split) return toInternational(split.code, split.number);
  return toInternational(code, raw);
}

/** Checks the join form. Returns the entry, or a message to show the person. */
export function parseJoin(body: unknown, now = new Date()): WaitlistEntry | { error: string } {
  const input = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  // Older pages sent one `name`; it becomes the first name.
  const firstName = clean(input.firstName ?? input.name, NAME_MAX);
  const lastName = clean(input.lastName, NAME_MAX);
  const country = typeof input.country === 'string' && isCountry(input.country.toUpperCase()) ? input.country.toUpperCase() : DEFAULT_COUNTRY;
  const email = clean(input.email, 254).toLowerCase();
  const phone = parsePhone(input, country);
  if (!firstName) return { error: 'Please add your first name.' };
  if (!lastName && input.firstName !== undefined) return { error: 'Please add your last name.' };
  if (!WAITLIST_EMAIL.test(email)) return { error: 'Please check your email address.' };
  if (phone === null) return { error: 'Please check your phone number, or leave it blank.' };
  if (input.consent !== true) return { error: 'Please tick the box to agree to hear from us about early access.' };
  const role: WaitlistRole = input.role === 'professional' ? 'professional' : 'client';
  const at = now.toISOString();
  return {
    email,
    name: fullName(firstName, lastName),
    firstName,
    lastName,
    country,
    ...(phone ? { phone } : {}),
    role,
    source: isWaitlistSource(input.source) ? input.source : 'other',
    ...(typeof input.clientId === 'string' && CLIENT_ID.test(input.clientId) ? { clientId: input.clientId } : {}),
    interests: [],
    formats: [],
    joinedAt: at,
    updatedAt: at,
  };
}

const pick = <T extends string>(value: unknown, allowed: readonly { id: T }[], max: number): T[] =>
  Array.isArray(value) ? [...new Set(value.filter((v): v is T => allowed.some((a) => a.id === v)))].slice(0, max) : [];

const one = <T extends string>(value: unknown, allowed: readonly { id: T }[]): T | undefined => allowed.find((a) => a.id === value)?.id;

/** Checks the survey answers sent after joining. Unknown answers are dropped; all are optional. */
export function parseDetails(body: unknown): WaitlistDetails {
  const input = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const budget = typeof input.budget === 'number' && Number.isFinite(input.budget)
    ? Math.round(Math.min(BUDGET.max, Math.max(BUDGET.min, input.budget)) / BUDGET.step) * BUDGET.step
    : undefined;
  // Free text is kept short and plain. People are asked not to include health details.
  const notes = typeof input.notes === 'string' ? input.notes.replace(/[\u0000-\u0008\u000b-\u001f\u007f<>]/g, ' ').trim().slice(0, NOTES_MAX) : '';
  const details: WaitlistDetails = {
    interests: pick(input.interests, WAITLIST_INTERESTS, WAITLIST_INTERESTS.length),
    formats: pick(input.formats, WAITLIST_FORMATS, WAITLIST_FORMATS.length),
  };
  const optional = {
    licence: one(input.licence, WAITLIST_LICENCE),
    frequency: one(input.frequency, WAITLIST_FREQUENCY),
    payment: one(input.payment, WAITLIST_PAYMENT),
    budget,
    age: one(input.age, WAITLIST_AGES),
    heard: one(input.heard, WAITLIST_HEARD),
    notes: notes || undefined,
  };
  for (const [key, value] of Object.entries(optional)) if (value !== undefined) (details as Record<string, unknown>)[key] = value;
  return details;
}

/** True when any survey question has an answer. */
export const hasSurvey = (e: WaitlistSurvey) => Boolean(e.interests.length || e.formats.length || e.licence || e.frequency || e.payment || e.budget || e.age || e.heard || e.notes);

/* ── Storage ─────────────────────────────────────────────────────────────── */

type Row = {
  email: string; name: string; first_name: string | null; last_name: string | null; country: string | null; phone: string | null; role: WaitlistRole; source: string; client_id: string | null;
  interests: string[]; formats: string[]; licence: string | null; frequency: string | null; payment: string | null;
  budget: number | null; age: string | null; heard: string | null; notes: string | null; survey_at: string | null;
  joined_at: string; updated_at: string;
};

const surveyColumns = (e: WaitlistSurvey & { surveyAt?: string }) => ({
  interests: e.interests, formats: e.formats, licence: e.licence ?? null, frequency: e.frequency ?? null, payment: e.payment ?? null,
  budget: e.budget ?? null, age: e.age ?? null, heard: e.heard ?? null, notes: e.notes ?? null, survey_at: e.surveyAt ?? null,
});

const toRow = (e: WaitlistEntry): Row => ({
  email: e.email, name: e.name, first_name: e.firstName, last_name: e.lastName, country: e.country, phone: e.phone ?? null, role: e.role, source: e.source, client_id: e.clientId ?? null,
  ...surveyColumns(e), joined_at: e.joinedAt, updated_at: e.updatedAt,
});

const fromRow = (r: Row): WaitlistEntry => ({
  email: r.email,
  ...splitName(r.name, r.first_name, r.last_name),
  country: r.country && isCountry(r.country) ? r.country : DEFAULT_COUNTRY,
  ...(r.phone ? { phone: r.phone } : {}),
  role: r.role,
  source: isWaitlistSource(r.source) ? r.source : 'other',
  ...(r.client_id ? { clientId: r.client_id } : {}),
  interests: (r.interests ?? []) as WaitlistInterest[],
  formats: (r.formats ?? []) as WaitlistFormat[],
  ...(r.licence ? { licence: r.licence as WaitlistLicence } : {}),
  ...(r.frequency ? { frequency: r.frequency as WaitlistFrequency } : {}),
  ...(r.payment ? { payment: r.payment as WaitlistPayment } : {}),
  ...(r.budget !== null && r.budget !== undefined ? { budget: r.budget } : {}),
  ...(r.age ? { age: r.age as WaitlistAge } : {}),
  ...(r.heard ? { heard: r.heard as WaitlistHeard } : {}),
  ...(r.notes ? { notes: r.notes } : {}),
  ...(r.survey_at ? { surveyAt: r.survey_at } : {}),
  joinedAt: r.joined_at,
  updatedAt: r.updated_at,
});

/** First and last name for rows saved before the form asked for them separately. */
function splitName(name: string, first?: string | null, last?: string | null) {
  if (first) return { name, firstName: first, lastName: last ?? '' };
  const [head = name, ...rest] = name.split(' ');
  return { name, firstName: head, lastName: rest.join(' ') };
}

/** Fills in first/last name and country on lines saved before the form asked for them. */
const withNames = (e: WaitlistEntry): WaitlistEntry => ({
  ...e,
  ...splitName(e.name, e.firstName, e.lastName),
  country: e.country && isCountry(e.country) ? e.country : DEFAULT_COUNTRY,
});

/** Local file: one JSON line per change; `removed` lines delete an email. Later lines win. */
type LocalLine = WaitlistEntry | { email: string; removed: true; updatedAt: string };

async function readLocal(): Promise<Map<string, WaitlistEntry>> {
  let raw = '';
  try {
    raw = await readFile(FILE, 'utf8');
  } catch {
    return new Map();
  }
  const entries = new Map<string, WaitlistEntry>();
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const next = JSON.parse(line) as LocalLine;
      if ('removed' in next) entries.delete(next.email);
      else entries.set(next.email, withNames(next));
    } catch { /* skip a damaged line */ }
  }
  return entries;
}

async function appendLocal(line: LocalLine): Promise<void> {
  await mkdir(dirname(FILE), { recursive: true });
  await appendFile(FILE, `${JSON.stringify(line)}\n`);
}

/** Everyone on the list, oldest first (their place in the queue). */
export async function readWaitlist(): Promise<WaitlistEntry[]> {
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('waitlist').select('*').order('joined_at', { ascending: true }).limit(READ_LIMIT);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data as Row[] ?? []).map(fromRow);
  }
  return [...(await readLocal()).values()].sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
}

/** How many people are on the list. */
export async function waitlistCount(): Promise<number> {
  const supabase = db();
  if (supabase) {
    const { count, error } = await supabase.from('waitlist').select('email', { count: 'exact', head: true });
    if (error) throw new Error(`Supabase: ${error.message}`);
    return count ?? 0;
  }
  return (await readLocal()).size;
}

async function findEntry(email: string): Promise<WaitlistEntry | null> {
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('waitlist').select('*').eq('email', email).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? fromRow(data as Row) : null;
  }
  return (await readLocal()).get(email) ?? null;
}

async function positionOf(entry: WaitlistEntry): Promise<number> {
  const supabase = db();
  if (supabase) {
    const { count, error } = await supabase.from('waitlist').select('email', { count: 'exact', head: true }).lte('joined_at', entry.joinedAt);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return count ?? 1;
  }
  return [...(await readLocal()).values()].filter((e) => e.joinedAt <= entry.joinedAt).length;
}

/**
 * Adds someone. If the email is already on the list, nothing changes and
 * `already` is true (their place in the queue is kept).
 */
export async function joinWaitlist(entry: WaitlistEntry): Promise<{ already: boolean; position: number; total: number }> {
  const existing = await findEntry(entry.email);
  if (existing) return { already: true, position: await positionOf(existing), total: await waitlistCount() };
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('waitlist').insert(toRow(entry));
    // Two joins at once with the same email: the second hits the primary key.
    if (error?.code === '23505') return { already: true, position: await positionOf(entry), total: await waitlistCount() };
    if (error) throw new Error(`Supabase: ${error.message}`);
  } else {
    await appendLocal(entry);
  }
  return { already: false, position: await positionOf(entry), total: await waitlistCount() };
}

/** Saves the optional details. Returns false if the email isn't on the list. */
export async function updateWaitlist(email: string, details: WaitlistDetails, now = new Date()): Promise<boolean> {
  const existing = await findEntry(email);
  if (!existing) return false;
  // The survey sends all its answers each time, so they replace the earlier ones.
  const { email: address, name, firstName, lastName, country, phone, role, source, clientId, joinedAt } = existing;
  const next: WaitlistEntry = {
    email: address, name, firstName, lastName, country, ...(phone ? { phone } : {}), role, source, ...(clientId ? { clientId } : {}), joinedAt,
    ...details, surveyAt: now.toISOString(), updatedAt: now.toISOString(),
  };
  if (role !== 'professional') delete next.licence;
  else delete next.age;
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('waitlist').update({ ...surveyColumns(next), updated_at: next.updatedAt }).eq('email', email);
    if (error) throw new Error(`Supabase: ${error.message}`);
  } else {
    await appendLocal(next);
  }
  return true;
}

/** Removes an email from the list (leave link, Care Console, or account deletion). */
export async function leaveWaitlist(email: string, now = new Date()): Promise<boolean> {
  const address = email.toLowerCase();
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('waitlist').delete().eq('email', address).select('email');
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data?.length ?? 0) > 0;
  }
  const present = (await readLocal()).has(address);
  if (present) await appendLocal({ email: address, removed: true, updatedAt: now.toISOString() });
  return present;
}

/* ── Care Console ────────────────────────────────────────────────────────── */

export type WaitlistRow = WaitlistEntry & {
  position: number;
  /** Used Talk or Mood on this device or with this email. */
  usedApp: boolean;
  sessions: number;
};

type Count = { key: string; label: string; count: number };

export type WaitlistStats = {
  total: number;
  clients: number;
  professionals: number;
  last7: number;
  previous7: number;
  withPhone: number;
  withDetails: number;
  usedApp: number;
  daily: { date: string; client: number; professional: number }[];
  sources: Count[];
  /** Where people are, by country (most are in Ghana). */
  countries: Count[];
  interests: Count[];
  formats: Count[];
  licence: Count[];
  /** Survey: clients' payment preference, frequency, age; everyone's "how did you hear". */
  payment: Count[];
  frequency: Count[];
  ages: Count[];
  heard: Count[];
  /** Clients' budget and professionals' usual fee per session, by GH₵50 step. */
  budgets: Count[];
  fees: Count[];
  medianBudget: number | null;
  medianFee: number | null;
  /** The latest survey notes, newest first. */
  notes: { name: string; email: string; role: WaitlistRole; at: string; text: string }[];
  entries: WaitlistRow[];
};

const day = (iso: string) => iso.slice(0, 10);

/**
 * Totals and charts for the Waitlist tab. `activity` links each entry to Talk
 * and Mood use by device id or email; only counts leave this function.
 */
export function waitlistStats(
  list: WaitlistEntry[],
  activity: { clientId: string; email?: string }[],
  labels: { sources: Record<string, string>; interests: readonly { id: string; label: string }[]; formats: readonly { id: string; label: string }[]; licence: readonly { id: string; label: string }[] },
  now = new Date(),
): WaitlistStats {
  const sorted = [...list].sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
  const byClient = new Map<string, number>();
  const byEmail = new Map<string, number>();
  for (const a of activity) {
    byClient.set(a.clientId, (byClient.get(a.clientId) ?? 0) + 1);
    if (a.email) byEmail.set(a.email, (byEmail.get(a.email) ?? 0) + 1);
  }
  const entries: WaitlistRow[] = sorted.map((e, i) => {
    const sessions = Math.max(e.clientId ? byClient.get(e.clientId) ?? 0 : 0, byEmail.get(e.email) ?? 0);
    return { ...e, position: i + 1, usedApp: sessions > 0, sessions };
  });

  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  const count = <T>(items: T[], key: (item: T) => string[], options: readonly { id: string; label: string }[]): Count[] => {
    const tally = new Map<string, number>();
    for (const item of items) for (const k of key(item)) tally.set(k, (tally.get(k) ?? 0) + 1);
    return options.map((o) => ({ key: o.id, label: o.label, count: tally.get(o.id) ?? 0 })).filter((c) => c.count > 0).sort((a, b) => b.count - a.count);
  };

  // Daily sign-ups from the first one (at most the last 90 days) to today.
  const daily: WaitlistStats['daily'] = [];
  if (sorted.length) {
    const start = new Date(`${day(sorted[0].joinedAt > ago(89) ? sorted[0].joinedAt : ago(89))}T00:00:00Z`);
    const byDay = new Map<string, { client: number; professional: number }>();
    for (const e of sorted) {
      const d = byDay.get(day(e.joinedAt)) ?? { client: 0, professional: 0 };
      d[e.role] += 1;
      byDay.set(day(e.joinedAt), d);
    }
    for (let t = start.getTime(); t <= now.getTime(); t += 86_400_000) {
      const date = new Date(t).toISOString().slice(0, 10);
      daily.push({ date, ...(byDay.get(date) ?? { client: 0, professional: 0 }) });
    }
  }

  const sourceOptions = Object.entries(labels.sources).map(([id, label]) => ({ id, label }));
  const clients = entries.filter((e) => e.role === 'client');
  const pros = entries.filter((e) => e.role === 'professional');
  const steps: number[] = [];
  for (let v = BUDGET.min; v <= BUDGET.max; v += BUDGET.step) steps.push(v);
  return {
    total: entries.length,
    clients: entries.filter((e) => e.role === 'client').length,
    professionals: entries.filter((e) => e.role === 'professional').length,
    last7: entries.filter((e) => e.joinedAt >= ago(7)).length,
    previous7: entries.filter((e) => e.joinedAt >= ago(14) && e.joinedAt < ago(7)).length,
    withPhone: entries.filter((e) => e.phone).length,
    withDetails: entries.filter(hasSurvey).length,
    usedApp: entries.filter((e) => e.usedApp).length,
    daily,
    sources: count(entries, (e) => [e.source], sourceOptions),
    countries: [...entries.reduce((tally, e) => tally.set(e.country || DEFAULT_COUNTRY, (tally.get(e.country || DEFAULT_COUNTRY) ?? 0) + 1), new Map<string, number>())]
      .map(([key, n]) => ({ key, label: countryName(key), count: n }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    interests: count(entries.filter((e) => e.role === 'client'), (e) => e.interests, labels.interests),
    formats: count(entries.filter((e) => e.role === 'client'), (e) => e.formats, labels.formats),
    licence: count(entries.filter((e) => e.role === 'professional'), (e) => (e.licence ? [e.licence] : []), labels.licence),
    payment: count(clients, (e) => (e.payment ? [e.payment] : []), WAITLIST_PAYMENT),
    frequency: count(clients, (e) => (e.frequency ? [e.frequency] : []), WAITLIST_FREQUENCY),
    ages: count(clients, (e) => (e.age ? [e.age] : []), WAITLIST_AGES),
    heard: count(entries, (e) => (e.heard ? [e.heard] : []), WAITLIST_HEARD),
    budgets: steps.map((v) => ({ key: String(v), label: budgetLabel(v), count: clients.filter((e) => e.budget === v).length })),
    fees: steps.map((v) => ({ key: String(v), label: budgetLabel(v), count: pros.filter((e) => e.budget === v).length })),
    medianBudget: median(clients.map((e) => e.budget)),
    medianFee: median(pros.map((e) => e.budget)),
    notes: entries.filter((e) => e.notes).sort((a, b) => (b.surveyAt ?? '').localeCompare(a.surveyAt ?? '')).slice(0, 100)
      .map((e) => ({ name: e.name, email: e.email, role: e.role, at: e.surveyAt ?? e.updatedAt, text: e.notes! })),
    entries: entries.reverse(),
  };
}

function median(values: (number | undefined)[]): number | null {
  const list = values.filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
  if (!list.length) return null;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : Math.round((list[mid - 1] + list[mid]) / 2);
}

/* ── Launch date (for the countdown) ─────────────────────────────────────── */

const LAUNCH_FILE = resolve(process.cwd(), process.env.LAUNCH_FILE || 'data/launch.json');
let launchCache: { at: number; value: string | null } | null = null;

/** A launch date from the Care Console, else APP_LAUNCH_AT, else none. ISO string or null. Never throws. */
export async function getLaunch(): Promise<string | null> {
  if (launchCache && Date.now() - launchCache.at < 15_000) return launchCache.value;
  let saved: { launchAt?: string | null } | null = null;
  try {
    const supabase = db();
    if (supabase) {
      const { data, error } = await supabase.from('app_settings').select('value').eq('key', 'launch').maybeSingle();
      if (error) throw new Error(error.message);
      saved = (data?.value as { launchAt?: string | null } | undefined) ?? null;
    } else {
      saved = JSON.parse(await readFile(LAUNCH_FILE, 'utf8')) as { launchAt?: string | null };
    }
  } catch { /* nothing saved yet */ }
  const value = saved && 'launchAt' in saved ? parseLaunch(saved.launchAt) : defaultLaunch();
  launchCache = { at: Date.now(), value };
  return value;
}

/** A date between 2020 and 2100, as ISO; anything else is null. */
/** The launch date when none is saved: APP_LAUNCH_AT, else 14 February 2027 (shared/brand.ts). */
export function defaultLaunch(): string | null {
  return parseLaunch(process.env.APP_LAUNCH_AT?.trim() || DEFAULT_LAUNCH_AT);
}

/** What the public count and queue places start from (shared/brand.ts, or WAITLIST_COUNT_START). */
export function countStart(): number {
  const raw = process.env.WAITLIST_COUNT_START?.trim();
  const value = raw ? Number(raw) : WAITLIST_COUNT_START;
  return Number.isInteger(value) && value >= 0 && value <= 1_000_000 ? value : WAITLIST_COUNT_START;
}

export function parseLaunch(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time < Date.UTC(2020, 0, 1) || time > Date.UTC(2100, 0, 1)) return null;
  return new Date(time).toISOString();
}

/** Saves the launch date (null hides the countdown). */
export async function saveLaunch(launchAt: string | null): Promise<string | null> {
  const value = { launchAt, updatedAt: new Date().toISOString() };
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('app_settings').upsert({ key: 'launch', value, updated_at: value.updatedAt }, { onConflict: 'key' });
    if (error) throw new Error(`Supabase: ${error.message}`);
  } else {
    await mkdir(dirname(LAUNCH_FILE), { recursive: true });
    await writeFile(LAUNCH_FILE, JSON.stringify(value, null, 2));
  }
  launchCache = { at: Date.now(), value: launchAt };
  return launchAt;
}
