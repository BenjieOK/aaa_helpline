/**
 * Supabase (Postgres) connection for the server.
 *
 * Set SUPABASE_URL and SUPABASE_SECRET_KEY (or the legacy SUPABASE_SERVICE_ROLE_KEY)
 * to store ratings, the one-email-per-session check and reminder subscriptions
 * in Supabase. Without them the server falls back to local files and memory,
 * which is fine for development but is lost when a Cloud Run instance restarts.
 *
 * The secret key bypasses Row Level Security, so it must only ever be used here,
 * on the server. The browser gets the publishable key (see /api/config) and can
 * only reach its own backed-up check-ins (see supabase/migrations).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, '') || '';
const secretKey = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const publishableKey = (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
const validUrl = /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);

let client: SupabaseClient | null = null;

/** The server's Supabase client, or null when Supabase isn't configured. */
export function db(): SupabaseClient | null {
  if (!validUrl || !secretKey) return null;
  client ??= createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}

export type StorageProvider = 'supabase' | 'local';
export const storageProvider = (): StorageProvider => (db() ? 'supabase' : 'local');

/** Public settings the browser needs for optional check-in sync. Null when not set up. */
export function publicSupabaseConfig(): { url: string; publishableKey: string } | null {
  return validUrl && publishableKey ? { url, publishableKey } : null;
}

/** Whether the tables exist and the secret key works. For the Care Console and /api/health. */
export async function checkDatabase(): Promise<{ ok: boolean; error?: string }> {
  const supabase = db();
  if (!supabase) return { ok: false, error: 'Not configured' };
  const checks = await Promise.all(['ratings', 'session_emails', 'reminders', 'mood_entries', 'activity', 'app_settings', 'waitlist', 'professional_applications', 'admin_audit', 'reminder_contacts']
    .map((table) => supabase.from(table).select('*', { count: 'exact', head: true }).then(({ error }) => (error ? `${table}: ${error.message}` : ''))));
  const errors = checks.filter(Boolean);
  return errors.length ? { ok: false, error: errors.join('; ') } : { ok: true };
}

// ── One email per session ─────────────────────────────────────────────────────

const claimed = new Map<string, number>();
const CLAIM_TTL_MS = 2 * 60 * 60_000;

/**
 * Records that a session has sent its email. Returns false if it already had.
 * Uses the session_emails table (shared by every server instance) when
 * Supabase is set up, otherwise memory.
 */
export async function claimSessionEmail(sessionId: string, now = Date.now()): Promise<boolean> {
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('session_emails').insert({ session_id: sessionId });
    if (!error) return true;
    if (error.code === '23505') return false; // unique violation: already sent
    throw new Error(`Could not record the session email: ${error.message}`);
  }
  for (const [id, at] of claimed) if (now - at > CLAIM_TTL_MS) claimed.delete(id);
  if (claimed.has(sessionId)) return false;
  claimed.set(sessionId, now);
  return true;
}

/** Undoes a claim when the email could not be sent, so the person can try again. */
export async function releaseSessionEmail(sessionId: string): Promise<void> {
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('session_emails').delete().eq('session_id', sessionId);
    if (error) throw new Error(`Could not release the session email: ${error.message}`);
    return;
  }
  claimed.delete(sessionId);
}

// ── Deleting a check-in sync account ──────────────────────────────────────────

/**
 * Deletes the signed-in person's account. Their backed-up check-ins go with it
 * (mood_entries cascades on delete). The access token proves who they are; it
 * is checked with Supabase Auth, never trusted on its own.
 * Returns false when the token isn't valid, otherwise the account's email.
 */
export async function deleteAccount(accessToken: string): Promise<false | { email?: string }> {
  const supabase = db();
  if (!supabase) throw new Error('Supabase is not configured');
  const { data, error } = await supabase.auth.getUser(accessToken);
  if (error || !data.user) return false;
  const { error: deleteError } = await supabase.auth.admin.deleteUser(data.user.id);
  if (deleteError) throw new Error(`Could not delete the account: ${deleteError.message}`);
  return { email: data.user.email };
}
