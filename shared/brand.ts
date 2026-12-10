/**
 * Brand, names and links: one place for both the browser and the server.
 *
 * Change the companion's name, the website, the app download link or the crisis
 * lines here, and every screen, email and the AI's instructions follow.
 */

export const BRAND = {
  /** Text inside the round plum logo badge. */
  badge: 'AAA',
  org: 'AnyAdvice',
  product: 'AnyAdvice Helpline',
  website: 'https://anyadvice.org',
} as const;

/** The AI companion's name, used in the UI, emails and the voice prompt. */
export const COMPANION_NAME = 'Ayuda';

/**
 * Where people get the AnyAdvice app to see full counsellor profiles and book.
 * anyadvice.org has no app-store links yet, so this points at the website.
 * When the app is live, set the store links below; the UI shows store buttons
 * only for links that are set.
 */
export const APP_DOWNLOAD_URL = BRAND.website;
export const APP_STORE_URL = '';
export const PLAY_STORE_URL = '';

/**
 * Until a store link is set, the app isn't out yet: every "Get the app" button
 * becomes "Join the waitlist" and opens the in-app sign-up (src/Waitlist.tsx).
 * Once a store link is set, the store buttons show instead.
 */
export const APP_LIVE = Boolean(APP_STORE_URL || PLAY_STORE_URL);
export const APP_NAME = `${BRAND.org} app`;

/**
 * The launch the waitlist counts down to: 14 February 2027, midnight in Ghana
 * (GMT). A date saved in Care Console → Waitlist, or APP_LAUNCH_AT on the
 * server, replaces it.
 */
export const DEFAULT_LAUNCH_AT = '2027-02-14T00:00:00Z';

/**
 * The public waitlist count and queue places start from this number, so the
 * first person to join sees "11 people" and "#11". The Care Console shows the
 * real number of sign-ups. WAITLIST_COUNT_START on the server replaces it; 0
 * shows real numbers only.
 */
export const WAITLIST_COUNT_START = 10;

/**
 * Link to a counsellor on anyadvice.org. The site has no profile pages yet, so
 * this opens the home page with the counsellor's id; update the pattern once
 * profile pages exist (e.g. `${BRAND.website}/counsellors/${id}`).
 */
export const counsellorProfileUrl = (id: string) => `${BRAND.website}/?counsellor=${encodeURIComponent(id)}`;

export type CrisisLine = { label: string; phone: string; note?: string };

/** Ghana lines, matching the AnyAdvice CareLine catalogue. Check they are current before launch. */
export const CRISIS_LINES: CrisisLine[] = [
  { label: 'Mental Health Authority helpline', phone: '0800 678 678', note: 'Toll-free, confidential' },
  { label: 'National emergency', phone: '112' },
  { label: 'Ambulance', phone: '193' },
  { label: 'Police', phone: '191' },
];

export const FIND_A_HELPLINE = 'https://findahelpline.com';

/** Turns "0800 678 678" into a tappable "tel:0800678678" link. */
export const telHref = (phone: string) => `tel:${phone.replace(/\s+/g, '')}`;

/**
 * Legal and safeguarding details used by the safeguarding policy and terms of
 * use (shared/policy.ts). TODO(launch): fill in the registered legal entity
 * and a monitored safeguarding contact, and have the policy reviewed by a
 * lawyer qualified in Ghana before launch.
 */
export const LEGAL = {
  /** The registered legal name of the organisation that runs the service. */
  operator: 'AnyAdvice',
  /** Country whose laws govern the terms. */
  jurisdiction: 'the Republic of Ghana',
  /** A monitored inbox for safeguarding concerns and complaints. Empty = point people to the website. */
  safeguardingEmail: '',
  /** Shown on the policy; change when the text changes. */
  policyVersion: '1.1',
  policyEffective: '9 December 2026',
  /** People must be at least this old to use the service on their own. */
  minimumAge: 18,
} as const;

/** How to reach the safeguarding team, as text. */
export const safeguardingContact = () => (LEGAL.safeguardingEmail
  ? `email ${LEGAL.safeguardingEmail}`
  : `use the contact details on ${BRAND.website.replace(/^https?:\/\//, '')}`);
