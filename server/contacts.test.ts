/** Tests: check-in reminders by email and WhatsApp — schedule, tokens, storage, sending and the email templates. */
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const dir = await mkdtemp(join(tmpdir(), 'aaa-contacts-'));
process.env.CONTACTS_FILE = join(dir, 'contacts.json');
process.env.ACTIVITY_FILE = join(dir, 'activity.jsonl');
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SECRET_KEY;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const { maskAddress, nextDailyAt, nextWeeklyAt, normalisePhone, parseContactPrefs } = await import('../shared/reminders.js');
const { codeMac, readSignedToken, sameMac, signedToken } = await import('./tickets.js');
const { getContact, removeContact, runDueContactReminders, saveContact } = await import('./contacts.js');
const { checkInCount } = await import('./activity.js');
const { buildCheckInEmail, buildReminderConfirmEmail, buildWeeklyEmail, weeklyNote } = await import('./mail.js');
const { weekLabel, whatsappDailyText, whatsappWeeklyText } = await import('./notify.js');
const { chatIdFor, resetWhatsAppPacing, sendWhatsApp, WhatsAppError } = await import('./whatsapp.js');

test.after(() => rm(dir, { recursive: true, force: true }));

const SECRET = 'y'.repeat(40);
const MINUTE = 60_000;
const prefs = { daily: true, dailyMinute: 19 * 60, weekly: true, tzOffset: 0 };

test('phone numbers: Ghanaian 0-numbers get 233, others need their country code, junk is refused', () => {
  assert.equal(normalisePhone('024 123 4567'), '233241234567');
  assert.equal(normalisePhone('+233 24 123 4567'), '233241234567');
  assert.equal(normalisePhone('00233241234567'), '233241234567');
  assert.equal(normalisePhone('+44 7700 900123'), '447700900123');
  assert.equal(normalisePhone('233241234567'), '233241234567');
  assert.equal(normalisePhone('+233 024 123 4567'), null, 'no 0 after the country code');
  assert.equal(normalisePhone('24 123 4567'), null, 'no country code and no leading 0');
  assert.equal(normalisePhone('+233 24 123 456'), null, 'too short for Ghana');
  assert.equal(normalisePhone('call me'), null);
  assert.equal(normalisePhone(12345), null);
  assert.equal(maskAddress('whatsapp', '233241234567'), '+23324 *** 4567');
  assert.equal(maskAddress('email', 'benjamin@example.com'), 'be***@example.com');
});

test('choices: a daily reminder, a weekly summary or both, at a real time', () => {
  assert.deepEqual(parseContactPrefs(prefs), prefs);
  assert.equal(parseContactPrefs({ ...prefs, daily: false, weekly: false }), null);
  assert.equal(parseContactPrefs({ ...prefs, dailyMinute: 1440 }), null);
  assert.equal(parseContactPrefs({ ...prefs, tzOffset: 900 }), null);
  assert.equal(parseContactPrefs('daily'), null);
});

test('the daily reminder is at the chosen local time; the weekly summary is Sunday 18:00 local', () => {
  const thursday = Date.parse('2026-12-10T20:30:00Z');
  assert.equal(new Date(nextDailyAt(19 * 60, 0, thursday)).toISOString(), '2026-12-11T19:00:00.000Z');
  // UTC+1 (offset -60): 19:00 local is 18:00 UTC.
  assert.equal(new Date(nextDailyAt(19 * 60, -60, thursday)).toISOString(), '2026-12-11T18:00:00.000Z');
  assert.equal(new Date(nextWeeklyAt(0, thursday)).toISOString(), '2026-12-13T18:00:00.000Z');
  assert.equal(new Date(nextWeeklyAt(-60, thursday)).toISOString(), '2026-12-13T17:00:00.000Z');
  // Exactly at the time: the next one is a week later.
  assert.equal(new Date(nextWeeklyAt(0, Date.parse('2026-12-13T18:00:00Z'))).toISOString(), '2026-12-20T18:00:00.000Z');
});

test('signed tokens: round trip, tampering and expiry; the WhatsApp code is only stored as an HMAC', () => {
  const token = signedToken('contact-confirm', { a: 'ama@example.com', exp: 2_000 }, SECRET);
  assert.deepEqual(readSignedToken('contact-confirm', token, SECRET, 1_000), { a: 'ama@example.com', exp: 2_000 });
  assert.equal(readSignedToken('contact-confirm', token, SECRET, 3_000), null, 'expired');
  assert.equal(readSignedToken('contact-stop', token, SECRET, 1_000), null, 'wrong purpose');
  assert.equal(readSignedToken('contact-confirm', token, 'z'.repeat(40), 1_000), null, 'wrong secret');
  const [body, signature] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ a: 'eve@example.com', exp: 2_000 })).toString('base64url');
  assert.equal(readSignedToken('contact-confirm', `${forged}.${signature}`, SECRET, 1_000), null, 'changed body');
  assert.equal(readSignedToken('contact-confirm', `${body}.${signature}.x`, SECRET, 1_000), null);
  const mac = codeMac('123456', '233241234567', SECRET);
  assert.ok(!mac.includes('123456'));
  assert.ok(sameMac(codeMac('123456', '233241234567', SECRET), mac));
  assert.ok(!sameMac(codeMac('123457', '233241234567', SECRET), mac));
  assert.ok(!sameMac(codeMac('123456', '233200000000', SECRET), mac), 'a code only works for its own number');
});

test('scheduler: sends what is due once, prefers the weekly summary when both fall together, skips late ones', async () => {
  const start = Date.parse('2026-12-13T12:00:00Z'); // a Sunday
  const both = await saveContact({ channel: 'email', address: 'ama@example.com', prefs: { ...prefs, dailyMinute: 18 * 60 }, clientId: 'device-123456' }, start);
  const daily = await saveContact({ channel: 'whatsapp', address: '233241234567', prefs: { ...prefs, dailyMinute: 9 * 60, weekly: false }, clientId: null }, start);
  assert.equal(new Date(both.nextDailyAt!).toISOString(), '2026-12-13T18:00:00.000Z');
  assert.equal(new Date(both.nextWeeklyAt!).toISOString(), '2026-12-13T18:00:00.000Z');

  const calls: string[] = [];
  const deliver = async (contact: { id: string }, kind: string) => { calls.push(`${contact.id}:${kind}`); return true; };

  assert.equal(await runDueContactReminders(deliver, start + MINUTE), 0, 'nothing due yet');
  assert.equal(await runDueContactReminders(deliver, Date.parse('2026-12-13T18:00:30Z')), 1);
  assert.deepEqual(calls, ['email:ama@example.com:weekly']);
  assert.equal(await runDueContactReminders(deliver, Date.parse('2026-12-13T18:01:30Z')), 0, 'not sent twice');
  const after = await getContact('email:ama@example.com');
  assert.equal(new Date(after!.nextDailyAt!).toISOString(), '2026-12-14T18:00:00.000Z');
  assert.equal(new Date(after!.nextWeeklyAt!).toISOString(), '2026-12-20T18:00:00.000Z');

  // The server was asleep: the 9:00 WhatsApp reminder is found at 11:00 and skipped, then rescheduled.
  calls.length = 0;
  assert.equal(await runDueContactReminders(deliver, Date.parse('2026-12-14T11:00:00Z')), 0);
  assert.deepEqual(calls, []);
  assert.equal(new Date((await getContact(daily.id))!.nextDailyAt!).toISOString(), '2026-12-15T09:00:00.000Z');

  // A failing send is logged and doesn't stop the others.
  const failing = async () => { throw new Error('down'); };
  const originalError = console.error;
  console.error = () => undefined;
  try { assert.equal(await runDueContactReminders(failing, Date.parse('2026-12-14T18:00:10Z')), 0); } finally { console.error = originalError; }

  await removeContact(both.id);
  await removeContact(daily.id);
  assert.equal(await getContact(both.id), null);
});

test('weekly summary counts check-ins and days by device id or email, never anything else', async () => {
  const now = Date.parse('2026-12-13T18:00:00Z');
  const line = (id: string, at: string, extra: Record<string, unknown>) => `${JSON.stringify({ id, kind: 'mood', startedAt: at, durationSec: 20, updatedAt: at, moodValue: 0.2, ...extra })}\n`;
  await appendFile(process.env.ACTIVITY_FILE!, [
    line('a1', '2026-12-08T08:00:00Z', { clientId: 'device-123456' }),
    line('a2', '2026-12-08T20:00:00Z', { clientId: 'device-123456' }),
    line('a3', '2026-12-10T09:00:00Z', { clientId: 'phone-999999', email: 'ama@example.com' }),
    line('a4', '2026-12-01T09:00:00Z', { clientId: 'device-123456' }), // older than a week
    line('a5', '2026-12-11T09:00:00Z', { clientId: 'someone-else' }),
    `${JSON.stringify({ id: 't1', kind: 'talk', clientId: 'device-123456', startedAt: '2026-12-09T09:00:00Z', durationSec: 300, updatedAt: '2026-12-09T09:00:00Z' })}\n`,
  ].join(''));
  assert.deepEqual(await checkInCount({ clientId: 'device-123456', email: 'ama@example.com' }, now - 7 * 24 * 60 * MINUTE, 0), { count: 3, days: 2 });
  assert.deepEqual(await checkInCount({ clientId: 'device-123456' }, now - 7 * 24 * 60 * MINUTE, 0), { count: 2, days: 1 });
  // In UTC+5 the 20:00 UTC check-in falls on the next local day.
  assert.deepEqual(await checkInCount({ clientId: 'device-123456' }, now - 7 * 24 * 60 * MINUTE, -300), { count: 2, days: 2 });
});

const footer = { stopUrl: 'https://anyadvice.org/reminders?stop=abc', manageUrl: 'https://anyadvice.org/mood?sheet=reminders', policyUrl: 'https://anyadvice.org/safeguarding' };

test('daily email: eight face links that open the check-in at that level, a Stop link and a plain-text version', () => {
  const email = buildCheckInEmail({ ...footer, message: 'A moment for you: how are you doing?', faceUrl: (i) => `https://anyadvice.org/mood?checkin=${i}`, checkInUrl: 'https://anyadvice.org/mood?checkin', dailyMinute: 19 * 60 });
  for (let i = 0; i < 8; i++) assert.ok(email.html.includes(`mood?checkin=${i}"`), `face ${i}`);
  assert.ok(email.html.includes('reminders?stop=abc'));
  assert.ok(email.html.includes('at 19:00'));
  assert.ok(email.html.includes('0800 678 678'), 'crisis line in every email');
  assert.ok(email.text.includes('Stop these emails: https://anyadvice.org/reminders?stop=abc'));
  assert.ok(!/<[a-z]/i.test(email.text));
});

test('weekly email: the count, days and a kind word; no mood details; confirm email lists the choices', () => {
  const weekly = buildWeeklyEmail({ ...footer, count: 4, days: 3, weekLabel: '7–13 December', insightsUrl: 'https://anyadvice.org/mood?view=insights', checkInUrl: 'https://anyadvice.org/mood?checkin' });
  assert.equal(weekly.subject, 'Your week: 4 check-ins');
  assert.ok(weekly.html.includes('on 3 of the last 7 days'));
  assert.ok(weekly.html.includes(weeklyNote(4)));
  assert.ok(weekly.html.includes('mood?view=insights'));
  const empty = buildWeeklyEmail({ ...footer, count: 0, days: 0, weekLabel: '7–13 December', insightsUrl: 'x', checkInUrl: 'https://anyadvice.org/mood?checkin' });
  assert.ok(empty.html.includes('Check in now'));
  assert.notEqual(weeklyNote(0), weeklyNote(7));

  const confirm = buildReminderConfirmEmail({ confirmUrl: 'https://anyadvice.org/reminders?confirm=t"<x>', prefs: { daily: true, dailyMinute: 7 * 60 + 30, weekly: false }, policyUrl: footer.policyUrl });
  assert.ok(confirm.html.includes('every day at 7:30'));
  assert.ok(!confirm.html.includes('Sunday'));
  assert.ok(confirm.html.includes('confirm=t&quot;&lt;x&gt;'), 'links are escaped');
  assert.equal(weekLabel(Date.parse('2026-12-13T18:00:00Z'), 0), '7–13 December');
  assert.equal(weekLabel(Date.parse('2027-01-02T18:00:00Z'), 0), '27 December – 2 January');
});

test('WhatsApp messages stay short and always carry a Stop link', () => {
  const daily = whatsappDailyText('Take a breath. How has the last few hours felt?', 'https://anyadvice.org/mood?checkin', 'https://anyadvice.org/reminders?stop=abc');
  const weekly = whatsappWeeklyText(5, 4, 'https://anyadvice.org/mood?view=insights', 'https://anyadvice.org/reminders?stop=abc');
  for (const text of [daily, weekly]) {
    assert.ok(text.length < 500, `${text.length} characters`);
    assert.ok(text.includes('reminders?stop=abc'));
  }
  assert.ok(daily.includes('0800 678 678'));
  assert.ok(weekly.includes('5 check-ins on 4 days'));
});

test('WAHA: sends to <number>@c.us with the API key, and stops at the daily limit', async () => {
  process.env.WAHA_URL = 'https://waha.test/';
  process.env.WAHA_API_KEY = 'key-123';
  process.env.WAHA_DAILY_LIMIT = '2';
  resetWhatsAppPacing();
  const requests: { url: string; headers: Record<string, string>; body: { session: string; chatId: string; text: string } }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    requests.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    return new Response('{}', { status: 201 });
  }) as unknown as typeof fetch;
  try {
    await sendWhatsApp('233241234567', 'hello', { fetchImpl, gap: 0 });
    await sendWhatsApp('447700900123', 'hello again', { fetchImpl, gap: 0 });
    await assert.rejects(sendWhatsApp('233241234567', 'third', { fetchImpl, gap: 0 }), /Daily WhatsApp limit/);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].url, 'https://waha.test/api/sendText');
    assert.equal(requests[0].headers['X-Api-Key'], 'key-123');
    assert.deepEqual(requests[0].body, { session: 'default', chatId: chatIdFor('233241234567'), text: 'hello', linkPreview: false });
    assert.equal(chatIdFor('233241234567'), '233241234567@c.us');

    resetWhatsAppPacing();
    const failing = (async () => new Response('{}', { status: 422 })) as unknown as typeof fetch;
    await assert.rejects(sendWhatsApp('233241234567', 'x', { fetchImpl: failing, gap: 0 }), (error: unknown) => error instanceof WhatsAppError && error.status === 422);
  } finally {
    delete process.env.WAHA_URL;
    delete process.env.WAHA_API_KEY;
    delete process.env.WAHA_DAILY_LIMIT;
    resetWhatsAppPacing();
  }
});
