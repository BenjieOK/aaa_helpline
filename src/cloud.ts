/**
 * Optional backup and sync of mood check-ins across devices (Supabase).
 *
 * Off by default: check-ins live only on the device (moodLog.ts). A person can
 * choose to sign in with their email (a one-time code or link) to back their
 * check-ins up and see them on their other devices.
 *
 * - The browser talks to Supabase directly with the publishable key from
 *   /api/config. Row Level Security (supabase/migrations) means a signed-in
 *   person can only read and change their own rows.
 * - Private notes are never uploaded. They stay on the device that wrote them.
 * - supabase-js is only downloaded for people who start signing in, so the app
 *   stays light for everyone else.
 */
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { sanitizeEntry, type MoodEntry } from '../shared/mood';

type PublicConfig = { url: string; publishableKey: string };

/** Set once the person starts signing in; until then supabase-js isn't loaded. */
const SYNC_FLAG = 'aaa-sync-on';
const STATE_KEY = 'aaa-sync-state';
/** The most check-ins read from the backup in one sync (the device keeps 1000). */
const FETCH_LIMIT = 1000;

type SyncState = {
  userId: string;
  /** Ids known to be in the backup after the last sync, so deletes on another device can be applied here. */
  synced: string[];
  /** Deletes that couldn't reach the backup yet (offline); retried on the next sync. */
  pendingDeletes: string[];
  lastSynced: number | null;
};

// ── Small storage helpers ─────────────────────────────────────────────────────

const read = <T,>(key: string, fallback: T): T => {
  try { return (JSON.parse(localStorage.getItem(key) || 'null') as T) ?? fallback; } catch { return fallback; }
};
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };
const forget = (key: string) => { try { localStorage.removeItem(key); } catch { /* private mode */ } };

function loadState(userId: string): SyncState {
  const state = read<SyncState | null>(STATE_KEY, null);
  return state?.userId === userId ? state : { userId, synced: [], pendingDeletes: [], lastSynced: null };
}

// ── Connection ────────────────────────────────────────────────────────────────

let configPromise: Promise<PublicConfig | null> | null = null;
let clientPromise: Promise<SupabaseClient> | null = null;

/** The server's public Supabase settings, or null when sync isn't set up there. */
function loadConfig(): Promise<PublicConfig | null> {
  configPromise ??= fetch('/api/config')
    .then((response) => (response.ok ? response.json() as Promise<{ supabase: PublicConfig | null }> : { supabase: null }))
    .then((result) => result.supabase)
    .catch(() => {
      configPromise = null; // try again next time (e.g. offline now)
      return null;
    });
  return configPromise;
}

async function client(): Promise<SupabaseClient> {
  const config = await loadConfig();
  if (!config) throw new Error('Backup is not available right now. Please try again later.');
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(config.url, config.publishableKey, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'aaa-auth' },
  }));
  return clientPromise;
}

/** Whether this visit should connect: the person has used sync here, or is coming back from a sign-in link. */
function shouldConnect(): boolean {
  const params = new URLSearchParams(window.location.search);
  return Boolean(localStorage.getItem(SYNC_FLAG)) || params.has('code') || params.has('error_description');
}

/** Removes the sign-in link's parameters from the address bar. */
function cleanUrl(): void {
  const url = new URL(window.location.href);
  let changed = false;
  for (const key of ['code', 'error', 'error_code', 'error_description']) {
    if (url.searchParams.has(key)) { url.searchParams.delete(key); changed = true; }
  }
  if (changed) window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}

const friendly = (error: { message?: string; status?: number } | null | undefined, fallback: string): Error => {
  const message = error?.message ?? '';
  if (/rate limit|too many|security purposes/i.test(message) || error?.status === 429) return new Error('Too many attempts. Please wait a minute and try again.');
  if (/expired|invalid/i.test(message) && /otp|token|code/i.test(message)) return new Error('That code is wrong or has expired. Check the latest email, or send a new code.');
  if (/fetch|network/i.test(message)) return new Error("Can't reach the backup service. Check your connection and try again.");
  return new Error(fallback);
};

// ── Rows ──────────────────────────────────────────────────────────────────────

type MoodRow = {
  id: string; kind: MoodEntry['kind']; value: number; feelings: string[]; triggers: string[];
  place: string | null; face: MoodEntry['face'] | null; logged_at: string;
};

/** What is uploaded for a check-in. Never the private note. */
export function toRow(entry: MoodEntry): MoodRow {
  return {
    id: entry.id, kind: entry.kind, value: entry.value, feelings: entry.feelings, triggers: entry.triggers,
    place: entry.place ?? null, face: entry.face ?? null, logged_at: entry.at,
  };
}

export function fromRow(row: MoodRow): MoodEntry | null {
  return sanitizeEntry({ ...row, place: row.place ?? undefined, face: row.face ?? undefined, at: row.logged_at }, false);
}

/**
 * Works out the merged log after reading the backup. Pure, for testing.
 *
 * - In both: keep the device's copy (it may have a private note).
 * - Only in the backup: add it here, unless it's waiting to be deleted.
 * - Only here, but synced before: it was deleted on another device, so remove it.
 *   (Not when the backup read was cut off at the limit and the entry is older than what was read.)
 * - Only here, never synced: upload it.
 */
export function mergeLogs(local: MoodEntry[], remote: MoodEntry[], state: Pick<SyncState, 'synced' | 'pendingDeletes'>, remoteTruncated: boolean) {
  const remoteIds = new Set(remote.map((entry) => entry.id));
  const localIds = new Set(local.map((entry) => entry.id));
  const synced = new Set(state.synced);
  const pending = new Set(state.pendingDeletes);
  const oldestRead = remote.length ? remote.reduce((min, entry) => (entry.at < min ? entry.at : min), remote[0].at) : '';

  const kept: MoodEntry[] = [];
  const upload: MoodEntry[] = [];
  for (const entry of local) {
    if (remoteIds.has(entry.id)) kept.push(entry);
    else if (synced.has(entry.id) && !(remoteTruncated && entry.at < oldestRead)) continue; // deleted elsewhere
    else { kept.push(entry); upload.push(entry); }
  }
  const added = remote.filter((entry) => !localIds.has(entry.id) && !pending.has(entry.id));
  const merged = [...kept, ...added].sort((a, b) => b.at.localeCompare(a.at));
  return { merged, upload, deleteRemote: [...pending].filter((id) => remoteIds.has(id)) };
}

// ── The hook ──────────────────────────────────────────────────────────────────

export type Cloud = {
  /** Sync is set up on the server. */
  available: boolean;
  user: { id: string; email: string } | null;
  syncing: boolean;
  lastSynced: number | null;
  error: string;
  sendCode: (email: string) => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<void>;
  /** Reads the backup and merges it with the device log. `getLocal` is read after the network call, so new check-ins aren't lost. */
  sync: (getLocal: () => MoodEntry[], apply: (merged: MoodEntry[]) => void) => Promise<void>;
  /** Backs up one new check-in (fire and forget; the next sync retries on failure). */
  pushEntry: (entry: MoodEntry) => void;
  removeEntry: (id: string) => void;
  /** Deletes every backed-up check-in. */
  removeAll: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Deletes the account and its backup for good. */
  deleteAccount: () => Promise<void>;
};

export function useCloud(): Cloud {
  const [available, setAvailable] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [lastSynced, setLastSynced] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    void loadConfig().then((config) => {
      if (!active) return;
      setAvailable(Boolean(config));
      if (!config || !shouldConnect()) return;
      void client().then(async (supabase) => {
        const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => { if (active) setUser(session?.user ?? null); });
        unsubscribe = () => listener.subscription.unsubscribe();
        // Finishes a sign-in link (if any) and restores the saved session.
        const { data, error: sessionError } = await supabase.auth.getSession();
        cleanUrl();
        if (!active) return;
        setUser(data.session?.user ?? null);
        if (sessionError) setError('The sign-in link did not work here. Enter the code from the email instead, or send a new one.');
        if (data.session) write(SYNC_FLAG, true);
      }).catch(() => undefined);
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  useEffect(() => { if (user) setLastSynced(loadState(user.id).lastSynced); }, [user?.id]);

  const sendCode = useCallback(async (email: string) => {
    write(SYNC_FLAG, true);
    const supabase = await client();
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: true, emailRedirectTo: `${window.location.origin}/mood` },
    });
    if (sendError) throw friendly(sendError, 'The email could not be sent. Check the address and try again.');
  }, []);

  const verifyCode = useCallback(async (email: string, code: string) => {
    const supabase = await client();
    const { data, error: verifyError } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ''), type: 'email' });
    if (verifyError || !data.session) throw friendly(verifyError, 'That code did not work. Please try again.');
    setUser(data.session.user);
    setError('');
  }, []);

  const sync = useCallback(async (getLocal: () => MoodEntry[], apply: (merged: MoodEntry[]) => void) => {
    if (!user) return;
    setSyncing(true);
    setError('');
    try {
      const supabase = await client();
      // Snapshot before reading, so a check-in backed up during this sync isn't mistaken for one deleted elsewhere.
      const before = loadState(user.id);
      const { data, error: readError } = await supabase.from('mood_entries')
        .select('id, kind, value, feelings, triggers, place, face, logged_at')
        .order('logged_at', { ascending: false })
        .limit(FETCH_LIMIT)
        .overrideTypes<MoodRow[], { merge: false }>();
      if (readError) throw readError;
      const remote = (data ?? []).map(fromRow).filter((entry): entry is MoodEntry => entry !== null);
      const { merged, upload, deleteRemote } = mergeLogs(getLocal(), remote, before, remote.length >= FETCH_LIMIT);
      apply(merged);

      const failed = new Set<string>();
      if (upload.length) {
        const { error: uploadError } = await supabase.from('mood_entries').upsert(upload.map(toRow), { onConflict: 'user_id,id' });
        if (uploadError) upload.forEach((entry) => failed.add(entry.id));
      }
      let pendingDeletes = before.pendingDeletes;
      if (deleteRemote.length) {
        const { error: deleteError } = await supabase.from('mood_entries').delete().in('id', deleteRemote);
        if (!deleteError) pendingDeletes = pendingDeletes.filter((id) => !deleteRemote.includes(id));
      }
      // Whatever is still pending and no longer in the backup is done too.
      const remoteIds = new Set(remote.map((entry) => entry.id));
      pendingDeletes = pendingDeletes.filter((id) => remoteIds.has(id));

      const latest = loadState(user.id); // may have gained ids from pushEntry meanwhile
      const synced = new Set([...merged.map((entry) => entry.id).filter((id) => !failed.has(id)), ...latest.synced.filter((id) => !before.synced.includes(id))]);
      const now = Date.now();
      write(STATE_KEY, { userId: user.id, synced: [...synced], pendingDeletes: [...new Set([...pendingDeletes, ...latest.pendingDeletes.filter((id) => !before.pendingDeletes.includes(id))])], lastSynced: now } satisfies SyncState);
      setLastSynced(now);
      if (failed.size) setError("Some check-ins couldn't be backed up. They'll be retried next time.");
    } catch (syncError) {
      setError(friendly(syncError as { message?: string }, "Couldn't sync right now. Your check-ins are safe on this device.").message);
    } finally {
      setSyncing(false);
    }
  }, [user]);

  const pushEntry = useCallback((entry: MoodEntry) => {
    if (!user) return;
    void client().then(async (supabase) => {
      const { error: pushError } = await supabase.from('mood_entries').upsert(toRow(entry), { onConflict: 'user_id,id' });
      if (pushError) return; // not marked as synced, so the next sync uploads it
      const state = loadState(user.id);
      write(STATE_KEY, { ...state, synced: [...state.synced, entry.id] });
    }).catch(() => undefined);
  }, [user]);

  const removeEntry = useCallback((id: string) => {
    if (!user) return;
    const markPending = () => {
      const state = loadState(user.id);
      if (!state.pendingDeletes.includes(id)) write(STATE_KEY, { ...state, pendingDeletes: [...state.pendingDeletes, id] });
    };
    void client().then(async (supabase) => {
      const { error: deleteError } = await supabase.from('mood_entries').delete().eq('id', id);
      const state = loadState(user.id);
      if (deleteError) markPending();
      else write(STATE_KEY, { ...state, synced: state.synced.filter((item) => item !== id) });
    }).catch(markPending);
  }, [user]);

  const removeAll = useCallback(async () => {
    if (!user) return;
    const supabase = await client();
    const { error: deleteError } = await supabase.from('mood_entries').delete().eq('user_id', user.id);
    if (deleteError) throw friendly(deleteError, 'Your backup could not be deleted right now. Please try again.');
    write(STATE_KEY, { userId: user.id, synced: [], pendingDeletes: [], lastSynced: Date.now() } satisfies SyncState);
  }, [user]);

  const signOut = useCallback(async () => {
    const supabase = await client();
    await supabase.auth.signOut({ scope: 'local' });
    forget(STATE_KEY);
    forget(SYNC_FLAG);
    setUser(null);
    setLastSynced(null);
  }, []);

  const deleteAccount = useCallback(async () => {
    const supabase = await client();
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Please sign in again first.');
    const response = await fetch('/api/account/delete', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) {
      const result = await response.json().catch(() => ({})) as { error?: string };
      throw new Error(result.error || 'Your account could not be deleted right now. Please try again.');
    }
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    forget(STATE_KEY);
    forget(SYNC_FLAG);
    setUser(null);
    setLastSynced(null);
  }, []);

  return {
    available,
    user: user ? { id: user.id, email: user.email ?? '' } : null,
    syncing, lastSynced, error,
    sendCode, verifyCode, sync, pushEntry, removeEntry, removeAll, signOut, deleteAccount,
  };
}
