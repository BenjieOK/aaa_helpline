/** Tests: the mood scale, colours, support rules, insights, what Ayuda is told, the on-device log and reminder timing. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyseMoods, checkInStreak, dailyAverages, describeForAyuda, feelingEmoji, feelingsFor, levelOf, levelValue, moodTint, moreCautious, needsSupport,
  sanitizeEntry, suggestedConcern, type MoodEntry,
} from '../shared/mood.js';
import { checkInDue, nextReminderAt, parseSchedule, snoozeUntil } from '../shared/reminders.js';
import { loadMoodLog, saveMoodLog } from './moodLog.js';

const entry = (over: Partial<MoodEntry>): MoodEntry => ({
  id: Math.random().toString(36), kind: 'emotion', value: levelValue(3), feelings: [], triggers: [], at: new Date().toISOString(), ...over,
});

test('the scale runs from Depressed to Excited, and colours blend between steps', () => {
  assert.equal(levelOf(0).label, 'Depressed');
  assert.equal(levelOf(levelValue(3)).label, 'Okay');
  assert.equal(levelOf(levelValue(6)).label, 'Very happy');
  assert.equal(levelOf(1).label, 'Excited');
  assert.equal(moodTint(0).a, '#5a5f8f');
  assert.equal(moodTint(1).a, '#ff6f91');
  assert.match(moodTint(0.08).a, /^#[0-9a-f]{6}$/);
  assert.ok(moodTint(0).energy < moodTint(1).energy, 'the sad end is calmer');
  assert.ok(feelingsFor(0.1).includes('Hopeless'));
  assert.ok(feelingsFor(0.95).includes('Excited'));
});

test('heavy check-ins get extra support, and the directory topic fits', () => {
  assert.equal(needsSupport(entry({ value: 0 })), true);
  assert.equal(needsSupport(entry({ value: levelValue(1), feelings: ['Hopeless'] })), true);
  assert.equal(needsSupport(entry({ value: levelValue(1), feelings: ['Tired'] })), false);
  assert.equal(needsSupport(entry({ value: 0.9 })), false);
  assert.equal(suggestedConcern(entry({ value: 0 })), 'depression');
  assert.equal(suggestedConcern(entry({ value: levelValue(2), triggers: ['Money'] })), 'financial');
  assert.equal(suggestedConcern(entry({ value: levelValue(2), feelings: ['Anxious'] })), 'anxiety');
});

test('Ayuda hears the level, feelings, triggers and place, never the private note', () => {
  const text = describeForAyuda(entry({ value: levelValue(2), feelings: ['Stressed'], triggers: ['Work'], place: 'Work', note: 'my boss shouted' }));
  assert.match(text, /A little sad/);
  assert.match(text, /Stressed/);
  assert.match(text, /at: Work/);
  assert.doesNotMatch(text, /boss/);
});

test('untrusted entries are cleaned: unknown labels dropped, notes only kept on the device', () => {
  const raw = { id: 'x', kind: 'mood', value: 0.5, feelings: ['Happy', '<script>'], triggers: ['Work', 'Hack'], place: 'Mars', face: 'smirk', note: 'secret', at: '2026-12-01T09:00:00Z' };
  const server = sanitizeEntry(raw)!;
  assert.deepEqual(server.feelings, ['Happy']);
  assert.deepEqual(server.triggers, ['Work']);
  assert.equal(server.place, undefined);
  assert.equal(server.face, undefined);
  assert.equal(server.note, undefined);
  assert.equal(sanitizeEntry(raw, true)!.note, 'secret');
  assert.equal(sanitizeEntry({ ...raw, value: 2 }), null);
  assert.equal(sanitizeEntry({ ...raw, at: 'nope' }), null);
});

test('insights find times, places and triggers, and recommend safely', () => {
  // tzOffset 0: hours below are local hours.
  const happy = [9, 10, 11].map((h) => entry({ value: levelValue(6), triggers: ['Friends'], place: 'Outdoors', feelings: ['Joyful'], at: `2026-12-0${h - 8}T${h}:00:00Z` }));
  const sad = [22, 23].map((h, i) => entry({ value: levelValue(1), triggers: ['Work', 'Sleep'], place: 'Home', feelings: ['Frustrated'], at: `2026-12-0${i + 4}T${h}:00:00Z` }));
  const analysis = analyseMoods([...happy, ...sad], 0)!;
  assert.equal(analysis.count, 5);
  assert.deepEqual(analysis.lifts.map((p) => p.label), ['Friends']);
  assert.deepEqual(analysis.lowers.map((p) => p.label).sort(), ['Sleep', 'Work']);
  assert.deepEqual(analysis.anger.map((p) => p.label).sort(), ['Sleep', 'Work']);
  const morning = analysis.byTimeOfDay.find((p) => p.id === 'morning')!;
  const night = analysis.byTimeOfDay.find((p) => p.id === 'night')!;
  assert.ok(morning.average > night.average);
  assert.equal(analysis.byPlace.find((p) => p.label === 'Outdoors')?.count, 3);
  assert.equal(analysis.recommendation.kind, 'watch', '40% sad: keep an eye on it');
  assert.equal(analysis.trend < 0, true);

  assert.equal(analyseMoods([...happy, entry({ value: 0 })], 0)!.recommendation.kind, 'counsellor', 'any Depressed check-in recommends a counsellor');
  assert.equal(analyseMoods(happy, 0)!.recommendation.kind, 'keep_going');
  assert.equal(moreCautious('keep_going', 'counsellor'), 'counsellor');
  assert.equal(moreCautious('watch', 'keep_going'), 'watch');
});

test('the on-device log keeps valid entries only, newest first', () => {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) },
  });
  const older = entry({ value: 0.1, at: '2026-12-01T09:00:00.000Z', note: 'kept here' });
  const newer = entry({ value: 0.9, at: '2026-12-02T09:00:00.000Z' });
  saveMoodLog([older, newer]);
  store.set('aaa-mood-log', `${store.get('aaa-mood-log')!.slice(0, -1)},{"id":1}]`);
  const log = loadMoodLog();
  assert.deepEqual(log.map((e: MoodEntry) => e.id), [newer.id, older.id]);
  assert.equal(log[1].note, 'kept here');

  const days = dailyAverages(log, 7, new Date('2026-12-02T18:00:00'));
  assert.equal(days.length, 7);
  assert.equal(days[6].value, 0.9);
  assert.equal(days[0].value, null);
});

test('reminders repeat inside the waking window and skip the night', () => {
  const schedule = parseSchedule({ everyMinutes: 240, fromMinute: 9 * 60, toMinute: 21 * 60, tzOffset: 0 })!;
  const at = (iso: string) => Date.parse(iso);
  assert.equal(nextReminderAt(schedule, at('2026-12-06T10:00:00Z')), at('2026-12-06T14:00:00Z'));
  assert.equal(nextReminderAt(schedule, at('2026-12-06T19:00:00Z')), at('2026-12-07T09:00:00Z'), 'after 21:00 waits for morning');
  assert.equal(nextReminderAt(schedule, at('2026-12-06T03:00:00Z')), at('2026-12-06T09:00:00Z'));
  const daily = parseSchedule({ everyMinutes: 1440, fromMinute: 20 * 60, toMinute: 21 * 60, tzOffset: -60 })!;
  // UTC+1: 20:00 local is 19:00 UTC.
  assert.equal(nextReminderAt(daily, at('2026-12-06T10:00:00Z')), at('2026-12-06T19:00:00Z'));
  assert.equal(parseSchedule({ everyMinutes: 7, fromMinute: 0, toMinute: 60, tzOffset: 0 }), null);
});

test('the check-in streak counts days in a row, and survives until today is logged', () => {
  const now = new Date(2026, 11, 8, 9, 0);
  const on = (day: number, hour = 10) => entry({ at: new Date(2026, 11, day, hour).toISOString() });
  assert.equal(checkInStreak([], now), 0);
  assert.equal(checkInStreak([on(7), on(6), on(6, 20), on(5)], now), 3, 'not logged today yet');
  assert.equal(checkInStreak([on(8, 8), on(7), on(5)], now), 2, 'a missed day breaks it');
  assert.equal(checkInStreak([on(4)], now), 0);
});

test('the in-app reminder shows when a check-in is due, and only then', () => {
  // Ghana is UTC+0, so tzOffset 0 and local time = UTC.
  const at = (hhmm: string) => Date.parse(`2026-12-11T${hhmm}:00Z`);
  const every4h = { everyMinutes: 240, fromMinute: 9 * 60, toMinute: 21 * 60 };
  const daily = { everyMinutes: 1440, fromMinute: 19 * 60, toMinute: 21 * 60 };
  const base = { tzOffset: 0 };
  // Reminders on, every 4 hours.
  assert.equal(checkInDue({ ...base, schedule: every4h, lastCheckInAt: at('09:30'), now: at('13:00') }), false, 'under 4 hours');
  assert.equal(checkInDue({ ...base, schedule: every4h, lastCheckInAt: at('09:30'), now: at('13:31') }), true, '4 hours later');
  assert.equal(checkInDue({ ...base, schedule: every4h, lastCheckInAt: at('09:30'), now: at('22:00') }), false, 'outside the waking window');
  assert.equal(checkInDue({ ...base, schedule: every4h, lastCheckInAt: null, now: at('10:00') }), true, 'reminders on, never checked in');
  assert.equal(checkInDue({ ...base, schedule: every4h, lastCheckInAt: at('09:30'), now: at('14:00'), snoozedUntil: at('15:00') }), false, 'snoozed');
  // Reminders on, once a day at 19:00.
  assert.equal(checkInDue({ ...base, schedule: daily, lastCheckInAt: at('12:00'), now: at('19:05') }), true, 'not since the window opened');
  assert.equal(checkInDue({ ...base, schedule: daily, lastCheckInAt: at('19:01'), now: at('19:30') }), false, 'already checked in tonight');
  // Reminders off: one gentle daily nudge for returning people only.
  assert.equal(checkInDue({ ...base, schedule: null, lastCheckInAt: null, now: at('12:00') }), false, 'first-time visitors are not nagged');
  assert.equal(checkInDue({ ...base, schedule: null, lastCheckInAt: Date.parse('2026-12-10T20:00:00Z'), now: at('12:00') }), true, 'not yet today');
  assert.equal(checkInDue({ ...base, schedule: null, lastCheckInAt: at('10:00'), now: at('12:00') }), false, 'already today');
  // "Later" brings it back at the next reminder time.
  assert.equal(snoozeUntil(every4h, 0, at('13:31')), at('17:31'));
  assert.equal(snoozeUntil(null, 0, at('12:00')), Date.parse('2026-12-12T09:00:00Z'));
});

test('every feeling on offer has a face for its chip', () => {
  for (const value of [0, levelValue(3), 1]) {
    for (const feeling of feelingsFor(value)) assert.ok(feelingEmoji(feeling), feeling);
  }
});
