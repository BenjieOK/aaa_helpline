/**
 * Check-in reminders by email and WhatsApp.
 *
 * Someone asks in the app's Reminders sheet for a daily check-in reminder at a
 * set time, a weekly summary on Sunday evening, or both. Nothing is stored
 * until they prove the address is theirs: by tapping Confirm in an email, or
 * by typing the code we sent them on WhatsApp (tokens in tickets.ts). Every
 * message has a Stop link.
 *
 * Stored: the channel, the email address or phone number, the device id (to
 * count check-ins for the weekly summary), the choices, and when the next
 * messages are due. No mood data. Supabase `reminder_contacts` table when
 * configured, otherwise data/reminder-contacts.json.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { nextDailyAt, nextWeeklyAt, type ContactChannel, type ContactPrefs } from '../shared/reminders.js';
import { db } from './db.js';

export type ContactReminder = ContactPrefs & {
  /** `${channel}:${address}` */
  id: string;
  channel: ContactChannel;
  /** Lower-case email address, or international phone digits. */
  address: string;
  clientId: string | null;
  nextDailyAt: number | null;
  nextWeeklyAt: number | null;
  sent: number;
  /** Bumped on every change, so two server instances never send the same message twice. */
  version: number;
  confirmedAt: number;
  createdAt: number;
};

export type DueKind = 'daily' | 'weekly';

const FILE = resolve(process.cwd(), process.env.CONTACTS_FILE || 'data/reminder-contacts.json');
const MAX_CONTACTS = 20_000;
/** A daily reminder missed by more than this (server asleep) is skipped, not sent late. */
const DAILY_LATE_MS = 60 * 60_000;
const WEEKLY_LATE_MS = 6 * 60 * 60_000;

export const contactId = (channel: ContactChannel, address: string) => `${channel}:${address}`;

type ContactStore = {
  get(id: string): Promise<ContactReminder | null>;
  put(contact: ContactReminder): Promise<void>;
  remove(id: string): Promise<void>;
  count(): Promise<{ email: number; whatsapp: number }>;
  due(now: number, limit: number): Promise<ContactReminder[]>;
  /** Saves the next times only if nobody changed the record since it was read. */
  claim(contact: ContactReminder, next: Pick<ContactReminder, 'nextDailyAt' | 'nextWeeklyAt' | 'sent'>): Promise<boolean>;
};

const isDue = (c: ContactReminder, now: number) => (c.nextDailyAt !== null && c.nextDailyAt <= now) || (c.nextWeeklyAt !== null && c.nextWeeklyAt <= now);
const firstDue = (c: ContactReminder) => Math.min(c.nextDailyAt ?? Infinity, c.nextWeeklyAt ?? Infinity);

function fileStore(): ContactStore {
  const contacts = new Map<string, ContactReminder>();
  let loading: Promise<void> | null = null;
  const load = () => (loading ??= readFile(FILE, 'utf8')
    .then((text) => (JSON.parse(text) as ContactReminder[]).forEach((c) => { if (c?.id) contacts.set(c.id, c); }))
    .catch(() => undefined));
  const persist = async () => {
    await mkdir(dirname(FILE), { recursive: true });
    await writeFile(FILE, JSON.stringify([...contacts.values()]));
  };
  return {
    async get(id) { await load(); return contacts.get(id) ?? null; },
    async put(contact) {
      await load();
      if (!contacts.has(contact.id) && contacts.size >= MAX_CONTACTS) throw new Error('Reminder capacity reached');
      contacts.set(contact.id, { ...contact });
      await persist();
    },
    async remove(id) { await load(); if (contacts.delete(id)) await persist(); },
    async count() {
      await load();
      const list = [...contacts.values()];
      return { email: list.filter((c) => c.channel === 'email').length, whatsapp: list.filter((c) => c.channel === 'whatsapp').length };
    },
    async due(now, limit) {
      await load();
      return [...contacts.values()].filter((c) => isDue(c, now)).sort((a, b) => firstDue(a) - firstDue(b)).slice(0, limit).map((c) => ({ ...c }));
    },
    async claim(contact, next) {
      const current = contacts.get(contact.id);
      if (!current || current.version !== contact.version) return false;
      Object.assign(current, next, { version: current.version + 1 });
      await persist();
      return true;
    },
  };
}

type ContactRow = {
  id: string; channel: ContactChannel; address: string; client_id: string | null; daily: boolean; daily_minute: number;
  weekly: boolean; tz_offset: number; next_daily_at: string | null; next_weekly_at: string | null; sent: number;
  version: number; confirmed_at: string; created_at: string;
};

const iso = (time: number | null) => (time === null ? null : new Date(time).toISOString());
const time = (value: string | null) => (value === null ? null : Date.parse(value));

function supabaseStore(supabase: SupabaseClient): ContactStore {
  const table = () => supabase.from('reminder_contacts');
  const fail = (what: string, error: { message: string }) => new Error(`Supabase reminder_contacts ${what}: ${error.message}`);
  const fromRow = (r: ContactRow): ContactReminder => ({
    id: r.id, channel: r.channel, address: r.address, clientId: r.client_id, daily: r.daily, dailyMinute: r.daily_minute,
    weekly: r.weekly, tzOffset: r.tz_offset, nextDailyAt: time(r.next_daily_at), nextWeeklyAt: time(r.next_weekly_at),
    sent: r.sent, version: r.version, confirmedAt: Date.parse(r.confirmed_at), createdAt: Date.parse(r.created_at),
  });
  return {
    async get(id) {
      const { data, error } = await table().select('*').eq('id', id).maybeSingle<ContactRow>();
      if (error) throw fail('read', error);
      return data ? fromRow(data) : null;
    },
    async put(c) {
      if (!(await this.get(c.id))) {
        const { count, error } = await table().select('id', { count: 'exact', head: true });
        if (error) throw fail('count', error);
        if ((count ?? 0) >= MAX_CONTACTS) throw new Error('Reminder capacity reached');
      }
      const { error } = await table().upsert({
        id: c.id, channel: c.channel, address: c.address, client_id: c.clientId, daily: c.daily, daily_minute: c.dailyMinute,
        weekly: c.weekly, tz_offset: c.tzOffset, next_daily_at: iso(c.nextDailyAt), next_weekly_at: iso(c.nextWeeklyAt),
        sent: c.sent, version: c.version, confirmed_at: iso(c.confirmedAt), created_at: iso(c.createdAt),
      }, { onConflict: 'id' });
      if (error) throw fail('save', error);
    },
    async remove(id) {
      const { error } = await table().delete().eq('id', id);
      if (error) throw fail('delete', error);
    },
    async count() {
      const counted = async (channel: ContactChannel) => {
        const { count, error } = await table().select('id', { count: 'exact', head: true }).eq('channel', channel);
        if (error) throw fail('count', error);
        return count ?? 0;
      };
      const [email, whatsapp] = await Promise.all([counted('email'), counted('whatsapp')]);
      return { email, whatsapp };
    },
    async due(now, limit) {
      const at = new Date(now).toISOString();
      const [daily, weekly] = await Promise.all([
        table().select('*').lte('next_daily_at', at).order('next_daily_at').limit(limit).overrideTypes<ContactRow[], { merge: false }>(),
        table().select('*').lte('next_weekly_at', at).order('next_weekly_at').limit(limit).overrideTypes<ContactRow[], { merge: false }>(),
      ]);
      if (daily.error) throw fail('read', daily.error);
      if (weekly.error) throw fail('read', weekly.error);
      const byId = new Map<string, ContactReminder>();
      for (const row of [...(daily.data ?? []), ...(weekly.data ?? [])]) byId.set(row.id, fromRow(row));
      return [...byId.values()].sort((a, b) => firstDue(a) - firstDue(b)).slice(0, limit);
    },
    async claim(contact, next) {
      const { data, error } = await table()
        .update({ next_daily_at: iso(next.nextDailyAt), next_weekly_at: iso(next.nextWeeklyAt), sent: next.sent, version: contact.version + 1 })
        .eq('id', contact.id)
        .eq('version', contact.version)
        .select('id');
      if (error) throw fail('update', error);
      return (data?.length ?? 0) > 0;
    },
  };
}

let store: ContactStore | null = null;
const contactStore = (): ContactStore => {
  if (!store) {
    const supabase = db();
    store = supabase ? supabaseStore(supabase) : fileStore();
  }
  return store;
};

/** Test hook: forget the cached store (e.g. after changing CONTACTS_FILE). */
export function resetContactStore(): void { store = null; }

/** Saves (or replaces) a confirmed contact reminder and schedules its first messages. */
export async function saveContact(input: { channel: ContactChannel; address: string; prefs: ContactPrefs; clientId: string | null }, now = Date.now()): Promise<ContactReminder> {
  const id = contactId(input.channel, input.address);
  const existing = await contactStore().get(id);
  const { prefs } = input;
  const contact: ContactReminder = {
    id, channel: input.channel, address: input.address, clientId: input.clientId ?? existing?.clientId ?? null,
    ...prefs,
    nextDailyAt: prefs.daily ? nextDailyAt(prefs.dailyMinute, prefs.tzOffset, now) : null,
    nextWeeklyAt: prefs.weekly ? nextWeeklyAt(prefs.tzOffset, now) : null,
    sent: existing?.sent ?? 0,
    version: (existing?.version ?? 0) + 1,
    confirmedAt: now,
    createdAt: existing?.createdAt ?? now,
  };
  await contactStore().put(contact);
  return contact;
}

export const getContact = (id: string) => contactStore().get(id);
export const removeContact = (id: string) => contactStore().remove(id);
/** How many people get email and WhatsApp reminders. Null if the store can't be read. */
export const contactCounts = () => contactStore().count().catch(() => null);

/** At most this many contacts are handled per run; the rest wait for the next minute. */
const BATCH = 200;

/**
 * Sends every email and WhatsApp reminder that is due. `deliver` builds and
 * sends one message and returns false if it couldn't; a contact whose address
 * no longer works can be removed by `deliver`. Returns how many were sent.
 */
export async function runDueContactReminders(deliver: (contact: ContactReminder, kind: DueKind) => Promise<boolean>, now = Date.now()): Promise<number> {
  const due = await contactStore().due(now, BATCH);
  let sent = 0;
  for (const contact of due) {
    const dailyDue = contact.nextDailyAt !== null && contact.nextDailyAt <= now;
    const weeklyDue = contact.nextWeeklyAt !== null && contact.nextWeeklyAt <= now;
    const sendDaily = dailyDue && now - contact.nextDailyAt! < DAILY_LATE_MS;
    const sendWeekly = weeklyDue && now - contact.nextWeeklyAt! < WEEKLY_LATE_MS;
    // Claim first, so two server instances never send the same message twice.
    const claimed = await contactStore().claim(contact, {
      nextDailyAt: dailyDue ? nextDailyAt(contact.dailyMinute, contact.tzOffset, now) : contact.nextDailyAt,
      nextWeeklyAt: weeklyDue ? nextWeeklyAt(contact.tzOffset, now) : contact.nextWeeklyAt,
      sent: contact.sent + (sendDaily ? 1 : 0) + (sendWeekly ? 1 : 0),
    });
    if (!claimed) continue;
    // On Sunday evening someone with both gets the summary, not two messages.
    const kind: DueKind | null = sendWeekly ? 'weekly' : sendDaily ? 'daily' : null;
    if (!kind) continue;
    try {
      if (await deliver(contact, kind)) sent += 1;
    } catch (error) {
      console.error(`${contact.channel} reminder failed:`, error instanceof Error ? error.message : error);
    }
  }
  return sent;
}
