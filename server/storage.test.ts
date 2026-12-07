/** Tests: storage falls back to local files without Supabase, and the reminder store keeps one row per device. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const dir = await mkdtemp(join(tmpdir(), 'aaa-storage-'));
process.env.REMINDERS_FILE = join(dir, 'reminders.json');
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SECRET_KEY;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const { publicSupabaseConfig, storageProvider, checkDatabase } = await import('./db.js');
const { parseSubscription, reminderCount, removeReminder, saveReminder } = await import('./reminders.js');

test.after(() => rm(dir, { recursive: true, force: true }));

test('without Supabase settings the server uses local storage and offers no sync', async () => {
  assert.equal(storageProvider(), 'local');
  assert.equal(publicSupabaseConfig(), null);
  assert.deepEqual(await checkDatabase(), { ok: false, error: 'Not configured' });
});

test('reminders are saved once per device, updated in place and removed', async () => {
  const subscription = parseSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BPkey1234567890', auth: 'authkey123' } });
  assert.ok(subscription);
  const schedule = { everyMinutes: 120, fromMinute: 9 * 60, toMinute: 21 * 60, tzOffset: 0 };
  const now = Date.parse('2026-12-06T10:30:00Z');
  assert.equal(await saveReminder(subscription, schedule, now), Date.parse('2026-12-06T12:30:00Z'));
  assert.ok(await saveReminder(subscription, { ...schedule, everyMinutes: 60 }, now));
  assert.equal(await reminderCount(), 1);
  const saved = JSON.parse(await readFile(process.env.REMINDERS_FILE!, 'utf8')) as { everyMinutes: number }[];
  assert.equal(saved[0].everyMinutes, 60);
  assert.equal(await saveReminder(subscription, { ...schedule, everyMinutes: 7 }, now), null, 'invalid schedules are refused');
  await removeReminder(subscription.endpoint);
  assert.equal(await reminderCount(), 0);
});
