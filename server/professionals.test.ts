/** Tests: the professional application form, the review rules and the summary numbers. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { applicationStats, applyReview, parseApplication, parseReview, type Application } from './professionals.js';

const valid = {
  firstName: 'Ama', lastName: 'Owusu', email: 'Ama@Example.com', country: 'GH', phoneCountry: 'GH', phone: '024 123 4567',
  profession: 'counselling_psychologist', regulator: 'gpc', registrationNumber: 'GPC/1234', qualification: 'masters',
  yearsExperience: 6, specialisms: ['anxiety', 'grief', 'nonsense'], languages: ['en', 'tw'], formats: ['video', 'chat'], hours: '6_10',
  fee: 250, bio: 'I work with adults on anxiety, stress and grief, using CBT and person-centred approaches.',
  consentAccurate: true, consentVerify: true, consentPolicy: true,
};

const parse = (patch: Record<string, unknown> = {}) => parseApplication({ ...valid, ...patch }, new Date('2026-12-10T10:00:00Z'));

test('a complete application is accepted and cleaned', () => {
  const a = parse() as Application;
  assert.ok(!('error' in a));
  assert.equal(a.email, 'ama@example.com');
  assert.equal(a.phone, '+233 241234567');
  assert.deepEqual(a.specialisms, ['anxiety', 'grief'], 'unknown choices are dropped');
  assert.equal(a.status, 'new');
  assert.deepEqual(a.checks, []);
  assert.equal(a.history.length, 1);
  assert.match(a.id, /^[0-9a-f-]{36}$/);
});

test('the form explains what is missing', () => {
  const error = (patch: Record<string, unknown>) => (parse(patch) as { error?: string }).error;
  assert.match(error({ lastName: '' })!, /first and last name/);
  assert.match(error({ phone: '' })!, /phone/);
  assert.match(error({ profession: 'wizard' })!, /profession/);
  assert.match(error({ registrationNumber: '' })!, /registration/);
  assert.equal(error({ regulator: 'none', registrationNumber: '' }), undefined, 'not registered needs no number');
  assert.match(error({ regulator: 'abroad', regulatorOther: '' })!, /name the regulator/);
  assert.match(error({ yearsExperience: 99 })!, /years/);
  assert.match(error({ specialisms: [] })!, /at least one area/);
  assert.match(error({ bio: 'Too short' })!, /40 characters/);
  assert.match(error({ website: 'javascript:alert(1)' })!, /https/);
  assert.match(error({ consentPolicy: false })!, /all three boxes/);
  assert.match(error({ fee: 99999 })!, /fee/);
});

test('text is stripped of markup and control characters', () => {
  const a = parse({ firstName: '<b>Ama</b>', bio: 'Hello <script>alert(1)</script> I support adults with anxiety and stress at work.' }) as Application;
  assert.doesNotMatch(a.firstName, /[<>]/);
  assert.doesNotMatch(a.bio, /[<>]/);
});

test('approving needs the required checks; a coach with no regulator skips registration', () => {
  const a = parse() as Application;
  const blocked = applyReview(a, { status: 'approved', checks: ['identity', 'interview', 'safeguarding'], notify: true });
  assert.match((blocked as { error: string }).error, /registration confirmed/);
  const approved = applyReview(a, { status: 'approved', checks: ['registration', 'identity', 'interview', 'safeguarding'], notify: true }) as Application;
  assert.equal(approved.status, 'approved');
  assert.equal(approved.history.at(-1)?.status, 'approved');

  const coach = parse({ profession: 'coach', regulator: 'none', registrationNumber: '' }) as Application;
  const ok = applyReview(coach, { status: 'approved', checks: ['identity', 'interview', 'safeguarding'], notify: true }) as Application;
  assert.equal(ok.status, 'approved');
});

test('asking for more information needs a message; unknown statuses are refused', () => {
  assert.match((parseReview({ status: 'needs_info' }) as { error: string }).error, /what you need/);
  assert.equal((parseReview({ status: 'needs_info', message: 'Please send your licence number.' }) as { message: string }).message, 'Please send your licence number.');
  assert.match((parseReview({ status: 'hacked' }) as { error: string }).error, /Unknown/);
  assert.deepEqual((parseReview({ checks: ['identity', 'made_up'] }) as { checks: string[] }).checks, ['identity']);
});

test('the summary counts open, overdue and time to decision', () => {
  const base = parse() as Application;
  const now = Date.parse('2026-12-20T10:00:00Z');
  const old = { ...base, id: 'a', createdAt: '2026-12-01T10:00:00Z' };
  const decided = { ...base, id: 'b', status: 'approved' as const, createdAt: '2026-12-01T10:00:00Z', history: [...base.history, { at: '2026-12-05T10:00:00Z', status: 'approved' as const }] };
  const fresh = { ...base, id: 'c', createdAt: '2026-12-19T10:00:00Z' };
  const stats = applicationStats([old, decided, fresh], now);
  assert.equal(stats.total, 3);
  assert.equal(stats.open, 2);
  assert.equal(stats.overdue, 1);
  assert.equal(stats.last7, 1);
  assert.equal(stats.medianDaysToDecision, 4);
  assert.equal(stats.byStatus.approved, 1);
});
