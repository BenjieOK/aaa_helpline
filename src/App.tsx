/**
 * Top-level routes (no router library, just the path):
 *   ADMIN_PATH  Care Console (admin/): only where the server marks the page (see consolePath.ts);
 *           /admin in development. Loaded as its own file, so the public pages never download it.
 *   /rate   rating page opened from the session email
 *   /reminders  confirm or stop email and WhatsApp reminders (links in those messages)
 *   /safeguarding  the safeguarding policy and terms of use (also opens as a modal in the app)
 *   /waitlist  join the AnyAdvice app waitlist (also opens as a sheet from Mood, Talk and counsellors)
 *   /join-as-a-professional  counsellors, psychologists and other professionals apply to offer sessions (ApplyPage)
 *   /contact  email, WhatsApp and office; also the old /careers page (ContactPage)
 *   /       the mood check-in (MoodPage), the first home tab and the default page
 *           (/mood also opens it, for older links and reminder notifications)
 *   /talk   the voice/video session with Ayuda (VoicePage), the second tab
 *
 * This app is anyadvice.org. Links to the earlier landing site keep working:
 * the server redirects /privacy, /terms and /careers (server/index.ts), and
 * the old home-page anchors (#waitlist, #survey, #features, #demo) open the
 * waitlist page here.
 */
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { BRAND, COMPANION_NAME } from '../shared/brand';
import { MoodPage } from './MoodPage';
import { PolicyPage } from './Policy';
import { RatePage } from './RatePage';
import { ReminderLinkPage } from './ReminderLinkPage';
import { consoleBase, inConsole } from './consolePath';
import { ApplyPage } from './ApplyPage';
import { ContactPage } from './ContactPage';
import { useCheckInNudge } from './reminders';
import { AppTabs, Icon, useTheme, type AppTab } from './ui';
import { VoicePage, type PendingCheckIn } from './VoicePage';
import { WaitlistHost, WaitlistPage } from './Waitlist';

const AdminPage = lazy(() => import('./admin/AdminPage').then((m) => ({ default: m.AdminPage })));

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
  const nudge = useCheckInNudge();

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
      {/* The in-app check-in reminder on the Talk tab (the Mood tab shows its own), never during a session. */}
      {tab === 'talk' && !live && nudge.due && (
        <div className="checkin-nudge is-toast" role="status">
          <span className="checkin-nudge-icon"><Icon>notifications_active</Icon></span>
          <span className="checkin-nudge-copy"><strong>Time for your check&#8209;in</strong><small>{nudge.message}</small></span>
          <button type="button" className="checkin-nudge-go" onClick={() => go('mood')}>Check in</button>
          <button type="button" className="checkin-nudge-close" onClick={nudge.later} aria-label="Remind me later"><Icon>close</Icon></button>
        </div>
      )}
      {/* Last, so the waitlist sheet stacks above any sheet it is opened from. */}
      <WaitlistHost />
    </>
  );
}

/** Anchors on the earlier anyadvice.org home page, and where they live now. */
const OLD_HOME_ANCHORS: Record<string, string> = {
  '#waitlist': '/waitlist#join',
  '#survey': '/waitlist#survey',
  '#features': '/waitlist',
  '#demo': '/waitlist',
};

/** Picks the page from the URL path. */
export default function App() {
  const path = window.location.pathname;
  const moved = path === '/' ? OLD_HOME_ANCHORS[window.location.hash] : undefined;
  if (moved) {
    window.location.replace(moved);
    return null;
  }
  if (inConsole(path, consoleBase())) return <Suspense fallback={null}><AdminPage /></Suspense>;
  if (path.startsWith('/rate')) return <RatePage />;
  if (path.startsWith('/reminders')) return <ReminderLinkPage />;
  if (path.startsWith('/safeguarding')) return <PolicyPage />;
  if (path.startsWith('/waitlist')) return <WaitlistPage />;
  if (path.startsWith('/join-as-a-professional') || path.startsWith('/apply')) return <ApplyPage />;
  if (path.startsWith('/contact')) return <ContactPage />;
  return <Home />;
}
