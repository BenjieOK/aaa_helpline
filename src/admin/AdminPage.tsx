/**
 * Care Console (/admin): sign-in, then five tabs.
 *
 * - Overview: key numbers against the previous period, an AI brief, and charts
 *   of activity, timing, session length, topics, mood and safety signals.
 * - People: everyone who used the service, by email when they gave one, with
 *   each session's time, length, topic or mood, and rating. CSV export.
 * - Feedback: ratings and reviews from Talk, chat and Mood.
 * - Waitlist: sign-ups for the AnyAdvice app, where they came from, what
 *   they want, and whether they used Talk or Mood. CSV export and removal.
 * - AI & voice: change the voice model, voice, text chat model and summary
 *   model. Saved on the server; new sessions use them straight away.
 * - System: configuration status and the launch checklist.
 *
 * Analytics come from usage records (server/activity.ts): times, lengths and
 * fixed facts, never conversation content or private notes.
 */
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { Analytics, UserSummary } from '../../server/analytics';
import type { AiSettings, ModelOptions } from '../../server/settings';
import type { WaitlistRow, WaitlistStats } from '../../server/waitlist';
import { WAITLIST_AGES, WAITLIST_FREQUENCY, WAITLIST_PAYMENT, WAITLIST_SOURCES, budgetLabel, interestLabel, formatLabel as waitlistFormatLabel, labelOf, licenceLabel } from '../../shared/waitlist';
import { countryName } from '../../shared/countries';
import { Countdown } from '../Waitlist';
import { levelOf, MOOD_LEVELS } from '../../shared/mood';
import { Icon, LogoLockup, ThemeToggle } from '../ui';
import { Bars, ChartCard, Columns, Line, type Series } from './charts';

type AdminStatus = {
  voiceConfigured: boolean;
  voiceModel: string;
  voiceName: string;
  nvidiaConfigured: boolean;
  textModel: string;
  emailConfigured: boolean;
  emailProvider: 'mailtrap' | 'smtp' | 'none';
  storage: 'supabase' | 'local';
  databaseOk: boolean | null;
  databaseError: string | null;
  syncAvailable: boolean;
  remindersEnabled: boolean;
  reminderCount: number | null;
  adminConfigured: boolean;
  sessionSecretConfigured: boolean;
};

type Brief = { headline: string; overview: string; highlights: string[]; watch: string[]; actions: string[]; at: string };
type SettingsResponse = { settings: AiSettings & { saved: boolean }; defaults: AiSettings; voices: { name: string; style: string }[]; models: ModelOptions; nimAvailable: boolean };

type Tab = 'overview' | 'people' | 'feedback' | 'waitlist' | 'ai' | 'system';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'overview', label: 'Overview', icon: 'insights' },
  { id: 'people', label: 'People', icon: 'group' },
  { id: 'feedback', label: 'Feedback', icon: 'reviews' },
  { id: 'waitlist', label: 'Waitlist', icon: 'rocket_launch' },
  { id: 'ai', label: 'AI & voice', icon: 'graphic_eq' },
  { id: 'system', label: 'System', icon: 'settings' },
];
const PERIODS: { value: string; label: string }[] = [
  { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: 'all', label: 'All time' },
];

const KIND_SERIES: Series[] = [
  { key: 'talk', label: 'Voice sessions', color: 'var(--series-talk)' },
  { key: 'chat', label: 'Text chats', color: 'var(--series-chat)' },
  { key: 'mood', label: 'Mood check-ins', color: 'var(--series-mood)' },
];
const KIND_LABEL = { talk: 'Voice session', chat: 'Text chat', mood: 'Mood check-in' } as const;
const KIND_ICON = { talk: 'graphic_eq', chat: 'chat', mood: 'mood' } as const;
const RISK_LABEL: Record<string, string> = { suicide: 'Suicidal thoughts', self_harm: 'Self-harm', harm_to_others: 'Harm to others', abuse: 'Abuse', medical: 'Medical emergency' };

const SHORT_LEVEL: Record<string, string> = { 'A little sad': 'Bit sad', 'A little happy': 'Bit happy', 'Very happy': 'V. happy' };
const minutes = (sec: number | null) => {
  if (sec === null) return '–';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
};
const hours = (min: number) => (min >= 120 ? `${(min / 60).toFixed(1)} h` : `${min} min`);
const dateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const moodName = (value: number | null) => (value === null ? '–' : levelOf(value).label);

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (response.status === 401) throw Object.assign(new Error('signed-out'), { signedOut: true });
  if (!response.ok) throw new Error(result.error || 'Something went wrong.');
  return result;
}

export function AdminPage() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [period, setPeriod] = useState('30');
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(false);

  const handle = (err: unknown) => {
    if ((err as { signedOut?: boolean }).signedOut) setSignedIn(false);
    else setError(err instanceof Error ? err.message : 'Something went wrong.');
  };

  const load = async (days = period) => {
    setLoading(true);
    setError('');
    try {
      const [nextStatus, analytics] = await Promise.all([
        api<AdminStatus>('/api/admin/status'),
        api<Analytics>(`/api/admin/analytics?days=${days}`).catch((err: unknown) => {
          if ((err as { signedOut?: boolean }).signedOut) throw err;
          setError(err instanceof Error ? err.message : 'Analytics could not be loaded.');
          return null;
        }),
      ]);
      setStatus(nextStatus);
      setData(analytics);
      setSignedIn(true);
    } catch (err) {
      handle(err);
      if (signedIn === null) setSignedIn(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const changePeriod = (value: string) => {
    setPeriod(value);
    void load(value);
  };

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
      setPassword('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    await fetch('/api/admin/logout', { method: 'POST' }).catch(() => undefined);
    setStatus(null);
    setData(null);
    setSignedIn(false);
  };

  return (
    <div className="admin-page">
      <header className="site-header admin-header">
        <LogoLockup suffix="Care Console" />
        <div className="header-actions">
          <a className="admin-link" href="/">Client view</a>
          <ThemeToggle />
        </div>
      </header>
      <main className={`admin-main ${signedIn ? 'is-wide' : ''}`}>
        {signedIn === null ? (
          <div className="admin-loading"><span className="spinner" /> Checking admin access…</div>
        ) : !signedIn ? (
          <section className="login-card">
            <div className="login-mark"><Icon>lock</Icon></div>
            <span className="eyebrow">ADMIN ACCESS</span>
            <h1>Welcome back.</h1>
            <p>Sign in to see how people use the service, read feedback and adjust the AI.</p>
            <form onSubmit={signIn}>
              <label htmlFor="admin-password">Admin password</label>
              <input autoComplete="current-password" id="admin-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
              {error && <p className="form-error" role="alert">{error}</p>}
              <button className="primary-button login-button" type="submit" disabled={busy || !password}>
                {busy ? 'Signing in…' : 'Sign in'} <Icon>arrow_forward</Icon>
              </button>
            </form>
            <p className="login-footnote">The admin password is set by the service owner on the server.</p>
          </section>
        ) : (
          <section className="admin-dashboard viz">
            <div className="admin-title-row">
              <div>
                <span className="eyebrow">CARE CONSOLE</span>
                <h1>{TABS.find((t) => t.id === tab)!.label}</h1>
                <p>{tab === 'waitlist' ? 'Everyone who has joined, newest first' : tab === 'ai' || tab === 'system' ? 'Service settings' : data ? `${data.period.days ? `Last ${data.period.days} days` : 'All time'} · updated ${dateTime(data.period.to)}` : 'Service insights and settings'}</p>
              </div>
              <div className="admin-actions">
                {(tab === 'overview' || tab === 'people' || tab === 'feedback') && (
                  <div className="segmented" role="radiogroup" aria-label="Period">
                    {PERIODS.map((p) => (
                      <button key={p.value} type="button" role="radio" aria-checked={period === p.value} className={period === p.value ? 'is-on' : ''} onClick={() => changePeriod(p.value)}>{p.label}</button>
                    ))}
                  </div>
                )}
                <button className="secondary-button" type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh">
                  <Icon>refresh</Icon><span className="hide-small">Refresh</span>
                </button>
                <button className="secondary-button" type="button" onClick={() => void signOut()}>
                  <Icon>logout</Icon><span className="hide-small">Sign out</span>
                </button>
              </div>
            </div>
            <nav className="admin-tabs" aria-label="Care Console sections">
              {TABS.map((t) => (
                <button key={t.id} type="button" className={tab === t.id ? 'is-on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
                  <Icon>{t.icon}</Icon>{t.label}
                </button>
              ))}
            </nav>
            {error && <p className="form-error admin-error" role="alert">{error}</p>}
            {loading && !data && !status && <div className="admin-loading"><span className="spinner" /> Loading…</div>}
            {tab === 'overview' && data && <Overview data={data} period={period} />}
            {tab === 'people' && data && <People data={data} period={period} />}
            {tab === 'feedback' && data && <Feedback data={data} />}
            {tab === 'waitlist' && <WaitlistPanel onSignedOut={() => setSignedIn(false)} />}
            {tab === 'ai' && <AiSettingsPanel onSignedOut={() => setSignedIn(false)} />}
            {tab === 'system' && status && <SystemPanel status={status} />}
          </section>
        )}
      </main>
      <footer className="site-footer"><span>AnyAdvice Helpline · Care Console</span><a href="/">Back to client view</a></footer>
    </div>
  );
}

// ── Overview ──────────────────────────────────────────────────────────────────

function Delta({ now, before, unit = '', invert = false, points = false }: { now: number | null; before: number | null | undefined; unit?: string; invert?: boolean; points?: boolean }) {
  if (now === null || before === null || before === undefined) return null;
  const diff = points ? now - before : before === 0 ? null : ((now - before) / before) * 100;
  if (diff === null || Math.abs(diff) < 0.5) return <span className="kpi-delta">No change</span>;
  const up = diff > 0;
  return (
    <span className={`kpi-delta ${(up !== invert) ? 'is-up' : 'is-down'}`}>
      <Icon>{up ? 'trending_up' : 'trending_down'}</Icon>
      {up ? '+' : '−'}{Math.abs(Math.round(diff))}{points ? unit : '%'} vs previous
    </span>
  );
}

function Kpi({ icon, label, value, detail, delta }: { icon: string; label: string; value: ReactNode; detail?: ReactNode; delta?: ReactNode }) {
  return (
    <article className="kpi">
      <span className="kpi-label"><Icon>{icon}</Icon>{label}</span>
      <strong className="kpi-value">{value}</strong>
      {detail && <span className="kpi-detail">{detail}</span>}
      {delta}
    </article>
  );
}

function Overview({ data, period }: { data: Analytics; period: string }) {
  const { kpis, previous } = data;
  const empty = kpis.sessions === 0;
  const weekly = data.daily.length > 120;
  const columns = useMemo(() => {
    if (!weekly) return data.daily.map((d) => ({ label: shortDate(d.date), tip: new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }), values: { talk: d.talk, chat: d.chat, mood: d.mood } }));
    const weeks: { label: string; tip: string; values: Record<string, number> }[] = [];
    data.daily.forEach((d, i) => {
      if (i % 7 === 0) weeks.push({ label: shortDate(d.date), tip: `Week of ${shortDate(d.date)}`, values: { talk: 0, chat: 0, mood: 0 } });
      const w = weeks.at(-1)!;
      w.values.talk += d.talk; w.values.chat += d.chat; w.values.mood += d.mood;
    });
    return weeks;
  }, [data.daily, weekly]);
  const moodLine = data.daily.map((d) => ({ label: shortDate(d.date), value: d.avgMood }));
  const moodTicks = [0, 2, 4, 7].map((i) => ({ value: i / 7, label: MOOD_LEVELS[i].label }));
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const ratingAll = kpis.ratingAvg;

  return (
    <div className="admin-overview">
      <AiBrief period={period} disabled={empty} />

      <div className="kpi-grid">
        <Kpi icon="group" label="People" value={kpis.users} detail={`${kpis.newUsers} new · ${kpis.returningUsers} returning`} delta={<Delta now={kpis.users} before={previous?.users} />} />
        <Kpi icon="replay" label="Repeat users" value={kpis.repeatRate === null ? '–' : `${kpis.repeatRate}%`} detail={`${kpis.repeatUsers} came back on another day`} delta={<Delta now={kpis.repeatRate} before={previous?.repeatRate} unit=" pts" points />} />
        <Kpi icon="forum" label="Sessions" value={kpis.sessions} detail={`${kpis.talk} voice · ${kpis.chat} chat · ${kpis.mood} check-ins`} delta={<Delta now={kpis.sessions} before={previous?.sessions} />} />
        <Kpi icon="schedule" label="Voice time" value={hours(kpis.talkMinutes)} detail={`${kpis.avgSessionsPerUser ?? '–'} sessions per person`} delta={<Delta now={kpis.talkMinutes} before={previous?.talkMinutes} />} />
        <Kpi icon="timer" label="Avg voice session" value={minutes(kpis.avgTalkSec)} detail={`Median ${minutes(kpis.medianTalkSec)} · chat ${minutes(kpis.avgChatSec)}`} delta={<Delta now={kpis.avgTalkSec} before={previous?.avgTalkSec} />} />
        <Kpi icon="mood" label="Average mood" value={kpis.avgMoodLabel ?? '–'} detail={kpis.mood ? `From ${kpis.mood} check-ins` : 'No check-ins yet'} delta={<Delta now={kpis.avgMood === null ? null : kpis.avgMood * 100} before={previous?.avgMood === null || previous?.avgMood === undefined ? null : previous.avgMood * 100} />} />
        <Kpi icon="star" label="Rating" value={ratingAll === null ? '–' : `${ratingAll.toFixed(1)} / 5`} detail={`${kpis.ratingCount} ${kpis.ratingCount === 1 ? 'rating' : 'ratings'}`} delta={<Delta now={ratingAll} before={previous?.ratingAvg} />} />
        <Kpi icon="health_and_safety" label="Crisis support shown" value={kpis.riskSessions} detail={kpis.talk ? `${kpis.counsellorSuggestions} voice sessions got counsellor suggestions` : 'Risk words detected'} />
      </div>
      <p className="admin-note"><Icon>badge</Icon>{kpis.identifiedUsers} of {kpis.users} people gave an email (for a session email or check-in backup). Others are counted by device.</p>

      <div className="viz-grid-2">
        <ChartCard
          className="is-wide"
          title={weekly ? 'Activity by week' : 'Activity by day'}
          subtitle="Voice sessions, text chats and mood check-ins"
          series={KIND_SERIES}
          empty={empty}
          table={{ columns: ['Date', 'Voice', 'Chat', 'Check-ins', 'People'], rows: data.daily.filter((d) => d.talk + d.chat + d.mood).map((d) => [shortDate(d.date), d.talk, d.chat, d.mood, d.users]) }}
        >
          <Columns data={columns} series={KIND_SERIES} height={240} />
        </ChartCard>

        <ChartCard
          title="When people come"
          subtitle="Sessions by hour of day, Ghana time"
          empty={empty}
          table={{ columns: ['Hour', 'Sessions'], rows: data.hourly.map((n, h) => [`${String(h).padStart(2, '0')}:00`, n]) }}
        >
          <Columns
            data={data.hourly.map((n, h) => ({ label: String(h).padStart(2, '0'), tip: `${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59`, values: { all: n } }))}
            series={[{ key: 'all', label: 'Sessions', color: 'var(--series-talk)' }]}
            xLabel={(label, i) => (i % 3 === 0 ? label : null)}
          />
        </ChartCard>

        <ChartCard
          title="Busiest days"
          subtitle="Sessions by day of the week"
          empty={empty}
          table={{ columns: ['Day', 'Sessions'], rows: data.weekday.map((n, i) => [days[i], n]) }}
        >
          <Columns data={data.weekday.map((n, i) => ({ label: days[i], values: { all: n } }))} series={[{ key: 'all', label: 'Sessions', color: 'var(--series-talk)' }]} />
        </ChartCard>

        <ChartCard
          title="How long sessions last"
          subtitle="Voice sessions and text chats by length"
          series={KIND_SERIES.slice(0, 2)}
          empty={kpis.talk + kpis.chat === 0}
          table={{ columns: ['Length', 'Voice', 'Chat'], rows: data.durations.map((d) => [d.label, d.talk, d.chat]) }}
        >
          <Columns data={data.durations.map((d) => ({ label: d.label, values: { talk: d.talk, chat: d.chat } }))} series={KIND_SERIES.slice(0, 2)} />
        </ChartCard>

        <ChartCard
          title="What people want to talk about"
          subtitle="Topic picked before a voice session"
          empty={!data.topics.length}
          table={{ columns: ['Topic', 'Sessions'], rows: data.topics.map((t) => [t.label, t.count]) }}
        >
          <Bars data={data.topics.map((t) => ({ label: t.label, value: t.count }))} color="var(--series-talk)" />
        </ChartCard>

        <ChartCard
          title="How people feel"
          subtitle="Mood check-ins by level"
          empty={!kpis.mood}
          table={{ columns: ['Level', 'Check-ins'], rows: data.moodLevels.map((m) => [m.label, m.count]) }}
        >
          <Columns
            data={data.moodLevels.map((m) => ({ label: SHORT_LEVEL[m.label] ?? m.label, tip: m.label, values: { all: m.count } }))}
            series={[{ key: 'all', label: 'Check-ins', color: 'var(--series-mood)' }]}
          />
        </ChartCard>

        <ChartCard
          title="Average mood over time"
          subtitle="Daily average of mood check-ins"
          empty={!kpis.mood}
          table={{ columns: ['Date', 'Average mood'], rows: data.daily.filter((d) => d.avgMood !== null).map((d) => [shortDate(d.date), moodName(d.avgMood)]) }}
        >
          <Line data={moodLine} color="var(--series-mood)" min={0} max={1} format={(v) => moodName(v)} yLabels={moodTicks} />
        </ChartCard>

        <ChartCard
          title="What's behind how people feel"
          subtitle="Most-picked triggers, with their average mood"
          empty={!data.triggers.length}
          table={{ columns: ['Trigger', 'Check-ins', 'Average mood'], rows: data.triggers.map((t) => [t.label, t.count, moodName(t.avgMood)]) }}
        >
          <Bars data={data.triggers.map((t) => ({ label: t.label, value: t.count, note: moodName(t.avgMood) }))} color="var(--series-mood)" />
        </ChartCard>

        <ChartCard
          title="Where people check in"
          subtitle="Places, with their average mood"
          empty={!data.places.length}
          table={{ columns: ['Place', 'Check-ins', 'Average mood'], rows: data.places.map((t) => [t.label, t.count, moodName(t.avgMood)]) }}
        >
          <Bars data={data.places.map((t) => ({ label: t.label, value: t.count, note: moodName(t.avgMood) }))} color="var(--series-mood)" />
        </ChartCard>
      </div>

      <section className="admin-panel safety-panel">
        <div className="panel-heading"><span className="panel-icon"><Icon>health_and_safety</Icon></span><div><h2>Safety signals</h2><p>Sessions where risk words were detected and crisis contacts were shown</p></div></div>
        {data.risks.length === 0 ? (
          <p className="ratings-empty">None in this period.</p>
        ) : (
          <>
            <Bars data={data.risks.map((r) => ({ label: RISK_LABEL[r.kind] ?? r.kind, value: r.count }))} color="var(--c-danger)" />
            <p className="admin-note"><Icon>info</Icon>Keyword checks miss some risk and flag some figures of speech. Review these flows with your clinical lead (docs/SAFEGUARDING.md). Conversations are not stored, so individual sessions can't be read.</p>
          </>
        )}
      </section>
    </div>
  );
}

function AiBrief({ period, disabled }: { period: string; disabled: boolean }) {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [state, setState] = useState<'idle' | 'loading'>('idle');
  const [error, setError] = useState('');
  useEffect(() => { setBrief(null); setError(''); }, [period]);

  const write = async () => {
    setState('loading');
    setError('');
    try {
      setBrief(await api<Brief>('/api/admin/analytics/summary', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ days: period }) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The summary could not be written.');
    } finally {
      setState('idle');
    }
  };

  return (
    <section className="ai-brief">
      <div className="ai-brief-head">
        <span className="panel-icon"><Icon>auto_awesome</Icon></span>
        <div>
          <h2>{brief ? brief.headline : 'AI summary'}</h2>
          <p>{brief ? `Written ${dateTime(brief.at)} from the numbers on this page. No emails or names are sent.` : 'Repeat users, session time, mood, feedback and safety, in plain words, with what to look at next.'}</p>
        </div>
        <button type="button" className="call-button ai-brief-button" onClick={() => void write()} disabled={disabled || state === 'loading'}>
          <Icon>{brief ? 'refresh' : 'auto_awesome'}</Icon>{state === 'loading' ? 'Writing…' : brief ? 'Rewrite' : 'Write summary'}
        </button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {disabled && !brief && <p className="admin-note"><Icon>info</Icon>The summary is available once there is some activity in this period.</p>}
      {brief && (
        <div className="ai-brief-body">
          <p className="ai-brief-overview">{brief.overview}</p>
          <div className="ai-brief-lists">
            {([['Going well', 'thumb_up', brief.highlights], ['Worth a look', 'visibility', brief.watch], ['Next steps', 'checklist', brief.actions]] as const).map(([title, icon, items]) => (
              items.length > 0 && (
                <div key={title}>
                  <h3><Icon>{icon}</Icon>{title}</h3>
                  <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
              )
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// ── People ────────────────────────────────────────────────────────────────────

type Filter = 'all' | 'repeat' | 'new' | 'email' | 'risk';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Everyone' }, { id: 'repeat', label: 'Repeat' }, { id: 'new', label: 'New' }, { id: 'email', label: 'With email' }, { id: 'risk', label: 'Crisis support shown' },
];
type Sort = 'last' | 'sessions' | 'talk';

function People({ data, period }: { data: Analytics; period: string }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('last');
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data.users.filter((u) => (!q || u.label.toLowerCase().includes(q))
      && (filter === 'all' || (filter === 'repeat' && u.isRepeat) || (filter === 'new' && u.isNew) || (filter === 'email' && u.email) || (filter === 'risk' && u.risk > 0)));
    return [...list].sort((a, b) => (sort === 'sessions' ? b.sessions - a.sessions : sort === 'talk' ? b.talkSec - a.talkSec : b.lastSeen.localeCompare(a.lastSeen)));
  }, [data.users, query, filter, sort]);

  return (
    <section className="admin-panel people-panel">
      <div className="people-tools">
        <label className="search-field">
          <Icon>search</Icon>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by email" aria-label="Search people by email" />
        </label>
        <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} aria-label="Sort people">
          <option value="last">Most recent</option>
          <option value="sessions">Most sessions</option>
          <option value="talk">Most voice time</option>
        </select>
        <a className="secondary-button" href={`/api/admin/sessions.csv?days=${period}`} download><Icon>download</Icon>Export CSV</a>
      </div>
      <div className="chip-row" role="radiogroup" aria-label="Filter people">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" role="radio" aria-checked={filter === f.id} className={`chip ${filter === f.id ? 'is-on' : ''}`} onClick={() => setFilter(f.id)}>{f.label}</button>
        ))}
      </div>
      <p className="admin-note"><Icon>info</Icon>{rows.length} {rows.length === 1 ? 'person' : 'people'}. Emails are as typed by the person and are not verified. Select a row to see each session.</p>
      {rows.length === 0 ? <p className="ratings-empty">No one matches.</p> : (
        <div className="people-table-wrap">
          <table className="people-table">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col" className="people-last">Last seen</th>
                <th scope="col" className="num">Sessions</th>
                <th scope="col" className="num">Voice time</th>
                <th scope="col" className="num hide-small">Avg session</th>
                <th scope="col" className="hide-small">Avg mood</th>
                <th scope="col" className="num hide-small">Rating</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => <PersonRow key={u.id} user={u} open={open === u.id} onToggle={() => setOpen(open === u.id ? null : u.id)} from={data.period.from} />)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function PersonRow({ user, open, onToggle, from }: { user: UserSummary; open: boolean; onToggle: () => void; from: string | null }) {
  const [all, setAll] = useState(false);
  const history = all ? user.history : user.history.slice(0, 10);
  return (
    <>
      <tr className={`person-row ${open ? 'is-open' : ''}`} onClick={onToggle}>
        <th scope="row">
          <button type="button" className="person-name" aria-expanded={open} onClick={(event) => { event.stopPropagation(); onToggle(); }}>
            <Icon>{open ? 'expand_less' : 'expand_more'}</Icon>
            <span>
              <strong>{user.label}</strong>
              <small>
                {user.isNew ? 'New' : 'Returning'}{user.isRepeat ? ` · ${user.activeDays} days active` : ''} · first seen {dateTime(user.firstSeen)}<span className="people-last-inline"> · last seen {dateTime(user.lastSeen)}</span>
                {user.risk > 0 && <em className="risk-tag"><Icon>health_and_safety</Icon>Crisis support ×{user.risk}</em>}
              </small>
            </span>
          </button>
        </th>
        <td className="people-last">{dateTime(user.lastSeen)}</td>
        <td className="num">{user.sessions}<small>{[user.talk && `${user.talk} voice`, user.chat && `${user.chat} chat`, user.mood && `${user.mood} mood`].filter(Boolean).join(' · ')}</small></td>
        <td className="num">{minutes(user.talkSec)}</td>
        <td className="num hide-small">{minutes(user.avgTalkSec)}</td>
        <td className="hide-small">{moodName(user.avgMood)}</td>
        <td className="num hide-small">{user.avgRating === null ? '–' : `${user.avgRating} ★`}</td>
      </tr>
      {open && (
        <tr className="person-history">
          <td colSpan={7}>
            <ol className="timeline">
              {history.map((s) => (
                <li key={s.id} className={from && s.startedAt < from ? 'is-before' : ''}>
                  <span className={`timeline-icon kind-${s.kind}`}><Icon>{KIND_ICON[s.kind]}</Icon></span>
                  <div>
                    <strong>{KIND_LABEL[s.kind]}</strong>
                    <span>{dateTime(s.startedAt)} · {minutes(s.durationSec)}</span>
                    <span className="timeline-facts">
                      {s.topic && <em>{s.topic}</em>}
                      {s.mood && <em>{s.mood}</em>}
                      {s.triggers?.map((t) => <em key={t}>{t}</em>)}
                      {s.turns !== undefined && s.kind !== 'mood' && <em>{s.turns} {s.kind === 'chat' ? 'messages' : 'turns'}</em>}
                      {!!s.counsellors && <em>{s.counsellors} counsellors suggested</em>}
                      {s.risk && <em className="risk-tag"><Icon>health_and_safety</Icon>{RISK_LABEL[s.risk]}</em>}
                      {s.rating && <em>{'★'.repeat(s.rating)}</em>}
                    </span>
                    {s.comment && <q>{s.comment}</q>}
                  </div>
                </li>
              ))}
            </ol>
            {user.history.length > history.length && (
              <button type="button" className="secondary-button timeline-more" onClick={() => setAll(true)}>
                <Icon>expand_more</Icon>Show all {user.history.length} sessions
              </button>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

// ── Feedback ──────────────────────────────────────────────────────────────────

function Feedback({ data }: { data: Analytics }) {
  const [kind, setKind] = useState<'all' | 'talk' | 'chat' | 'mood'>('all');
  const [score, setScore] = useState(0);
  const reviews = data.reviews.filter((r) => (kind === 'all' || r.kind === kind) && (!score || r.score === score));
  const cards: { kind: 'talk' | 'chat' | 'mood'; title: string; icon: string }[] = [
    { kind: 'talk', title: 'Voice sessions', icon: 'graphic_eq' },
    { kind: 'mood', title: 'Mood check-ins', icon: 'mood' },
    { kind: 'chat', title: 'Text chat', icon: 'chat' },
  ];
  return (
    <div className="feedback-admin">
      <div className="rating-cards">
        {cards.map((c) => {
          const r = data.ratings[c.kind];
          return (
            <section key={c.kind} className="admin-panel rating-card">
              <div className="panel-heading"><span className="panel-icon"><Icon>{c.icon}</Icon></span><div><h2>{c.title}</h2><p>{r.count} {r.count === 1 ? 'rating' : 'ratings'}</p></div></div>
              {r.count === 0 ? <p className="ratings-empty">No ratings yet.</p> : (
                <>
                  <div className="ratings-headline"><strong>{r.avg?.toFixed(1)}</strong><span>out of 5</span></div>
                  <div className="ratings-bars">
                    {[5, 4, 3, 2, 1].map((s) => (
                      <div key={s}>
                        <span>{s} <Icon>star</Icon></span>
                        <span className="bar"><span style={{ width: `${(r.distribution[s - 1] / r.count) * 100}%` }} /></span>
                        <span>{r.distribution[s - 1]}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          );
        })}
      </div>
      <section className="admin-panel">
        <div className="panel-heading"><span className="panel-icon"><Icon>reviews</Icon></span><div><h2>Reviews</h2><p>Comments people left with their rating</p></div></div>
        <div className="people-tools">
          <select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)} aria-label="Filter reviews by page">
            <option value="all">All pages</option><option value="talk">Voice sessions</option><option value="mood">Mood check-ins</option><option value="chat">Text chat</option>
          </select>
          <select value={score} onChange={(event) => setScore(Number(event.target.value))} aria-label="Filter reviews by stars">
            <option value={0}>All ratings</option>{[5, 4, 3, 2, 1].map((s) => <option key={s} value={s}>{s} stars</option>)}
          </select>
        </div>
        {reviews.length === 0 ? <p className="ratings-empty">No reviews match.</p> : (
          <ul className="review-list">
            {reviews.map((r) => (
              <li key={`${r.at}-${r.user}`}>
                <div className="review-meta">
                  <span className="review-stars" aria-label={`${r.score} out of 5`}>{'★'.repeat(r.score)}<span>{'★'.repeat(5 - r.score)}</span></span>
                  <span className={`review-kind kind-${r.kind}`}>{KIND_LABEL[r.kind]}</span>
                  <span>{dateTime(r.at)}</span>
                </div>
                <p>{r.comment}</p>
                <small>{r.user}</small>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// ── AI & voice settings ───────────────────────────────────────────────────────

function ModelSelect({ id, label, hint, value, options, onChange }: { id: string; label: string; hint: string; value: string; options: string[]; onChange: (value: string) => void }) {
  const known = options.includes(value);
  const [custom, setCustom] = useState(!known);
  return (
    <div className="setting-field">
      <label htmlFor={id}>{label}</label>
      <p>{hint}</p>
      <select
        id={id}
        value={custom ? '__custom' : value}
        onChange={(event) => {
          if (event.target.value === '__custom') return setCustom(true);
          setCustom(false);
          onChange(event.target.value);
        }}
      >
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
        <option value="__custom">Other model…</option>
      </select>
      {custom && <input type="text" value={value} onChange={(event) => onChange(event.target.value)} placeholder="e.g. gemini-2.5-flash" aria-label={`${label}: model name`} />}
    </div>
  );
}

function AiSettingsPanel({ onSignedOut }: { onSignedOut: () => void }) {
  const [info, setInfo] = useState<SettingsResponse | null>(null);
  const [draft, setDraft] = useState<AiSettings | null>(null);
  const [state, setState] = useState<'idle' | 'saving'>('idle');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const result = await api<SettingsResponse>('/api/admin/settings');
      setInfo(result);
      setDraft(result.settings);
    } catch (err) {
      if ((err as { signedOut?: boolean }).signedOut) onSignedOut();
      else setError(err instanceof Error ? err.message : 'Settings could not be loaded.');
    }
  };
  useEffect(() => { void load(); }, []);

  if (!info || !draft) return error ? <p className="form-error" role="alert">{error}</p> : <div className="admin-loading"><span className="spinner" /> Loading settings…</div>;

  const set = (patch: Partial<AiSettings>) => { setDraft({ ...draft, ...patch }); setMessage(''); };
  const changed = (['liveModel', 'voiceName', 'textProvider', 'textModel', 'nimModel', 'insightsModel'] as const).some((k) => draft[k] !== info.settings[k]);
  const withCurrent = (list: string[], value: string) => (list.includes(value) ? list : [value, ...list]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setState('saving');
    setError('');
    try {
      const { settings } = await api<{ settings: AiSettings & { saved: boolean } }>('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveModel: draft.liveModel, voiceName: draft.voiceName, textProvider: draft.textProvider, textModel: draft.textModel, nimModel: draft.nimModel, insightsModel: draft.insightsModel }),
      });
      setInfo({ ...info, settings });
      setDraft(settings);
      setMessage('Saved. New sessions use these settings now.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Settings could not be saved.');
    } finally {
      setState('idle');
    }
  };

  const reset = async () => {
    setError('');
    try {
      const { settings } = await api<{ settings: AiSettings & { saved: boolean } }>('/api/admin/settings', { method: 'DELETE' });
      setInfo({ ...info, settings });
      setDraft(settings);
      setMessage('Back to the server defaults.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Settings could not be reset.');
    }
  };

  const voice = info.voices.find((v) => v.name === draft.voiceName);
  return (
    <form className="settings-form" onSubmit={save}>
      <section className="admin-panel">
        <div className="panel-heading"><span className="panel-icon"><Icon>graphic_eq</Icon></span><div><h2>Voice sessions</h2><p>The Gemini Live model and the voice Ayuda speaks with</p></div></div>
        <div className="settings-grid">
          <ModelSelect id="live-model" label="Voice model" hint="Must support live audio. Listed from your Google API key." value={draft.liveModel} options={withCurrent(info.models.live, draft.liveModel)} onChange={(liveModel) => set({ liveModel })} />
          <div className="setting-field">
            <label htmlFor="voice-name">Voice</label>
            <p>How Ayuda sounds. Warm, gentle and soft voices suit this service best.</p>
            <select id="voice-name" value={draft.voiceName} onChange={(event) => set({ voiceName: event.target.value })}>
              {info.voices.map((v) => <option key={v.name} value={v.name}>{v.name} · {v.style}</option>)}
            </select>
            {voice && <span className="setting-badge"><Icon>record_voice_over</Icon>{voice.name} sounds {voice.style.toLowerCase()}</span>}
          </div>
        </div>
      </section>

      <section className="admin-panel">
        <div className="panel-heading"><span className="panel-icon"><Icon>chat</Icon></span><div><h2>Text chat and summaries</h2><p>"Type instead" chat, mood summaries and this console's AI summary</p></div></div>
        <div className="settings-grid">
          <div className="setting-field">
            <label htmlFor="text-provider">Text chat provider</label>
            <p>NVIDIA needs NIM_API_KEY on the server.</p>
            <select id="text-provider" value={draft.textProvider} onChange={(event) => set({ textProvider: event.target.value as AiSettings['textProvider'] })}>
              <option value="gemini">Google Gemini</option>
              <option value="nim" disabled={!info.nimAvailable}>NVIDIA NIM{info.nimAvailable ? '' : ' (not set up)'}</option>
            </select>
          </div>
          {draft.textProvider === 'gemini' ? (
            <ModelSelect id="text-model" label="Text chat model" hint="Gemini model for the text chat." value={draft.textModel} options={withCurrent(info.models.text, draft.textModel)} onChange={(textModel) => set({ textModel })} />
          ) : (
            <div className="setting-field">
              <label htmlFor="nim-model">NVIDIA model</label>
              <p>Model id from build.nvidia.com.</p>
              <input id="nim-model" type="text" value={draft.nimModel} onChange={(event) => set({ nimModel: event.target.value })} />
            </div>
          )}
          <ModelSelect id="insights-model" label="Summary model" hint="Writes mood summaries for people and the AI summary here." value={draft.insightsModel} options={withCurrent(info.models.text, draft.insightsModel)} onChange={(insightsModel) => set({ insightsModel })} />
        </div>
      </section>

      <p className="admin-note"><Icon>info</Icon>
        {info.models.source === 'google' ? 'Model lists come from your Google API key.' : 'Showing a default model list (Google could not be reached).'}
        {' '}Ayuda's instructions are not changed here: they need clinical sign-off (docs/AI-COMPANION.md). After changing a model, run the safety scenarios in docs/TESTING.md.
        {info.settings.updatedAt && ` Last saved ${dateTime(info.settings.updatedAt)}.`}
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="form-ok" role="status"><Icon>check_circle</Icon>{message}</p>}
      <div className="settings-actions">
        <button type="button" className="secondary-button" onClick={() => void reset()} disabled={!info.settings.saved}>
          <Icon>restart_alt</Icon>Use server defaults
        </button>
        <button type="submit" className="call-button" disabled={!changed || state === 'saving'}>
          <Icon>save</Icon>{state === 'saving' ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}

// ── System ────────────────────────────────────────────────────────────────────

function StatusCard({ title, detail, ok, icon }: { title: string; detail: string; ok: boolean; icon: string }) {
  return (
    <article className="status-card">
      <span className="status-icon"><Icon>{icon}</Icon></span>
      <div><h2>{title}</h2><p>{detail}</p></div>
      <span className={`status-pill ${ok ? 'good' : 'warn'}`}><span />{ok ? 'Ready' : 'Action needed'}</span>
    </article>
  );
}

function SystemPanel({ status }: { status: AdminStatus }) {
  return (
    <>
      <div className="status-grid">
        <StatusCard title="Voice calls (Gemini Live)" detail={status.voiceConfigured ? `${status.voiceModel} · voice ${status.voiceName}` : 'API key not set'} ok={status.voiceConfigured} icon="graphic_eq" />
        <StatusCard title="Text chat" detail={status.textModel} ok={status.voiceConfigured || status.nvidiaConfigured} icon="chat" />
        <StatusCard title="Session emails" detail={status.emailProvider === 'mailtrap' ? 'Sending with Mailtrap' : status.emailProvider === 'smtp' ? 'Sending with SMTP' : 'No provider · dev outbox only'} ok={status.emailConfigured} icon="mail" />
        <StatusCard title="Admin sign-in" detail={status.adminConfigured && status.sessionSecretConfigured ? 'Protected and configured' : 'Configuration incomplete'} ok={status.adminConfigured && status.sessionSecretConfigured} icon="admin_panel_settings" />
        <StatusCard
          title="Data storage"
          detail={status.storage === 'local'
            ? 'Local files · lost on restart. Set up Supabase'
            : status.databaseOk ? `Supabase connected${status.syncAvailable ? ' · check-in sync on' : ' · sync off (no publishable key)'}` : `Problem: ${status.databaseError ?? 'unknown'}. Run the migrations in supabase/migrations`}
          ok={status.storage === 'supabase' && status.databaseOk === true}
          icon="database"
        />
        <StatusCard title="Check-in reminders" detail={status.remindersEnabled ? `Push on · ${status.reminderCount ?? '?'} ${status.reminderCount === 1 ? 'device' : 'devices'}` : 'Push keys not set'} ok={status.remindersEnabled} icon="notifications_active" />
      </div>
      <section className="admin-panel">
        <div className="panel-heading"><span className="panel-icon"><Icon>privacy_tip</Icon></span><div><h2>What is stored</h2><p>For your privacy notice and data protection records</p></div></div>
        <div className="settings-line"><span>Conversations</span><strong>Not stored · voice, video and messages pass through Google only</strong></div>
        <div className="settings-line"><span>Usage records</span><strong>Time, length, topic, mood level, triggers, risk flag · no content</strong></div>
        <div className="settings-line"><span>Email addresses</span><strong>Only when given by the person · linked to their sessions</strong></div>
        <div className="settings-line"><span>Private notes</span><strong>Stay on the device · never uploaded</strong></div>
        <div className="settings-line"><span>Ratings and reviews</span><strong>Score and comment, linked to the session</strong></div>
      </section>
      <section className="admin-panel checklist-panel">
        <div className="panel-heading"><span className="panel-icon"><Icon>checklist</Icon></span><div><h2>Before going live</h2><p>See docs/TODO.md for the full list</p></div></div>
        <ul className="checklist">
          <li><Icon>check_circle</Icon><span><strong>Legal and clinical review.</strong> A Ghanaian lawyer reviews the policy; a licensed clinician reviews Ayuda's guide and the safety scenarios.</span></li>
          <li><Icon>check_circle</Icon><span><strong>Data protection.</strong> Register with the Data Protection Commission and complete an impact assessment: usage records linked to an email are health-related personal data.</span></li>
          <li><Icon>check_circle</Icon><span><strong>Keep keys private.</strong> Store Gemini, Mailtrap/SMTP, Supabase and admin secrets in your host's secret manager.</span></li>
          <li><Icon>check_circle</Icon><span><strong>Replace the demo directory.</strong> Load verified, licensed professionals before launch.</span></li>
        </ul>
      </section>
    </>
  );
}

// ── Waitlist ──────────────────────────────────────────────────────────────────

const ROLE_SERIES: Series[] = [
  { key: 'client', label: 'Looking for support', color: 'var(--series-talk)' },
  { key: 'professional', label: 'Counsellors & therapists', color: 'var(--series-chat)' },
];
type WaitlistFilter = 'all' | 'client' | 'professional' | 'used' | 'details';
const WAITLIST_FILTERS: { id: WaitlistFilter; label: string }[] = [
  { id: 'all', label: 'Everyone' },
  { id: 'client', label: 'Looking for support' },
  { id: 'professional', label: 'Professionals' },
  { id: 'used', label: 'Used Talk or Mood' },
  { id: 'details', label: 'Took the survey' },
];
const share = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '–');
const COUNT_SERIES: Series[] = [{ key: 'n', label: 'People', color: 'var(--series-talk)' }];
const FEE_SERIES: Series[] = [{ key: 'n', label: 'Professionals', color: 'var(--series-chat)' }];
type WaitlistData = WaitlistStats & { launchAt: string | null; countStart: number };

/** A survey row's answers in one line, for the table. */
function surveyLine(e: WaitlistRow) {
  return [
    ...e.interests.map(interestLabel),
    ...e.formats.map(waitlistFormatLabel),
    e.frequency && labelOf(WAITLIST_FREQUENCY, e.frequency),
    e.payment && labelOf(WAITLIST_PAYMENT, e.payment),
    e.budget && `${budgetLabel(e.budget)}${e.role === 'professional' ? ' fee' : ''}`,
    e.age && `Age ${labelOf(WAITLIST_AGES, e.age)}`,
  ].filter(Boolean).join(' · ');
}

/**
 * The launch date for the countdown on the waitlist. Ghana keeps GMT all year,
 * so the time typed here is read as UTC.
 */
function LaunchSetting({ launchAt, onSaved, onSignedOut }: { launchAt: string | null; onSaved: (launchAt: string | null) => void; onSignedOut: () => void }) {
  const [value, setValue] = useState(launchAt ? launchAt.slice(0, 16) : '');
  const [state, setState] = useState<'idle' | 'saving'>('idle');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const saved = launchAt ? launchAt.slice(0, 16) : '';
  const preview = value ? `${value}:00.000Z` : null;

  const save = async (next: string | null) => {
    setState('saving');
    setError('');
    setMessage('');
    try {
      const result = await api<{ launchAt: string | null }>('/api/admin/waitlist/launch', { method: 'PUT', body: JSON.stringify({ launchAt: next }) });
      setValue(result.launchAt ? result.launchAt.slice(0, 16) : '');
      onSaved(result.launchAt);
      setMessage(result.launchAt ? 'Saved. The countdown is live on the waitlist.' : 'Cleared. The waitlist says "Launch date coming soon".');
    } catch (err) {
      if ((err as { signedOut?: boolean }).signedOut) onSignedOut();
      else setError(err instanceof Error ? err.message : 'Could not save the launch date.');
    } finally {
      setState('idle');
    }
  };

  return (
    <section className="admin-panel launch-panel">
      <div className="panel-heading"><span className="panel-icon"><Icon>event</Icon></span><div><h2>Launch date</h2><p>Drives the countdown on the waitlist form, page and emails</p></div></div>
      <div className="launch-body">
        <form className="setting-field" onSubmit={(event) => { event.preventDefault(); void save(preview); }}>
          <label htmlFor="launch-at">Launch date and time (Ghana, GMT)</label>
          <p>Leave empty to show "Launch date coming soon" instead of a countdown.</p>
          <input id="launch-at" type="datetime-local" value={value} min="2020-01-01T00:00" max="2100-01-01T00:00" onChange={(event) => setValue(event.target.value)} />
          <div className="launch-actions">
            <button type="button" className="secondary-button" onClick={() => void save(null)} disabled={state === 'saving' || !launchAt}><Icon>event_busy</Icon>Clear</button>
            <button type="submit" className="call-button" disabled={state === 'saving' || value === saved}><Icon>save</Icon>{state === 'saving' ? 'Saving…' : 'Save date'}</button>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          {message && <p className="form-ok" role="status"><Icon>check_circle</Icon>{message}</p>}
        </form>
        <div className="launch-preview" aria-label="Preview">
          <small>{value === saved ? 'What people see' : 'Preview (not saved yet)'}</small>
          <Countdown launchAt={preview} />
        </div>
      </div>
    </section>
  );
}

function WaitlistPanel({ onSignedOut }: { onSignedOut: () => void }) {
  const [data, setData] = useState<WaitlistData | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<WaitlistFilter>('all');
  const [all, setAll] = useState(false);

  const load = async () => {
    setError('');
    try {
      setData(await api<WaitlistData>('/api/admin/waitlist'));
    } catch (err) {
      if ((err as { signedOut?: boolean }).signedOut) onSignedOut();
      else setError(err instanceof Error ? err.message : 'The waitlist could not be loaded.');
    }
  };
  useEffect(() => { void load(); }, []);

  const rows = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.entries.filter((e) => (!q || `${e.name} ${e.email} ${e.phone ?? ''} ${countryName(e.country)}`.toLowerCase().includes(q))
      && (filter === 'all' || e.role === filter || (filter === 'used' && e.usedApp) || (filter === 'details' && Boolean(e.surveyAt || e.interests.length || e.formats.length))));
  }, [data, query, filter]);

  const remove = async (entry: WaitlistRow) => {
    if (!window.confirm(`Remove ${entry.email} from the waitlist? This can't be undone.`)) return;
    try {
      await api(`/api/admin/waitlist?email=${encodeURIComponent(entry.email)}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove.');
    }
  };

  if (error && !data) return <p className="form-error admin-error" role="alert">{error}</p>;
  if (!data) return <div className="admin-loading"><span className="spinner" /> Loading the waitlist…</div>;

  const empty = data.total === 0;
  const weekly = data.daily.length > 45;
  const columns = weekly
    ? data.daily.reduce<{ label: string; tip: string; values: Record<string, number> }[]>((weeks, d, i) => {
      if (i % 7 === 0) weeks.push({ label: shortDate(d.date), tip: `Week of ${shortDate(d.date)}`, values: { client: 0, professional: 0 } });
      weeks.at(-1)!.values.client += d.client;
      weeks.at(-1)!.values.professional += d.professional;
      return weeks;
    }, [])
    : data.daily.map((d) => ({ label: shortDate(d.date), tip: new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }), values: { client: d.client, professional: d.professional } }));
  const shown = all ? rows : rows.slice(0, 50);

  return (
    <div className="admin-overview">
      {error && <p className="form-error admin-error" role="alert">{error}</p>}
      <div className="kpi-grid">
        <Kpi icon="rocket_launch" label="On the waitlist" value={data.total} detail={`${data.last7} joined in the last 7 days`} delta={<Delta now={data.last7} before={data.previous7} />} />
        <Kpi icon="favorite" label="Looking for support" value={data.clients} detail={`${share(data.clients, data.total)} of sign-ups`} />
        <Kpi icon="badge" label="Counsellors & therapists" value={data.professionals} detail={`${data.licence.find((l) => l.key === 'registered')?.count ?? 0} say they're registered`} />
        <Kpi icon="graphic_eq" label="Used Talk or Mood" value={share(data.usedApp, data.total)} detail={`${data.usedApp} of ${data.total} on this device or email`} />
        <Kpi icon="checklist" label="Took the survey" value={share(data.withDetails, data.total)} detail={`${data.withDetails} told us what they want`} />
        <Kpi icon="call" label="Gave a phone number" value={share(data.withPhone, data.total)} detail={`${data.withPhone} can get a text or WhatsApp`} />
      </div>
      <p className="admin-note"><Icon>info</Icon>Everyone here ticked a box to hear about early access. Emails are as typed and not verified. "Leave the waitlist" in their email removes them here.
        {data.countStart > 0 && ` The public count and queue places start at ${data.countStart} (WAITLIST_COUNT_START), so the first sign-up saw #${data.countStart + 1}. Figures here are real sign-ups; # in the table is the place each person was told.`}</p>

      <LaunchSetting launchAt={data.launchAt} onSaved={(launchAt) => setData({ ...data, launchAt })} onSignedOut={onSignedOut} />

      <div className="viz-grid-2">
        <ChartCard
          className="is-wide"
          title={weekly ? 'Sign-ups by week' : 'Sign-ups by day'}
          subtitle="People looking for support, and professionals"
          series={ROLE_SERIES}
          empty={empty}
          table={{ columns: ['Date', 'Looking for support', 'Professionals'], rows: data.daily.filter((d) => d.client + d.professional).map((d) => [shortDate(d.date), d.client, d.professional]) }}
        >
          <Columns data={columns} series={ROLE_SERIES} height={220} />
        </ChartCard>
        <ChartCard title="Where people joined" subtitle="The page or prompt they signed up from" empty={empty} table={{ columns: ['Source', 'Sign-ups'], rows: data.sources.map((c) => [c.label, c.count]) }}>
          <Bars data={data.sources.map((c) => ({ label: c.label, value: c.count, note: share(c.count, data.total) }))} color="var(--series-talk)" />
        </ChartCard>
        <ChartCard title="Where people are" subtitle="Country they chose when joining" empty={empty} table={{ columns: ['Country', 'Sign-ups'], rows: data.countries.map((c) => [c.label, c.count]) }}>
          <Bars data={data.countries.slice(0, 8).map((c) => ({ label: c.label, value: c.count, note: share(c.count, data.total) }))} color="var(--series-mood)" />
        </ChartCard>
        <ChartCard title="What people want help with" subtitle="From people looking for support who added preferences" empty={!data.interests.length} table={{ columns: ['Topic', 'People'], rows: data.interests.map((c) => [c.label, c.count]) }}>
          <Bars data={data.interests.map((c) => ({ label: c.label, value: c.count }))} color="var(--series-mood)" />
        </ChartCard>
        <ChartCard title="How they'd like to meet" subtitle="Chat, voice or video" empty={!data.formats.length} table={{ columns: ['Format', 'People'], rows: data.formats.map((c) => [c.label, c.count]) }}>
          <Bars data={data.formats.map((c) => ({ label: c.label, value: c.count }))} color="var(--series-talk)" />
        </ChartCard>
        {data.professionals > 0 && (
          <ChartCard title="Professionals' registration" subtitle="As they told us; verify before onboarding" empty={!data.licence.length} table={{ columns: ['Status', 'People'], rows: data.licence.map((c) => [c.label, c.count]) }}>
            <Bars data={data.licence.map((c) => ({ label: c.label, value: c.count }))} color="var(--series-chat)" />
          </ChartCard>
        )}
      </div>

      <h2 className="admin-section-title">Survey answers</h2>
      <div className="kpi-grid">
        <Kpi icon="payments" label="Typical budget" value={data.medianBudget ? budgetLabel(data.medianBudget) : '–'} detail="Median per session, people looking for support" />
        <Kpi icon="sell" label="Typical fee" value={data.medianFee ? budgetLabel(data.medianFee) : '–'} detail="Median per session, professionals" />
        <Kpi icon="sticky_note_2" label="Left a note" value={data.notes.length} detail="Read them below" />
      </div>
      <div className="viz-grid-2">
        <ChartCard title="What people would pay per session" subtitle="People looking for support, by GH₵50 step" series={COUNT_SERIES} empty={!data.budgets.some((c) => c.count)} table={{ columns: ['Budget', 'People'], rows: data.budgets.filter((c) => c.count).map((c) => [c.label, c.count]) }}>
          <Columns data={data.budgets.map((c) => ({ label: c.label.replace('GH₵', ''), tip: c.label, values: { n: c.count } }))} series={COUNT_SERIES} height={200} />
        </ChartCard>
        <ChartCard title="How they'd like to pay" subtitle="People looking for support" empty={!data.payment.length} table={{ columns: ['Option', 'People'], rows: data.payment.map((c) => [c.label, c.count]) }}>
          <Bars data={data.payment.map((c) => ({ label: c.label, value: c.count }))} color="var(--series-talk)" />
        </ChartCard>
        <ChartCard title="How often they'd meet" subtitle="People looking for support" empty={!data.frequency.length} table={{ columns: ['Frequency', 'People'], rows: data.frequency.map((c) => [c.label, c.count]) }}>
          <Bars data={data.frequency.map((c) => ({ label: c.label, value: c.count }))} color="var(--series-mood)" />
        </ChartCard>
        <ChartCard title="Age range" subtitle="People looking for support" empty={!data.ages.length} table={{ columns: ['Age', 'People'], rows: data.ages.map((c) => [c.label, c.count]) }}>
          <Bars data={data.ages.map((c) => ({ label: c.label, value: c.count }))} color="var(--series-talk)" />
        </ChartCard>
        {data.professionals > 0 && (
          <ChartCard title="Professionals' usual fee" subtitle="Per session, by GH₵50 step" series={FEE_SERIES} empty={!data.fees.some((c) => c.count)} table={{ columns: ['Fee', 'Professionals'], rows: data.fees.filter((c) => c.count).map((c) => [c.label, c.count]) }}>
            <Columns data={data.fees.map((c) => ({ label: c.label.replace('GH₵', ''), tip: c.label, values: { n: c.count } }))} series={FEE_SERIES} height={200} />
          </ChartCard>
        )}
        <ChartCard title="How they heard about us" subtitle="Everyone who answered" empty={!data.heard.length} table={{ columns: ['Channel', 'People'], rows: data.heard.map((c) => [c.label, c.count]) }}>
          <Bars data={data.heard.map((c) => ({ label: c.label, value: c.count }))} color="var(--series-chat)" />
        </ChartCard>
      </div>

      {data.notes.length > 0 && (
        <section className="admin-panel">
          <div className="panel-heading"><span className="panel-icon"><Icon>sticky_note_2</Icon></span><div><h2>Notes from the survey</h2><p>What people hope the app will do, newest first</p></div></div>
          <ul className="review-list">
            {data.notes.map((n) => (
              <li key={`${n.email}-${n.at}`}>
                <p>{n.text}</p>
                <small>{n.name} · {n.role === 'professional' ? 'Professional' : 'Looking for support'} · {dateTime(n.at)}</small>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="admin-panel people-panel">
        <div className="people-tools">
          <label className="search-field">
            <Icon>search</Icon>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, email, phone or country" aria-label="Search the waitlist" />
          </label>
          <a className="secondary-button" href="/api/admin/waitlist.csv" download><Icon>download</Icon>Export CSV</a>
        </div>
        <div className="chip-row" role="radiogroup" aria-label="Filter the waitlist">
          {WAITLIST_FILTERS.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={filter === f.id} className={`chip ${filter === f.id ? 'is-on' : ''}`} onClick={() => setFilter(f.id)}>{f.label}</button>
          ))}
        </div>
        {rows.length === 0 ? <p className="ratings-empty">{empty ? 'No one has joined yet.' : 'No one matches.'}</p> : (
          <div className="people-table-wrap">
            <table className="people-table waitlist-table">
              <thead>
                <tr>
                  <th scope="col" className="num">#</th>
                  <th scope="col">Person</th>
                  <th scope="col" className="hide-small">Wants</th>
                  <th scope="col" className="people-last">Joined</th>
                  <th scope="col"><span className="sr-only">Remove</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((e) => (
                  <tr key={e.email}>
                    <td className="num">{e.position + data.countStart}</td>
                    <th scope="row">
                      <strong className="waitlist-name">{e.name}</strong>
                      <small className="waitlist-contact">{e.email}{e.phone ? ` · ${e.phone}` : ''}</small>
                      <small className="waitlist-tags">
                        <em className={`waitlist-role is-${e.role}`}>{e.role === 'professional' ? 'Professional' : 'Support'}</em>
                        {WAITLIST_SOURCES[e.source]} · {countryName(e.country)}
                        {e.usedApp && <> · <Icon>graphic_eq</Icon>{e.sessions} {e.sessions === 1 ? 'session' : 'sessions'}</>}
                        {e.licence && <> · {licenceLabel(e.licence)}</>}
                        <span className="people-last-inline"> · {dateTime(e.joinedAt)}</span>
                      </small>
                    </th>
                    <td className="hide-small"><small>{surveyLine(e) || '–'}</small>{e.notes && <small className="waitlist-note" title={e.notes}>“{e.notes}”</small>}</td>
                    <td className="people-last">{dateTime(e.joinedAt)}</td>
                    <td className="num"><button type="button" className="icon-button waitlist-remove" onClick={() => void remove(e)} aria-label={`Remove ${e.email}`} title="Remove"><Icon>person_remove</Icon></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > shown.length && <button type="button" className="secondary-button waitlist-more" onClick={() => setAll(true)}>Show all {rows.length}</button>}
          </div>
        )}
      </section>
    </div>
  );
}
