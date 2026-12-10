/**
 * Applications from mental health professionals (counsellors, psychologists,
 * psychotherapists, psychiatrists, nurses, social workers, coaches) to offer
 * sessions on the AnyAdvice app, and the review in the Care Console.
 *
 * - People apply at /join-as-a-professional. One open application per email.
 * - Reviewers tick a verification checklist (registration, identity,
 *   interview, safeguarding...) and move it through New → In review →
 *   Needs info → Approved / Declined. Approving needs the required checks.
 * - No documents are uploaded or stored: ID and certificates are seen on the
 *   video interview, and registration is checked with the regulator directly.
 *
 * Stored in the Supabase `professional_applications` table, or
 * data/applications.jsonl locally.
 */
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  APPLICATION_STATUSES, BIO_MAX, FEE_MAX, HOURS, LANGUAGES, PROFESSIONS, QUALIFICATIONS, REGULATORS, SESSION_FORMATS, SPECIALISMS,
  VERIFICATION_CHECKS, labelFor, requiredChecks,
  type ApplicationStatus, type Hours, type Language, type Profession, type Qualification, type Regulator, type SessionFormat,
  type Specialism, type VerificationCheck,
} from '../shared/professionals.js';
import { WAITLIST_EMAIL } from '../shared/waitlist.js';
import { DEFAULT_COUNTRY, isCountry } from '../shared/countries.js';
import { parsePhone } from './waitlist.js';
import { db } from './db.js';

export type HistoryItem = { at: string; status: ApplicationStatus; note?: string };

export type Application = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  country: string;
  city?: string;
  profession: Profession;
  professionOther?: string;
  regulator: Regulator;
  regulatorOther?: string;
  registrationNumber?: string;
  qualification: Qualification;
  institution?: string;
  yearsExperience: number;
  specialisms: Specialism[];
  languages: Language[];
  formats: SessionFormat[];
  hours: Hours;
  fee?: number;
  bio: string;
  website?: string;
  /** When they agreed to the three declarations on the form. */
  consentAt: string;
  status: ApplicationStatus;
  checks: VerificationCheck[];
  /** Reviewers' private notes. Never shown to the applicant. */
  notes?: string;
  history: HistoryItem[];
  createdAt: string;
  updatedAt: string;
};

const FILE = resolve(process.cwd(), process.env.APPLICATIONS_FILE || 'data/applications.jsonl');
const OPEN: ApplicationStatus[] = ['new', 'reviewing', 'needs_info', 'approved'];

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Longer text: keeps line breaks, drops other control characters and angle brackets. */
const cleanText = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
const one = <T extends string>(value: unknown, list: readonly { id: T }[]): T | undefined => list.find((item) => item.id === value)?.id;
const many = <T extends string>(value: unknown, list: readonly { id: T }[]): T[] =>
  Array.isArray(value) ? [...new Set(value.filter((v): v is T => list.some((item) => item.id === v)))] : [];

/** https links only, so a profile link can't be javascript: or plain http. */
export function cleanWebsite(value: unknown): string | null | undefined {
  const raw = clean(value, 200);
  if (!raw) return undefined;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== 'https:' || !url.hostname.includes('.') || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Checks the application form. Returns the application, or a message to show the person. */
export function parseApplication(body: unknown, now = new Date()): Application | { error: string } {
  const input = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const firstName = clean(input.firstName, 30);
  const lastName = clean(input.lastName, 30);
  const email = clean(input.email, 254).toLowerCase();
  const country = typeof input.country === 'string' && isCountry(input.country.toUpperCase()) ? input.country.toUpperCase() : DEFAULT_COUNTRY;
  const phone = parsePhone(input, country);
  const profession = one(input.profession, PROFESSIONS);
  const regulator = one(input.regulator, REGULATORS);
  const qualification = one(input.qualification, QUALIFICATIONS);
  const hours = one(input.hours, HOURS);
  const years = typeof input.yearsExperience === 'number' ? input.yearsExperience : Number(input.yearsExperience);
  const registrationNumber = clean(input.registrationNumber, 40);
  const specialisms = many(input.specialisms, SPECIALISMS);
  const languages = many(input.languages, LANGUAGES);
  const formats = many(input.formats, SESSION_FORMATS);
  const bio = cleanText(input.bio, BIO_MAX);
  const website = cleanWebsite(input.website);
  const fee = input.fee === '' || input.fee === undefined || input.fee === null ? undefined : Number(input.fee);

  if (!firstName || !lastName) return { error: 'Please add your first and last name.' };
  if (!WAITLIST_EMAIL.test(email)) return { error: 'Please check your email address.' };
  if (!phone) return { error: 'Please add a phone number we can call you on, without the first 0.' };
  if (!profession) return { error: 'Please choose your profession.' };
  if (profession === 'other' && !clean(input.professionOther, 60)) return { error: 'Please tell us your profession.' };
  if (!regulator) return { error: 'Please choose who you are registered with, or "Not registered".' };
  if (regulator !== 'none' && !/^[\w ./-]{2,40}$/.test(registrationNumber)) return { error: 'Please add your registration or licence number.' };
  if ((regulator === 'other_gh' || regulator === 'abroad') && !clean(input.regulatorOther, 80)) return { error: 'Please name the regulator or professional body.' };
  if (!qualification) return { error: 'Please choose your highest qualification.' };
  if (!Number.isInteger(years) || years < 0 || years > 60) return { error: 'Please add your years of practice (0 to 60).' };
  if (!specialisms.length) return { error: 'Please choose at least one area you work with.' };
  if (!languages.length) return { error: 'Please choose at least one language you offer sessions in.' };
  if (!formats.length) return { error: 'Please choose how you can offer sessions.' };
  if (!hours) return { error: 'Please choose how many hours a week you could offer.' };
  if (fee !== undefined && (!Number.isInteger(fee) || fee < 0 || fee > FEE_MAX)) return { error: `Please give your usual fee as a whole number of cedis, up to ${FEE_MAX}.` };
  if (bio.length < 40) return { error: 'Please write a little about how you work (at least 40 characters).' };
  if (website === null) return { error: 'Please check the website link. It should start with https://' };
  if (input.consentAccurate !== true || input.consentVerify !== true || input.consentPolicy !== true) {
    return { error: 'Please tick all three boxes at the end to apply.' };
  }

  const at = now.toISOString();
  const city = clean(input.city, 60);
  const professionOther = profession === 'other' ? clean(input.professionOther, 60) : '';
  const regulatorOther = regulator === 'other_gh' || regulator === 'abroad' ? clean(input.regulatorOther, 80) : '';
  return {
    id: randomUUID(),
    firstName, lastName, email, phone, country,
    ...(city ? { city } : {}),
    profession,
    ...(professionOther ? { professionOther } : {}),
    regulator,
    ...(regulatorOther ? { regulatorOther } : {}),
    ...(regulator !== 'none' ? { registrationNumber } : {}),
    qualification,
    ...(clean(input.institution, 100) ? { institution: clean(input.institution, 100) } : {}),
    yearsExperience: years,
    specialisms, languages, formats, hours,
    ...(fee !== undefined ? { fee } : {}),
    bio,
    ...(website ? { website } : {}),
    consentAt: at,
    status: 'new',
    checks: [],
    history: [{ at, status: 'new' }],
    createdAt: at,
    updatedAt: at,
  };
}

/* ── Review ──────────────────────────────────────────────────────────────── */

export type ReviewChange = { status?: ApplicationStatus; checks?: VerificationCheck[]; notes?: string; message?: string; notify: boolean };

/** Checks a reviewer's change from the Care Console. */
export function parseReview(body: unknown): ReviewChange | { error: string } {
  const input = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const change: ReviewChange = { notify: input.notify !== false };
  if (input.status !== undefined) {
    const status = one(input.status, APPLICATION_STATUSES);
    if (!status) return { error: 'Unknown status.' };
    change.status = status;
  }
  if (input.checks !== undefined) change.checks = many(input.checks, VERIFICATION_CHECKS);
  if (input.notes !== undefined) change.notes = cleanText(input.notes, 2000);
  if (input.message !== undefined) change.message = cleanText(input.message, 1000);
  if (change.status === 'needs_info' && !change.message) return { error: 'Write what you need from them; it goes in the email.' };
  return change;
}

/**
 * Applies a reviewer's change. Approving needs every required check ticked
 * (registration is not required for a coach with no regulator).
 */
export function applyReview(current: Application, change: ReviewChange, now = new Date()): Application | { error: string } {
  const checks = change.checks ?? current.checks;
  const next: Application = { ...current, checks, updatedAt: now.toISOString() };
  if (change.notes !== undefined) {
    if (change.notes) next.notes = change.notes;
    else delete next.notes;
  }
  if (change.status && change.status !== current.status) {
    if (change.status === 'approved') {
      const missing = requiredChecks(current.profession, current.regulator).filter((c) => !checks.includes(c));
      if (missing.length) {
        return { error: `Before approving, confirm: ${missing.map((id) => labelFor(VERIFICATION_CHECKS, id).toLowerCase()).join('; ')}.` };
      }
    }
    next.status = change.status;
    next.history = [...current.history, { at: next.updatedAt, status: change.status, ...(change.message ? { note: change.message } : {}) }].slice(-50);
  }
  return next;
}

/* ── Storage ─────────────────────────────────────────────────────────────── */

type Row = {
  id: string; first_name: string; last_name: string; email: string; phone: string; country: string; city: string | null;
  profession: string; profession_other: string | null; regulator: string; regulator_other: string | null; registration_number: string | null;
  qualification: string; institution: string | null; years_experience: number; specialisms: string[]; languages: string[]; formats: string[];
  hours: string; fee: number | null; bio: string; website: string | null; consent_at: string;
  status: string; checks: string[]; notes: string | null; history: HistoryItem[]; created_at: string; updated_at: string;
};

const toRow = (a: Application): Row => ({
  id: a.id, first_name: a.firstName, last_name: a.lastName, email: a.email, phone: a.phone, country: a.country, city: a.city ?? null,
  profession: a.profession, profession_other: a.professionOther ?? null, regulator: a.regulator, regulator_other: a.regulatorOther ?? null,
  registration_number: a.registrationNumber ?? null, qualification: a.qualification, institution: a.institution ?? null,
  years_experience: a.yearsExperience, specialisms: a.specialisms, languages: a.languages, formats: a.formats, hours: a.hours,
  fee: a.fee ?? null, bio: a.bio, website: a.website ?? null, consent_at: a.consentAt,
  status: a.status, checks: a.checks, notes: a.notes ?? null, history: a.history, created_at: a.createdAt, updated_at: a.updatedAt,
});

const fromRow = (r: Row): Application => ({
  id: r.id, firstName: r.first_name, lastName: r.last_name, email: r.email, phone: r.phone, country: r.country,
  ...(r.city ? { city: r.city } : {}),
  profession: r.profession as Profession,
  ...(r.profession_other ? { professionOther: r.profession_other } : {}),
  regulator: r.regulator as Regulator,
  ...(r.regulator_other ? { regulatorOther: r.regulator_other } : {}),
  ...(r.registration_number ? { registrationNumber: r.registration_number } : {}),
  qualification: r.qualification as Qualification,
  ...(r.institution ? { institution: r.institution } : {}),
  yearsExperience: r.years_experience,
  specialisms: (r.specialisms ?? []) as Specialism[], languages: (r.languages ?? []) as Language[], formats: (r.formats ?? []) as SessionFormat[],
  hours: r.hours as Hours,
  ...(r.fee !== null && r.fee !== undefined ? { fee: r.fee } : {}),
  bio: r.bio,
  ...(r.website ? { website: r.website } : {}),
  consentAt: r.consent_at,
  status: r.status as ApplicationStatus,
  checks: (r.checks ?? []) as VerificationCheck[],
  ...(r.notes ? { notes: r.notes } : {}),
  history: r.history ?? [],
  createdAt: r.created_at, updatedAt: r.updated_at,
});

type LocalLine = Application | { id: string; removed: true; updatedAt: string };

async function readLocal(): Promise<Map<string, Application>> {
  let raw = '';
  try {
    raw = await readFile(FILE, 'utf8');
  } catch {
    return new Map();
  }
  const list = new Map<string, Application>();
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const next = JSON.parse(line) as LocalLine;
      if ('removed' in next) list.delete(next.id);
      else list.set(next.id, next);
    } catch { /* skip a damaged line */ }
  }
  return list;
}

async function appendLocal(line: LocalLine): Promise<void> {
  await mkdir(dirname(FILE), { recursive: true });
  await appendFile(FILE, `${JSON.stringify(line)}\n`);
}

/** Every application, newest first. */
export async function readApplications(): Promise<Application[]> {
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('professional_applications').select('*').order('created_at', { ascending: false }).limit(10_000);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data as Row[] ?? []).map(fromRow);
  }
  return [...(await readLocal()).values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function findApplication(id: string): Promise<Application | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('professional_applications').select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? fromRow(data as Row) : null;
  }
  return (await readLocal()).get(id) ?? null;
}

/**
 * Saves a new application. If the email already has an open one, nothing is
 * saved and `duplicate` is true (the person is told the same thing either way,
 * so the form can't be used to find out who has applied).
 */
export async function submitApplication(application: Application): Promise<{ duplicate: boolean }> {
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('professional_applications').select('id').eq('email', application.email).in('status', OPEN).limit(1);
    if (error) throw new Error(`Supabase: ${error.message}`);
    if (data?.length) return { duplicate: true };
    const { error: insertError } = await supabase.from('professional_applications').insert(toRow(application));
    if (insertError?.code === '23505') return { duplicate: true };
    if (insertError) throw new Error(`Supabase: ${insertError.message}`);
    return { duplicate: false };
  }
  const existing = [...(await readLocal()).values()].some((a) => a.email === application.email && OPEN.includes(a.status));
  if (existing) return { duplicate: true };
  await appendLocal(application);
  return { duplicate: false };
}

export async function saveApplication(application: Application): Promise<void> {
  const supabase = db();
  if (supabase) {
    const { id: _id, created_at: _created, ...row } = toRow(application);
    const { error } = await supabase.from('professional_applications').update(row).eq('id', application.id);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return;
  }
  await appendLocal(application);
}

/** Erases an application (for example when the person asks). */
export async function deleteApplication(id: string, now = new Date()): Promise<boolean> {
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('professional_applications').delete().eq('id', id).select('id');
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data?.length ?? 0) > 0;
  }
  const present = (await readLocal()).has(id);
  if (present) await appendLocal({ id, removed: true, updatedAt: now.toISOString() });
  return present;
}

/* ── Care Console summary ────────────────────────────────────────────────── */

export type ApplicationStats = {
  total: number;
  byStatus: Record<ApplicationStatus, number>;
  /** New, in review or waiting on the applicant. */
  open: number;
  /** Open for more than 7 days. */
  overdue: number;
  last7: number;
  /** Median days from applying to approval or decline. */
  medianDaysToDecision: number | null;
  professions: { key: string; label: string; count: number }[];
};

export function applicationStats(list: Application[], now = Date.now()): ApplicationStats {
  const byStatus = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s.id, 0])) as Record<ApplicationStatus, number>;
  const professions = new Map<string, number>();
  const decisionDays: number[] = [];
  let overdue = 0;
  let last7 = 0;
  for (const a of list) {
    byStatus[a.status] += 1;
    professions.set(a.profession, (professions.get(a.profession) ?? 0) + 1);
    const age = now - Date.parse(a.createdAt);
    if (age <= 7 * 86_400_000) last7 += 1;
    if ((a.status === 'new' || a.status === 'reviewing' || a.status === 'needs_info') && age > 7 * 86_400_000) overdue += 1;
    const decided = [...a.history].reverse().find((h) => h.status === 'approved' || h.status === 'rejected');
    if (decided) decisionDays.push((Date.parse(decided.at) - Date.parse(a.createdAt)) / 86_400_000);
  }
  decisionDays.sort((x, y) => x - y);
  const middle = Math.floor(decisionDays.length / 2);
  const median = decisionDays.length ? (decisionDays.length % 2 ? decisionDays[middle] : (decisionDays[middle - 1] + decisionDays[middle]) / 2) : null;
  return {
    total: list.length,
    byStatus,
    open: byStatus.new + byStatus.reviewing + byStatus.needs_info,
    overdue,
    last7,
    medianDaysToDecision: median === null ? null : Math.round(median * 10) / 10,
    professions: [...professions].map(([key, count]) => ({ key, label: labelFor(PROFESSIONS, key), count })).sort((a, b) => b.count - a.count),
  };
}
