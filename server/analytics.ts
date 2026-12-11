/**
 * Care Console analytics, computed from usage records (activity.ts) and
 * ratings (ratings.ts). Pure functions, so they can be tested without a
 * database.
 *
 * People: a person is their email when one is known (from any of their
 * records, on any device), otherwise their device. "Returning" people were
 * first seen before the period; "repeat" people used the service on two or
 * more different days in the period.
 *
 * Times are grouped by UTC day and hour, which is Ghana time.
 */
import { levelOf, MOOD_LEVELS } from '../shared/mood.js';
import type { Activity, ActivityKind } from './activity.js';
import type { Rating, RatingKind } from './ratings.js';
import type { RiskKind } from './safety.js';

export const TOPIC_LABELS: Record<string, string> = {
  stress: 'Stress or worry', low: 'Feeling low', sleep: "Can't sleep", relationships: 'Relationships & family',
  pressure: 'Work, school or money', grief: 'Grief or loss', vent: 'Just want to vent', counsellor: 'Find a counsellor / professional help',
};

const DAY_MS = 86_400_000;
const KINDS: ActivityKind[] = ['talk', 'chat', 'mood'];
const day = (iso: string) => iso.slice(0, 10);
const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const round = (value: number | null, places = 1) => (value === null ? null : Math.round(value * 10 ** places) / 10 ** places);

export type Session = {
  id: string; kind: ActivityKind; startedAt: string; durationSec: number;
  topic?: string; mood?: string; moodValue?: number; triggers?: string[]; turns?: number; counsellors?: number;
  risk?: RiskKind; rating?: number; comment?: string;
};

export type UserSummary = {
  id: string;
  email: string | null;
  label: string;
  firstSeen: string;
  lastSeen: string;
  sessions: number;
  activeDays: number;
  talk: number; chat: number; mood: number;
  talkSec: number;
  avgTalkSec: number | null;
  avgMood: number | null;
  avgRating: number | null;
  risk: number;
  isNew: boolean;
  isRepeat: boolean;
  history: Session[];
};

type Kpis = {
  users: number; newUsers: number; returningUsers: number; repeatUsers: number; repeatRate: number | null;
  identifiedUsers: number;
  sessions: number; talk: number; chat: number; mood: number;
  talkMinutes: number; avgTalkSec: number | null; medianTalkSec: number | null; avgChatSec: number | null;
  avgSessionsPerUser: number | null;
  avgMood: number | null; avgMoodLabel: string | null;
  ratingAvg: number | null; ratingCount: number;
  riskSessions: number; counsellorSuggestions: number; cameraShare: number | null;
};

export type Analytics = {
  period: { days: number | null; from: string | null; to: string };
  kpis: Kpis;
  previous: Pick<Kpis, 'users' | 'sessions' | 'talkMinutes' | 'avgTalkSec' | 'avgMood' | 'ratingAvg' | 'repeatRate'> | null;
  daily: { date: string; talk: number; chat: number; mood: number; users: number; avgMood: number | null }[];
  hourly: number[];
  weekday: number[];
  durations: { label: string; talk: number; chat: number }[];
  topics: { id: string; label: string; count: number }[];
  moodLevels: { label: string; count: number }[];
  triggers: { label: string; count: number; avgMood: number }[];
  places: { label: string; count: number; avgMood: number }[];
  ratings: Record<RatingKind, { count: number; avg: number | null; distribution: number[] }>;
  reviews: { kind: RatingKind; score: number; comment: string; at: string; user: string }[];
  risks: { kind: RiskKind; count: number }[];
  users: UserSummary[];
};

const DURATION_BUCKETS: [string, number][] = [['< 1 min', 60], ['1–3 min', 180], ['3–5 min', 300], ['5–10 min', 600], ['10–20 min', 1200], ['20+ min', Infinity]];

/** Works out who each record belongs to: their email if any record on that device had one, else the device. */
export function identify(activities: Activity[]): (a: { clientId?: string; email?: string }) => { id: string; email: string | null } {
  const deviceEmail = new Map<string, string>();
  // Oldest first, so the latest email on a device wins.
  for (const a of [...activities].sort((x, y) => x.startedAt.localeCompare(y.startedAt))) {
    if (a.email) deviceEmail.set(a.clientId, a.email);
  }
  return ({ clientId, email }) => {
    const known = email ?? (clientId ? deviceEmail.get(clientId) : undefined);
    if (known) return { id: `email:${known}`, email: known };
    return { id: `device:${clientId ?? 'unknown'}`, email: null };
  };
}

function kpisFor(records: Activity[], ratings: Rating[], who: ReturnType<typeof identify>, firstSeen: Map<string, string>, from: string | null): Kpis {
  const people = new Map<string, Set<string>>();
  for (const a of records) {
    const { id } = who(a);
    if (!people.has(id)) people.set(id, new Set());
    people.get(id)!.add(day(a.startedAt));
  }
  const users = people.size;
  const newUsers = [...people.keys()].filter((id) => !from || (firstSeen.get(id) ?? '') >= from).length;
  const repeatUsers = [...people.values()].filter((days) => days.size >= 2).length;
  const talks = records.filter((a) => a.kind === 'talk');
  const chats = records.filter((a) => a.kind === 'chat');
  const moods = records.filter((a) => a.kind === 'mood' && typeof a.moodValue === 'number');
  const talkDurations = talks.map((a) => a.durationSec);
  const avgMoodValue = avg(moods.map((a) => a.moodValue!));
  const ratingAvg = avg(ratings.map((r) => r.score));
  return {
    users,
    newUsers,
    returningUsers: users - newUsers,
    repeatUsers,
    repeatRate: users ? round((repeatUsers / users) * 100, 0) : null,
    identifiedUsers: [...people.keys()].filter((id) => id.startsWith('email:')).length,
    sessions: records.length,
    talk: talks.length,
    chat: chats.length,
    mood: records.filter((a) => a.kind === 'mood').length,
    talkMinutes: Math.round(talkDurations.reduce((a, b) => a + b, 0) / 60),
    avgTalkSec: round(avg(talkDurations), 0),
    medianTalkSec: round(median(talkDurations), 0),
    avgChatSec: round(avg(chats.map((a) => a.durationSec)), 0),
    avgSessionsPerUser: users ? round(records.length / users) : null,
    avgMood: round(avgMoodValue, 3),
    avgMoodLabel: avgMoodValue === null ? null : levelOf(avgMoodValue).label,
    ratingAvg: round(ratingAvg, 2),
    ratingCount: ratings.length,
    riskSessions: records.filter((a) => a.risk).length,
    counsellorSuggestions: talks.filter((a) => (a.counsellors ?? 0) > 0).length,
    cameraShare: talks.length ? round((talks.filter((a) => a.camera).length / talks.length) * 100, 0) : null,
  };
}

const ratingKind = (r: Rating): RatingKind => r.kind ?? 'talk';

/** All the numbers for the Care Console. `days` null means all time. */
export function computeAnalytics(activities: Activity[], ratings: Rating[], days: number | null, now = Date.now()): Analytics {
  const to = new Date(now).toISOString();
  const from = days ? new Date(now - days * DAY_MS).toISOString() : null;
  const previousFrom = days ? new Date(now - 2 * days * DAY_MS).toISOString() : null;
  const who = identify(activities);

  const firstSeen = new Map<string, string>();
  for (const a of activities) {
    const { id } = who(a);
    const seen = firstSeen.get(id);
    if (!seen || a.startedAt < seen) firstSeen.set(id, a.startedAt);
  }

  const inPeriod = activities.filter((a) => (!from || a.startedAt >= from) && a.startedAt <= to);
  const ratingsIn = ratings.filter((r) => (!from || r.at >= from) && r.at <= to);
  const kpis = kpisFor(inPeriod, ratingsIn, who, firstSeen, from);

  let previous: Analytics['previous'] = null;
  if (from && previousFrom) {
    const before = activities.filter((a) => a.startedAt >= previousFrom && a.startedAt < from);
    if (before.length) {
      const k = kpisFor(before, ratings.filter((r) => r.at >= previousFrom && r.at < from), who, firstSeen, previousFrom);
      previous = { users: k.users, sessions: k.sessions, talkMinutes: k.talkMinutes, avgTalkSec: k.avgTalkSec, avgMood: k.avgMood, ratingAvg: k.ratingAvg, repeatRate: k.repeatRate };
    }
  }

  // Daily series: every day in the period, including empty ones.
  const firstDay = from ?? (inPeriod.at(-1)?.startedAt ?? to);
  const daily: Analytics['daily'] = [];
  const dayIndex = new Map<string, number>();
  for (let t = Date.parse(day(firstDay)); t <= Date.parse(day(to)); t += DAY_MS) {
    const date = new Date(t).toISOString().slice(0, 10);
    dayIndex.set(date, daily.length);
    daily.push({ date, talk: 0, chat: 0, mood: 0, users: 0, avgMood: null });
  }
  const dayUsers = new Map<string, Set<string>>();
  const dayMoods = new Map<string, number[]>();
  const hourly = Array<number>(24).fill(0);
  const weekday = Array<number>(7).fill(0);
  for (const a of inPeriod) {
    const date = day(a.startedAt);
    const i = dayIndex.get(date);
    if (i !== undefined) daily[i][a.kind] += 1;
    if (!dayUsers.has(date)) dayUsers.set(date, new Set());
    dayUsers.get(date)!.add(who(a).id);
    if (a.kind === 'mood' && typeof a.moodValue === 'number') {
      if (!dayMoods.has(date)) dayMoods.set(date, []);
      dayMoods.get(date)!.push(a.moodValue);
    }
    const started = new Date(a.startedAt);
    hourly[started.getUTCHours()] += 1;
    weekday[(started.getUTCDay() + 6) % 7] += 1; // Monday first
  }
  for (const row of daily) {
    row.users = dayUsers.get(row.date)?.size ?? 0;
    row.avgMood = round(avg(dayMoods.get(row.date) ?? []), 3);
  }

  const durations = DURATION_BUCKETS.map(([label]) => ({ label, talk: 0, chat: 0 }));
  for (const a of inPeriod) {
    if (a.kind === 'mood') continue;
    const index = DURATION_BUCKETS.findIndex(([, max]) => a.durationSec < max);
    durations[index][a.kind] += 1;
  }

  const count = <T extends string>(values: T[]) => {
    const map = new Map<T, number>();
    for (const value of values) map.set(value, (map.get(value) ?? 0) + 1);
    return map;
  };
  const talks = inPeriod.filter((a) => a.kind === 'talk');
  const topicCounts = count(talks.map((a) => a.topic ?? 'none'));
  const topics = [...topicCounts].map(([id, n]) => ({ id, label: id === 'none' ? 'No topic picked' : TOPIC_LABELS[id] ?? id, count: n })).sort((a, b) => b.count - a.count);

  const moods = inPeriod.filter((a) => a.kind === 'mood' && typeof a.moodValue === 'number');
  const moodLevels = MOOD_LEVELS.map((level) => ({ label: level.label, count: moods.filter((a) => levelOf(a.moodValue!).label === level.label).length }));
  const byLabel = (pick: (a: Activity) => string[]) => {
    const map = new Map<string, number[]>();
    for (const a of moods) for (const label of pick(a)) {
      if (!map.has(label)) map.set(label, []);
      map.get(label)!.push(a.moodValue!);
    }
    return [...map].map(([label, values]) => ({ label, count: values.length, avgMood: round(avg(values), 3)! })).sort((a, b) => b.count - a.count);
  };

  const ratingsByKind = {} as Analytics['ratings'];
  for (const kind of KINDS) {
    const list = ratingsIn.filter((r) => ratingKind(r) === kind);
    ratingsByKind[kind] = { count: list.length, avg: round(avg(list.map((r) => r.score)), 2), distribution: [1, 2, 3, 4, 5].map((s) => list.filter((r) => r.score === s).length) };
  }
  const labelFor = (r: Rating) => {
    const person = who(r);
    return person.email ?? (r.clientId ? `Anonymous · device ${r.clientId.slice(-6)}` : 'Anonymous');
  };
  const reviews = ratingsIn
    .filter((r) => r.comment)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 100)
    .map((r) => ({ kind: ratingKind(r), score: r.score, comment: r.comment!, at: r.at, user: labelFor(r) }));

  const riskCounts = count(inPeriod.flatMap((a) => (a.risk ? [a.risk] : [])));
  const risks = [...riskCounts].map(([kind, n]) => ({ kind, count: n })).sort((a, b) => b.count - a.count);

  // People, with their session history (all time, so returning people show their earlier visits).
  const ratingById = new Map(ratings.map((r) => [r.sessionId, r]));
  const people = new Map<string, { email: string | null; records: Activity[] }>();
  for (const a of activities) {
    const person = who(a);
    if (!people.has(person.id)) people.set(person.id, { email: person.email, records: [] });
    people.get(person.id)!.records.push(a);
  }
  const users: UserSummary[] = [];
  for (const [id, { email, records }] of people) {
    const recent = records.filter((a) => !from || a.startedAt >= from);
    if (!recent.length) continue;
    const sorted = [...records].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const talkList = recent.filter((a) => a.kind === 'talk');
    const moodValues = recent.flatMap((a) => (typeof a.moodValue === 'number' ? [a.moodValue] : []));
    const scores = recent.flatMap((a) => { const r = ratingById.get(a.id); return r ? [r.score] : []; });
    const activeDays = new Set(recent.map((a) => day(a.startedAt))).size;
    users.push({
      id,
      email,
      label: email ?? `Anonymous · device ${id.slice(-6)}`,
      firstSeen: sorted.at(-1)!.startedAt,
      lastSeen: sorted[0].startedAt,
      sessions: recent.length,
      activeDays,
      talk: talkList.length,
      chat: recent.filter((a) => a.kind === 'chat').length,
      mood: recent.filter((a) => a.kind === 'mood').length,
      talkSec: talkList.reduce((sum, a) => sum + a.durationSec, 0),
      avgTalkSec: round(avg(talkList.map((a) => a.durationSec)), 0),
      avgMood: round(avg(moodValues), 3),
      avgRating: round(avg(scores), 1),
      risk: recent.filter((a) => a.risk).length,
      isNew: !from || sorted.at(-1)!.startedAt >= from,
      isRepeat: activeDays >= 2,
      history: sorted.slice(0, 100).map((a) => {
        const rating = ratingById.get(a.id);
        return {
          id: a.id, kind: a.kind, startedAt: a.startedAt, durationSec: a.durationSec, topic: a.topic ? TOPIC_LABELS[a.topic] ?? a.topic : undefined,
          mood: typeof a.moodValue === 'number' ? levelOf(a.moodValue).label : undefined, moodValue: a.moodValue, triggers: a.triggers,
          turns: a.turns, counsellors: a.counsellors, risk: a.risk, rating: rating?.score, comment: rating?.comment,
        };
      }),
    });
  }
  users.sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));

  return {
    period: { days, from, to },
    kpis,
    previous,
    daily,
    hourly,
    weekday,
    durations,
    topics,
    moodLevels,
    triggers: byLabel((a) => a.triggers ?? []).slice(0, 10),
    places: byLabel((a) => (a.place ? [a.place] : [])).slice(0, 8),
    ratings: ratingsByKind,
    reviews,
    risks,
    users: users.slice(0, 500),
  };
}

/** The aggregate facts for the AI summary: no emails, no device ids, comments shortened. */
export function summaryFacts(analytics: Analytics) {
  const { kpis, previous, period } = analytics;
  const busiestHour = analytics.hourly.indexOf(Math.max(...analytics.hourly));
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return {
    period: period.days ? `last ${period.days} days` : 'all time',
    kpis,
    previousPeriod: previous,
    busiestHourGhanaTime: kpis.sessions ? `${busiestHour}:00` : null,
    sessionsByWeekday: Object.fromEntries(days.map((d, i) => [d, analytics.weekday[i]])),
    durationBuckets: analytics.durations,
    topics: analytics.topics,
    moodLevels: analytics.moodLevels,
    triggers: analytics.triggers,
    places: analytics.places,
    ratings: analytics.ratings,
    riskFlags: analytics.risks,
    heavyUsers: analytics.users.filter((u) => u.sessions >= 5).length,
    usersWithRiskFlags: analytics.users.filter((u) => u.risk > 0).length,
    recentReviewComments: analytics.reviews.slice(0, 25).map((r) => ({ page: r.kind, score: r.score, comment: r.comment.slice(0, 240) })),
  };
}
