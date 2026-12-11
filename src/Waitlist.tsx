/**
 * The AnyAdvice app waitlist, inside the helpline.
 *
 * - openWaitlist(source) opens the sign-up sheet from anywhere (the Mood page
 *   card, the Talk page line, the "coming soon" box next to counsellors).
 *   <WaitlistHost /> in App.tsx listens and shows it.
 * - The form shows how many people have joined and a countdown to launch
 *   (the date is set in the Care Console). Joining asks for a name, email,
 *   optional phone and consent.
 * - Afterwards: the place in the queue, an optional five-step survey (the
 *   same questions as the anyadvice.org survey), and sharing.
 * - /waitlist is the same as a page, laid out like anyadvice.org: the count
 *   with five faces, the countdown, the form beside a sample of the app on a
 *   phone, and a survey section anyone can answer (joining is its last step).
 *   It also handles the confirmation email's survey (?t=) and leave (?leave=) links.
 *
 * This device remembers that it joined (localStorage), so the prompts turn
 * into "You're on the waitlist" instead of asking again.
 */
import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { APP_LIVE, APP_NAME, BRAND, COMPANION_NAME, CRISIS_LINES, LEGAL, telHref } from '../shared/brand';
import {
  BUDGET, BUDGET_BANDS, budgetBand, budgetLabel, isWaitlistSource, NOTES_MAX, WAITLIST_AGES, WAITLIST_EMAIL, WAITLIST_FORMATS,
  WAITLIST_FREQUENCY, WAITLIST_HEARD, WAITLIST_INTERESTS, WAITLIST_LICENCE, WAITLIST_PAYMENT, WAITLIST_ROLES,
  type WaitlistRole, type WaitlistSource, type WaitlistSurvey,
} from '../shared/waitlist';
import { countryOptions, DEFAULT_COUNTRY, dialCode, dropFirstZero, flag, splitInternational, toInternational } from '../shared/countries';
import { clientId, knownEmail } from './analytics';
import { PolicyLink } from './Policy';
import { Icon, LogoLockup, Sheet, SiteFooter, ThemeToggle, WhatsAppIcon } from './ui';

const STORE_KEY = 'aaa-waitlist';
const OPEN_EVENT = 'aaa:waitlist-open';
const CHANGED_EVENT = 'aaa:waitlist-changed';

/** What this device remembers after joining. The token lets it answer the survey later. */
export type Joined = {
  email: string; role: WaitlistRole; position: number | null; token: string | null; at: string;
  /** Survey answers saved from this device, shown again when the sheet reopens. */
  prefs?: WaitlistSurvey;
  /** True once the last survey step was submitted. */
  surveyDone?: boolean;
};

function readJoined(): Joined | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw) as Joined : null;
  } catch {
    return null;
  }
}

function saveJoined(joined: Joined | null): void {
  try {
    if (joined) localStorage.setItem(STORE_KEY, JSON.stringify(joined));
    else localStorage.removeItem(STORE_KEY);
  } catch { /* private mode: the sheet still works for this visit */ }
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

/** Whether this device has joined; updates when it joins or leaves, in any tab. */
export function useJoined(): Joined | null {
  const [joined, setJoined] = useState(readJoined);
  useEffect(() => {
    const update = () => setJoined(readJoined());
    window.addEventListener(CHANGED_EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(CHANGED_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return joined;
}

/** Opens the waitlist sheet. `source` says where, for the Care Console. */
export function openWaitlist(source: WaitlistSource): void {
  window.dispatchEvent(new CustomEvent<WaitlistSource>(OPEN_EVENT, { detail: source }));
}

/* ── Count and launch date, shared by every view ─────────────────────────── */

type Info = { total: number; launchAt: string | null };
let info: Info | null = null;
let infoRequest: Promise<void> | null = null;
const infoListeners = new Set<() => void>();
const setInfo = (next: Info) => { info = next; infoListeners.forEach((listener) => listener()); };

/** How many people have joined and when the app launches (fetched once per visit). */
function useWaitlistInfo(): Info | null {
  const [, rerender] = useState(0);
  useEffect(() => {
    const listener = () => rerender((n) => n + 1);
    infoListeners.add(listener);
    infoRequest ??= fetch('/api/waitlist')
      .then((response) => (response.ok ? response.json() as Promise<Info> : null))
      .then((result) => { if (result) setInfo(result); })
      .catch(() => undefined);
    return () => { infoListeners.delete(listener); };
  }, []);
  return info;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
  return result;
}

/** Five faces beside the count, as on anyadvice.org. Decorative only. */
const FACES = [1, 2, 3, 4, 5].map((n) => `/waitlist/joined-${n}.jpg`);

/** "Join N people already on the waitlist" with up to five faces, or "Be one of the first to join" while the list is empty. */
function JoinedCount({ total }: { total: number | undefined }) {
  if (total === undefined) return <div className="waitlist-count is-loading" aria-hidden="true" />;
  return (
    <div className="waitlist-count">
      {total > 0 && (
        <span className="waitlist-faces" aria-hidden="true">
          {FACES.slice(0, Math.min(FACES.length, total)).map((src) => <img key={src} src={src} alt="" width={34} height={34} decoding="async" />)}
        </span>
      )}
      <span>{total > 0
        ? <>Join <strong>{total.toLocaleString('en-GB')}</strong> {total === 1 ? 'person' : 'people'} already on the waitlist</>
        : <>Be one of the <strong>first</strong> to join</>}</span>
    </div>
  );
}


/** Ticks once a second until the launch date, then stops. */
function useLaunchClock(launchAt: string | null | undefined) {
  const [now, setNow] = useState(() => Date.now());
  const target = launchAt ? Date.parse(launchAt) : NaN;
  const running = Number.isFinite(target) && target > now;
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  const left = running ? Math.floor((target - now) / 1000) : 0;
  const units = [
    { value: Math.floor(left / 86400), label: 'Days', short: 'd' },
    { value: Math.floor((left % 86400) / 3600), label: 'Hours', short: 'h' },
    { value: Math.floor((left % 3600) / 60), label: 'Mins', short: 'm' },
    { value: left % 60, label: 'Secs', short: 's' },
  ];
  return { target, running, units };
}

/**
 * One number as flip-clock tiles. Each digit is keyed by its place and value,
 * so only the digits that change re-mount and play the flip.
 */
function ClockDigits({ value, width }: { value: number; width: number }) {
  const text = String(value).padStart(width, '0');
  return (
    <span className="clock-digits">
      {[...text].map((digit, i) => (
        <span key={`${text.length - i}-${digit}`} className="clock-digit"><span>{digit}</span></span>
      ))}
    </span>
  );
}

const CLOCK_SHORT = ['days', 'hrs', 'min', 'sec'];

/**
 * The launch countdown as a digital clock: days, hours, minutes and seconds
 * in tiles, the seconds in a lighter tile, each changing digit flipping in
 * and the colons blinking with each tick. Hidden from screen readers; the parent
 * carries a spoken version that doesn't change every second.
 */
function LaunchClock({ units, compact = false }: { units: { value: number; label: string }[]; compact?: boolean }) {
  const secs = units[3].value;
  return (
    <span className={`launch-clock ${compact ? 'is-compact' : ''}`} aria-hidden="true">
      {units.map((unit, i) => (
        <Fragment key={unit.label}>
          {i > 0 && <span key={`colon-${i}-${secs}`} className="clock-colon"><i /><i /></span>}
          <span className={`clock-group ${i === 3 ? 'is-secs' : ''}`}>
            <ClockDigits value={unit.value} width={2} />
            <small>{compact ? CLOCK_SHORT[i] : unit.label}</small>
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/** Counts down to the launch date. Large on the page, a small pill in the sheet. */
export function Countdown({ launchAt, size = 'large' }: { launchAt: string | null | undefined; size?: 'large' | 'small' }) {
  const { target, running, units } = useLaunchClock(launchAt);

  if (launchAt === undefined) return null;
  if (!Number.isFinite(target)) {
    return size === 'small' ? null : <p className="countdown-note"><Icon>event</Icon>Launch date coming soon. Join to hear first.</p>;
  }
  if (!running) {
    return <p className={size === 'small' ? 'countdown-pill' : 'countdown-note'}><Icon>celebration</Icon>Early access is opening now</p>;
  }
  const date = new Date(target).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Accra' });
  const spoken = `The ${APP_NAME} launches on ${date}, in ${units[0].value} days and ${units[1].value} hours.`;

  if (size === 'small') {
    return (
      <div className="countdown-strip" role="timer" aria-label={spoken}>
        <span className="countdown-strip-label"><Icon>schedule</Icon>Launching in</span>
        <LaunchClock units={units} compact />
      </div>
    );
  }
  return (
    <div className="countdown" role="timer" aria-label={spoken}>
      <span className="countdown-label">The app launches in</span>
      <LaunchClock units={units} />
      <span className="countdown-date"><Icon>event</Icon>{date}</span>
    </div>
  );
}

/* ── A prototype of the app: a chat with a counsellor you can tap through ── */

type ChatLine = { from: 'client' | 'counsellor' | 'system'; text: string };
type Reply = { label: string; says: string; answer: string; next?: Reply[] };

const COUNSELLOR = { name: 'Counsellor A', first: 'Counsellor A', photo: '/waitlist/counsellor.jpg' };

/**
 * The demo script. Topics are everyday ones on purpose; the demo never
 * pretends to handle a crisis. Every path ends with booking a session.
 */
const OPENING = `Hi, I'm ${COUNSELLOR.first}. This is a private space, and you can stay anonymous. What would you like to talk about?`;
const BOOK = 'Would you like to book a session? We can talk properly by chat, voice or video.';
const REPLIES: Reply[] = [
  {
    label: 'Work stress', says: 'Work has been really stressful lately.',
    answer: 'Thank you for telling me. Stress at work can follow us home. What is weighing on you most?',
    next: [
      { label: 'Too much to do', says: "There's just too much to do and I'm falling behind.", answer: "That sounds exhausting. Together we can look at what's in your control and try one small change this week." },
      { label: 'Tension with my boss', says: "I don't get on with my boss.", answer: 'That can make every day feel heavy. We can work out how to handle those conversations so they take less out of you.' },
    ],
  },
  {
    label: "I can't sleep", says: "I can't switch off at night.",
    answer: 'That sounds tiring. When your head hits the pillow, what tends to come up?',
    next: [
      { label: 'Worries about tomorrow', says: 'I keep worrying about tomorrow.', answer: "Many people feel this way. We can build a wind-down routine that suits you, and ways to put tomorrow's worries down for the night." },
      { label: 'Replaying the day', says: 'I keep replaying the day in my head.', answer: 'That happens a lot when we carry things alone. Talking them through often makes the nights quieter.' },
    ],
  },
  {
    label: 'My relationship', says: 'Things are hard in my relationship.',
    answer: "I'm glad you reached out. Is it more about how you talk to each other, or something else?",
    next: [
      { label: 'We keep arguing', says: 'We keep arguing about small things.', answer: "That's hard to carry. We can look at what sits underneath the arguments, on your own or as a couple." },
      { label: 'I feel distant', says: 'I feel distant from my partner.', answer: 'Feeling far from someone close is lonely. A session gives you space to understand it and decide what you want.' },
    ],
  },
  {
    label: 'Just exploring', says: "I'm just looking around for now.",
    answer: "That's completely fine. You can chat, call or video with a licensed counsellor, and you never have to share your real name. What matters most to you?",
    next: [
      { label: 'Privacy', says: 'Privacy matters most to me.', answer: 'Your sessions are private, and you choose what to share. Many people start anonymously.' },
      { label: 'Cost', says: 'Cost matters most to me.', answer: "You'll choose how to pay, and the survey on this page helps us keep prices fair." },
    ],
  },
];

/**
 * An interactive prototype of the app's chat: tap a reply and the counsellor
 * answers, then offers a session, which leads to the waitlist form (`onJoin`).
 * Scripted, nothing is sent anywhere. Used inside the phone on /waitlist and
 * as the "Preview the app" card above the form in the sheet.
 */
export function ChatPrototype({ onJoin, compact = false }: { onJoin?: () => void; compact?: boolean }) {
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [choices, setChoices] = useState<Reply[]>([]);
  const [typing, setTyping] = useState(false);
  const [booking, setBooking] = useState(false);
  const timers = useRef<number[]>([]);
  const logRef = useRef<HTMLDivElement>(null);

  const later = (ms: number, run: () => void) => { timers.current.push(window.setTimeout(run, reduced ? 0 : ms)); };
  /** The counsellor "types", then says each message in turn. */
  const counsellor = (texts: string[], then: () => void) => {
    const [first, ...rest] = texts;
    if (!first) return then();
    setTyping(true);
    later(Math.min(2200, 700 + first.length * 14), () => {
      setTyping(false);
      setLines((current) => [...current, { from: 'counsellor', text: first }]);
      later(500, () => counsellor(rest, then));
    });
  };

  const start = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setLines([]);
    setChoices([]);
    setBooking(false);
    later(500, () => counsellor([OPENING], () => setChoices(REPLIES)));
  };
  useEffect(() => {
    start();
    return () => timers.current.forEach((t) => window.clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTo({ top: log.scrollHeight, behavior: reduced ? 'auto' : 'smooth' });
  }, [lines, typing, choices, booking, reduced]);

  const pick = (reply: Reply) => {
    setChoices([]);
    setLines((current) => [...current, { from: 'client', text: reply.says }]);
    later(400, () => counsellor(reply.next ? [reply.answer] : [reply.answer, BOOK], () => {
      if (reply.next) setChoices(reply.next);
      else setBooking(true);
    }));
  };
  const call = (kind: string) => setLines((current) => [...current, { from: 'system', text: `${kind} sessions open in the app at launch. Join the waitlist to be first.` }]);

  return (
    <div className={`proto ${compact ? 'is-compact' : ''}`}>
      <header className="phone-head">
        <img className="phone-avatar" src={COUNSELLOR.photo} alt="" width={40} height={40} decoding="async" />
        <span className="phone-who"><strong>{COUNSELLOR.name}</strong><small><i />Online · Counsellor</small></span>
        <span className="phone-actions">
          <button type="button" onClick={() => call('Voice')} aria-label="Voice call (demo)"><Icon>call</Icon></button>
          <button type="button" onClick={() => call('Video')} aria-label="Video call (demo)"><Icon>videocam</Icon></button>
        </span>
      </header>
      <p className="phone-private"><Icon>lock</Icon>Private session · you can stay anonymous</p>
      <div className="phone-messages" ref={logRef} role="log" aria-live="polite" aria-label={`Demo chat with ${COUNSELLOR.name}`}>
        <span className="phone-day">Today</span>
        {lines.map((line, i) => (line.from === 'system'
          ? <p key={i} className="proto-system"><Icon>info</Icon>{line.text}</p>
          : <p key={i} className={`bubble is-${line.from}`}>{line.text}</p>))}
        {typing && <p className="phone-typing"><span className="phone-typing-dots"><span /><span /><span /></span>{COUNSELLOR.first} is typing…</p>}
        {booking && (
          <div className="proto-book">
            <strong><Icon>event_available</Icon>Book a session with {COUNSELLOR.first}</strong>
            <span className="proto-formats"><span><Icon>chat</Icon>Chat</span><span><Icon>call</Icon>Voice</span><span><Icon>videocam</Icon>Video</span></span>
            <small>Booking opens when the app launches.</small>
            {onJoin && <button type="button" className="proto-book-cta" onClick={onJoin}><Icon>rocket_launch</Icon>Join the waitlist to book</button>}
            <button type="button" className="proto-restart" onClick={start}><Icon>replay</Icon>Start over</button>
          </div>
        )}
      </div>
      <footer className="proto-replies">
        {choices.length > 0 ? (
          <>
            <span className="proto-hint">Tap a reply</span>
            <div className="proto-chips">
              {choices.map((reply) => <button key={reply.label} type="button" onClick={() => pick(reply)}>{reply.label}</button>)}
            </div>
          </>
        ) : (
          <div className="phone-input" aria-hidden="true"><Icon>chat_bubble_outline</Icon><span>{typing ? `${COUNSELLOR.first} is typing…` : 'Type a message…'}</span><span className="phone-send"><Icon>send</Icon></span></div>
        )}
      </footer>
    </div>
  );
}

/** The prototype on a phone, with three badges around it, as on anyadvice.org. */
export function PhoneMockup({ onJoin }: { onJoin?: () => void }) {
  return (
    <figure className="phone">
      <div className="phone-stage">
        <div className="phone-frame" role="region" aria-label="Try the app: a demo chat with a counsellor">
          <span className="phone-notch" aria-hidden="true" />
          <div className="phone-screen">
            <ChatPrototype onJoin={onJoin} />
          </div>
        </div>
        <span className="phone-badge is-left" aria-hidden="true"><Icon>lock</Icon>Private &amp; anonymous</span>
        <span className="phone-badge is-right" aria-hidden="true"><Icon>verified</Icon>Licensed counsellors</span>
        <span className="phone-badge is-bottom" aria-hidden="true"><Icon>forum</Icon>Chat, voice or video</span>
      </div>
      <figcaption><Icon>touch_app</Icon>Try it: tap a reply. A demo of the app, not a real counsellor; nothing you tap is sent.</figcaption>
    </figure>
  );
}

/** In the sheet: a small card that opens the prototype above the form. */
function AppPreview({ onJoin }: { onJoin: () => void }) {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <div className="app-preview is-open">
        <div className="app-preview-bar">
          <span><Icon>smartphone</Icon>App preview · demo</span>
          <button type="button" className="sheet-secondary" onClick={() => setOpen(false)}>Hide</button>
        </div>
        <ChatPrototype compact onJoin={() => { setOpen(false); onJoin(); }} />
      </div>
    );
  }
  return (
    <button type="button" className="app-preview" onClick={() => setOpen(true)}>
      <img src={COUNSELLOR.photo} alt="" width={40} height={40} />
      <span className="app-preview-copy">
        <strong>Preview the app</strong>
        <small>Try a chat with a counsellor. Takes 30 seconds.</small>
      </span>
      <span className="app-preview-go"><Icon>play_arrow</Icon></span>
    </button>
  );
}

/* ── Where people meet the waitlist ──────────────────────────────────────── */

/** Mounted once (App.tsx). Shows the sheet when openWaitlist() is called. */
export function WaitlistHost() {
  const [source, setSource] = useState<WaitlistSource | null>(null);
  const joined = useJoined();
  useEffect(() => {
    const open = (event: Event) => setSource((event as CustomEvent<WaitlistSource>).detail);
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);
  if (!source) return null;
  return (
    <Sheet title={`${joined ? '' : 'Join the '}${APP_NAME} waitlist`.replace(/^./, (c) => c.toUpperCase())} icon={joined ? 'how_to_reg' : 'rocket_launch'} onClose={() => setSource(null)}>
      <Waitlist source={source} onDone={() => setSource(null)} />
    </Sheet>
  );
}

/**
 * The live countdown on the Mood card. Its own component so only the clock
 * re-renders each second. Screen readers get the whole days, not a
 * label that changes every second.
 */
function CardCountdown({ launchAt }: { launchAt: string | null | undefined }) {
  const { running, units } = useLaunchClock(launchAt);
  if (!running) return null;
  const [days, hours] = units.map((unit) => unit.value);
  const spoken = days > 0 ? `${days} ${days === 1 ? 'day' : 'days'} and ${hours} ${hours === 1 ? 'hour' : 'hours'} to launch` : 'Launching today';
  return (
    <span className="waitlist-card-days">
      <LaunchClock units={units} compact />
      <span className="sr-only">{spoken}</span>
    </span>
  );
}

/**
 * The card on the Mood page, under the check-in. Built for a phone: what you
 * get first, then who has joined and how long to launch, then one clear
 * button. The whole card is the tap target.
 */
export function WaitlistCard({ source }: { source: WaitlistSource }) {
  const joined = useJoined();
  const meta = useWaitlistInfo();
  if (APP_LIVE) return null;
  const total = meta?.total;
  return (
    <button type="button" className={`waitlist-card ${joined ? 'is-joined' : ''}`} onClick={() => openWaitlist(source)}>
      <span className="waitlist-card-top">
        <span className="waitlist-card-icon"><Icon>{joined ? 'how_to_reg' : 'rocket_launch'}</Icon></span>
        <span className="waitlist-card-copy">
          <span className="waitlist-card-eyebrow">{joined ? "You're on the waitlist" : `${APP_NAME} · coming soon`}</span>
          <strong>{joined
            ? (joined.position ? `#${joined.position.toLocaleString('en-GB')} in the queue` : 'Your place is saved')
            : 'Talk to a licensed counsellor'}</strong>
          <small>{joined
            ? (joined.surveyDone ? 'Invite a friend or update your answers.' : 'Two minutes: tell us what would help you most.')
            : 'By chat, voice or video, and anonymous if you prefer. Join for early access.'}</small>
        </span>
      </span>
      <span className="waitlist-card-foot">
        <span className="waitlist-card-meta">
          {!joined && total !== undefined && total > 0 && (
            <span className="waitlist-card-people">
              <span className="waitlist-card-faces" aria-hidden="true">
                {FACES.slice(0, Math.min(3, total)).map((src) => <img key={src} src={src} alt="" width={22} height={22} decoding="async" />)}
              </span>
              <span className="waitlist-card-count"><strong>{total.toLocaleString('en-GB')}</strong> joined</span>
            </span>
          )}
        </span>
        <CardCountdown launchAt={meta?.launchAt} />
        <span className="waitlist-card-cta">
          {joined
            ? (joined.surveyDone ? 'Invite' : <><span className="cta-long">Take the survey</span><span className="cta-short" aria-hidden="true">Survey</span></>)
            : 'Join'}
          <Icon>arrow_forward</Icon>
        </span>
      </span>
    </button>
  );
}

/** One quiet line under the topics on the Talk page. Hidden once joined. */
export function WaitlistLine({ source }: { source: WaitlistSource }) {
  const joined = useJoined();
  if (APP_LIVE || joined) return null;
  return (
    <button type="button" className="waitlist-line" onClick={() => openWaitlist(source)}>
      <Icon>rocket_launch</Icon>
      <span>Prefer a real counsellor? The {APP_NAME} is coming. <strong>Join the waitlist</strong></span>
    </button>
  );
}

/** The "coming soon" box next to counsellor profiles and suggestions (used by AppCta). */
export function WaitlistAppCta({ source, compact = false }: { source: WaitlistSource; compact?: boolean }) {
  const joined = useJoined();
  return (
    <div className={`app-cta ${compact ? 'is-compact' : ''}`}>
      <span className="app-cta-icon"><Icon>{joined ? 'how_to_reg' : 'rocket_launch'}</Icon></span>
      <div className="app-cta-copy">
        <strong>{joined ? "You're on the waitlist" : `The ${APP_NAME} is coming soon`}</strong>
        {!compact && <span>{joined
          ? `We'll email you when you can book verified counsellors and therapists in the ${APP_NAME}.`
          : 'Join the waitlist for early access to book verified counsellors and therapists by chat, voice or video, anonymously if you prefer.'}</span>}
      </div>
      {!joined && (
        <div className="app-cta-actions">
          <button type="button" className="store-button" onClick={() => openWaitlist(source)}><Icon>rocket_launch</Icon> Join the waitlist</button>
        </div>
      )}
    </div>
  );
}

/* ── The form and what comes after ───────────────────────────────────────── */

/** Ghana first, then every country A–Z (names from the browser). */
const COUNTRIES = countryOptions();

const PERKS: Record<WaitlistRole, { icon: string; text: string }[]> = {
  client: [
    { icon: 'verified', text: 'Licensed, vetted counsellors and therapists' },
    { icon: 'visibility_off', text: 'Anonymous if you prefer' },
    { icon: 'bolt', text: 'Early access before the public launch' },
  ],
  professional: [
    { icon: 'verified_user', text: 'A verified profile clients can trust' },
    { icon: 'event_available', text: 'Flexible scheduling' },
    { icon: 'devices', text: 'Sessions by chat, voice or video' },
  ],
};

/**
 * The sign-up, or (once this device has joined) the confirmation with the
 * survey and sharing. `onPage` leaves the count and countdown to the page's
 * hero, and points the survey at the page's survey section.
 */
export function Waitlist({ source, onDone, onPage = false }: { source: WaitlistSource; onDone?: () => void; onPage?: boolean }) {
  const joined = useJoined();
  const [fresh, setFresh] = useState<Fresh | null>(null);
  if (joined) return <JoinedView joined={joined} fresh={fresh} onDone={onDone} onPage={onPage} />;
  return <JoinForm source={source} onPage={onPage} onJoined={setFresh} />;
}

type Fresh = { already: boolean; emailed: boolean };
type JoinResult = { already: boolean; position: number | null; total: number | null; token: string | null; emailed: boolean };

/**
 * Name, email, optional phone and consent. With `pending` (the page's survey,
 * answered before joining) it is the survey's last step: it joins, then saves
 * the answers, and the role is the one chosen for the survey.
 */
function JoinForm({ source, onPage = false, onJoined, pending, fixedRole }: {
  source: WaitlistSource;
  onPage?: boolean;
  onJoined?: (result: Fresh) => void;
  pending?: WaitlistSurvey;
  fixedRole?: WaitlistRole;
}) {
  const [chosenRole, setRole] = useState<WaitlistRole>('client');
  const role = fixedRole ?? chosenRole;
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [email, setEmail] = useState(() => knownEmail() ?? '');
  const [phone, setPhone] = useState('');
  // The code follows the country until someone picks one.
  const [pickedCode, setPickedCode] = useState<string | null>(null);
  const phoneCode = pickedCode ?? country;
  const [website, setWebsite] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const meta = useWaitlistInfo();
  const id = useId();
  const firstRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const typePhone = (value: string) => {
    // A number typed or pasted with its +code moves the code into the picker.
    if (/^\s*(\+|00)/.test(value)) {
      const split = splitInternational(value, phoneCode);
      if (!split || !split.number) return setPhone(value.replace(/[^\d\s+()-]/g, ''));
      setPickedCode(split.code);
      return setPhone(dropFirstZero(split.code, split.number));
    }
    setPhone(dropFirstZero(phoneCode, value.replace(/[^\d\s()-]/g, '')));
  };
  const savedPhone = phone.trim() ? toInternational(phoneCode, phone) : null;

  /** Checks the form and joins. True when it worked (the slider snaps back otherwise). */
  const join = async (): Promise<boolean> => {
    const address = email.trim().toLowerCase();
    const problem = !firstName.trim() ? 'Please add your first name.'
      : !lastName.trim() ? 'Please add your last name.'
        : !WAITLIST_EMAIL.test(address) ? 'Please check your email address.'
          : phone.trim() && !toInternational(phoneCode, phone)
            ? (phoneCode === 'GH' ? 'Please check your phone number: 9 digits after the 0, like 24 123 4567. Or leave it blank.' : 'Please check your phone number, or leave it blank.')
            : !agreed ? 'Please tick the box to agree to hear from us about early access.' : '';
    if (problem) {
      setError(problem);
      return false;
    }
    setBusy(true);
    setError('');
    try {
      const result = await post<JoinResult>('/api/waitlist', {
        firstName: firstName.trim(), lastName: lastName.trim(), country, email: address, phone: phone.trim() ? toInternational(phoneCode, phone) : undefined, role, source, clientId: clientId(), consent: true, website,
      });
      if (result.total !== null && info) setInfo({ ...info, total: result.total });
      let saved = false;
      if (pending && result.token) {
        // Joining worked; if the answers don't save, they can answer again from the email.
        saved = await post('/api/waitlist/details', { token: result.token, ...pending }).then(() => true, () => false);
      }
      // The confirmation is shorter than the form, so its heading can end up
      // above the screen: bring it into view, then burst from its tick (or
      // from where the slider or button was, if it can't be found).
      const control = [...(formRef.current?.querySelectorAll('.swipe-join, .waitlist-submit') ?? [])]
        .map((el) => el.getBoundingClientRect()).find((box) => box.width > 0);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const done = document.querySelector('.waitlist-done.is-fresh');
        const tick = done?.querySelector('.waitlist-tick');
        const before = tick?.getBoundingClientRect();
        if (done && before && (before.top < 0 || before.bottom > window.innerHeight)) done.scrollIntoView({ block: 'center' });
        const box = tick?.getBoundingClientRect();
        celebrate(box && box.width ? box : control);
      }));
      haptic('success');
      onJoined?.({ already: result.already, emailed: result.emailed });
      saveJoined({
        email: address, role, position: result.position, token: result.token, at: new Date().toISOString(),
        ...(saved ? { prefs: pending, surveyDone: true } : {}),
      });
      return true;
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : 'Something went wrong. Please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void join();
  };

  return (
    <form ref={formRef} className={`waitlist-form ${pending ? 'is-survey-end' : ''}`} onSubmit={submit} noValidate>
      {!onPage && !pending && (
        <>
          <div className="waitlist-meta">
            <JoinedCount total={meta?.total} />
            <Countdown launchAt={meta?.launchAt} size="small" />
          </div>
          <AppPreview onJoin={() => firstRef.current?.focus()} />
        </>
      )}

      {!fixedRole && (
        <div className="waitlist-roles" role="radiogroup" aria-label="I'm joining as">
          {WAITLIST_ROLES.map((option) => (
            <button key={option.id} type="button" role="radio" aria-checked={role === option.id} className={role === option.id ? 'is-on' : ''} onClick={() => setRole(option.id)}>
              <Icon>{option.icon}</Icon>{option.label}
            </button>
          ))}
        </div>
      )}

      {!pending && (
        <>
          <p className="sheet-copy waitlist-intro">{role === 'client'
            ? `Book licensed counsellors and therapists in the ${APP_NAME} by chat, voice or video. Join for early access.`
            : `Offer sessions to people across Ghana in the ${APP_NAME}. Join to hear first about verification and onboarding.`}</p>
          <ul className="waitlist-perks">
            {PERKS[role].map((perk) => <li key={perk.text}><Icon>{perk.icon}</Icon>{perk.text}</li>)}
          </ul>
          {role === 'professional' && (
            <a className="apply-link" href="/join-as-a-professional"><Icon>verified</Icon><span><strong>Ready to apply now?</strong> Send your registration and practice details for review.</span><Icon>arrow_forward</Icon></a>
          )}
        </>
      )}

      <div className="waitlist-name-row">
        <label className="email-field" htmlFor={`${id}-first`}>
          First name
          <span className="email-input"><Icon>person</Icon>
            <input ref={firstRef} id={`${id}-first`} value={firstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" maxLength={30} placeholder="Ama" required />
          </span>
        </label>
        <label className="email-field" htmlFor={`${id}-last`}>
          Last name
          <span className="email-input"><Icon>badge</Icon>
            <input id={`${id}-last`} value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" maxLength={30} placeholder="Mensah" required />
          </span>
        </label>
      </div>
      <label className="email-field" htmlFor={`${id}-email`}>
        Email
        <span className="email-input"><Icon>mail</Icon>
          <input id={`${id}-email`} type="email" inputMode="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" maxLength={254} placeholder="you@example.com" required />
        </span>
      </label>
      <label className="email-field" htmlFor={`${id}-country`}>
        Country
        <span className="email-input is-select"><Icon>public</Icon>
          <select id={`${id}-country`} value={country} onChange={(event) => setCountry(event.target.value)} autoComplete="country">
            {COUNTRIES.map((option, i) => (
              <Fragment key={option.code}>
                <option value={option.code}>{option.name}</option>
                {i === 0 && <option disabled value="">──────────</option>}
              </Fragment>
            ))}
          </select>
          <Icon>expand_more</Icon>
        </span>
      </label>
      <div className="email-field">
        <label htmlFor={`${id}-phone`}>Phone <small className="waitlist-optional">optional, for a text or <WhatsAppIcon /> WhatsApp when we open</small></label>
        <div className="waitlist-phone-row">
          <span className="email-input is-select is-code">
            <span className="dial-shown" aria-hidden="true"><span className="dial-flag">{flag(phoneCode)}</span>+{dialCode(phoneCode)}</span>
            <select aria-label="Country code" value={phoneCode} onChange={(event) => setPickedCode(event.target.value)} autoComplete="tel-country-code">
              {COUNTRIES.map((option, i) => (
                <Fragment key={option.code}>
                  <option value={option.code}>{option.name} (+{dialCode(option.code)})</option>
                  {i === 0 && <option disabled value="">──────────</option>}
                </Fragment>
              ))}
            </select>
            <Icon>expand_more</Icon>
          </span>
          <span className="email-input"><Icon>call</Icon>
            <input
              id={`${id}-phone`} type="tel" inputMode="tel" value={phone} onChange={(event) => typePhone(event.target.value)} autoComplete="tel-national" maxLength={22}
              placeholder={phoneCode === DEFAULT_COUNTRY ? '24 123 4567' : 'Phone number'} aria-describedby={`${id}-phone-hint`}
            />
          </span>
        </div>
        <small id={`${id}-phone-hint`} className={`waitlist-phone-hint${savedPhone ? ' is-ok' : ''}`} aria-live="polite">
          {savedPhone ? <><Icon>check_circle</Icon>We'll save it as {savedPhone}</> : 'Without the first 0. A number with its +code works too.'}
        </small>
      </div>
      {/* Hidden from people; bots fill it in and are ignored. */}
      <input className="waitlist-hp" name="website" value={website} onChange={(event) => setWebsite(event.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" />

      <label className="check-row consent-check">
        <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
        <span>Email me about early access and the launch. I can leave at any time. <PolicyLink>Privacy and terms</PolicyLink></span>
      </label>

      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="call-button email-send waitlist-submit" type="submit" disabled={busy}>
        {busy ? 'Joining…' : pending ? <><Icon>stars</Icon> Join and send my answers</> : <><Icon>rocket_launch</Icon> Join the waitlist</>}
      </button>
      {/* On a phone the button becomes a slider (CSS swaps them). */}
      <SwipeToJoin label={pending ? 'Slide to join and send' : 'Slide to join the waitlist'} action={pending ? 'Join and send my answers' : 'Join the waitlist'} busy={busy} onSlide={join} />
      <p className="fine-print waitlist-proof"><Icon>lock</Icon>{pending ? 'We use these details and your answers only for the waitlist.' : 'Takes 20 seconds. We use these details only for the waitlist.'}</p>
    </form>
  );
}

/* ── Joining: a burst of 🔥 and happy emoji ───────────────────────────────── */

/** Fire is the star; the rest keep it warm and happy. */
const CHEERS = ['🔥', '🔥', '🔥', '🔥', '🎉', '😄', '🥳', '😊', '✨', '🙌', '🤩', '💜', '⭐', '😁'];

/**
 * Throws emoji up from `from` (the Join button or slider), which arc and fall
 * like confetti, then clean themselves up. Decorative: hidden from screen
 * readers, never blocks a tap. With reduced motion, a few emoji just fade in
 * and out above the button instead.
 */
export function celebrate(from?: Element | DOMRect | null) {
  if (typeof document === 'undefined') return;
  const box = from instanceof Element ? from.getBoundingClientRect() : from;
  const x0 = box && box.width ? box.left + box.width / 2 : window.innerWidth / 2;
  const y0 = box && box.width ? box.top + box.height / 2 : window.innerHeight * 0.6;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const layer = document.createElement('div');
  layer.className = 'cheer-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);

  if (reduced || typeof Element.prototype.animate !== 'function') {
    ['🔥', '🎉', '😄', '🔥', '✨'].forEach((emoji, i) => {
      const span = document.createElement('span');
      span.textContent = emoji;
      span.style.left = `${x0 + (i - 2) * 34}px`;
      span.style.top = `${y0 - 56}px`;
      span.className = 'is-still';
      layer.append(span);
    });
    window.setTimeout(() => layer.remove(), 1800);
    return;
  }

  const count = window.innerWidth < 640 ? 28 : 38;
  const gravity = 1300; // px/s²
  let longest = 0;
  for (let i = 0; i < count; i++) {
    const span = document.createElement('span');
    span.textContent = i < 6 ? '🔥' : CHEERS[Math.floor(Math.random() * CHEERS.length)];
    span.style.left = `${x0 + (Math.random() - 0.5) * (box?.width ?? 120) * 0.6}px`;
    span.style.top = `${y0}px`;
    span.style.fontSize = `${18 + Math.random() * 18}px`;
    layer.append(span);
    // Up and out in a cone, then gravity takes over.
    const angle = (-90 + (Math.random() - 0.5) * 130) * (Math.PI / 180);
    const speed = 560 + Math.random() * 420;
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed;
    const duration = 1.3 + Math.random() * 0.8;
    const spin = (Math.random() - 0.5) * 540;
    const frames: Keyframe[] = [];
    for (let step = 0; step <= 10; step++) {
      const t = (step / 10) * duration;
      frames.push({
        transform: `translate(-50%, -50%) translate(${vx * t}px, ${vy * t + 0.5 * gravity * t * t}px) rotate(${spin * (step / 10)}deg) scale(${step === 0 ? 0.3 : 1})`,
        opacity: step < 7 ? 1 : 1 - (step - 6) / 4,
        offset: step / 10,
      });
    }
    const delay = Math.random() * 120;
    span.animate(frames, { duration: duration * 1000, delay, easing: 'linear', fill: 'forwards' });
    longest = Math.max(longest, duration * 1000 + delay);
  }
  window.setTimeout(() => layer.remove(), longest + 100);
}

/* ── Haptics for the slider: no permission needed ───────────────────────── */

let iosSwitch: HTMLLabelElement | null = null;
const isIos = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * A small buzz where the phone allows it. Android browsers vibrate
 * (navigator.vibrate, no permission). iPhone Safari has no vibrate, but from
 * iOS 18 it taps when a switch control toggles, so a hidden one is toggled;
 * older iPhones, desktops and phones with vibration turned off in their
 * settings simply do nothing.
 */
function haptic(kind: 'tick' | 'end' | 'success' | 'error') {
  if (typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate === 'function') {
    const pattern = { tick: 6, end: 14, success: [14, 70, 20, 70, 34], error: [28, 60, 28] }[kind];
    try {
      navigator.vibrate(pattern);
    } catch {
      // Blocked until the person has touched the page; nothing to do.
    }
    return;
  }
  if (!isIos()) return;
  if (!iosSwitch) {
    iosSwitch = document.createElement('label');
    iosSwitch.setAttribute('aria-hidden', 'true');
    iosSwitch.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.tabIndex = -1;
    input.setAttribute('switch', '');
    iosSwitch.append(input);
    document.body.append(iosSwitch);
  }
  const tap = () => {
    // Toggling must never move focus to the hidden switch.
    const active = document.activeElement as HTMLElement | null;
    iosSwitch?.click();
    const input = iosSwitch?.querySelector('input');
    if (document.activeElement === input) {
      input?.blur();
      if (active && active !== document.body && active.isConnected) active.focus({ preventScroll: true });
    }
  };
  tap();
  if (kind === 'success' || kind === 'error') window.setTimeout(tap, 140);
}

const THUMB = 50;
const TRACK_PAD = 4;

/**
 * "Slide to join": drag the arrow to the right end to join. Shown instead of
 * the Join button on phones. Chevrons drift right and the arrow nudges to show
 * the way (still with reduced motion). A tap shows a tip instead of joining,
 * so a stray touch while scrolling never sends the form; a keyboard or screen
 * reader press on the arrow joins straight away. If the form has a problem the
 * arrow slides back and the message shows above.
 */
function SwipeToJoin({ label, action, busy, onSlide }: { label: string; action: string; busy: boolean; onSlide: () => Promise<boolean> }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [done, setDone] = useState(false);
  const [tip, setTip] = useState(false);
  const xRef = useRef(0);
  const drag = useRef<{ start: number; from: number; moved: boolean } | null>(null);
  const fromPointer = useRef(false);
  const detent = useRef(0); // 0–3: quarter marks passed, for a tick each

  const max = () => Math.max(0, (trackRef.current?.clientWidth ?? 0) - THUMB - TRACK_PAD * 2);
  const move = (value: number) => {
    xRef.current = value;
    setX(value);
  };
  const finish = async () => {
    setTip(false);
    setDone(true);
    move(max());
    haptic('end');
    const ok = await onSlide();
    if (!ok) {
      haptic('error');
      setDone(false);
      move(0);
    }
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (busy || done) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { start: event.clientX, from: xRef.current, moved: false };
    detent.current = 0;
    haptic('tick');
    setDragging(true);
    setTip(false);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    if (!current) return;
    const dx = event.clientX - current.start;
    if (Math.abs(dx) > 4) current.moved = true;
    const next = Math.min(max(), Math.max(0, current.from + dx));
    move(next);
    // A light tick at each quarter on the way, like notches.
    const mark = max() ? Math.min(3, Math.floor((next / max()) * 4)) : 0;
    if (mark > detent.current) haptic('tick');
    detent.current = mark;
  };
  const onPointerEnd = () => {
    const current = drag.current;
    drag.current = null;
    setDragging(false);
    if (!current) return;
    // The click that follows a touch or mouse press is handled here, not in onClick.
    fromPointer.current = true;
    window.setTimeout(() => { fromPointer.current = false; }, 400);
    if (!current.moved) {
      setTip(true);
      move(0);
    } else if (xRef.current >= max() * 0.82) {
      void finish();
    } else {
      move(0);
    }
  };

  const progress = max() ? x / max() : 0;
  return (
    <div className="swipe-join-wrap">
      <div
        ref={trackRef}
        className={`swipe-join${dragging ? ' is-dragging' : ''}${done ? ' is-done' : ''}${tip ? ' is-tip' : ''}`}
        style={{ '--x': `${x}px`, '--p': progress } as CSSProperties}
      >
        <span className="swipe-fill" aria-hidden="true" />
        {/* Written on the mauve fill, revealed as the arrow passes. */}
        <span className="swipe-thanks" aria-hidden="true">Thank you! 🔥</span>
        <span className="swipe-label" aria-hidden="true"><span className="swipe-long">{label}</span><span className="swipe-short">Slide to join</span></span>
        <span className="swipe-arrows" aria-hidden="true"><Icon>chevron_right</Icon><Icon>chevron_right</Icon><Icon>chevron_right</Icon></span>
        <button
          type="button" className="swipe-thumb" aria-label={action} disabled={busy}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
          onClick={() => { if (!fromPointer.current) void finish(); }}
        >
          <Icon>{busy ? 'progress_activity' : done ? 'check' : 'arrow_forward'}</Icon>
        </button>
      </div>
      <p className="swipe-tip" aria-live="polite">{tip ? <><Icon>swipe_right</Icon>Slide the arrow all the way to the right to join</> : null}</p>
    </div>
  );
}

function JoinedView({ joined, fresh, onDone, onPage }: { joined: Joined; fresh: Fresh | null; onDone?: () => void; onPage: boolean }) {
  const already = fresh?.already ?? false;
  const meta = useWaitlistInfo();
  return (
    <div className="waitlist-joined">
      <div className={`waitlist-done ${fresh ? 'is-fresh' : ''}`} role="status">
        <span className="waitlist-tick"><Icon>check</Icon></span>
        <h3>{already ? "You're already on the list" : fresh ? "You're on the list!" : "You're on the waitlist"}</h3>
        {joined.position && <p className="waitlist-place">You're <strong>#{joined.position}</strong> in the queue</p>}
        <p>{fresh?.emailed
          ? <>We've sent a confirmation to <strong>{joined.email}</strong>.</>
          : <>We'll email <strong>{joined.email}</strong> when early access opens.</>}</p>
        {!onPage && <Countdown launchAt={meta?.launchAt} size="small" />}
      </div>

      {joined.token && <SurveyCard joined={joined} onPage={onPage} />}

      {joined.role === 'client' && (
        <div className="waitlist-meanwhile">
          <Icon>spa</Icon>
          <span>While you wait, keep checking in with your mood or talk things through with {COMPANION_NAME}. Free, private and here any time.</span>
        </div>
      )}

      <ShareWaitlist />

      <div className="waitlist-footer">
        <button type="button" className="sheet-secondary" onClick={() => saveJoined(null)}>Not you? Use another email</button>
        {onDone && <button type="button" className="call-button waitlist-close" onClick={onDone}>Done</button>}
      </div>
    </div>
  );
}

const scrollToSurvey = () => document.getElementById('survey')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

/** "Help shape the app": opens the survey in place (or, on the page, goes to its survey section). */
function SurveyCard({ joined, onPage }: { joined: Joined; onPage: boolean }) {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <Survey
        token={joined.token!}
        role={joined.role}
        initial={joined.prefs}
        onProgress={(prefs, done) => saveJoined({ ...joined, prefs, surveyDone: joined.surveyDone || done })}
        onClose={() => setOpen(false)}
      />
    );
  }
  return (
    <div className={`survey-card ${joined.surveyDone ? 'is-done' : ''}`}>
      <span className="survey-card-icon"><Icon>{joined.surveyDone ? 'task_alt' : 'quiz'}</Icon></span>
      <span className="survey-card-copy">
        <strong>{joined.surveyDone ? 'Thank you for taking the survey' : joined.role === 'professional' ? 'Tell us about your practice' : 'Help us build the app for you'}</strong>
        <small>{joined.surveyDone ? 'Your answers help us match people with the right professionals.' : '5 quick, optional questions. Under 2 minutes.'}</small>
      </span>
      <button type="button" className={joined.surveyDone ? 'store-button is-quiet' : 'store-button'} onClick={() => (onPage ? scrollToSurvey() : setOpen(true))}>
        {joined.surveyDone ? 'Edit answers' : joined.prefs ? 'Continue' : 'Take the survey'}
        {onPage && !joined.surveyDone && <Icon>arrow_downward</Icon>}
      </button>
    </div>
  );
}

const toggleIn = <T extends string>(list: T[], id: T): T[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
const flip = <T extends string>(current: T | undefined, id: T): T | undefined => (current === id ? undefined : id);

type Choice<T extends string> = { id: T; label: string; icon?: string; detail?: string };

/** Tappable cards with an icon and a tick (several answers) or a dot (one answer), as on anyadvice.org. */
function OptionCards<T extends string>({ label, options, selected, onToggle, multi = false, compact = false, hideLabel = false }: {
  label: string;
  options: readonly Choice<T>[];
  selected: T[];
  onToggle: (id: T) => void;
  multi?: boolean;
  compact?: boolean;
  hideLabel?: boolean;
}) {
  const detailed = options.some((option) => option.detail);
  return (
    <fieldset className="survey-field">
      <legend className={hideLabel ? 'sr-only' : 'survey-q'}>{label}</legend>
      <div className={`option-grid ${detailed ? 'is-detailed' : ''} ${compact ? 'is-compact' : ''}`} role={multi ? 'group' : 'radiogroup'} aria-label={label}>
        {options.map((option) => {
          const on = selected.includes(option.id);
          return (
            <button key={option.id} type="button" role={multi ? 'checkbox' : 'radio'} aria-checked={on} className={`option-card ${on ? 'is-on' : ''}`} onClick={() => onToggle(option.id)}>
              {option.icon && <span className="option-icon"><Icon>{option.icon}</Icon></span>}
              <span className="option-text"><span>{option.label}</span>{option.detail && <small>{option.detail}</small>}</span>
              {!compact && <span className={`option-mark ${multi ? 'is-box' : 'is-dot'}`} aria-hidden="true">{multi && on && <Icon>check</Icon>}</span>}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** The GH₵100–500+ slider with its price bands, as on anyadvice.org. Unanswered until moved. */
function BudgetSlider({ label, hint, value, onChange }: { label: string; hint: string; value: number | undefined; onChange: (value: number) => void }) {
  const shown = value ?? BUDGET.min;
  const fill = value ? ((shown - BUDGET.min) / (BUDGET.max - BUDGET.min)) * 100 : 0;
  const band = value ? budgetBand(value) : null;
  const pick = (event: { currentTarget: HTMLInputElement }) => { if (!value) onChange(Number(event.currentTarget.value)); };
  return (
    <div className="survey-budget">
      <div className="survey-budget-head">
        <span><span className="survey-q">{label}</span><small>{hint}</small></span>
        <strong className={`survey-price ${value ? '' : 'is-unset'}`}>{value ? budgetLabel(value) : 'Not set'}</strong>
      </div>
      <input
        type="range"
        min={BUDGET.min}
        max={BUDGET.max}
        step={BUDGET.step}
        value={shown}
        style={{ '--fill': `${fill}%` } as CSSProperties}
        className={value ? '' : 'is-unset'}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerUp={pick}
        onKeyUp={pick}
        aria-label={label}
        aria-valuetext={value ? `${budgetLabel(value)}, ${budgetBand(value)}` : 'Not answered'}
      />
      <div className="survey-budget-scale" aria-hidden="true">
        {[100, 200, 300, 400, 500].map((n) => <span key={n}>{budgetLabel(n)}</span>)}
      </div>
      <div className="survey-bands" aria-hidden="true">
        {BUDGET_BANDS.map((name) => <span key={name} className={band === name ? 'is-on' : ''}>{name}</span>)}
      </div>
    </div>
  );
}

const CLIENT_STEPS = ['Type', 'Payment', 'Format', 'About you', 'Notes'];
const PRO_STEPS = ['Type', 'Fee', 'Format', 'About you', 'Notes'];

/**
 * The survey: five optional steps with the same questions, choices and
 * wording as the anyadvice.org survey (professionals get their own).
 *
 * With a token, each "Next" saves the answers so far, so closing halfway
 * keeps them. Without one (the page's survey, before joining), answers stay
 * here until `onFinish`, which asks them to join.
 */
export function Survey({ token, role, initial, onProgress, onFinish, onClose }: {
  token: string | null;
  role: WaitlistRole;
  initial?: WaitlistSurvey;
  onProgress?: (answers: WaitlistSurvey, done: boolean) => void;
  onFinish?: (answers: WaitlistSurvey) => void;
  onClose?: () => void;
}) {
  const [answers, setAnswers] = useState<WaitlistSurvey>(() => ({ interests: [], formats: [], ...initial }));
  const [step, setStep] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [state, setState] = useState<'idle' | 'saving' | 'done'>('idle');
  const [error, setError] = useState('');
  const topRef = useRef<HTMLDivElement>(null);
  const pro = role === 'professional';
  const labels = pro ? PRO_STEPS : CLIENT_STEPS;
  /** Every change reads the latest answers, so quick taps never undo each other. */
  const set = (patch: Partial<WaitlistSurvey> | ((current: WaitlistSurvey) => Partial<WaitlistSurvey>)) =>
    setAnswers((current) => ({ ...current, ...(typeof patch === 'function' ? patch(current) : patch) }));
  const toggleInterest = (id: WaitlistSurvey['interests'][number]) => set((current) => ({ interests: toggleIn(current.interests, id) }));
  const toggleFormat = (id: WaitlistSurvey['formats'][number]) => set((current) => ({
    formats: id === 'any' ? (current.formats.includes('any') ? [] : ['any']) : toggleIn(current.formats.filter((x) => x !== 'any'), id),
  }));
  const pickOne = <K extends 'licence' | 'frequency' | 'payment' | 'age' | 'heard'>(key: K) => (id: NonNullable<WaitlistSurvey[K]>) =>
    set((current) => ({ [key]: flip(current[key] as string | undefined, id as string) } as Partial<WaitlistSurvey>));
  const other = answers.interests.includes('other') && <p className="survey-other"><Icon>edit</Icon>Tell us more in the last step.</p>;

  const steps: { title: string; hint: string; body: ReactNode }[] = pro ? [
    {
      title: 'What types of counselling do you offer?', hint: 'Select all that apply.',
      body: <>
        <OptionCards label="What types of counselling do you offer?" hideLabel multi options={WAITLIST_INTERESTS} selected={answers.interests} onToggle={toggleInterest} />
        {other}
      </>,
    },
    {
      title: 'Your usual fee', hint: 'This helps us plan fair pricing. You will set your own fees.',
      body: <BudgetSlider label="Your usual fee per session" hint="Drag the slider" value={answers.budget} onChange={(budget) => set({ budget })} />,
    },
    {
      title: 'How do you offer sessions?', hint: 'Select all that work for you.',
      body: <>
        <OptionCards label="Formats" hideLabel multi options={WAITLIST_FORMATS} selected={answers.formats} onToggle={toggleFormat} />
        <OptionCards label="Registered with the Ghana Psychology Council (or equivalent)?" options={WAITLIST_LICENCE} selected={answers.licence ? [answers.licence] : []} onToggle={pickOne('licence')} />
      </>,
    },
    {
      title: 'A little about you', hint: 'Completely optional.',
      body: <OptionCards label="How did you hear about us?" options={WAITLIST_HEARD} selected={answers.heard ? [answers.heard] : []} onToggle={pickOne('heard')} />,
    },
    {
      title: "Anything else you'd like us to know?", hint: 'Your specialisms, languages, availability, or questions for us.',
      body: <Notes value={answers.notes ?? ''} onChange={(notes) => set({ notes })} placeholder="For example: I speak Twi and Ewe, and work evenings." />,
    },
  ] : [
    {
      title: 'What type of counselling are you interested in?', hint: "Select all that apply. We'll prioritise these for launch.",
      body: <>
        <OptionCards label="What type of counselling are you interested in?" hideLabel multi options={WAITLIST_INTERESTS} selected={answers.interests} onToggle={toggleInterest} />
        {other}
      </>,
    },
    {
      title: `Would you be willing to pay for the ${BRAND.org} app?`, hint: 'Your honest answer helps us plan our pricing fairly.',
      body: <>
        <OptionCards
          label="Would you pay?"
          hideLabel
          options={WAITLIST_PAYMENT}
          selected={answers.payment ? [answers.payment] : []}
          onToggle={(id) => set((current) => ({ payment: flip(current.payment, id), ...(id === 'free' && current.payment !== 'free' ? { budget: undefined } : {}) }))}
        />
        {answers.payment !== 'free' && <BudgetSlider label="How much would you be willing to pay per session?" hint="Drag the slider to set your budget" value={answers.budget} onChange={(budget) => set({ budget })} />}
      </>,
    },
    {
      title: 'How would you prefer to connect with a counsellor?', hint: 'Select all that work for you.',
      body: <>
        <OptionCards label="Format" hideLabel multi options={WAITLIST_FORMATS} selected={answers.formats} onToggle={toggleFormat} />
        <OptionCards label="How often would you use the app?" options={WAITLIST_FREQUENCY} selected={answers.frequency ? [answers.frequency] : []} onToggle={pickOne('frequency')} />
      </>,
    },
    {
      title: 'A little about you', hint: 'Completely optional. Helps us tailor the experience, and never shown to anyone.',
      body: <>
        <OptionCards label="Age range" compact options={WAITLIST_AGES} selected={answers.age ? [answers.age] : []} onToggle={pickOne('age')} />
        {answers.age === 'under_18' && (
          <p className="survey-note">
            <Icon>info</Icon>
            <span>The {APP_NAME} will be for adults ({LEGAL.minimumAge}+). If you need support now, talk to an adult you trust or call <a href={telHref(CRISIS_LINES[0].phone)}>{CRISIS_LINES[0].phone}</a> (free).</span>
          </p>
        )}
        <OptionCards label="How did you hear about us?" options={WAITLIST_HEARD} selected={answers.heard ? [answers.heard] : []} onToggle={pickOne('heard')} />
      </>,
    },
    {
      title: "Anything else you'd like us to know?", hint: 'Feature requests, concerns, or anything on your mind. Optional.',
      body: <Notes value={answers.notes ?? ''} onChange={(notes) => set({ notes })} placeholder="For example: I'd like evening sessions in Twi." />,
    },
  ];

  const save = async (done: boolean) => {
    if (!token) return true;
    setState('saving');
    setError('');
    try {
      await post('/api/waitlist/details', { token, ...answers });
      onProgress?.(answers, done);
      return true;
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Not saved. Please try again.');
      return false;
    } finally {
      setState((current) => (current === 'saving' ? 'idle' : current));
    }
  };

  const go = (next: number) => {
    setStep(next);
    setFurthest((current) => Math.max(current, next));
    topRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const next = async () => {
    const last = step === steps.length - 1;
    if (!token && last) {
      onFinish?.(answers);
      return;
    }
    if (!(await save(last))) return;
    if (last) setState('done');
    else go(step + 1);
  };

  if (state === 'done') {
    return (
      <div className="survey survey-thanks" role="status">
        <span className="waitlist-tick is-star"><Icon>stars</Icon></span>
        <h3>Thank you so much!</h3>
        <p>{pro ? "We'll be in touch about verification and onboarding." : "Your answers help us build an app that truly serves your needs. Watch your inbox, we'll be in touch soon."}</p>
        {onClose && <button type="button" className="sheet-secondary" onClick={onClose}>Close the survey</button>}
      </div>
    );
  }

  const current = steps[step];
  return (
    <div className="survey" ref={topRef}>
      <ol className="survey-steps" aria-label={`Step ${step + 1} of ${steps.length}`}>
        {labels.map((label, i) => (
          <li key={label} className={i === step ? 'is-current' : i <= furthest ? 'is-done' : ''}>
            <button type="button" onClick={() => go(i)} disabled={i > furthest || i === step} aria-current={i === step ? 'step' : undefined}>
              <span className="survey-step-dot">{i !== step && i <= furthest ? <Icon>check</Icon> : i + 1}</span>
              <span className="survey-step-label">{label}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="survey-step" key={`${role}-${step}`}>
        <h3>{current.title}</h3>
        {current.hint && <p className="survey-hint">{current.hint}</p>}
        {current.body}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="survey-nav">
        {step > 0
          ? <button type="button" className="sheet-secondary" onClick={() => go(step - 1)}><Icon>arrow_back</Icon> Back</button>
          : onClose ? <button type="button" className="sheet-secondary" onClick={onClose}>Not now</button> : <span />}
        <button type="button" className="call-button survey-next" onClick={() => void next()} disabled={state === 'saving'}>
          {state === 'saving' ? 'Saving…' : step === steps.length - 1 ? <><Icon>stars</Icon> Submit survey</> : <>Next <Icon>arrow_forward</Icon></>}
        </button>
      </div>
    </div>
  );
}

function Notes({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="survey-notes">
      <span className="sr-only">Your note</span>
      <textarea rows={4} maxLength={NOTES_MAX} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
      <span className="survey-notes-foot">
        <small>Please don't include health details or other people's names.</small>
        <small>{value.length} / {NOTES_MAX}</small>
      </span>
    </label>
  );
}

function ShareWaitlist() {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/waitlist?from=share`;
  const text = `${BRAND.org} is launching an app to talk to licensed counsellors by chat, voice or video, anonymously if you like. Join the waitlist:`;
  const share = async () => {
    if (navigator.share) {
      await navigator.share({ title: `${APP_NAME} waitlist`, text, url }).catch(() => undefined);
      return;
    }
    await navigator.clipboard?.writeText(`${text} ${url}`).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2500);
  };
  return (
    <div className="waitlist-share">
      <span><strong>Know someone who could use this?</strong><small>Share the waitlist. Nobody sees that it came from you.</small></span>
      <div className="waitlist-share-actions">
        <a className="store-button is-whatsapp" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noreferrer"><WhatsAppIcon /> WhatsApp</a>
        <button type="button" className="store-button is-quiet" onClick={() => void share()}><Icon>{copied ? 'check' : 'ios_share'}</Icon>{copied ? 'Link copied' : 'Share'}</button>
      </div>
    </div>
  );
}

/**
 * The page's survey section, as on anyadvice.org: anyone can answer. Someone
 * who hasn't joined answers first, then joins in one last step, and the
 * answers are saved with their sign-up.
 */
function SurveySection({ source }: { source: WaitlistSource }) {
  const joined = useJoined();
  const [role, setRole] = useState<WaitlistRole>(joined?.role ?? 'client');
  const [draft, setDraft] = useState<WaitlistSurvey | undefined>();
  const [joining, setJoining] = useState(false);
  const [editing, setEditing] = useState(false);
  const pro = (joined?.role ?? role) === 'professional';

  let body: ReactNode;
  if (joined?.token && joined.surveyDone && !editing) {
    body = (
      <div className="survey survey-thanks" role="status">
        <span className="waitlist-tick is-star"><Icon>stars</Icon></span>
        <h3>Thank you so much!</h3>
        <p>Your feedback is invaluable. We'll use it to build an app that truly serves your needs.</p>
        <button type="button" className="store-button is-quiet" onClick={() => setEditing(true)}><Icon>edit</Icon>Edit my answers</button>
        <ShareWaitlist />
      </div>
    );
  } else if (joined?.token) {
    body = (
      <Survey
        key={joined.role}
        token={joined.token}
        role={joined.role}
        initial={joined.prefs}
        onProgress={(prefs, done) => {
          saveJoined({ ...joined, prefs, surveyDone: joined.surveyDone || done });
          if (done) setEditing(false);
        }}
      />
    );
  } else if (joined) {
    body = <p className="survey-already"><Icon>mark_email_read</Icon><span>You're already on the waitlist. To answer the survey, use the <strong>Take the survey</strong> link in your confirmation email.</span></p>;
  } else if (joining && draft) {
    body = (
      <div className="survey survey-join">
        <div className="survey-join-head">
          <span className="waitlist-tick is-quiet"><Icon>rocket_launch</Icon></span>
          <h3>Last step: where should we send early access?</h3>
          <p>Join the waitlist and we'll save your answers with it.</p>
        </div>
        <JoinForm source={source} pending={draft} fixedRole={role} />
        <button type="button" className="sheet-secondary survey-join-back" onClick={() => setJoining(false)}><Icon>arrow_back</Icon> Back to the survey</button>
      </div>
    );
  } else {
    body = (
      <>
        <div className="waitlist-roles is-small" role="radiogroup" aria-label="I'm answering as">
          {WAITLIST_ROLES.map((option) => (
            <button key={option.id} type="button" role="radio" aria-checked={role === option.id} className={role === option.id ? 'is-on' : ''} onClick={() => { setRole(option.id); setDraft(undefined); }}>
              <Icon>{option.icon}</Icon>{option.label}
            </button>
          ))}
        </div>
        <Survey key={role} token={null} role={role} initial={draft} onFinish={(answers) => { setDraft(answers); setJoining(true); }} />
      </>
    );
  }

  return (
    <section className="waitlist-survey" id="survey" aria-labelledby="survey-title">
      <header className="waitlist-section-head">
        <span className="waitlist-eyebrow is-plain"><Icon>quiz</Icon>Quick survey</span>
        <h2 id="survey-title">{pro ? <>Tell us about <em>your practice</em></> : <>Help us build <em>for you</em></>}</h2>
        <p>Five quick questions to help us shape the app around what you actually need. Takes under 3 minutes.</p>
      </header>
      <div className="waitlist-panel">{body}</div>
    </section>
  );
}

/* ── /waitlist ───────────────────────────────────────────────────────────── */

/**
 * The waitlist as a page, laid out like anyadvice.org: the count and
 * countdown, the form beside a sample of the app, then the survey. ?from=
 * sets the source; ?t= opens the survey (link in the confirmation email, with
 * ?r= for the role); ?leave= asks to confirm leaving.
 */
export function WaitlistPage() {
  const params = new URLSearchParams(window.location.search);
  const from = params.get('from');
  const source: WaitlistSource = isWaitlistSource(from) ? from : 'page';
  const detailsToken = params.get('t');
  const leaveToken = params.get('leave');
  const linkRole = params.get('r') === 'professional' ? 'professional' : params.get('r') === 'client' ? 'client' : null;
  const meta = useWaitlistInfo();
  const joined = useJoined();

  useEffect(() => { document.title = `Join the waitlist · ${APP_NAME}`; }, []);
  // Links such as /waitlist#survey (and the old anyadvice.org #waitlist/#survey anchors) land on that section.
  useEffect(() => {
    const target = window.location.hash.slice(1);
    if (target !== 'join' && target !== 'survey') return;
    const timer = window.setTimeout(() => document.getElementById(target)?.scrollIntoView({ block: 'start' }), 150);
    return () => window.clearTimeout(timer);
  }, []);
  const focusJoin = () => {
    document.getElementById('join')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => document.querySelector<HTMLInputElement>('#join input[autocomplete="given-name"]')?.focus({ preventScroll: true }), 400);
  };
  const jump = (id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="waitlist-page">
      <div className="waitlist-backdrop" aria-hidden="true" />
      <header className="site-header">
        <LogoLockup />
        <ThemeToggle />
      </header>
      <main className={`waitlist-main ${detailsToken || leaveToken ? '' : 'is-wide'}`}>
        {leaveToken ? <LeaveCard token={leaveToken} />
          : detailsToken ? <EmailSurvey token={detailsToken} linkRole={linkRole} />
            : (
              <>
                <section className="waitlist-hero">
                  <span className="waitlist-eyebrow"><span className="waitlist-pulse" />Coming soon · limited early access</span>
                  <h1>Your safe space for <em>anonymous</em> counselling</h1>
                  <p>The {APP_NAME} connects you with licensed counsellors and therapists in a private, judgement-free space, by chat, voice or video.</p>
                  <div className="waitlist-actions">
                    <a href="#join" className="call-button" onClick={jump('join')}>{joined ? <><Icon>how_to_reg</Icon> You're on the list</> : <><Icon>rocket_launch</Icon> Join the waitlist</>}</a>
                    <a href="#survey" className="secondary-button" onClick={jump('survey')}><Icon>quiz</Icon> Take the survey</a>
                  </div>
                  <JoinedCount total={meta?.total} />
                  <Countdown launchAt={meta?.launchAt} />
                </section>
                <div className="waitlist-layout">
                  <section className="waitlist-panel" id="join" aria-label="Join the waitlist">
                    <Waitlist source={source} onPage />
                  </section>
                  <aside className="waitlist-device" aria-label="A look at the app">
                    <PhoneMockup onJoin={focusJoin} />
                  </aside>
                </div>
                <SurveySection source={source} />
                <section className="waitlist-try" aria-label={`Try ${BRAND.product} while you wait`}>
                  <h2>Free while you wait</h2>
                  <div className="waitlist-try-grid">
                    <a href="/" className="waitlist-try-card">
                      <span className="waitlist-try-icon is-mood"><Icon>sentiment_calm</Icon></span>
                      <strong>Mood check-in</strong>
                      <small>Log how you feel in a few taps and spot patterns over time. Stays on your device.</small>
                    </a>
                    <a href="/talk" className="waitlist-try-card">
                      <span className="waitlist-try-icon is-talk"><Icon>graphic_eq</Icon></span>
                      <strong>Talk to {COMPANION_NAME}</strong>
                      <small>Talk things through with our AI wellbeing companion, any time. Not a therapist.</small>
                    </a>
                  </div>
                </section>
              </>
            )}
      </main>
      <SiteFooter className="waitlist-foot" />
    </div>
  );
}

/** The survey, opened from the confirmation email. */
function EmailSurvey({ token, linkRole }: { token: string; linkRole: WaitlistRole | null }) {
  const joined = useJoined();
  const known = linkRole ?? joined?.role ?? null;
  const [role, setRole] = useState<WaitlistRole>(known ?? 'client');
  const sameDevice = joined?.token === token;
  return (
    <section className="waitlist-panel">
      <div className="waitlist-prefs-head is-page">
        <span className="waitlist-tick is-quiet"><Icon>quiz</Icon></span>
        <h1>{role === 'professional' ? 'Tell us about your practice' : <>Help us build <em>for you</em></>}</h1>
        <p>Five quick, optional questions. You can come back to this link to change your answers.</p>
      </div>
      {!known && (
        <div className="waitlist-roles is-small" role="radiogroup" aria-label="I joined as">
          {WAITLIST_ROLES.map((option) => (
            <button key={option.id} type="button" role="radio" aria-checked={role === option.id} className={role === option.id ? 'is-on' : ''} onClick={() => setRole(option.id)}>
              <Icon>{option.icon}</Icon>{option.label}
            </button>
          ))}
        </div>
      )}
      <Survey
        key={role}
        token={token}
        role={role}
        initial={sameDevice ? joined?.prefs : undefined}
        onProgress={(prefs, done) => { if (sameDevice && joined) saveJoined({ ...joined, prefs, surveyDone: joined.surveyDone || done }); }}
      />
      <p className="waitlist-back"><a href="/">Back to {BRAND.product}</a></p>
    </section>
  );
}

function LeaveCard({ token }: { token: string }) {
  const [state, setState] = useState<'ask' | 'leaving' | 'left'>('ask');
  const [error, setError] = useState('');
  const leave = async () => {
    setState('leaving');
    setError('');
    try {
      await post('/api/waitlist/leave', { token });
      saveJoined(null);
      setState('left');
    } catch (leaveError) {
      setError(leaveError instanceof Error ? leaveError.message : 'That did not work. Please try again.');
      setState('ask');
    }
  };
  return (
    <section className="waitlist-panel is-centred">
      {state === 'left' ? (
        <>
          <span className="waitlist-tick"><Icon>check</Icon></span>
          <h1>You've left the waitlist</h1>
          <p>We've removed your details and won't email you about the launch. You can join again any time.</p>
          <a className="call-button" href="/"><Icon>home</Icon> Back to {BRAND.product}</a>
        </>
      ) : (
        <>
          <span className="waitlist-tick is-quiet"><Icon>logout</Icon></span>
          <h1>Leave the waitlist?</h1>
          <p>We'll remove your name, email, phone number and survey answers, and stop emailing you about the {APP_NAME}.</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="button" className="call-button" onClick={() => void leave()} disabled={state === 'leaving'}>
            {state === 'leaving' ? 'Removing…' : 'Yes, remove me'}
          </button>
          <p className="waitlist-back"><a href="/">No, keep me on the list</a></p>
        </>
      )}
    </section>
  );
}
