/** Tests: usage records are validated strictly, and the Care Console numbers add up. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseActivity, type Activity } from './activity.js';
import { computeAnalytics, identify, summaryFacts } from './analytics.js';
import type { Rating } from './ratings.js';
import { defaultSettings, parseSettings } from './settings.js';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const DAY = 86_400_000;

test('usage records keep only known fields and never content', () => {
  const record = parseActivity({
    kind: 'mood', id: 'entry-123456', clientId: 'device-abcdef', startedAt: NOW - 60_000, durationSec: 42,
    moodValue: 0.25, moodKind: 'mood', triggers: ['Work', 'Not a trigger', 'Work'], place: 'Home', feelings: 3, face: 'calm',
    note: 'my private note', transcript: 'secret words', email: ' Person@Example.com ',
  }, NOW);
  assert.ok(record);
  assert.deepEqual(record.triggers, ['Work']);
  assert.equal(record.email, 'person@example.com');
  assert.equal(record.place, 'Home');
  assert.doesNotMatch(JSON.stringify(record), /private note|secret words/);
});

test('usage records are rejected when malformed, too old or from the future', () => {
  const base = { kind: 'talk', id: 'session-123456', clientId: 'device-abcdef', startedAt: NOW - 1000, durationSec: 60 };
  assert.ok(parseActivity(base, NOW));
  assert.equal(parseActivity({ ...base, kind: 'other' }, NOW), null);
  assert.equal(parseActivity({ ...base, id: 'bad id!' }, NOW), null);
  assert.equal(parseActivity({ ...base, clientId: 'x' }, NOW), null);
  assert.equal(parseActivity({ ...base, startedAt: NOW + DAY }, NOW), null);
  assert.equal(parseActivity({ ...base, startedAt: NOW - 3 * DAY }, NOW), null);
  assert.equal(parseActivity({ ...base, kind: 'mood' }, NOW), null, 'a check-in needs a mood value');
  assert.equal(parseActivity({ ...base, durationSec: 99_999 }, NOW)?.durationSec, 4 * 3600, 'duration is capped');
  assert.equal(parseActivity({ ...base, email: 'not-an-email' }, NOW)?.email, undefined);
  assert.equal(parseActivity({ ...base, risk: 'made_up' }, NOW)?.risk, undefined);
  assert.equal(parseActivity(base, NOW, 'ticket-session-id')?.id, 'ticket-session-id', 'a valid ticket sets the id');
});

const act = (over: Partial<Activity>): Activity => ({
  id: `a-${Math.random().toString(36).slice(2, 10)}`, kind: 'talk', clientId: 'device-1', startedAt: new Date(NOW - DAY).toISOString(),
  durationSec: 300, updatedAt: new Date(NOW).toISOString(), ...over,
});

test('a device is matched to the email given on any of its records', () => {
  const records = [act({ clientId: 'device-1' }), act({ clientId: 'device-1', email: 'ama@example.com' }), act({ clientId: 'device-2' })];
  const who = identify(records);
  assert.equal(who({ clientId: 'device-1' }).email, 'ama@example.com');
  assert.equal(who({ clientId: 'device-2' }).id, 'device:device-2');
});

test('analytics count people, repeat use, session time and ratings', () => {
  const records = [
    // Ama: two days in the period, two devices, one email.
    act({ id: 'ama-talk-1', clientId: 'ama-phone', email: 'ama@example.com', startedAt: new Date(NOW - 2 * DAY).toISOString(), durationSec: 600, topic: 'sleep', risk: 'self_harm' }),
    act({ id: 'ama-mood-1', clientId: 'ama-laptop', email: 'ama@example.com', kind: 'mood', moodValue: 0, triggers: ['Work'], startedAt: new Date(NOW - DAY).toISOString(), durationSec: 40 }),
    // Kofi: anonymous, one session, first seen before the period.
    act({ id: 'kofi-old-1', clientId: 'kofi-phone', startedAt: new Date(NOW - 20 * DAY).toISOString() }),
    act({ id: 'kofi-talk-1', clientId: 'kofi-phone', durationSec: 120, counsellors: 2 }),
  ];
  const ratings: Rating[] = [
    { sessionId: 'ama-talk-1', score: 4, comment: 'Kind', at: new Date(NOW - 2 * DAY).toISOString(), kind: 'talk' },
    { sessionId: 'ama-mood-1', score: 2, at: new Date(NOW - DAY).toISOString(), kind: 'mood' },
  ];
  const a = computeAnalytics(records, ratings, 7, NOW);
  assert.equal(a.kpis.users, 2);
  assert.equal(a.kpis.newUsers, 1, 'Kofi was first seen before the period');
  assert.equal(a.kpis.repeatUsers, 1);
  assert.equal(a.kpis.repeatRate, 50);
  assert.equal(a.kpis.identifiedUsers, 1);
  assert.equal(a.kpis.talk, 2);
  assert.equal(a.kpis.talkMinutes, 12);
  assert.equal(a.kpis.avgTalkSec, 360);
  assert.equal(a.kpis.avgMoodLabel, 'Depressed');
  assert.equal(a.kpis.ratingAvg, 3);
  assert.equal(a.kpis.riskSessions, 1);
  assert.equal(a.kpis.counsellorSuggestions, 1);
  assert.equal(a.ratings.talk.avg, 4);
  assert.equal(a.ratings.mood.distribution[1], 1);
  assert.equal(a.daily.length, 8);
  assert.equal(a.daily.reduce((n, d) => n + d.talk + d.mood, 0), 3);
  assert.equal(a.topics.find((t) => t.id === 'sleep')?.label, "Can't sleep");
  assert.deepEqual(a.risks, [{ kind: 'self_harm', count: 1 }]);
  const ama = a.users.find((u) => u.email === 'ama@example.com');
  assert.ok(ama);
  assert.equal(ama.sessions, 2, 'both devices count as one person');
  assert.equal(ama.history[0].rating, 2);
  const kofi = a.users.find((u) => !u.email)!;
  assert.equal(kofi.history.length, 2, 'history includes earlier visits');
  assert.equal(kofi.isNew, false);
});

test('the AI summary only sees aggregates: no emails or device ids', () => {
  const records = [act({ clientId: 'secret-device', email: 'secret@example.com' })];
  const facts = JSON.stringify(summaryFacts(computeAnalytics(records, [], 30, NOW)));
  assert.doesNotMatch(facts, /secret@example\.com|secret-device/);
});

test('AI settings accept known voices and sane model names only', () => {
  const current = defaultSettings();
  const ok = parseSettings({ voiceName: 'Sulafat', liveModel: 'models/gemini-live-2.5-flash-preview' }, current);
  assert.ok(!('error' in ok));
  assert.equal(ok.voiceName, 'Sulafat');
  assert.equal(ok.liveModel, 'gemini-live-2.5-flash-preview');
  assert.ok('error' in parseSettings({ voiceName: 'Nobody' }, current));
  assert.ok('error' in parseSettings({ textModel: 'bad model; drop table' }, current));
  assert.ok('error' in parseSettings({ textProvider: 'openai' }, current));
});
