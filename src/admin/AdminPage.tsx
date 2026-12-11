/**
 * Care Console (at ADMIN_PATH; /admin in development): sign-in, then a top menu of sections. Each section
 * has its own address (<console>/applications, <console>/waitlist...), so a reload
 * or a shared link opens the same place.
 *
 * Main menu:
 * - Dashboard: what needs attention today (applications waiting, safety
 *   signals, low ratings, setup), this week against last week, the last 14
 *   days, the launch countdown, the review pipeline and recent console activity.
 * - Applications: professionals who applied to offer sessions. Verification
 *   checklist, private notes, and decisions (approve, ask for more, decline)
 *   that email the applicant.
 * - People: everyone who used the service, each session, CSV export.
 * - Waitlist: app sign-ups, the launch date, survey answers, CSV export.
 * - Insights: charts of activity, timing, session length, topics, mood,
 *   safety signals, and an AI brief.
 * More menu: Feedback (ratings and reviews), AI & voice (models), Security
 * (two-step sign-in, protections and the audit log), System (configuration).
 *
 * Adding a section: add it to SECTIONS and render it in <SectionBody>.
 *
 * Analytics come from usage records (server/activity.ts): times, lengths and
 * fixed facts, never conversation content or private notes.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Analytics, UserSummary } from '../../server/analytics';
import type { AiSettings, ModelOptions } from '../../server/settings';
import type { WaitlistRow, WaitlistStats } from '../../server/waitlist';
import type { Application, ApplicationStats } from '../../server/professionals';
import type { AuditEntry } from '../../server/audit';
import { WAITLIST_AGES, WAITLIST_FREQUENCY, WAITLIST_PAYMENT, WAITLIST_SOURCES, budgetLabel, interestLabel, formatLabel as waitlistFormatLabel, labelOf, licenceLabel } from '../../shared/waitlist';
import {
  APPLICATION_STATUSES, HOURS, LANGUAGES, PROFESSIONS, QUALIFICATIONS, REGULATORS, SESSION_FORMATS, SPECIALISMS, VERIFICATION_CHECKS,
  labelFor, requiredChecks, type ApplicationStatus, type VerificationCheck,
} from '../../shared/professionals';
import { countryName, flag } from '../../shared/countries';
import { Countdown } from '../Waitlist';
import { levelOf, MOOD_LEVELS } from '../../shared/mood';
import { Icon, LogoBadge, ThemeToggle, WhatsAppIcon } from '../ui';
import { whatsAppHref } from '../../shared/brand';
import { consoleBase } from '../consolePath';
import { Bars, ChartCard, Columns, Line, type Series } from './charts';

type AdminStatus = {
  voiceConfigured: boolean;
  voiceModel: string;
  voiceName: string;
  nvidiaConfigured: boolean;
  safeguards: { safety: string | null; pii: string | null };
  textModel: string;
  emailConfigured: boolean;
  emailProvider: 'mailtrap' | 'smtp' | 'none';
  storage: 'supabase' | 'local';
  databaseOk: boolean | null;
  databaseError: string | null;
  syncAvailable: boolean;
  remindersEnabled: boolean;
  reminderCount: number | null;
  contactReminders: { email: number; whatsapp: number } | null;
  whatsappConfigured: boolean;
  whatsappStatus: 'ready' | 'not_ready' | null;
  adminConfigured: boolean;
  sessionSecretConfigured: boolean;
  totpEnabled: boolean;
  adminPasswordLength: number;
  publicUrl: boolean;
  adminAlerts: boolean;
};

type Brief = { headline: string; overview: string; highlights: string[]; watch: string[]; actions: string[]; at: string };
type SettingsResponse = { settings: AiSettings & { saved: boolean }; defaults: AiSettings; voices: { name: string; style: string }[]; models: ModelOptions; nimAvailable: boolean; nimModels: { id: string; note: string }[] };

type DashApp = { id: string; name: string; profession: string; status: ApplicationStatus; createdAt: string; country: string };
type Dash = {
  week: { kpis: Analytics['kpis']; previous: Analytics['previous']; risks: Analytics['risks'] } | null;
  daily: Analytics['daily'];
  waitlist: { total: number; last7: number; previous7: number; professionals: number; daily: WaitlistStats['daily'] } | null;
  applications: { stats: ApplicationStats; waiting: DashApp[] } | null;
  lowRatings: Analytics['reviews'];
  audit: AuditEntry[];
  launchAt: string | null;
  countStart: number;
  setup: string[];
};

type Section = 'dashboard' | 'applications' | 'people' | 'waitlist' | 'insights' | 'feedback' | 'ai' | 'security' | 'system';
/** The menu. `more` ones sit under "More". Add a section here and in <SectionBody>. */
const SECTIONS: { id: Section; label: string; icon: string; blurb: string; more?: boolean; period?: boolean }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'space_dashboard', blurb: 'What needs you today, and how this week is going' },
  { id: 'applications', label: 'Applications', icon: 'how_to_reg', blurb: 'Professionals who applied to offer sessions' },
  { id: 'people', label: 'People', icon: 'group', blurb: 'Everyone who used Talk, chat or Mood', period: true },
  { id: 'waitlist', label: 'Waitlist', icon: 'rocket_launch', blurb: 'Sign-ups for the app, the launch date and survey answers' },
  { id: 'insights', label: 'Insights', icon: 'insights', blurb: 'Activity, timing, topics, mood and safety signals', period: true },
  { id: 'feedback', label: 'Feedback', icon: 'reviews', blurb: 'Ratings and reviews from Talk, chat and Mood', more: true, period: true },
  { id: 'ai', label: 'AI & voice', icon: 'graphic_eq', blurb: 'The models and voice Ayuda uses', more: true },
  { id: 'security', label: 'Security', icon: 'shield_lock', blurb: 'Sign-in protection, safeguards and the audit log', more: true },
  { id: 'system', label: 'System', icon: 'settings', blurb: 'Configuration and the launch checklist', more: true },
];
/** The console's own address, from the page (consolePath.ts). */
const BASE = consoleBase() ?? '/admin';

const sectionFromPath = (): Section => {
  const id = window.location.pathname.slice(BASE.length).replace(/^\//, '').split('/')[0];
  return SECTIONS.some((s) => s.id === id) ? id as Section : 'dashboard';
};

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
/** "just now", "5 min ago", "3 h ago", "2 days ago", then the date. */
const ago = (iso: string) => {
  const sec = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} h ago`;
  if (sec < 7 * 86400) return `${Math.floor(sec / 86400)} ${Math.floor(sec / 86400) === 1 ? 'day' : 'days'} ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

/** JSON in and out. Bodies are always sent as JSON (the server refuses anything else for admin writes). */
async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(url, { ...init, headers });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (response.status === 401) throw Object.assign(new Error('signed-out'), { signedOut: true });
  if (!response.ok) throw new Error(result.error || 'Something went wrong.');
  return result;
}

/** A button that opens a small menu below it. Closes on Escape, a click outside, or choosing an item. */
function Menu({ label, button, children, align = 'start', className = '' }: { label: string; button: ReactNode; children: (close: () => void) => ReactNode; align?: 'start' | 'end'; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className={`console-menu ${className}`} ref={ref}>
      <button type="button" className="console-menu-button" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className={`console-menu-list is-${align}`} role="menu">{children(() => setOpen(false))}</div>}
    </div>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void fetch('/api/admin/login-info').then((r) => r.json()).then((info: { totp?: boolean }) => setNeedsCode(Boolean(info.totp))).catch(() => undefined);
  }, []);

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password, code }) });
      setPassword('');
      setCode('');
      await onSignedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="login-card">
      <div className="login-mark"><Icon>lock</Icon></div>
      <span className="eyebrow">CARE CONSOLE</span>
      <h1>Welcome back.</h1>
      <p>Sign in to review applications, see how people use the service, read feedback and adjust the AI.</p>
      <form onSubmit={signIn}>
        <label htmlFor="admin-password">Admin password</label>
        <input autoComplete="current-password" id="admin-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        {needsCode && (
          <>
            <label htmlFor="admin-code" className="login-code-label">6-digit code from your authenticator app</label>
            <input id="admin-code" className="login-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} value={code} onChange={(event) => setCode(event.target.value.replace(/[^\d ]/g, ''))} placeholder="123 456" required />
          </>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button login-button" type="submit" disabled={busy || !password || (needsCode && code.replace(/\s/g, '').length !== 6)}>
          {busy ? 'Signing in…' : 'Sign in'} <Icon>arrow_forward</Icon>
        </button>
      </form>
      <p className="login-footnote"><Icon>shield_lock</Icon>{needsCode ? 'Two-step sign-in is on.' : 'The admin password is set by the service owner on the server.'} Five wrong tries locks sign-in for 15 minutes.</p>
    </section>
  );
}

export function AdminPage() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [section, setSection] = useState<Section>(sectionFromPath);
  const [period, setPeriod] = useState('30');
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [data, setData] = useState<Analytics | null>(null);
  const [dash, setDash] = useState<Dash | null>(null);
  const [loading, setLoading] = useState(false);
  const [stamp, setStamp] = useState(0);

  const handle = (err: unknown) => {
    if ((err as { signedOut?: boolean }).signedOut) setSignedIn(false);
    else setError(err instanceof Error ? err.message : 'Something went wrong.');
  };

  const loadDash = useCallback(async () => {
    try {
      setDash(await api<Dash>('/api/admin/dashboard'));
    } catch (err) {
      handle(err);
    }
  }, []);

  const load = async (days = period) => {
    setLoading(true);
    setError('');
    try {
      const [nextStatus, analytics, nextDash] = await Promise.all([
        api<AdminStatus>('/api/admin/status'),
        api<Analytics>(`/api/admin/analytics?days=${days}`).catch((err: unknown) => {
          if ((err as { signedOut?: boolean }).signedOut) throw err;
          setError(err instanceof Error ? err.message : 'Analytics could not be loaded.');
          return null;
        }),
        api<Dash>('/api/admin/dashboard').catch((err: unknown) => {
          if ((err as { signedOut?: boolean }).signedOut) throw err;
          return null;
        }),
      ]);
      setStatus(nextStatus);
      setData(analytics);
      setDash(nextDash);
      setStamp(Date.now());
      setSignedIn(true);
    } catch (err) {
      handle(err);
      setSignedIn((current) => current ?? false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    const onPop = () => setSection(sectionFromPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    const meta = SECTIONS.find((s) => s.id === section)!;
    document.title = `${meta.label} · Care Console`;
  }, [section]);

  const go = useCallback((next: Section) => {
    const path = next === 'dashboard' ? BASE : `${BASE}/${next}`;
    if (window.location.pathname !== path) window.history.pushState(null, '', path);
    setSection(next);
    window.scrollTo({ top: 0 });
  }, []);

  const changePeriod = (value: string) => {
    setPeriod(value);
    void load(value);
  };

  const signOut = async () => {
    await fetch('/api/admin/logout', { method: 'POST' }).catch(() => undefined);
    setStatus(null);
    setData(null);
    setDash(null);
    setSignedIn(false);
  };

  if (!signedIn) {
    return (
      <div className="admin-page">
        <header className="site-header admin-header">
          <a className="brand" href="/admin" aria-label="Care Console"><LogoBadge /><span>AnyAdvice <span className="brand-light">Care Console</span></span></a>
          <div className="header-actions"><a className="admin-link" href="/">Client view</a><ThemeToggle /></div>
        </header>
        <main className="admin-main">
          {signedIn === null ? <div className="admin-loading"><span className="spinner" /> Checking admin access…</div> : <SignIn onSignedIn={() => load()} />}
        </main>
        <footer className="site-footer"><span>AnyAdvice Helpline · Care Console</span><a href="/">Back to client view</a></footer>
      </div>
    );
  }

  const meta = SECTIONS.find((s) => s.id === section)!;
  const open = dash?.applications?.stats.open ?? 0;
  const moreActive = SECTIONS.find((s) => s.id === section)?.more;
  const navButton = (s: typeof SECTIONS[number]) => (
    <button key={s.id} type="button" className={section === s.id ? 'is-on' : ''} aria-current={section === s.id ? 'page' : undefined} onClick={() => go(s.id)}>
      <Icon>{s.icon}</Icon><span>{s.label}</span>
      {s.id === 'applications' && open > 0 && <span className="console-count" aria-label={`${open} waiting`}>{open}</span>}
    </button>
  );

  return (
    <div className="admin-page console">
      <header className="console-top">
        <div className="console-top-inner">
          <a className="console-brand" href="/admin" onClick={(event) => { event.preventDefault(); go('dashboard'); }}>
            <LogoBadge size={38} />
            <span><strong>AnyAdvice</strong><small>Care Console</small></span>
          </a>
          <nav className="console-nav" aria-label="Care Console sections">
            {SECTIONS.filter((s) => !s.more).map(navButton)}
            <Menu label="More sections" className={moreActive ? 'is-on' : ''} button={<><Icon>{moreActive ? meta.icon : 'apps'}</Icon><span>{moreActive ? meta.label : 'More'}</span><Icon>expand_more</Icon></>}>
              {(close) => SECTIONS.filter((s) => s.more).map((s) => (
                <button key={s.id} type="button" role="menuitem" className={section === s.id ? 'is-on' : ''} onClick={() => { close(); go(s.id); }}>
                  <Icon>{s.icon}</Icon><span><strong>{s.label}</strong><small>{s.blurb}</small></span>
                </button>
              ))}
            </Menu>
          </nav>
          <div className="console-tools">
            <button type="button" className="console-bell" onClick={() => go('applications')} aria-label={open ? `${open} applications waiting` : 'Applications'} title={open ? `${open} applications waiting` : 'No applications waiting'}>
              <Icon>notifications</Icon>{open > 0 && <span className="console-dot">{open > 9 ? '9+' : open}</span>}
            </button>
            <ThemeToggle className="console-icon" />
            <Menu label="Account" align="end" className="console-account" button={<><span className="console-avatar"><Icon>admin_panel_settings</Icon></span><span className="console-who"><strong>Admin</strong><small>{status?.totpEnabled ? 'Two-step sign-in on' : 'Care Console'}</small></span><Icon>expand_more</Icon></>}>
              {(close) => (
                <>
                  <button type="button" role="menuitem" onClick={() => { close(); void load(); }}><Icon>refresh</Icon><span><strong>Refresh data</strong><small>{stamp ? `Updated ${ago(new Date(stamp).toISOString())}` : 'Load the latest'}</small></span></button>
                  <button type="button" role="menuitem" onClick={() => { close(); go('security'); }}><Icon>shield_lock</Icon><span><strong>Security</strong><small>Two-step sign-in and audit log</small></span></button>
                  <a role="menuitem" href="/"><Icon>open_in_new</Icon><span><strong>Client view</strong><small>The app as people see it</small></span></a>
                  <button type="button" role="menuitem" className="is-danger" onClick={() => { close(); void signOut(); }}><Icon>logout</Icon><span><strong>Sign out</strong></span></button>
                </>
              )}
            </Menu>
          </div>
        </div>
      </header>

      <main className="console-main viz">
        <div className="console-head">
          <div>
            <nav className="console-crumbs" aria-label="Breadcrumb">
              <a href="/admin" onClick={(event) => { event.preventDefault(); go('dashboard'); }}>Care Console</a>
              {section !== 'dashboard' && <><Icon>chevron_right</Icon><span aria-current="page">{meta.label}</span></>}
            </nav>
            <h1>{section === 'dashboard' ? greeting() : meta.label}</h1>
            <p>{section === 'dashboard' ? `${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Accra' })} · ${meta.blurb}` : meta.period && data ? `${data.period.days ? `Last ${data.period.days} days` : 'All time'} · updated ${dateTime(data.period.to)}` : meta.blurb}</p>
          </div>
          <div className="admin-actions">
            {meta.period && (
              <div className="segmented" role="radiogroup" aria-label="Period">
                {PERIODS.map((p) => (
                  <button key={p.value} type="button" role="radio" aria-checked={period === p.value} className={period === p.value ? 'is-on' : ''} onClick={() => changePeriod(p.value)}>{p.label}</button>
                ))}
              </div>
            )}
            <button className="secondary-button" type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh">
              <Icon>{loading ? 'progress_activity' : 'refresh'}</Icon><span className="hide-small">Refresh</span>
            </button>
          </div>
        </div>
        {error && <p className="form-error admin-error" role="alert">{error}</p>}
        <SectionBody
          section={section} period={period} data={data} dash={dash} status={status} loading={loading} go={go}
          onSignedOut={() => setSignedIn(false)} onChanged={() => void loadDash()}
        />
      </main>
      <footer className="site-footer"><span>AnyAdvice Helpline · Care Console</span><a href="/">Back to client view</a></footer>
    </div>
  );
}

function greeting() {
  const hour = new Date().getUTCHours(); // Ghana is GMT all year
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

function SectionBody({ section, period, data, dash, status, loading, go, onSignedOut, onChanged }: {
  section: Section; period: string; data: Analytics | null; dash: Dash | null; status: AdminStatus | null; loading: boolean;
  go: (section: Section) => void; onSignedOut: () => void; onChanged: () => void;
}) {
  const wait = <div className="admin-loading"><span className="spinner" /> Loading…</div>;
  switch (section) {
    case 'dashboard': return dash ? <Dashboard dash={dash} status={status} go={go} /> : loading ? wait : <p className="ratings-empty">The dashboard could not be loaded. Try Refresh.</p>;
    case 'applications': return <ApplicationsPanel onSignedOut={onSignedOut} onChanged={onChanged} />;
    case 'people': return data ? <People data={data} period={period} /> : wait;
    case 'waitlist': return <WaitlistPanel onSignedOut={onSignedOut} />;
    case 'insights': return data ? <Overview data={data} period={period} /> : wait;
    case 'feedback': return data ? <Feedback data={data} /> : wait;
    case 'ai': return <AiSettingsPanel onSignedOut={onSignedOut} />;
    case 'security': return status ? <SecurityPanel status={status} onSignedOut={onSignedOut} /> : wait;
    case 'system': return status ? <SystemPanel status={status} /> : wait;
  }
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

function ModelSelect({ id, label, hint, value, options, onChange, example = 'gemini-2.5-flash' }: { id: string; label: string; hint: string; value: string; options: string[]; onChange: (value: string) => void; example?: string }) {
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
      {custom && <input type="text" value={value} onChange={(event) => onChange(event.target.value)} placeholder={`e.g. ${example}`} aria-label={`${label}: model name`} />}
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
            <ModelSelect
              id="nim-model"
              label="NVIDIA model"
              hint={`${info.nimModels.map((m) => `${m.id.split('/')[1]}: ${m.note.toLowerCase()}`).join('; ')}. Faster Nemotron models missed the risk steps in testing, so use another model only after running the safety scenarios. If it fails, Gemini answers.`}
              value={draft.nimModel}
              options={withCurrent(info.nimModels.map((m) => m.id), draft.nimModel)}
              onChange={(nimModel) => set({ nimModel })}
              example="nvidia/nemotron-3.5-bolt-e4b"
            />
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
        <StatusCard
          title="AI safety screen (NVIDIA)"
          detail={status.safeguards.safety
            ? `Chat messages checked for hidden risk${status.safeguards.pii ? ' · names and numbers removed from reviews' : ''}`
            : 'Off · keyword checks only. Add NIM_API_KEY to turn it on'}
          ok={Boolean(status.safeguards.safety)}
          icon="health_and_safety"
        />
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
        <StatusCard
          title="Email & WhatsApp reminders"
          detail={[
            `Email ${status.emailConfigured ? 'on' : 'off'} · ${status.contactReminders?.email ?? '?'} signed up`,
            status.whatsappConfigured
              ? `WhatsApp ${status.whatsappStatus === 'ready' ? 'connected' : status.whatsappStatus === 'not_ready' ? 'not connected: scan the QR code in WAHA' : 'unreachable'} · ${status.contactReminders?.whatsapp ?? '?'} signed up`
              : 'WhatsApp not set up (WAHA_URL)',
          ].join(' · ')}
          ok={status.emailConfigured && (!status.whatsappConfigured || status.whatsappStatus === 'ready')}
          icon="forward_to_inbox"
        />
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
          <li><Icon>check_circle</Icon><span><strong>List your first professionals.</strong> The directory is empty until you approve applicants and add them (with their consent) to shared/counsellors.ts.</span></li>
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
                      <small className="waitlist-contact">
                        {e.email}
                        {e.phone && <> · {e.phone} <a className="wa-link" href={whatsAppHref(e.phone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${e.name} on ${e.phone}`} title="Open in WhatsApp"><WhatsAppIcon /></a></>}
                      </small>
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

// ── Dashboard ─────────────────────────────────────────────────────────────────

type Task = { icon: string; tone: 'info' | 'warn' | 'bad'; title: string; detail?: string; action: string; to: Section };

const STATUS_TONE: Record<ApplicationStatus, string> = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s.id, s.tone])) as Record<ApplicationStatus, string>;

function StatusPill({ status }: { status: ApplicationStatus }) {
  const s = APPLICATION_STATUSES.find((x) => x.id === status)!;
  return <span className={`app-status is-${s.tone}`}><Icon>{s.icon}</Icon>{s.label}</span>;
}

function Dashboard({ dash, status, go }: { dash: Dash; status: AdminStatus | null; go: (section: Section) => void }) {
  const apps = dash.applications?.stats;
  const week = dash.week;
  const tasks: Task[] = [];
  if (apps && apps.open > 0) {
    tasks.push({
      icon: 'how_to_reg', tone: apps.overdue ? 'warn' : 'info',
      title: `${plural(apps.open, 'application')} to review`,
      detail: apps.overdue ? `${apps.overdue} waiting more than 7 days` : `${apps.byStatus.new} new · ${apps.byStatus.needs_info} waiting on the applicant`,
      action: 'Review', to: 'applications',
    });
  }
  if (week && week.kpis.riskSessions > 0) {
    tasks.push({ icon: 'health_and_safety', tone: 'bad', title: `Crisis support shown ${plural(week.kpis.riskSessions, 'time')} this week`, detail: week.risks.map((r) => `${RISK_LABEL[r.kind] ?? r.kind} ×${r.count}`).join(' · '), action: 'See signals', to: 'insights' });
  }
  if (dash.lowRatings.length) {
    tasks.push({ icon: 'sentiment_dissatisfied', tone: 'warn', title: `${plural(dash.lowRatings.length, 'low rating')} this month`, detail: dash.lowRatings[0].comment ? `“${dash.lowRatings[0].comment.slice(0, 90)}${dash.lowRatings[0].comment.length > 90 ? '…' : ''}”` : undefined, action: 'Read', to: 'feedback' });
  }
  for (const item of dash.setup) {
    tasks.push({ icon: /two-step/i.test(item) ? 'shield_lock' : 'build', tone: 'warn', title: item, action: 'Fix', to: /two-step/i.test(item) ? 'security' : 'system' });
  }

  const activity = dash.daily.map((d) => ({ label: shortDate(d.date), tip: new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }), values: { talk: d.talk, chat: d.chat, mood: d.mood } }));
  const signups = (dash.waitlist?.daily ?? []).map((d) => ({ label: shortDate(d.date), values: { client: d.client, professional: d.professional } }));
  const summary = [
    apps?.open ? `${plural(apps.open, 'application is', 'applications are')} waiting` : 'no applications are waiting',
    dash.waitlist ? `${plural(dash.waitlist.last7, 'person', 'people')} joined the waitlist this week` : null,
    week ? `${plural(week.kpis.sessions, 'session')} so far this week` : null,
  ].filter(Boolean).join(', ');

  return (
    <div className="dash">
      <div className="dash-main">
        <p className="dash-summary"><Icon>wb_sunny</Icon><span>{summary.charAt(0).toUpperCase() + summary.slice(1)}.</span></p>

        <section className="dash-card">
          <div className="dash-card-head"><h2>Needs your attention</h2>{tasks.length > 0 && <span className="dash-badge">{tasks.length}</span>}</div>
          {tasks.length === 0 ? (
            <div className="dash-clear"><Icon>task_alt</Icon><div><strong>You're all caught up</strong><span>Nothing is waiting. New applications and safety signals show up here.</span></div></div>
          ) : (
            <ul className="dash-tasks">
              {tasks.map((t) => (
                <li key={t.title} className={`is-${t.tone}`}>
                  <span className="dash-task-icon"><Icon>{t.icon}</Icon></span>
                  <span className="dash-task-copy"><strong>{t.title}</strong>{t.detail && <small>{t.detail}</small>}</span>
                  <button type="button" className="dash-task-action" onClick={() => go(t.to)}>{t.action}<Icon>arrow_forward</Icon></button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="kpi-grid dash-kpis">
          <button type="button" className="kpi is-link" onClick={() => go('people')}>
            <span className="kpi-label"><Icon>group</Icon>People this week</span>
            <strong className="kpi-value">{week?.kpis.users ?? '–'}</strong>
            <span className="kpi-detail">{week ? `${week.kpis.newUsers} new · ${week.kpis.returningUsers} returning` : 'No data'}</span>
            {week && <Delta now={week.kpis.users} before={week.previous?.users} />}
          </button>
          <button type="button" className="kpi is-link" onClick={() => go('insights')}>
            <span className="kpi-label"><Icon>forum</Icon>Sessions this week</span>
            <strong className="kpi-value">{week?.kpis.sessions ?? '–'}</strong>
            <span className="kpi-detail">{week ? `${week.kpis.talk} voice · ${week.kpis.chat} chat · ${week.kpis.mood} check-ins` : 'No data'}</span>
            {week && <Delta now={week.kpis.sessions} before={week.previous?.sessions} />}
          </button>
          <button type="button" className="kpi is-link" onClick={() => go('waitlist')}>
            <span className="kpi-label"><Icon>rocket_launch</Icon>On the waitlist</span>
            <strong className="kpi-value">{dash.waitlist?.total.toLocaleString('en-GB') ?? '–'}</strong>
            <span className="kpi-detail">{dash.waitlist ? `+${dash.waitlist.last7} this week · ${dash.waitlist.professionals} professionals` : 'No data'}</span>
            {dash.waitlist && <Delta now={dash.waitlist.last7} before={dash.waitlist.previous7} />}
          </button>
          <button type="button" className="kpi is-link" onClick={() => go('feedback')}>
            <span className="kpi-label"><Icon>star</Icon>Rating this week</span>
            <strong className="kpi-value">{week?.kpis.ratingAvg === null || !week ? '–' : `${week.kpis.ratingAvg.toFixed(1)} / 5`}</strong>
            <span className="kpi-detail">{week ? plural(week.kpis.ratingCount, 'rating') : 'No data'}</span>
            {week && <Delta now={week.kpis.ratingAvg} before={week.previous?.ratingAvg} />}
          </button>
        </div>

        <div className="viz-grid-2 dash-charts">
          <ChartCard title="Last 14 days" subtitle="Voice sessions, text chats and mood check-ins" series={KIND_SERIES} empty={!dash.daily.some((d) => d.talk + d.chat + d.mood)}
            table={{ columns: ['Date', 'Voice', 'Chat', 'Check-ins'], rows: dash.daily.map((d) => [shortDate(d.date), d.talk, d.chat, d.mood]) }}>
            <Columns data={activity} series={KIND_SERIES} height={180} xLabel={(label, i) => (i % 3 === 0 ? label : null)} />
          </ChartCard>
          <ChartCard title="Waitlist sign-ups" subtitle="Last 14 days" series={ROLE_SERIES} empty={!signups.some((d) => d.values.client + d.values.professional)}
            table={{ columns: ['Date', 'Looking for support', 'Professionals'], rows: signups.map((d) => [d.label, d.values.client, d.values.professional]) }}>
            <Columns data={signups} series={ROLE_SERIES} height={180} xLabel={(label, i) => (i % 3 === 0 ? label : null)} />
          </ChartCard>
        </div>
      </div>

      <aside className="dash-side">
        <section className="dash-card dash-launch">
          <div className="dash-card-head"><h2>Launch</h2><button type="button" className="dash-link" onClick={() => go('waitlist')}>Change date</button></div>
          <Countdown launchAt={dash.launchAt} />
        </section>

        <section className="dash-card">
          <div className="dash-card-head"><h2>Review pipeline</h2><button type="button" className="dash-link" onClick={() => go('applications')}>Open</button></div>
          {!apps || apps.total === 0 ? (
            <p className="dash-empty">No applications yet. Share <a href="/join-as-a-professional" target="_blank" rel="noreferrer">/join-as-a-professional</a> with counsellors and therapists.</p>
          ) : (
            <>
              <ul className="dash-pipeline">
                {APPLICATION_STATUSES.map((s) => (
                  <li key={s.id} className={`is-${s.tone}`}>
                    <span><Icon>{s.icon}</Icon>{s.label}</span>
                    <span className="dash-pipeline-bar"><span style={{ width: `${(apps.byStatus[s.id] / Math.max(1, apps.total)) * 100}%` }} /></span>
                    <strong>{apps.byStatus[s.id]}</strong>
                  </li>
                ))}
              </ul>
              {dash.applications!.waiting.length > 0 && (
                <ul className="dash-people">
                  {dash.applications!.waiting.map((a) => (
                    <li key={a.id}>
                      <span className="app-avatar" aria-hidden="true">{initials(a.name)}</span>
                      <span><strong>{a.name}</strong><small>{a.profession} · {flag(a.country)} · {ago(a.createdAt)}</small></span>
                      <StatusPill status={a.status} />
                    </li>
                  ))}
                </ul>
              )}
              <p className="dash-foot">{apps.medianDaysToDecision === null ? 'No decisions yet.' : `Typical time to a decision: ${apps.medianDaysToDecision} days.`}</p>
            </>
          )}
        </section>

        <section className="dash-card">
          <div className="dash-card-head"><h2>Quick actions</h2></div>
          <div className="dash-actions">
            <button type="button" onClick={() => go('applications')}><Icon>how_to_reg</Icon>Review applications</button>
            <button type="button" onClick={() => go('insights')}><Icon>auto_awesome</Icon>AI summary</button>
            <a href="/api/admin/waitlist.csv" download><Icon>download</Icon>Waitlist CSV</a>
            <a href="/join-as-a-professional" target="_blank" rel="noreferrer"><Icon>link</Icon>Application form</a>
          </div>
        </section>

        <section className="dash-card">
          <div className="dash-card-head"><h2>Recent console activity</h2><button type="button" className="dash-link" onClick={() => go('security')}>Audit log</button></div>
          {dash.audit.length === 0 ? <p className="dash-empty">Nothing yet.</p> : (
            <ul className="dash-feed">
              {dash.audit.map((e) => (
                <li key={`${e.at}-${e.action}`} className={e.action === 'login_failed' ? 'is-bad' : ''}>
                  <Icon>{AUDIT[e.action]?.icon ?? 'history'}</Icon>
                  <span><strong>{AUDIT[e.action]?.label ?? e.action}</strong>{e.target && <small>{e.target}</small>}</span>
                  <time dateTime={e.at}>{ago(e.at)}</time>
                </li>
              ))}
            </ul>
          )}
        </section>
        {status && !status.totpEnabled && (
          <button type="button" className="dash-nudge" onClick={() => go('security')}>
            <Icon>shield_lock</Icon><span><strong>Turn on two-step sign-in</strong><small>A code from your phone as well as the password.</small></span><Icon>arrow_forward</Icon>
          </button>
        )}
      </aside>
    </div>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join('');

// ── Applications ──────────────────────────────────────────────────────────────

type AppFilter = 'open' | ApplicationStatus | 'all';

function ApplicationsPanel({ onSignedOut, onChanged }: { onSignedOut: () => void; onChanged: () => void }) {
  const [list, setList] = useState<Application[] | null>(null);
  const [stats, setStats] = useState<ApplicationStats | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<AppFilter>('open');
  const [query, setQuery] = useState('');
  const [profession, setProfession] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const load = async () => {
    setError('');
    try {
      const result = await api<{ applications: Application[]; stats: ApplicationStats }>('/api/admin/applications');
      setList(result.applications);
      setStats(result.stats);
    } catch (err) {
      if ((err as { signedOut?: boolean }).signedOut) onSignedOut();
      else setError(err instanceof Error ? err.message : 'Applications could not be loaded.');
    }
  };
  useEffect(() => { void load(); }, []);

  const rows = useMemo(() => {
    if (!list) return [];
    const q = query.trim().toLowerCase();
    return list.filter((a) => (filter === 'all' || (filter === 'open' ? ['new', 'reviewing', 'needs_info'].includes(a.status) : a.status === filter))
      && (!profession || a.profession === profession)
      && (!q || `${a.firstName} ${a.lastName} ${a.email} ${a.phone} ${a.registrationNumber ?? ''} ${a.city ?? ''}`.toLowerCase().includes(q)));
  }, [list, filter, query, profession]);

  const current = list?.find((a) => a.id === selected) ?? null;

  const replace = (next: Application) => {
    setList((items) => items?.map((a) => (a.id === next.id ? next : a)) ?? null);
    void load();
    onChanged();
  };
  const removed = (id: string) => {
    setSelected(null);
    setList((items) => items?.filter((a) => a.id !== id) ?? null);
    void load();
    onChanged();
  };

  if (error && !list) return <p className="form-error admin-error" role="alert">{error}</p>;
  if (!list || !stats) return <div className="admin-loading"><span className="spinner" /> Loading applications…</div>;

  const chips: { id: AppFilter; label: string; count: number }[] = [
    { id: 'open', label: 'To review', count: stats.open },
    ...APPLICATION_STATUSES.map((s) => ({ id: s.id as AppFilter, label: s.label, count: stats.byStatus[s.id] })),
    { id: 'all', label: 'All', count: stats.total },
  ];

  return (
    <div className={`apps ${current ? 'has-selection' : ''}`}>
      <div className="kpi-grid apps-kpis">
        <Kpi icon="pending_actions" label="To review" value={stats.open} detail={stats.overdue ? `${stats.overdue} waiting over 7 days` : 'None overdue'} />
        <Kpi icon="fiber_new" label="New this week" value={stats.last7} detail={`${stats.total} applications in all`} />
        <Kpi icon="verified" label="Approved" value={stats.byStatus.approved} detail={`${stats.byStatus.rejected} declined`} />
        <Kpi icon="timer" label="Time to decision" value={stats.medianDaysToDecision === null ? '–' : `${stats.medianDaysToDecision} d`} detail="Median, applied to decided" />
      </div>

      <section className="admin-panel apps-panel">
        <div className="people-tools">
          <label className="search-field">
            <Icon>search</Icon>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, email, phone or registration no." aria-label="Search applications" />
          </label>
          <select value={profession} onChange={(event) => setProfession(event.target.value)} aria-label="Filter by profession">
            <option value="">All professions</option>
            {PROFESSIONS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <a className="secondary-button" href="/api/admin/applications.csv" download><Icon>download</Icon>Export CSV</a>
          <a className="secondary-button" href="/join-as-a-professional" target="_blank" rel="noreferrer"><Icon>open_in_new</Icon>Form</a>
        </div>
        <div className="chip-row" role="radiogroup" aria-label="Filter by status">
          {chips.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={filter === c.id} className={`chip ${filter === c.id ? 'is-on' : ''}`} onClick={() => setFilter(c.id)}>
              {c.label}<span className="chip-count">{c.count}</span>
            </button>
          ))}
        </div>

        <div className="apps-split">
          <ul className="apps-list" aria-label="Applications">
            {rows.length === 0 && <li className="ratings-empty">{stats.total === 0 ? 'No applications yet. Share /join-as-a-professional with counsellors and therapists.' : 'No applications match.'}</li>}
            {rows.map((a) => {
              const need = requiredChecks(a.profession, a.regulator);
              const done = need.filter((c) => a.checks.includes(c)).length;
              const waiting = (Date.now() - Date.parse(a.createdAt)) / 86_400_000;
              return (
                <li key={a.id}>
                  <button type="button" className={`apps-row ${selected === a.id ? 'is-on' : ''}`} aria-pressed={selected === a.id} onClick={() => setSelected(a.id)}>
                    <span className="app-avatar" aria-hidden="true">{initials(`${a.firstName} ${a.lastName}`)}</span>
                    <span className="apps-row-main">
                      <strong>{a.firstName} {a.lastName}</strong>
                      <small>{a.profession === 'other' ? a.professionOther : labelFor(PROFESSIONS, a.profession)} · {a.yearsExperience} yrs · {flag(a.country)} {a.city ?? countryName(a.country)}</small>
                      <span className="apps-row-meta">
                        <StatusPill status={a.status} />
                        <span className={`apps-checks ${done === need.length ? 'is-done' : ''}`} title="Required checks done"><Icon>fact_check</Icon>{done}/{need.length}</span>
                        <span className={waiting > 7 && STATUS_TONE[a.status] !== 'good' && STATUS_TONE[a.status] !== 'bad' ? 'is-late' : ''}>{ago(a.createdAt)}</span>
                      </span>
                    </span>
                    <Icon>chevron_right</Icon>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="apps-detail">
            {current ? (
              <ApplicationDetail key={current.id} application={current} onBack={() => setSelected(null)} onSaved={replace} onRemoved={removed} onSignedOut={onSignedOut} />
            ) : (
              <div className="apps-placeholder"><Icon>touch_app</Icon><strong>Choose an application</strong><span>See their registration, practice and the verification checklist, then decide.</span></div>
            )}
          </div>
        </div>
      </section>
      <p className="admin-note"><Icon>info</Icon>No documents are uploaded. Check registration with the regulator yourself, and see ID and certificates on the video interview. Every decision is recorded in the audit log (Security).</p>
    </div>
  );
}

type Decision = null | 'needs_info' | 'approved' | 'rejected';

function ApplicationDetail({ application: a, onBack, onSaved, onRemoved, onSignedOut }: {
  application: Application; onBack: () => void; onSaved: (next: Application) => void; onRemoved: (id: string) => void; onSignedOut: () => void;
}) {
  const [notes, setNotes] = useState(a.notes ?? '');
  const [decision, setDecision] = useState<Decision>(null);
  const [message, setMessage] = useState('');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const need = requiredChecks(a.profession, a.regulator);
  const missing = need.filter((c) => !a.checks.includes(c));

  const patch = async (body: Record<string, unknown>, done?: string) => {
    setBusy(true);
    setError('');
    setOk('');
    try {
      const result = await api<{ application: Application; emailed: boolean }>(`/api/admin/applications/${a.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      onSaved(result.application);
      if (done) setOk(`${done}${result.emailed ? ' The applicant has been emailed.' : ''}`);
      setDecision(null);
      setMessage('');
    } catch (err) {
      if ((err as { signedOut?: boolean }).signedOut) onSignedOut();
      else setError(err instanceof Error ? err.message : 'Not saved.');
    } finally {
      setBusy(false);
    }
  };

  const toggleCheck = (id: VerificationCheck) => void patch({ checks: a.checks.includes(id) ? a.checks.filter((c) => c !== id) : [...a.checks, id] });

  const remove = async () => {
    if (!window.confirm(`Delete ${a.firstName} ${a.lastName}'s application for good? Use this when they ask for their data to be erased. This can't be undone.`)) return;
    try {
      await api(`/api/admin/applications/${a.id}`, { method: 'DELETE' });
      onRemoved(a.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete.');
    }
  };

  const DECISIONS: Record<Exclude<Decision, null>, { title: string; button: string; icon: string; placeholder: string; required: boolean; done: string }> = {
    needs_info: { title: 'Ask for more information', button: 'Send request', icon: 'help', placeholder: 'e.g. Please reply with your registration number exactly as it appears on your certificate.', required: true, done: 'Marked as needing info.' },
    approved: { title: 'Approve this application', button: 'Approve', icon: 'verified', placeholder: 'Optional: a personal welcome, or what happens next.', required: false, done: 'Approved.' },
    rejected: { title: 'Decline this application', button: 'Decline', icon: 'block', placeholder: 'Optional: a short, kind reason. It goes in the email.', required: false, done: 'Declined.' },
  };

  return (
    <article className="app-detail">
      <button type="button" className="app-back" onClick={onBack}><Icon>arrow_back</Icon>All applications</button>
      <header className="app-head">
        <span className="app-avatar is-large" aria-hidden="true">{initials(`${a.firstName} ${a.lastName}`)}</span>
        <div>
          <h2>{a.firstName} {a.lastName}</h2>
          <p>{a.profession === 'other' ? a.professionOther : labelFor(PROFESSIONS, a.profession)} · applied {ago(a.createdAt)}</p>
        </div>
        <StatusPill status={a.status} />
      </header>

      <div className="app-contact">
        <a href={`mailto:${a.email}`}><Icon>mail</Icon>{a.email}</a>
        <a href={`tel:${a.phone.replace(/\s/g, '')}`}><Icon>call</Icon>{a.phone}</a>
        <a className="is-whatsapp" href={whatsAppHref(a.phone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${a.firstName} on ${a.phone}`}><WhatsAppIcon />WhatsApp</a>
        <span><Icon>location_on</Icon>{flag(a.country)} {[a.city, countryName(a.country)].filter(Boolean).join(', ')}</span>
      </div>

      <dl className="app-facts">
        <div><dt>Registered with</dt><dd>{a.regulatorOther ?? labelFor(REGULATORS, a.regulator)}</dd></div>
        <div><dt>Registration no.</dt><dd className="is-mono">{a.registrationNumber ?? '–'}</dd></div>
        <div><dt>Qualification</dt><dd>{labelFor(QUALIFICATIONS, a.qualification)}{a.institution ? `, ${a.institution}` : ''}</dd></div>
        <div><dt>In practice</dt><dd>{plural(a.yearsExperience, 'year')}</dd></div>
        <div><dt>Sessions</dt><dd>{a.formats.map((f) => labelFor(SESSION_FORMATS, f)).join(' · ')}</dd></div>
        <div><dt>Hours</dt><dd>{labelFor(HOURS, a.hours)}</dd></div>
        <div><dt>Usual fee</dt><dd>{a.fee === undefined ? '–' : `GH₵${a.fee}`}</dd></div>
        <div><dt>Languages</dt><dd>{a.languages.map((l) => labelFor(LANGUAGES, l)).join(', ')}</dd></div>
      </dl>
      <div className="app-tags">{a.specialisms.map((s) => <span key={s}>{labelFor(SPECIALISMS, s)}</span>)}</div>
      <blockquote className="app-bio">{a.bio}</blockquote>
      {a.website && <a className="app-web" href={a.website} target="_blank" rel="noopener noreferrer nofollow"><Icon>link</Icon>{a.website.replace(/^https:\/\//, '')}</a>}

      <section className="app-block">
        <h3><Icon>fact_check</Icon>Verification <span className={missing.length ? 'is-todo' : 'is-done'}>{need.length - missing.length} of {need.length} required done</span></h3>
        <ul className="app-checks">
          {VERIFICATION_CHECKS.map((c) => {
            const required = need.includes(c.id);
            return (
              <li key={c.id}>
                <label className="check-row">
                  <input type="checkbox" checked={a.checks.includes(c.id)} onChange={() => toggleCheck(c.id)} disabled={busy} />
                  <span><strong>{c.label}</strong>{required ? <em>Required</em> : <em className="is-optional">Recommended</em>}<small>{c.detail}</small></span>
                </label>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="app-block">
        <h3><Icon>sticky_note_2</Icon>Private notes</h3>
        <textarea className="apply-textarea" rows={3} value={notes} onChange={(event) => setNotes(event.target.value.slice(0, 2000))} placeholder="Only reviewers see these. e.g. Register checked 12 Dec, licence valid to 2027." />
        <button type="button" className="secondary-button" disabled={busy || notes === (a.notes ?? '')} onClick={() => void patch({ notes }, 'Notes saved.')}><Icon>save</Icon>Save notes</button>
      </section>

      <section className="app-block app-decide">
        <h3><Icon>gavel</Icon>Decision</h3>
        {decision ? (
          <div className="app-decision">
            <strong>{DECISIONS[decision].title}</strong>
            <textarea className="apply-textarea" rows={3} value={message} onChange={(event) => setMessage(event.target.value.slice(0, 1000))} placeholder={DECISIONS[decision].placeholder} />
            <label className="check-row"><input type="checkbox" checked={notify} onChange={(event) => setNotify(event.target.checked)} /><span>Email {a.firstName} about this</span></label>
            <div className="app-decision-actions">
              <button type="button" className="secondary-button" onClick={() => setDecision(null)}>Cancel</button>
              <button type="button" className={`call-button ${decision === 'rejected' ? 'is-danger' : ''}`} disabled={busy || (DECISIONS[decision].required && !message.trim())}
                onClick={() => void patch({ status: decision, message, notify }, DECISIONS[decision].done)}>
                <Icon>{DECISIONS[decision].icon}</Icon>{busy ? 'Saving…' : DECISIONS[decision].button}
              </button>
            </div>
          </div>
        ) : (
          <div className="app-decide-buttons">
            {a.status === 'new' && <button type="button" className="secondary-button" disabled={busy} onClick={() => void patch({ status: 'reviewing' }, 'Marked as in review.')}><Icon>manage_search</Icon>Start review</button>}
            {a.status !== 'needs_info' && a.status !== 'rejected' && <button type="button" className="secondary-button" onClick={() => setDecision('needs_info')}><Icon>help</Icon>Ask for more info</button>}
            {a.status !== 'approved' && (
              <button type="button" className="call-button" disabled={missing.length > 0} onClick={() => setDecision('approved')} title={missing.length ? `First confirm: ${missing.map((c) => labelFor(VERIFICATION_CHECKS, c)).join('; ')}` : undefined}>
                <Icon>verified</Icon>Approve
              </button>
            )}
            {a.status !== 'rejected' && <button type="button" className="secondary-button is-danger" onClick={() => setDecision('rejected')}><Icon>block</Icon>Decline</button>}
            {(a.status === 'rejected' || a.status === 'approved') && <button type="button" className="secondary-button" disabled={busy} onClick={() => void patch({ status: 'reviewing', notify: false }, 'Reopened.')}><Icon>undo</Icon>Reopen</button>}
          </div>
        )}
        {missing.length > 0 && a.status !== 'approved' && !decision && <p className="app-hint"><Icon>lock</Icon>Approve unlocks when the required checks are ticked.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {ok && <p className="form-ok" role="status"><Icon>check_circle</Icon>{ok}</p>}
      </section>

      <section className="app-block">
        <h3><Icon>history</Icon>History</h3>
        <ol className="app-history">
          {[...a.history].reverse().map((h, i) => (
            <li key={`${h.at}-${i}`}>
              <StatusPill status={h.status} />
              <span><time dateTime={h.at}>{dateTime(h.at)}</time>{h.note && <q>{h.note}</q>}</span>
            </li>
          ))}
        </ol>
      </section>

      <button type="button" className="app-delete" onClick={() => void remove()}><Icon>delete</Icon>Delete application (data request)</button>
    </article>
  );
}

// ── Security ──────────────────────────────────────────────────────────────────

const AUDIT: Record<string, { label: string; icon: string; group: 'signin' | 'export' | 'change' | 'apps' }> = {
  login: { label: 'Signed in', icon: 'login', group: 'signin' },
  login_failed: { label: 'Failed sign-in', icon: 'gpp_bad', group: 'signin' },
  logout: { label: 'Signed out', icon: 'logout', group: 'signin' },
  settings_saved: { label: 'AI settings changed', icon: 'tune', group: 'change' },
  settings_reset: { label: 'AI settings reset', icon: 'restart_alt', group: 'change' },
  launch_saved: { label: 'Launch date changed', icon: 'event', group: 'change' },
  waitlist_removed: { label: 'Removed from waitlist', icon: 'person_remove', group: 'change' },
  waitlist_exported: { label: 'Waitlist exported', icon: 'download', group: 'export' },
  sessions_exported: { label: 'Sessions exported', icon: 'download', group: 'export' },
  applications_exported: { label: 'Applications exported', icon: 'download', group: 'export' },
  brief_written: { label: 'AI summary written', icon: 'auto_awesome', group: 'change' },
  application_updated: { label: 'Application updated', icon: 'how_to_reg', group: 'apps' },
  application_deleted: { label: 'Application deleted', icon: 'delete', group: 'apps' },
};

function SecurityPanel({ status, onSignedOut }: { status: AdminStatus; onSignedOut: () => void }) {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState('');
  const [group, setGroup] = useState<'all' | 'signin' | 'export' | 'change' | 'apps'>('all');
  useEffect(() => {
    api<{ entries: AuditEntry[] }>('/api/admin/audit').then((r) => setEntries(r.entries)).catch((err: unknown) => {
      if ((err as { signedOut?: boolean }).signedOut) onSignedOut();
      else setError(err instanceof Error ? err.message : 'The audit log could not be loaded.');
    });
  }, []);
  const failed24h = entries?.filter((e) => e.action === 'login_failed' && Date.now() - Date.parse(e.at) < 86_400_000).length ?? 0;
  const shown = (entries ?? []).filter((e) => group === 'all' || AUDIT[e.action]?.group === group);

  return (
    <>
      <div className="status-grid">
        <StatusCard title="Two-step sign-in" icon="phonelink_lock" ok={status.totpEnabled}
          detail={status.totpEnabled ? 'A code from an authenticator app is needed as well as the password.' : 'Off. Run `npm run admin:2fa`, add the key to your authenticator app, and set ADMIN_TOTP_SECRET on the server.'} />
        <StatusCard title="Admin password" icon="password" ok={status.adminPasswordLength >= 16}
          detail={status.adminPasswordLength >= 16 ? `${status.adminPasswordLength} characters. Changing it signs everyone out.` : `${status.adminPasswordLength} characters. Use 16 or more (a passphrase of 4–5 random words). Changing it signs everyone out.`} />
        <StatusCard title="Sign-in protection" icon="lock_clock" ok={status.sessionSecretConfigured}
          detail="5 tries per 15 minutes per connection · sessions end after 8 hours · signing out ends the session on the server · cookie is HttpOnly, SameSite=Strict, __Host- on HTTPS." />
        <StatusCard title="Browser protections" icon="security" ok
          detail="Content-Security-Policy, HSTS, no framing, nosniff, strict referrer, camera and microphone for this site only, cross-site writes refused." />
        <StatusCard title="Database access" icon="database" ok={status.storage === 'supabase' && status.databaseOk === true}
          detail={status.storage === 'supabase' ? (status.databaseOk ? 'Row Level Security on every table; the browser key can only reach a person\'s own backed-up check-ins.' : 'Run the migrations in supabase/migrations (see System).') : 'Local files: fine for testing, but set up Supabase before real data.'} />
        <StatusCard title="Alerts for new applications" icon="notifications_active" ok={status.adminAlerts}
          detail={status.adminAlerts ? 'The team is emailed (without applicant details) when someone applies.' : 'Optional: set ADMIN_NOTIFY_EMAIL to be emailed when someone applies.'} />
      </div>

      {failed24h >= 3 && <p className="form-error admin-error" role="alert"><Icon>gpp_bad</Icon> {failed24h} failed sign-ins in the last 24 hours. If that wasn't you, change ADMIN_PASSWORD and turn on two-step sign-in.</p>}

      <section className="admin-panel">
        <div className="panel-heading"><span className="panel-icon"><Icon>receipt_long</Icon></span><div><h2>Audit log</h2><p>Sign-ins, exports, changes and decisions. It can't be edited; entries are kept for two years.</p></div></div>
        <div className="chip-row" role="radiogroup" aria-label="Filter the audit log">
          {([['all', 'Everything'], ['signin', 'Sign-ins'], ['apps', 'Applications'], ['export', 'Exports'], ['change', 'Changes']] as const).map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={group === id} className={`chip ${group === id ? 'is-on' : ''}`} onClick={() => setGroup(id)}>{label}</button>
          ))}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!entries && !error ? <div className="admin-loading"><span className="spinner" /> Loading…</div> : shown.length === 0 ? <p className="ratings-empty">Nothing here yet.</p> : (
          <div className="people-table-wrap">
            <table className="people-table audit-table">
              <thead><tr><th scope="col">When</th><th scope="col">What</th><th scope="col" className="hide-small">Details</th><th scope="col" className="hide-small">From</th></tr></thead>
              <tbody>
                {shown.map((e, i) => (
                  <tr key={`${e.at}-${i}`} className={e.action === 'login_failed' ? 'is-bad' : ''}>
                    <td><time dateTime={e.at} title={dateTime(e.at)}>{ago(e.at)}</time></td>
                    <th scope="row"><span className="audit-what"><Icon>{AUDIT[e.action]?.icon ?? 'history'}</Icon>{AUDIT[e.action]?.label ?? e.action}</span>{e.target && <small>{e.target}</small>}</th>
                    <td className="hide-small"><small>{e.detail ?? '–'}</small></td>
                    <td className="hide-small"><small className="is-mono">{e.ip ?? '–'}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="admin-note"><Icon>info</Icon>IP addresses are shortened (the last part is dropped). Conversations are never logged.</p>
      </section>

      <section className="admin-panel checklist-panel">
        <div className="panel-heading"><span className="panel-icon"><Icon>checklist</Icon></span><div><h2>Keep the accounts around the app safe too</h2><p>Most breaches start with a stolen password elsewhere (see docs/SECURITY.md)</p></div></div>
        <ul className="checklist">
          <li><Icon>check_circle</Icon><span><strong>Two-step sign-in everywhere.</strong> GitHub, Render, Supabase, Google (Gemini key), Mailtrap and your email.</span></li>
          <li><Icon>check_circle</Icon><span><strong>Secrets only in Render's Environment.</strong> Never in git, chat or email. Rotate a key straight away if it leaks.</span></li>
          <li><Icon>check_circle</Icon><span><strong>Spending caps.</strong> Set a budget alert on the Gemini key so abuse can't run up a bill.</span></li>
          <li><Icon>check_circle</Icon><span><strong>Backups.</strong> Export the waitlist and applications regularly until Supabase backups are on a paid plan.</span></li>
        </ul>
      </section>
    </>
  );
}
