/**
 * Check-in reminder schedule, shared by the browser and the server.
 *
 * A reminder repeats every `everyMinutes` but only inside the person's waking
 * window (`fromMinute`–`toMinute`, minutes after local midnight). "Once a day"
 * fires at the start of the window. Times are worked out in the person's local
 * time using their Date.getTimezoneOffset() (UTC = local + offset).
 */

export type ReminderSchedule = {
  everyMinutes: number;
  /** Start of the window, minutes after local midnight (e.g. 9:00 = 540). */
  fromMinute: number;
  /** End of the window, minutes after local midnight (e.g. 21:00 = 1260). */
  toMinute: number;
  /** Date.getTimezoneOffset() on the person's device. */
  tzOffset: number;
};

export const REMINDER_INTERVALS: { minutes: number; label: string }[] = [
  { minutes: 60, label: 'Every hour' },
  { minutes: 120, label: 'Every 2 hours' },
  { minutes: 180, label: 'Every 3 hours' },
  { minutes: 240, label: 'Every 4 hours' },
  { minutes: 360, label: 'Every 6 hours' },
  { minutes: 720, label: 'Twice a day' },
  { minutes: 1440, label: 'Once a day' },
];

export const DEFAULT_SCHEDULE: Omit<ReminderSchedule, 'tzOffset'> = { everyMinutes: 240, fromMinute: 9 * 60, toMinute: 21 * 60 };

const DAY = 1440;
const MINUTE = 60_000;

/** Validates a schedule from an untrusted source. */
export function parseSchedule(raw: unknown): ReminderSchedule | null {
  const value = raw as Partial<ReminderSchedule> | null;
  if (typeof value !== 'object' || value === null) return null;
  const { everyMinutes, fromMinute, toMinute, tzOffset } = value;
  if (!REMINDER_INTERVALS.some((option) => option.minutes === everyMinutes)) return null;
  const isMinute = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < DAY;
  if (!isMinute(fromMinute) || !isMinute(toMinute) || fromMinute === toMinute) return null;
  if (!Number.isInteger(tzOffset) || Math.abs(tzOffset as number) > 14 * 60) return null;
  return { everyMinutes: everyMinutes as number, fromMinute, toMinute, tzOffset: tzOffset as number };
}

/** Minutes after local midnight for a UTC timestamp. */
function localMinute(time: number, tzOffset: number): number {
  const local = Math.floor((time - tzOffset * MINUTE) / MINUTE);
  return ((local % DAY) + DAY) % DAY;
}

/** Whether a local minute is inside the window (the window may cross midnight, e.g. 22:00–02:00). */
function inWindow(minute: number, from: number, to: number): boolean {
  return from < to ? minute >= from && minute < to : minute >= from || minute < to;
}

/** The next time the window opens strictly after `time`. */
function nextWindowStart(time: number, schedule: ReminderSchedule): number {
  const minute = localMinute(time, schedule.tzOffset);
  const wait = (schedule.fromMinute - minute + DAY) % DAY || DAY;
  // Round to the start of that minute.
  return Math.floor(time / MINUTE) * MINUTE + wait * MINUTE;
}

/** When the next reminder after `now` should fire (ms since epoch). */
export function nextReminderAt(schedule: ReminderSchedule, now: number): number {
  if (schedule.everyMinutes >= DAY) return nextWindowStart(now, schedule);
  const candidate = now + schedule.everyMinutes * MINUTE;
  return inWindow(localMinute(candidate, schedule.tzOffset), schedule.fromMinute, schedule.toMinute)
    ? candidate
    : nextWindowStart(candidate - MINUTE, schedule);
}

/** "9:00" style label for minutes after midnight. */
export const minuteLabel = (minute: number) => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`;

/** Gentle, varied reminder wording. */
export const REMINDER_MESSAGES = [
  'How are you feeling right now? A 10-second check-in helps you notice patterns.',
  'Take a breath. How has the last few hours felt?',
  "Time for a quick check-in. There's no right answer.",
  'A moment for you: how are you doing?',
];
