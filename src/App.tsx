/**
 * Top-level routes (no router library, just the path):
 *   /admin  Care Console: analytics, people and sessions, feedback, AI settings, system status (admin/)
 *   /rate   rating page opened from the session email
 *   /safeguarding  the safeguarding policy and terms of use (also opens as a modal in the app)
 *   /waitlist  join the AnyAdvice app waitlist (also opens as a sheet from Mood, Talk and counsellors)
 *   /join-as-a-professional  counsellors, psychologists and other professionals apply to offer sessions (ApplyPage)
 *   /       the mood check-in (MoodPage), the first home tab and the default page
 *           (/mood also opens it, for older links and reminder notifications)
 *   /talk   the voice/video session with Ayuda (VoicePage), the second tab
 */
import { useCallback, useEffect, useState } from 'react';
import { BRAND, COMPANION_NAME } from '../shared/brand';
import { MoodPage } from './MoodPage';
import { PolicyPage } from './Policy';
import { RatePage } from './RatePage';
import { AdminPage } from './admin/AdminPage';
import { ApplyPage } from './ApplyPage';
import { AppTabs, useTheme, type AppTab } from './ui';
import { VoicePage, type PendingCheckIn } from './VoicePage';
import { WaitlistHost, WaitlistPage } from './Waitlist';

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
      {/* Last, so the waitlist sheet stacks above any sheet it is opened from. */}
      <WaitlistHost />
    </>
  );
}

/** Picks the page from the URL path. */
export default function App() {
  const path = window.location.pathname;
  if (path.startsWith('/admin')) return <AdminPage />;
  if (path.startsWith('/rate')) return <RatePage />;
  if (path.startsWith('/safeguarding')) return <PolicyPage />;
  if (path.startsWith('/waitlist')) return <WaitlistPage />;
  if (path.startsWith('/join-as-a-professional') || path.startsWith('/apply')) return <ApplyPage />;
  return <Home />;
}
