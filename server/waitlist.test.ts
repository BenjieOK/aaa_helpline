/** Tests: the AnyAdvice app waitlist — form checks, tokens, local storage and the Care Console totals. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const dir = await mkdtemp(join(tmpdir(), 'aaa-waitlist-'));
process.env.WAITLIST_FILE = join(dir, 'waitlist.jsonl');
process.env.LAUNCH_FILE = join(dir, 'launch.json');
process.env.APP_LAUNCH_AT = '2027-03-01T09:00:00Z';
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SECRET_KEY;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const { countStart, defaultLaunch, getLaunch, joinWaitlist, leaveWaitlist, parseDetails, parseJoin, parseLaunch, readWaitlist, saveLaunch, updateWaitlist, waitlistCount, waitlistStats } = await import('./waitlist.js');
const { readWaitlistToken, waitlistToken } = await import('./tickets.js');
const { isPhone, WAITLIST_FORMATS, WAITLIST_INTERESTS, WAITLIST_LICENCE, WAITLIST_SOURCES } = await import('../shared/waitlist.js');

test.after(() => rm(dir, { recursive: true, force: true }));

const SECRET = 'x'.repeat(40);
const form = { firstName: '  Ama  ', lastName: ' Mensah ', country: 'gh', email: ' Ama@Example.com ', consent: true, source: 'mood', role: 'client', clientId: 'device-123456' };

test('the join form needs a first and last name, a valid email and consent; country defaults to Ghana; phone is optional', () => {
  const entry = parseJoin(form, new Date('2026-12-09T10:00:00Z'));
  assert.ok(!('error' in entry));
  assert.equal(entry.firstName, 'Ama');
  assert.equal(entry.lastName, 'Mensah');
  assert.equal(entry.name, 'Ama Mensah');
  assert.equal(entry.country, 'GH');
  assert.equal(entry.email, 'ama@example.com');
  assert.equal(entry.source, 'mood');
  assert.equal(entry.clientId, 'device-123456');
  assert.equal(entry.phone, undefined);

  assert.match((parseJoin({ ...form, firstName: ' ' }) as { error: string }).error, /first name/);
  assert.match((parseJoin({ ...form, lastName: '' }) as { error: string }).error, /last name/);
  assert.equal((parseJoin({ ...form, country: 'NG' }) as { country: string }).country, 'NG');
  assert.equal((parseJoin({ ...form, country: 'Narnia' }) as { country: string }).country, 'GH', 'an unknown country falls back to Ghana');
  assert.equal((parseJoin({ ...form, country: undefined }) as { country: string }).country, 'GH');
  const legacy = parseJoin({ name: 'Kofi', email: 'k@example.com', consent: true });
  assert.ok(!('error' in legacy), 'an older page that sends one name still works');
  assert.equal(legacy.firstName, 'Kofi');
  assert.match((parseJoin({ ...form, email: 'not-an-email' }) as { error: string }).error, /email/);
  assert.match((parseJoin({ ...form, consent: undefined }) as { error: string }).error, /tick/);
  assert.match((parseJoin({ ...form, phone: '12' }) as { error: string }).error, /phone/);
  assert.equal((parseJoin({ ...form, phone: '+233 24 123 4567' }) as { phone: string }).phone, '+233 241234567');
});

test('phone: a country code plus the number without its first 0, saved as "+code number"', () => {
  const phone = (extra: Record<string, unknown>) => {
    const entry = parseJoin({ ...form, ...extra });
    return 'error' in entry ? entry.error : entry.phone;
  };
  assert.equal(phone({ phoneCountry: 'GH', phone: '24 123 4567' }), '+233 241234567');
  assert.equal(phone({ phoneCountry: 'GH', phone: '024 123 4567' }), '+233 241234567', 'a first 0 typed anyway is dropped');
  assert.equal(phone({ phoneCountry: 'NG', phone: '0803 123 4567' }), '+234 8031234567');
  assert.equal(phone({ country: 'NG', phone: '803 123 4567' }), '+234 8031234567', 'with no code picked, the country decides');
  assert.equal(phone({ phoneCountry: 'GH', phone: '+44 7700 900123' }), '+44 7700900123', 'a number typed with its own +code keeps it');
  assert.equal(phone({ phoneCountry: 'GB', phone: '00233 24 123 4567' }), '+233 241234567');
  assert.equal(phone({ phoneCountry: 'IT', phone: '06 1234 5678' }), '+39 0612345678', 'Italy keeps its 0');
  assert.match(String(phone({ phoneCountry: 'GH', phone: '24 123 45' })), /phone/, 'Ghana numbers are 9 digits after the 0');
  assert.match(String(phone({ phoneCountry: 'GH', phone: '24 123 45678' })), /phone/);
  assert.equal(phone({ phoneCountry: 'XX', phone: '24 123 4567' }), '+233 241234567', 'an unknown code falls back to the country');
  assert.equal(phone({ phone: '' }), undefined);
});

test('unknown values fall back safely and markup is stripped from names', () => {
  const entry = parseJoin({ ...form, firstName: '<b>Kofi</b>', role: 'admin', source: 'evil', clientId: 'x' });
  assert.ok(!('error' in entry));
  assert.equal(entry.firstName, 'b Kofi /b');
  assert.equal(entry.role, 'client');
  assert.equal(entry.source, 'other');
  assert.equal(entry.clientId, undefined);
});

test('phone numbers: Ghana local and international formats pass, junk does not', () => {
  for (const ok of ['024 123 4567', '0241234567', '+233241234567', '(030) 274-0000']) assert.ok(isPhone(ok), ok);
  for (const bad of ['123', 'call me', '+1234567890123456789', '024-abc-4567']) assert.ok(!isPhone(bad), bad);
});

test('details keep only known choices, without duplicates', () => {
  const details = parseDetails({ interests: ['anxiety', 'anxiety', 'hacking', 'couples'], formats: ['video', 'teleport'], licence: 'registered' });
  assert.deepEqual(details, { interests: ['anxiety', 'couples'], formats: ['video'], licence: 'registered' });
  assert.deepEqual(parseDetails(null), { interests: [], formats: [] });
});

test('survey answers: one choice per question, budget clamped to GH₵50 steps, notes kept plain and short', () => {
  const details = parseDetails({
    interests: ['anxiety'], formats: ['chat', 'voice'], frequency: 'weekly', payment: 'per_session', budget: 263,
    age: '25_34', heard: 'friend', notes: '  I want <b>evening</b> sessions\u0007  ',
  });
  assert.deepEqual(details, {
    interests: ['anxiety'], formats: ['chat', 'voice'], frequency: 'weekly', payment: 'per_session', budget: 250,
    age: '25_34', heard: 'friend', notes: 'I want  b evening /b  sessions',
  });
  assert.equal(parseDetails({ budget: 20 }).budget, 100, 'below the scale rounds up to the minimum');
  assert.equal(parseDetails({ budget: 9000 }).budget, 500, 'above the scale is GH₵500+');
  assert.equal(parseDetails({ budget: '300' }).budget, undefined, 'budget must be a number');
  assert.equal(parseDetails({ frequency: 'hourly', payment: 'bitcoin', age: '12', heard: 'tv' }).frequency, undefined);
  assert.equal(parseDetails({ notes: 'x'.repeat(900) }).notes?.length, 500);
  assert.equal(parseDetails({ notes: '   ' }).notes, undefined);
});

test('the countdown defaults to 14 February 2027 (Ghana midnight) unless APP_LAUNCH_AT says otherwise', () => {
  const saved = process.env.APP_LAUNCH_AT;
  try {
    delete process.env.APP_LAUNCH_AT;
    assert.equal(defaultLaunch(), '2027-02-14T00:00:00.000Z');
    process.env.APP_LAUNCH_AT = 'not a date';
    assert.equal(defaultLaunch(), null, 'a broken APP_LAUNCH_AT hides the countdown rather than guessing');
    process.env.APP_LAUNCH_AT = '2027-05-01T08:00:00Z';
    assert.equal(defaultLaunch(), '2027-05-01T08:00:00.000Z');
  } finally {
    process.env.APP_LAUNCH_AT = saved;
  }
});

test('the public count shows real numbers unless WAITLIST_COUNT_START says otherwise', () => {
  const saved = process.env.WAITLIST_COUNT_START;
  try {
    delete process.env.WAITLIST_COUNT_START;
    assert.equal(countStart(), 0, 'real numbers by default');
    process.env.WAITLIST_COUNT_START = '10';
    assert.equal(countStart(), 10);
    process.env.WAITLIST_COUNT_START = '25';
    assert.equal(countStart(), 25);
    for (const bad of ['-3', '2.5', 'lots']) {
      process.env.WAITLIST_COUNT_START = bad;
      assert.equal(countStart(), 0, bad);
    }
  } finally {
    if (saved === undefined) delete process.env.WAITLIST_COUNT_START;
    else process.env.WAITLIST_COUNT_START = saved;
  }
});

test('launch date: ISO dates in range only; the Care Console setting wins over APP_LAUNCH_AT, even when cleared', async () => {
  assert.equal(parseLaunch('2027-01-15T10:00'), new Date('2027-01-15T10:00').toISOString());
  assert.equal(parseLaunch('2027-01-15T10:00:00Z'), '2027-01-15T10:00:00.000Z');
  for (const bad of ['soon', '', '1999-01-01T00:00:00Z', '2200-01-01T00:00:00Z', 1234, null]) assert.equal(parseLaunch(bad), null, String(bad));

  assert.equal(await getLaunch(), '2027-03-01T09:00:00.000Z', 'falls back to APP_LAUNCH_AT');
  assert.equal(await saveLaunch('2027-02-01T08:00:00.000Z'), '2027-02-01T08:00:00.000Z');
  assert.equal(await getLaunch(), '2027-02-01T08:00:00.000Z');
  assert.equal(JSON.parse(await readFile(process.env.LAUNCH_FILE!, 'utf8')).launchAt, '2027-02-01T08:00:00.000Z');
  await saveLaunch(null);
  assert.equal(await getLaunch(), null, 'clearing hides the countdown instead of falling back');
});

test('waitlist tokens round-trip, and a changed token or wrong secret fails', () => {
  const token = waitlistToken('Ama@Example.com', SECRET);
  assert.equal(readWaitlistToken(token, SECRET), 'ama@example.com');
  assert.equal(readWaitlistToken(token, 'y'.repeat(40)), null);
  assert.equal(readWaitlistToken(`${Buffer.from('kofi@example.com').toString('base64url')}.${token.split('.')[1]}`, SECRET), null);
  assert.equal(readWaitlistToken('nonsense', SECRET), null);
});

test('joining, joining again, adding details and leaving (local file)', async () => {
  const first = parseJoin(form, new Date('2026-12-09T10:00:00Z'));
  const second = parseJoin({ ...form, firstName: 'Kofi', lastName: 'Boateng', country: 'NG', email: 'kofi@example.com', role: 'professional', source: 'talk' }, new Date('2026-12-09T11:00:00Z'));
  assert.ok(!('error' in first) && !('error' in second));

  assert.deepEqual(await joinWaitlist(first), { already: false, position: 1, total: 1 });
  assert.deepEqual(await joinWaitlist(second), { already: false, position: 2, total: 2 });
  const again = await joinWaitlist({ ...first, name: 'Someone else', joinedAt: '2026-12-09T12:00:00Z' });
  assert.deepEqual(again, { already: true, position: 1, total: 2 }, 'the same email keeps its place and changes nothing');
  assert.equal((await readWaitlist())[0].name, 'Ama Mensah');
  assert.equal((await readWaitlist())[1].country, 'NG');

  assert.ok(await updateWaitlist('kofi@example.com', { interests: ['trauma'], formats: ['voice'], licence: 'in_progress' }));
  assert.ok(await updateWaitlist('ama@example.com', { interests: ['depression'], formats: [], licence: 'registered', age: '18_24', budget: 200, notes: 'Evenings please' }));
  assert.ok(await updateWaitlist('kofi@example.com', { interests: ['trauma'], formats: ['voice'], licence: 'in_progress', age: '35_44', budget: 400 }));
  const [ama, kofi] = await readWaitlist();
  assert.deepEqual(kofi.interests, ['trauma']);
  assert.equal(kofi.licence, 'in_progress');
  assert.equal(kofi.age, undefined, 'professionals are not asked their age');
  assert.equal(kofi.budget, 400, 'a professional\'s budget is their usual fee');
  assert.equal(ama.licence, undefined, 'only professionals have a licence answer');
  assert.equal(ama.age, '18_24');
  assert.equal(ama.notes, 'Evenings please');
  assert.ok(ama.surveyAt, 'the survey time is recorded');
  assert.ok(await updateWaitlist('ama@example.com', { interests: ['depression'], formats: [] }));
  assert.equal((await readWaitlist())[0].notes, undefined, 'each save replaces the answers, so cleared answers go');
  assert.equal(await updateWaitlist('nobody@example.com', { interests: [], formats: [] }), false);

  assert.equal(await leaveWaitlist('AMA@example.com'), true);
  assert.equal(await leaveWaitlist('ama@example.com'), false);
  assert.equal(await waitlistCount(), 1);
  assert.equal((await joinWaitlist({ ...first, joinedAt: '2026-12-09T13:00:00Z' })).position, 2, 'rejoining goes to the back of the queue');
});

test('Care Console totals link sign-ups to Talk and Mood use without exposing activity', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  const base = { interests: [], formats: [], updatedAt: '', firstName: 'X', lastName: 'Y', country: 'GH' };
  const stats = waitlistStats([
    { ...base, email: 'a@x.co', name: 'A', role: 'client', source: 'mood', clientId: 'dev-aaaaaaaa', interests: ['anxiety', 'depression'], formats: ['chat'], joinedAt: '2026-12-08T09:00:00Z' },
    { ...base, email: 'b@x.co', name: 'B', role: 'client', source: 'talk', joinedAt: '2026-12-01T09:00:00Z', phone: '0241234567', country: 'NG' },
    { ...base, email: 'c@x.co', name: 'C', role: 'professional', source: 'page', licence: 'registered', interests: ['trauma'], joinedAt: '2026-11-20T09:00:00Z', budget: 400, heard: 'search', notes: 'Happy to help', surveyAt: '2026-11-21T09:00:00Z' },
    { ...base, email: 'd@x.co', name: 'D', role: 'client', source: 'page', joinedAt: '2026-11-10T09:00:00Z', payment: 'per_session', frequency: 'weekly', budget: 150, age: '25_34', heard: 'friend', notes: 'Evenings', surveyAt: '2026-11-12T09:00:00Z' },
    { ...base, email: 'e@x.co', name: 'E', role: 'client', source: 'page', joinedAt: '2026-11-09T09:00:00Z', budget: 250, heard: 'friend' },
  ], [
    { clientId: 'dev-aaaaaaaa' }, { clientId: 'dev-aaaaaaaa' }, { clientId: 'dev-zzzzzzzz', email: 'b@x.co' },
  ], { sources: WAITLIST_SOURCES, interests: WAITLIST_INTERESTS, formats: WAITLIST_FORMATS, licence: WAITLIST_LICENCE }, now);

  assert.equal(stats.total, 5);
  assert.deepEqual(stats.countries.map((c) => [c.label, c.count]), [['Ghana', 4], ['Nigeria', 1]]);
  assert.equal(stats.clients, 4);
  assert.equal(stats.professionals, 1);
  assert.equal(stats.last7, 1);
  assert.equal(stats.previous7, 1);
  assert.equal(stats.withPhone, 1);
  assert.equal(stats.withDetails, 4);
  assert.equal(stats.usedApp, 2);
  assert.deepEqual(stats.entries.slice(0, 3).map((e) => [e.email, e.position, e.sessions]), [['a@x.co', 5, 2], ['b@x.co', 4, 1], ['c@x.co', 3, 0]], 'newest first, with queue position');
  assert.equal(stats.medianBudget, 200, 'median of the clients\' budgets (150, 250)');
  assert.equal(stats.medianFee, 400);
  assert.equal(stats.budgets.find((b) => b.key === '150')?.count, 1);
  assert.equal(stats.budgets.find((b) => b.key === '400')?.count, 0, 'a professional\'s fee is not a client budget');
  assert.equal(stats.fees.find((b) => b.key === '400')?.count, 1);
  assert.deepEqual(stats.heard.map((h) => [h.key, h.count]), [['friend', 2], ['search', 1]]);
  assert.deepEqual(stats.payment.map((p) => p.key), ['per_session']);
  assert.deepEqual(stats.notes.map((n) => n.text), ['Happy to help', 'Evenings'], 'newest survey first');
  assert.deepEqual(stats.interests.map((i) => i.key), ['anxiety', 'depression'], 'interests count clients only');
  assert.deepEqual(stats.licence, [{ key: 'registered', label: 'Registered / licensed', count: 1 }]);
  assert.equal(stats.daily.at(-1)?.date, '2026-12-09');
  assert.equal(stats.daily.reduce((sum, d) => sum + d.client + d.professional, 0), 5);
});

test('the confirmation email escapes the name and carries the place, preferences and leave links', async () => {
  const { buildWaitlistEmail } = await import('./mail.js');
  const email = buildWaitlistEmail({
    name: '<script>x</script> Ama', role: 'client', position: 42,
    detailsUrl: 'https://help.example/waitlist?t=abc&r=client', leaveUrl: 'https://help.example/waitlist?leave=abc',
    appUrl: 'https://help.example/', policyUrl: 'https://help.example/safeguarding',
  });
  assert.doesNotMatch(email.html, /<script>/);
  assert.match(email.html, /#42/);
  assert.match(email.html, /waitlist\?leave=abc/);
  assert.match(email.html, /waitlist\?t=abc&amp;r=client/);
  assert.match(email.text, /Leave the waitlist: https:\/\/help\.example\/waitlist\?leave=abc/);
  const pro = buildWaitlistEmail({ name: 'Kofi', role: 'professional', position: 3, detailsUrl: 'd', leaveUrl: 'l', appUrl: 'a', policyUrl: 'p' });
  assert.match(pro.html, /onboarding/);
  assert.doesNotMatch(pro.html, /While you wait/, 'professionals are not pointed at the companion');
});

test('until the app is in the stores, the session email offers the waitlist instead of a download', async () => {
  const { buildSessionEmail } = await import('./mail.js');
  const { SAMPLE_COUNSELLORS } = await import('./counsellors.fixture.js');
  const email = buildSessionEmail({
    startedAt: new Date('2026-12-09T10:00:00Z'), durationSec: 300, rateUrl: (s) => `https://h.example/rate?s=${s}`,
    counsellors: SAMPLE_COUNSELLORS.slice(0, 1), transcript: null, waitlistUrl: 'https://h.example/waitlist?from=email',
  });
  assert.match(email.html, /Join the waitlist/);
  assert.match(email.html, /waitlist\?from=email/);
  assert.match(email.text, /Join the waitlist: https:\/\/h\.example\/waitlist\?from=email/);
});
