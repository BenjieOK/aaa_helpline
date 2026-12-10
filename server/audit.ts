/**
 * Care Console audit log: who did what, and when. Sign-ins (and failed
 * attempts), exports, settings changes, removals and every decision on a
 * professional's application.
 *
 * IP addresses are shortened before saving (the last part is dropped), which
 * is enough to spot a pattern without keeping a precise address. Nothing from
 * conversations is ever logged.
 *
 * Stored in the Supabase `admin_audit` table, or data/audit.jsonl locally.
 * Entries can't be changed or removed from the Care Console.
 */
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { isIP } from 'node:net';
import { db } from './db.js';

export type AuditAction =
  | 'login' | 'login_failed' | 'logout'
  | 'settings_saved' | 'settings_reset' | 'launch_saved'
  | 'waitlist_removed' | 'waitlist_exported' | 'sessions_exported' | 'brief_written'
  | 'application_updated' | 'application_deleted' | 'applications_exported';

export type AuditEntry = { at: string; action: AuditAction; target?: string; detail?: string; ip?: string };

const FILE = resolve(process.cwd(), process.env.AUDIT_FILE || 'data/audit.jsonl');

/** 41.66.12.7 → 41.66.12.x · 2001:db8:1:2::5 → 2001:db8:1:x */
export function shortenIp(ip: string | undefined): string | undefined {
  if (!ip) return undefined;
  const address = ip.replace(/^::ffff:/, '');
  if (isIP(address) === 4) return address.replace(/\.\d+$/, '.x');
  if (isIP(address) === 6) return `${address.split(':').slice(0, 3).join(':')}:x`;
  return undefined;
}

const clip = (value: string | undefined, max: number) => (value ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max) : undefined);

/** Records an action. Never throws: a logging problem must not block the action itself. */
export async function audit(action: AuditAction, details: { target?: string; detail?: string; ip?: string } = {}): Promise<void> {
  const entry: AuditEntry = {
    at: new Date().toISOString(),
    action,
    ...(details.target ? { target: clip(details.target, 120) } : {}),
    ...(details.detail ? { detail: clip(details.detail, 300) } : {}),
    ...(shortenIp(details.ip) ? { ip: shortenIp(details.ip) } : {}),
  };
  try {
    const supabase = db();
    if (supabase) {
      const { error } = await supabase.from('admin_audit').insert({ at: entry.at, action, target: entry.target ?? null, detail: entry.detail ?? null, ip: entry.ip ?? null });
      if (error) throw new Error(error.message);
      return;
    }
    await mkdir(dirname(FILE), { recursive: true });
    await appendFile(FILE, `${JSON.stringify(entry)}\n`);
  } catch (error) {
    console.error('Audit log write failed:', error instanceof Error ? error.message : error);
  }
}

/** The most recent entries, newest first. */
export async function readAudit(limit = 300): Promise<AuditEntry[]> {
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('admin_audit').select('at, action, target, detail, ip').order('at', { ascending: false }).limit(limit);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).map((r) => ({ at: r.at, action: r.action, ...(r.target ? { target: r.target } : {}), ...(r.detail ? { detail: r.detail } : {}), ...(r.ip ? { ip: r.ip } : {}) }));
  }
  let raw = '';
  try {
    raw = await readFile(FILE, 'utf8');
  } catch {
    return [];
  }
  const entries: AuditEntry[] = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try { entries.push(JSON.parse(line) as AuditEntry); } catch { /* skip a damaged line */ }
  }
  return entries.reverse().slice(0, limit);
}
