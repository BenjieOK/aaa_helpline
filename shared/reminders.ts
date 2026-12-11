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

/**
 * In-app reminder: whether to show "time for a check-in" inside the app.
 *
 * - With reminders on: inside the waking window, once `everyMinutes` have
 *   passed since the last check-in ("Once a day": no check-in yet since the
 *   window opened today).
 * - With reminders off: people who have checked in before get one gentle
 *   nudge a day, 9:00–21:00, if they haven't checked in since 9:00.
 * - Never before `snoozedUntil` (set by "Later").
 * Returns false for someone who has never checked in and has no reminders.
 */
export function checkInDue(input: {
  schedule: Omit<ReminderSchedule, 'tzOffset'> | null;
  tzOffset: number;
  lastCheckInAt: number | null;
  now: number;
  snoozedUntil?: number;
}): boolean {
  const { tzOffset, lastCheckInAt, now } = input;
  if (input.snoozedUntil && now < input.snoozedUntil) return false;
  if (!input.schedule && lastCheckInAt === null) return false;
  const schedule = { ...(input.schedule ?? { everyMinutes: DAY, fromMinute: 9 * 60, toMinute: 21 * 60 }), tzOffset };
  const minute = localMinute(now, tzOffset);
  if (!inWindow(minute, schedule.fromMinute, schedule.toMinute)) return false;
  if (lastCheckInAt === null) return true;
  if (schedule.everyMinutes >= DAY) {
    const openedAt = Math.floor(now / MINUTE) * MINUTE - ((minute - schedule.fromMinute + DAY) % DAY) * MINUTE;
    return lastCheckInAt < openedAt;
  }
  return now - lastCheckInAt >= schedule.everyMinutes * MINUTE;
}

/** When "Later" should bring the reminder back: the next reminder time, or tomorrow's window for the daily nudge. */
export function snoozeUntil(schedule: Omit<ReminderSchedule, 'tzOffset'> | null, tzOffset: number, now: number): number {
  const full = { ...(schedule ?? { everyMinutes: DAY, fromMinute: 9 * 60, toMinute: 21 * 60 }), tzOffset };
  return nextReminderAt(full, now);
}

/* ── Email and WhatsApp reminders ──────────────────────────────────────────── */

/**
 * What someone asks for by email or WhatsApp: a daily check-in reminder at a
 * set time, a weekly summary on Sunday evening, or both.
 */
export type ContactPrefs = {
  daily: boolean;
  /** Minutes after local midnight for the daily reminder. */
  dailyMinute: number;
  weekly: boolean;
  /** Date.getTimezoneOffset() on the person's device. */
  tzOffset: number;
};

export type ContactChannel = 'email' | 'whatsapp';

/** The weekly summary goes out on Sunday at 18:00, the person's time. */
export const WEEKLY_DAY = 0;
export const WEEKLY_MINUTE = 18 * 60;

export function parseContactPrefs(raw: unknown): ContactPrefs | null {
  const value = raw as Partial<ContactPrefs> | null;
  if (typeof value !== 'object' || value === null) return null;
  const { daily, dailyMinute, weekly, tzOffset } = value;
  if (typeof daily !== 'boolean' || typeof weekly !== 'boolean' || (!daily && !weekly)) return null;
  if (!Number.isInteger(dailyMinute) || (dailyMinute as number) < 0 || (dailyMinute as number) >= DAY) return null;
  if (!Number.isInteger(tzOffset) || Math.abs(tzOffset as number) > 14 * 60) return null;
  return { daily, dailyMinute: dailyMinute as number, weekly, tzOffset: tzOffset as number };
}

/** The next daily reminder strictly after `now`. */
export const nextDailyAt = (minute: number, tzOffset: number, now: number) =>
  nextReminderAt({ everyMinutes: DAY, fromMinute: minute, toMinute: (minute + 60) % DAY, tzOffset }, now);

/** The next weekly summary (Sunday 18:00 local) strictly after `now`. */
export function nextWeeklyAt(tzOffset: number, now: number): number {
  let at = nextDailyAt(WEEKLY_MINUTE, tzOffset, now);
  // Local weekday of that moment: shift to local time, then read the UTC day.
  while (new Date(at - tzOffset * MINUTE).getUTCDay() !== WEEKLY_DAY) at += DAY * MINUTE;
  return at;
}

/**
 * A phone number as international digits (no +), or null. Numbers starting
 * with 0 are read as Ghanaian (024 123 4567 → 233241234567); others need
 * their country code (+44 7700 900123).
 */
export function normalisePhone(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 30) return null;
  const trimmed = raw.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) { /* already international */ }
  else if (digits.startsWith('00')) digits = digits.slice(2);
  else if (/^0\d{9}$/.test(digits)) digits = `233${digits.slice(1)}`;
  else if (!/^233\d{9}$/.test(digits)) return null;
  if (digits.startsWith('2330')) return null;
  if (digits.startsWith('233') && digits.length !== 12) return null;
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** "+233 24 *** 4567" or "be***@gmail.com": enough to recognise, not to read out in full. */
export function maskAddress(channel: ContactChannel, address: string): string {
  if (channel === 'whatsapp') return `+${address.slice(0, -7)} ${address.slice(-7, -4).replace(/\d/g, '*')} ${address.slice(-4)}`;
  const [name, domain] = address.split('@');
  return `${name.slice(0, 2)}***@${domain}`;
}
