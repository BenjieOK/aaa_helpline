/**
 * Top-level routes (no router library, just the path):
 *   /admin  Care Console: service status, session ratings, launch checklist
 *   /rate   rating page opened from the session email
 *   /       the mood check-in (MoodPage), the first home tab and the default page
 *           (/mood also opens it, for older links and reminder notifications)
 *   /talk   the voice/video session with Ayuda (VoicePage), the second tab
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BRAND, COMPANION_NAME } from '../shared/brand';
import { MoodPage } from './MoodPage';
import { RatePage } from './RatePage';
import { AppTabs, Icon, LogoLockup, ThemeToggle, useTheme, type AppTab } from './ui';
import { VoicePage, type PendingCheckIn } from './VoicePage';

type AdminStatus = {
  voiceConfigured: boolean;
  voiceModel: string;
  voiceName: string;
  nvidiaConfigured: boolean;
  model: string;
  textModel: string;
  emailConfigured: boolean;
  emailProvider: 'mailtrap' | 'smtp' | 'none';
  /** Null when the ratings couldn't be read (e.g. the database is unreachable). */
  ratings: {
    count: number;
    average: number | null;
    distribution: number[];
    recentComments: { score: number; comment: string; at: string }[];
  } | null;
  storage: 'supabase' | 'local';
  databaseOk: boolean | null;
  databaseError: string | null;
  syncAvailable: boolean;
  remindersEnabled: boolean;
  reminderCount: number | null;
  adminConfigured: boolean;
  sessionSecretConfigured: boolean;
  conversationStorage: string;
};

/** Care Console: sign-in, configuration status, session ratings and the launch checklist. */
function AdminPage() {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadStatus = async () => {
    const response = await fetch('/api/admin/status');
    if (response.status === 401) {
      setSignedIn(false);
      return;
    }
    const result = await response.json() as AdminStatus & { error?: string };
    if (!response.ok) throw new Error(result.error || 'Unable to load admin status.');
    setStatus(result);
    setSignedIn(true);
  };

  useEffect(() => {
    void loadStatus().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load admin status.');
      setSignedIn(false);
    });
  }, []);

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || 'Sign-in failed.');
      setPassword('');
      await loadStatus();
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setError('');
    try {
      const response = await fetch('/api/admin/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Could not sign out. Please try again.');
      setStatus(null);
      setSignedIn(false);
    } catch (logoutError) {
      setError(logoutError instanceof Error ? logoutError.message : 'Could not sign out.');
    }
  };

  return (
    <div className="admin-page">
      <header className="site-header">
        <LogoLockup suffix="Care Console" />
        <div className="header-actions">
          <a className="admin-link" href="/">Client view</a>
          <ThemeToggle />
        </div>
      </header>
      <main className="admin-main">
        {signedIn === null ? (
          <div className="admin-loading"><span className="spinner" /> Checking admin access…</div>
        ) : !signedIn ? (
          <section className="login-card">
            <div className="login-mark"><Icon>lock</Icon></div>
            <span className="eyebrow">ADMIN ACCESS</span>
            <h1>Welcome back.</h1>
            <p>Sign in to check the service configuration and hosting checklist.</p>
            <form onSubmit={signIn}>
              <label htmlFor="admin-password">Admin password</label>
              <input
                autoComplete="current-password"
                id="admin-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              {error && <p className="form-error" role="alert">{error}</p>}
              <button className="primary-button login-button" type="submit" disabled={busy || !password}>
                {busy ? 'Signing in…' : 'Sign in'} <Icon>arrow_forward</Icon>
              </button>
            </form>
            <p className="login-footnote">The admin password is set by the service owner on the server.</p>
          </section>
        ) : (
          <section className="admin-dashboard">
            <div className="admin-title-row">
              <div>
                <span className="eyebrow">SERVICE OVERVIEW</span>
                <h1>Good to see you.</h1>
                <p>Check what is connected before you share this service.</p>
              </div>
              <button className="secondary-button" type="button" onClick={() => void signOut()}>
                <Icon>logout</Icon> Sign out
              </button>
            </div>
            {error && <p className="form-error admin-error" role="alert">{error}</p>}
            {status ? (
              <>
                <div className="status-grid">
                  <StatusCard title="Voice calls (Gemini Live)" detail={status.voiceConfigured ? 'API key is set' : 'API key not set'} ok={status.voiceConfigured} icon="graphic_eq" />
                  <StatusCard title="Session emails" detail={status.emailProvider === 'mailtrap' ? 'Sending with Mailtrap' : status.emailProvider === 'smtp' ? 'Sending with SMTP' : 'No provider · dev outbox only'} ok={status.emailConfigured} icon="mail" />
                  <StatusCard title="Admin sign-in" detail={status.adminConfigured && status.sessionSecretConfigured ? 'Protected and configured' : 'Configuration incomplete'} ok={status.adminConfigured && status.sessionSecretConfigured} icon="admin_panel_settings" />
                  <StatusCard
                    title="Data storage"
                    detail={status.storage === 'local'
                      ? 'Local files · lost on restart. Set up Supabase'
                      : status.databaseOk ? `Supabase connected${status.syncAvailable ? ' · check-in sync on' : ' · sync off (no publishable key)'}` : 'Supabase set, but tables are missing or the key is wrong'}
                    ok={status.storage === 'supabase' && status.databaseOk === true}
                    icon="database"
                  />
                  <StatusCard title="Check-in reminders" detail={status.remindersEnabled ? `Push on · ${status.reminderCount ?? '?'} ${status.reminderCount === 1 ? 'device' : 'devices'}` : 'Push keys not set'} ok={status.remindersEnabled} icon="notifications_active" />
                  <StatusCard title="Conversation storage" detail="Not retained after the request" ok icon="privacy_tip" />
                </div>
                <section className="admin-panel">
                  <div className="panel-heading"><span className="panel-icon"><Icon>tune</Icon></span><div><h2>AI service</h2><p>Server-side settings for the wellbeing companion</p></div></div>
                  <div className="settings-line"><span>Voice model</span><code>{status.voiceModel}</code></div>
                  <div className="settings-line"><span>Voice</span><code>{status.voiceName}</code></div>
                  <div className="settings-line"><span>Gemini API key</span><strong className={status.voiceConfigured ? 'text-good' : 'text-warn'}>{status.voiceConfigured ? 'Configured on server · browsers get single-use tokens' : 'Missing — add GEMINI_API_KEY'}</strong></div>
                  <div className="settings-line"><span>Text chat model</span><code>{status.textModel}</code></div>
                  <div className="settings-line"><span>NVIDIA API key</span><strong className={status.nvidiaConfigured ? 'text-good' : 'text-warn'}>{status.nvidiaConfigured ? 'Configured on server' : 'Missing — add NIM_API_KEY'}</strong></div>
                  <div className="settings-line"><span>Conversation data</span><strong>{status.conversationStorage}</strong></div>
                </section>
                <section className="admin-panel">
                  <div className="panel-heading"><span className="panel-icon"><Icon>database</Icon></span><div><h2>Data storage</h2><p>Ratings, reminders and backed-up check-ins</p></div></div>
                  <div className="settings-line"><span>Provider</span><strong className={status.storage === 'supabase' ? 'text-good' : 'text-warn'}>{status.storage === 'supabase' ? 'Supabase (Postgres)' : 'Local files — add SUPABASE_URL and SUPABASE_SECRET_KEY'}</strong></div>
                  {status.storage === 'supabase' && (
                    <div className="settings-line"><span>Database tables</span><strong className={status.databaseOk ? 'text-good' : 'text-warn'}>{status.databaseOk ? 'All found' : `Problem: ${status.databaseError ?? 'unknown'} — run the migration in supabase/migrations`}</strong></div>
                  )}
                  <div className="settings-line"><span>Check-in sync</span><strong className={status.syncAvailable ? 'text-good' : 'text-warn'}>{status.syncAvailable ? 'Available · people can sign in to back up' : 'Off — add SUPABASE_PUBLISHABLE_KEY'}</strong></div>
                  <div className="settings-line"><span>Private notes</span><strong>Stay on the device · never uploaded</strong></div>
                </section>
                <section className="admin-panel">
                  <div className="panel-heading"><span className="panel-icon"><Icon>star</Icon></span><div><h2>Session ratings</h2><p>From the survey link in end-of-session emails</p></div></div>
                  {!status.ratings ? (
                    <p className="ratings-empty text-warn">Ratings could not be loaded. Check the data storage settings above.</p>
                  ) : status.ratings.count === 0 ? (
                    <p className="ratings-empty">No ratings yet.</p>
                  ) : (
                    <>
                      <div className="ratings-headline">
                        <strong>{status.ratings.average?.toFixed(1)}</strong>
                        <span>average from {status.ratings.count} {status.ratings.count === 1 ? 'rating' : 'ratings'}</span>
                      </div>
                      <div className="ratings-bars">
                        {[5, 4, 3, 2, 1].map((score) => {
                          const n = status.ratings!.distribution[score - 1];
                          return (
                            <div key={score}>
                              <span>{score} <Icon>star</Icon></span>
                              <span className="bar"><span style={{ width: `${(n / status.ratings!.count) * 100}%` }} /></span>
                              <span>{n}</span>
                            </div>
                          );
                        })}
                      </div>
                      {status.ratings.recentComments.length > 0 && (
                        <ul className="ratings-comments">
                          {status.ratings.recentComments.map((c) => (
                            <li key={c.at}><span>{'★'.repeat(c.score)}</span>{c.comment}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </section>
                <section className="admin-panel checklist-panel">
                  <div className="panel-heading"><span className="panel-icon"><Icon>checklist</Icon></span><div><h2>Before going live</h2><p>A few important steps for the service owner</p></div></div>
                  <ul className="checklist">
                    <li><Icon>check_circle</Icon><span><strong>Keep keys private.</strong> Store Gemini, Mailtrap/SMTP and admin secrets in your hosting provider’s secret manager, never in browser code.</span></li>
                    <li><Icon>check_circle</Icon><span><strong>Review privacy terms.</strong> Confirm Google’s and NVIDIA’s current data handling terms and publish a privacy notice before real users share sensitive information.</span></li>
                    <li><Icon>check_circle</Icon><span><strong>Set local support details.</strong> Review the crisis and emergency links for the countries where you will offer the service.</span></li>
                    <li><Icon>check_circle</Icon><span><strong>Replace the demo directory.</strong> The counsellors in shared/counsellors.ts are sample profiles. Load verified professionals before launch.</span></li>
                    <li><Icon>check_circle</Icon><span><strong>Get clinical review.</strong> A qualified mental-health professional should review the language, safety behavior, and referral process.</span></li>
                  </ul>
                </section>
              </>
            ) : (
              <div className="admin-loading"><span className="spinner" /> Loading service status…</div>
            )}
          </section>
        )}
      </main>
      <footer className="site-footer"><span>AnyAdvice Helpline · Care Console</span><a href="/">Back to client view</a></footer>
    </div>
  );
}

/** One configuration tile on the Care Console. */
function StatusCard({ title, detail, ok, icon }: { title: string; detail: string; ok: boolean; icon: string }) {
  return (
    <article className="status-card">
      <span className="status-icon"><Icon>{icon}</Icon></span>
      <div><h2>{title}</h2><p>{detail}</p></div>
      <span className={`status-pill ${ok ? 'good' : 'warn'}`}><span />{ok ? 'Ready' : 'Action needed'}</span>
    </article>
  );
}

const tabFromPath = (): AppTab => (window.location.pathname.startsWith('/talk') ? 'talk' : 'mood');

/**
 * The two home tabs. Both pages stay mounted and are hidden when not shown,
 * so a live session with Ayuda keeps going while someone logs a check-in,
 * and a half-finished check-in survives a look at the session tab.
 */
function Home() {
  const [tab, setTab] = useState<AppTab>(tabFromPath);
  const [dark, toggleTheme] = useTheme();
  const [live, setLive] = useState(false);
  const [checkIn, setCheckIn] = useState<PendingCheckIn | null>(null);

  useEffect(() => {
    const onPop = () => setTab(tabFromPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    document.title = tab === 'mood' ? `Mood check-in · ${BRAND.product}` : `${COMPANION_NAME} · ${BRAND.product}`;
  }, [tab]);

  const go = useCallback((next: AppTab) => {
    if (next === tabFromPath()) return setTab(next);
    window.history.pushState(null, '', next === 'talk' ? '/talk' : '/');
    setTab(next);
  }, []);

  const tabs = (current: AppTab) => <AppTabs tab={current} onChange={go} live={live} />;

  return (
    <>
      <VoicePage
        hidden={tab !== 'talk'}
        tabs={tabs('talk')}
        dark={dark}
        onToggleTheme={toggleTheme}
        checkIn={checkIn}
        onClearCheckIn={() => setCheckIn(null)}
        onLiveChange={setLive}
      />
      <div hidden={tab !== 'mood'}>
        <MoodPage
          tabs={tabs('mood')}
          dark={dark}
          onToggleTheme={toggleTheme}
          onTalk={(context, label) => { setCheckIn({ context, label }); go('talk'); }}
        />
      </div>
    </>
  );
}

/** Picks the page from the URL path. */
export default function App() {
  const path = window.location.pathname;
  if (path.startsWith('/admin')) return <AdminPage />;
  if (path.startsWith('/rate')) return <RatePage />;
  return <Home />;
}
