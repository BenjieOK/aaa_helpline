/** Tests: session tickets, one-email-per-session, rating tokens, counsellor matching, availability, email escaping and input validation. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { COUNSELLORS, DIRECTORY_OPEN, counsellorsById, matchCounsellors, nextOpening, weeklyHours } from '../shared/counsellors.js';
import { SAMPLE_COUNSELLORS } from './counsellors.fixture.js';
import { buildSessionEmail, emailProvider, parseTranscript } from './mail.js';
import { parseRating } from './ratings.js';
import { claimSessionEmail } from './db.js';
import { newSessionTicket, ratingToken, readRatingToken, readSessionTicket } from './tickets.js';

const SECRET = 'x'.repeat(40);

test('session tickets verify, expire, and resist tampering', () => {
  const { sessionId, ticket } = newSessionTicket(SECRET, 1_000);
  assert.equal(readSessionTicket(ticket, SECRET, 2_000), sessionId);
  assert.equal(readSessionTicket(ticket, 'y'.repeat(40), 2_000), null);
  assert.equal(readSessionTicket(ticket, SECRET, 1_000 + 4 * 3600_000), null);
  assert.equal(readSessionTicket(ticket.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), SECRET, 2_000), null);
  assert.equal(readSessionTicket(`${ticket}.extra`, SECRET, 2_000), null);
});

test('each session can send only one email', async () => {
  const { sessionId } = newSessionTicket(SECRET);
  assert.equal(await claimSessionEmail(sessionId), true);
  assert.equal(await claimSessionEmail(sessionId), false);
});

test('rating tokens are bound to their session', () => {
  const token = ratingToken('abc', SECRET);
  assert.equal(readRatingToken(token, SECRET), 'abc');
  assert.equal(readRatingToken(token.replace('abc', 'abd'), SECRET), null);
});

test('the live directory ships with no sample or demo profiles', () => {
  for (const c of COUNSELLORS) {
    assert.doesNotMatch(c.id, /^demo-/, `${c.id} is a demo profile`);
    assert.equal(c.testimonials.length === 0 || c.reviewCount > 0, true, `${c.id} shows testimonials without reviews`);
  }
  assert.equal(DIRECTORY_OPEN, COUNSELLORS.length > 0);
  // With an empty directory nothing matches and email lookups find no one.
  if (!DIRECTORY_OPEN) {
    assert.deepEqual(matchCounsellors({ concerns: ['anxiety'] }), []);
    assert.deepEqual(counsellorsById(['demo-1']), []);
  }
});

const match = (request: Parameters<typeof matchCounsellors>[0]) => matchCounsellors(request, 3, new Date(), SAMPLE_COUNSELLORS);

test('counsellor matching prefers specialty, language and format', () => {
  const [top] = match({ concerns: ['academic', 'anxiety'], language: 'Hausa', format: 'video' });
  assert.equal(top.id, 'demo-4');
  assert.deepEqual(top.matched.sort(), ['academic', 'anxiety']);
  const urgent = match({ concerns: ['self_harm'], urgent: true });
  assert.ok(urgent.length > 0 && urgent.every((c) => c.crisisTrained));
  assert.equal(match({ concerns: ['not_a_concern'] }).length, 3, 'unknown concerns fall back to top-rated');
  const cheap = match({ concerns: ['stress'], maxPriceGhs: 100 });
  assert.ok(cheap[0].priceGhs <= 100, 'budget pushes affordable professionals first');
});

test('every fixture profile has hours, testimonials and sane data', () => {
  for (const c of SAMPLE_COUNSELLORS) {
    assert.ok(c.schedule.length > 0, `${c.id} has hours`);
    assert.ok(c.testimonials.length >= 2, `${c.id} has testimonials`);
    assert.ok(c.rating >= 1 && c.rating <= 5 && c.priceGhs > 0 && c.sessionMinutes > 0, `${c.id} values`);
    assert.ok(nextOpening(c), `${c.id} has an opening within a week`);
  }
  assert.equal(new Set(SAMPLE_COUNSELLORS.map((c) => c.id)).size, SAMPLE_COUNSELLORS.length, 'ids are unique');
});

test('next opening respects the time of day and rolls to the next working day', () => {
  const akosua = SAMPLE_COUNSELLORS.find((c) => c.id === 'demo-1')!; // Mon/Wed/Fri 09-13, Tue/Thu 14-18
  // Monday 2026-12-07 08:10 GMT: opens at 09:00 today.
  assert.equal(nextOpening(akosua, new Date('2026-12-07T08:10:00Z'))?.label, 'Today 09:00');
  // Monday 10:20: next full hour inside the block.
  assert.equal(nextOpening(akosua, new Date('2026-12-07T10:20:00Z'))?.label, 'Today 11:00');
  // Monday 12:45: block nearly over, so Tuesday afternoon.
  assert.equal(nextOpening(akosua, new Date('2026-12-07T12:45:00Z'))?.label, 'Tomorrow 14:00');
  // Saturday: next is Monday.
  assert.equal(nextOpening(akosua, new Date('2026-12-12T12:00:00Z'))?.label, 'Mon 09:00');
  const daily = SAMPLE_COUNSELLORS.find((c) => c.id === 'demo-18')!;
  assert.ok(weeklyHours(daily).every((row) => row.ranges.length === 1), 'Sun-Sat covers every day');
});

test('session email escapes transcript text and includes rating links', () => {
  const email = buildSessionEmail({
    startedAt: new Date('2026-12-05T12:00:00Z'),
    durationSec: 300,
    rateUrl: (score) => `https://example.test/rate?t=tok&s=${score}`,
    counsellors: SAMPLE_COUNSELLORS.slice(0, 1),
    transcript: [{ role: 'user', text: '<script>alert(1)</script>' }],
  });
  assert.doesNotMatch(email.html, /<script>/);
  assert.match(email.html, /&lt;script&gt;/);
  for (const score of [1, 2, 3, 4, 5]) assert.match(email.html, new RegExp(`s=${score}`));
  assert.match(email.html, /0800 678 678/);
  assert.match(email.text, /5 minutes/);
});

test('session email links the safeguarding policy when given', () => {
  const base = { startedAt: new Date('2026-12-05T12:00:00Z'), durationSec: 60, rateUrl: () => 'https://example.test/rate', counsellors: [], transcript: [] };
  const without = buildSessionEmail(base);
  assert.doesNotMatch(without.html, /Safeguarding policy/);
  const withPolicy = buildSessionEmail({ ...base, policyUrl: 'https://example.test/safeguarding' });
  assert.match(withPolicy.html, /href="https:\/\/example\.test\/safeguarding"/);
  assert.match(withPolicy.text, /Safeguarding policy and terms of use: https:\/\/example\.test\/safeguarding/);
});

test('Mailtrap is preferred over SMTP, and neither means the dev outbox', () => {
  const saved = { token: process.env.MAILTRAP_API_TOKEN, host: process.env.SMTP_HOST };
  try {
    process.env.MAILTRAP_API_TOKEN = 'token';
    process.env.SMTP_HOST = 'smtp.example.test';
    assert.equal(emailProvider(), 'mailtrap');
    delete process.env.MAILTRAP_API_TOKEN;
    assert.equal(emailProvider(), 'smtp');
    delete process.env.SMTP_HOST;
    assert.equal(emailProvider(), 'none');
  } finally {
    if (saved.token === undefined) delete process.env.MAILTRAP_API_TOKEN; else process.env.MAILTRAP_API_TOKEN = saved.token;
    if (saved.host === undefined) delete process.env.SMTP_HOST; else process.env.SMTP_HOST = saved.host;
  }
});

test('transcripts and ratings are validated', () => {
  assert.equal(parseTranscript([{ role: 'system', text: 'x' }]), null);
  assert.deepEqual(parseTranscript([{ role: 'user', text: ' hi ' }, { role: 'assistant', text: '' }]), [{ role: 'user', text: 'hi' }]);
  assert.equal(parseRating({ score: 6 }), null);
  assert.equal(parseRating({ score: 2.5 }), null);
  assert.deepEqual(parseRating({ score: 4, comment: '  kind  ' }), { score: 4, comment: 'kind' });
});
