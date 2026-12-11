/**
 * Usage records for the Care Console analytics: one row per voice session,
 * text chat or mood check-in, saying when it happened, how long it took and a
 * few fixed facts about it (topic, mood level, triggers, whether risk words
 * came up). Never any conversation content or private notes.
 *
 * People are told apart by a random device id. When someone gives their email
 * (to receive a session email, or to back up check-ins), the browser sends it
 * with later records, so the Care Console can show one person's sessions
 * across devices. The safeguarding policy (shared/policy.ts, section 9)
 * explains this to users.
 *
 * Stored in the Supabase `activity` table, or data/activity.jsonl locally.
 */
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { FACE_READS, PLACES, TRIGGERS, type MoodKind } from '../shared/mood.js';
import { db } from './db.js';
import type { RiskKind } from './safety.js';

export type ActivityKind = 'talk' | 'chat' | 'mood';
export const ACTIVITY_KINDS: ActivityKind[] = ['talk', 'chat', 'mood'];
const RISKS: RiskKind[] = ['suicide', 'self_harm', 'harm_to_others', 'abuse', 'medical'];

export type Activity = {
  id: string;
  kind: ActivityKind;
  clientId: string;
  email?: string;
  startedAt: string;
  durationSec: number;
  /** Talk: the starter topic picked, if any. */
  topic?: string;
  /** Talk and chat: caption turns or messages. */
  turns?: number;
  /** Talk: how many counsellors Ayuda suggested. */
  counsellors?: number;
  /** Talk: whether the camera was on at some point. */
  camera?: boolean;
  /** Talk and chat: the most serious risk the keyword check saw, if any. */
  risk?: RiskKind;
  /** Mood: 0 = Depressed … 1 = Excited. */
  moodValue?: number;
  moodKind?: MoodKind;
  triggers?: string[];
  place?: string;
  feelings?: number;
  face?: string;
  updatedAt: string;
};

const ID = /^[\w-]{8,64}$/;
export const EMAIL_PATTERN = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
const FILE = resolve(process.cwd(), process.env.ACTIVITY_FILE || 'data/activity.jsonl');
const READ_LIMIT = 20_000;

const int = (value: unknown, max: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.round(value))) : undefined);

/**
 * Checks a record from the browser. `sessionId` replaces the id when the
 * request carried a valid session ticket. Returns null when it can't be used.
 */
export function parseActivity(body: unknown, now = Date.now(), sessionId: string | null = null): Activity | null {
  if (typeof body !== 'object' || body === null) return null;
  const input = body as Record<string, unknown>;
  const kind = input.kind as ActivityKind;
  if (!ACTIVITY_KINDS.includes(kind)) return null;
  const id = sessionId ?? input.id;
  if (typeof id !== 'string' || !ID.test(id)) return null;
  if (typeof input.clientId !== 'string' || !ID.test(input.clientId)) return null;
  const started = typeof input.startedAt === 'number' ? input.startedAt : Date.parse(String(input.startedAt));
  // Allow a little clock skew, and records up to two days old (sent late from an offline phone).
  if (!Number.isFinite(started) || started > now + 5 * 60_000 || started < now - 2 * 86_400_000) return null;

  const activity: Activity = {
    id,
    kind,
    clientId: input.clientId,
    startedAt: new Date(started).toISOString(),
    durationSec: int(input.durationSec, 4 * 3600) ?? 0,
    updatedAt: new Date(now).toISOString(),
  };
  if (typeof input.email === 'string' && input.email.length <= 254 && EMAIL_PATTERN.test(input.email.trim())) {
    activity.email = input.email.trim().toLowerCase();
  }
  if (typeof input.risk === 'string' && RISKS.includes(input.risk as RiskKind)) activity.risk = input.risk as RiskKind;
  if (kind === 'talk' || kind === 'chat') {
    activity.turns = int(input.turns, 5000);
  }
  if (kind === 'talk') {
    if (typeof input.topic === 'string' && /^[a-z]{2,20}$/.test(input.topic)) activity.topic = input.topic;
    activity.counsellors = int(input.counsellors, 20);
    if (typeof input.camera === 'boolean') activity.camera = input.camera;
  }
  if (kind === 'mood') {
    if (typeof input.moodValue !== 'number' || input.moodValue < 0 || input.moodValue > 1) return null;
    activity.moodValue = Math.round(input.moodValue * 1000) / 1000;
    activity.moodKind = input.moodKind === 'mood' ? 'mood' : 'emotion';
    const known = new Set(TRIGGERS.map((t) => t.label));
    activity.triggers = Array.isArray(input.triggers) ? [...new Set(input.triggers.filter((t): t is string => typeof t === 'string' && known.has(t)))].slice(0, 12) : [];
    if (typeof input.place === 'string' && PLACES.some((p) => p.label === input.place)) activity.place = input.place;
    activity.feelings = int(input.feelings, 12);
    if (typeof input.face === 'string' && (FACE_READS as string[]).includes(input.face)) activity.face = input.face;
  }
  return activity;
}

type Row = {
  id: string; kind: ActivityKind; client_id: string; email: string | null; started_at: string; duration_sec: number;
  topic: string | null; turns: number | null; counsellors: number | null; camera: boolean | null; risk: string | null;
  mood_value: number | null; mood_kind: string | null; triggers: string[] | null; place: string | null;
  feelings: number | null; face: string | null; updated_at: string;
};

const toRow = (a: Activity): Row => ({
  id: a.id, kind: a.kind, client_id: a.clientId, email: a.email ?? null, started_at: a.startedAt, duration_sec: a.durationSec,
  topic: a.topic ?? null, turns: a.turns ?? null, counsellors: a.counsellors ?? null, camera: a.camera ?? null, risk: a.risk ?? null,
  mood_value: a.moodValue ?? null, mood_kind: a.moodKind ?? null, triggers: a.triggers ?? null, place: a.place ?? null,
  feelings: a.feelings ?? null, face: a.face ?? null, updated_at: a.updatedAt,
});

const fromRow = (r: Row): Activity => {
  const a: Activity = { id: r.id, kind: r.kind, clientId: r.client_id, startedAt: r.started_at, durationSec: r.duration_sec, updatedAt: r.updated_at };
  if (r.email) a.email = r.email;
  if (r.topic) a.topic = r.topic;
  if (r.turns !== null) a.turns = r.turns;
  if (r.counsellors !== null) a.counsellors = r.counsellors;
  if (r.camera !== null) a.camera = r.camera;
  if (r.risk) a.risk = r.risk as RiskKind;
  if (r.mood_value !== null) a.moodValue = r.mood_value;
  if (r.mood_kind) a.moodKind = r.mood_kind as MoodKind;
  if (r.triggers) a.triggers = r.triggers;
  if (r.place) a.place = r.place;
  if (r.feelings !== null) a.feelings = r.feelings;
  if (r.face) a.face = r.face;
  return a;
};

/**
 * Saves a record. The same id may be sent again (a chat that goes on, or a
 * session the person then emails): the newer record replaces the older,
 * keeping an email or risk that was already known.
 */
export async function saveActivity(activity: Activity): Promise<void> {
  const supabase = db();
  if (supabase) {
    const { data: existing } = await supabase.from('activity').select('email, risk, client_id').eq('id', activity.id).maybeSingle();
    // A record can only be updated from the device that created it.
    if (existing && existing.client_id !== activity.clientId) return;
    const row = toRow(activity);
    row.email ??= existing?.email ?? null;
    row.risk ??= existing?.risk ?? null;
    const { error } = await supabase.from('activity').upsert(row, { onConflict: 'id' });
    if (error) throw new Error(`Supabase: ${error.message}`);
    return;
  }
  await mkdir(dirname(FILE), { recursive: true });
  await appendFile(FILE, `${JSON.stringify(activity)}\n`);
}

/** Every record, newest first (up to 20,000). */
export async function readActivity(): Promise<Activity[]> {
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('activity').select('*').order('started_at', { ascending: false }).limit(READ_LIMIT);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data as Row[] ?? []).map(fromRow);
  }
  let raw = '';
  try {
    raw = await readFile(FILE, 'utf8');
  } catch {
    return [];
  }
  const byId = new Map<string, Activity>();
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const next = JSON.parse(line) as Activity;
      const previous = byId.get(next.id);
      if (previous && previous.clientId !== next.clientId) continue;
      byId.set(next.id, { ...next, email: next.email ?? previous?.email, risk: next.risk ?? previous?.risk });
    } catch { /* skip a damaged line */ }
  }
  return [...byId.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, READ_LIMIT);
}

/** Removes the email from every record that carries it (when someone deletes their account). */
export async function forgetEmail(email: string): Promise<void> {
  const supabase = db();
  if (!supabase) return;
  const { error } = await supabase.from('activity').update({ email: null }).eq('email', email.toLowerCase());
  if (error) throw new Error(`Supabase: ${error.message}`);
}

/**
 * For the weekly summary email: how many mood check-ins this person logged
 * since `since`, and on how many different days (their local time). Matched
 * by device id and, for email reminders, by the email the app sent with the
 * check-in. Only counts are returned: never moods, feelings or notes.
 */
export async function checkInCount(who: { clientId: string | null; email?: string | null }, since: number, tzOffset: number): Promise<{ count: number; days: number }> {
  const from = new Date(since).toISOString();
  const email = who.email?.toLowerCase() ?? null;
  const times = new Map<string, string>();
  const supabase = db();
  if (supabase) {
    const queries = [
      who.clientId ? supabase.from('activity').select('id, started_at').eq('kind', 'mood').eq('client_id', who.clientId).gte('started_at', from).limit(500) : null,
      email ? supabase.from('activity').select('id, started_at').eq('kind', 'mood').eq('email', email).gte('started_at', from).limit(500) : null,
    ].filter((query) => query !== null);
    for (const { data, error } of await Promise.all(queries)) {
      if (error) throw new Error(`Supabase: ${error.message}`);
      for (const row of (data ?? []) as { id: string; started_at: string }[]) times.set(row.id, row.started_at);
    }
  } else {
    for (const a of await readActivity()) {
      if (a.kind !== 'mood' || a.startedAt < from) continue;
      if ((who.clientId && a.clientId === who.clientId) || (email && a.email === email)) times.set(a.id, a.startedAt);
    }
  }
  const days = new Set([...times.values()].map((at) => new Date(Date.parse(at) - tzOffset * 60_000).toISOString().slice(0, 10)));
  return { count: times.size, days: days.size };
}
