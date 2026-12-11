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
  /** This app's own address: the app is anyadvice.org (it replaced the earlier landing site). */
  website: 'https://anyadvice.org',
} as const;

/**
 * How to reach AnyAdvice, as on the earlier anyadvice.org contact page. Shown on
 * /contact, in the footer and the policy. WhatsApp is an international number.
 */
export const CONTACT = {
  email: 'theanyadviceapp@gmail.com',
  whatsApp: '+233 20 509 6044',
  office: 'Accra, Ghana',
} as const;

/** The AI companion's name, used in the UI, emails and the voice prompt. */
export const COMPANION_NAME = 'Ayuda';

/**
 * App-store links for the AnyAdvice app. Empty until it is in the stores; the
 * UI shows store buttons only for links that are set.
 */
export const APP_STORE_URL = '';
export const PLAY_STORE_URL = '';
/** Where "Get the app" goes: a store once there is one, until then the waitlist on this site. */
export const APP_DOWNLOAD_URL = APP_STORE_URL || PLAY_STORE_URL || `${BRAND.website}/waitlist`;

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
 * The public waitlist count and queue places start from this number. 0 shows
 * real numbers only, so the first person to join is "#1" and the page says
 * "Be one of the first to join" until someone has. WAITLIST_COUNT_START on the
 * server replaces it. The Care Console always shows the real sign-ups.
 */
export const WAITLIST_COUNT_START = 0;

/** Link to a counsellor's profile on this site: the Talk page opens it (see VoicePage). Used in session emails. */
export const counsellorProfileUrl = (id: string) => `${BRAND.website}/talk?counsellor=${encodeURIComponent(id)}`;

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

/** A WhatsApp chat link for an international number such as "+233 24 123 4567" (digits only, no +). */
export const whatsAppHref = (phone: string) => `https://wa.me/${phone.replace(/\D/g, '')}`;

/**
 * Legal and safeguarding details used by the safeguarding policy and terms of
 * use (shared/policy.ts). TODO(launch): fill in the registered legal entity
 * and a monitored safeguarding contact, and have the policy reviewed by a
 * lawyer qualified in Ghana before launch.
 */
export const LEGAL = {
  /** The registered legal name of the organisation that runs the service (as on the earlier anyadvice.org legal pages). */
  operator: 'AnyAdviceApp Ltd',
  /** Country whose laws govern the terms. */
  jurisdiction: 'the Republic of Ghana',
  /** A monitored inbox for safeguarding concerns and complaints. Empty = the general contact email (CONTACT.email). */
  safeguardingEmail: '',
  /** Shown on the policy; change when the text changes. */
  policyVersion: '1.4',
  policyEffective: '11 December 2026',
  /** People must be at least this old to use the service on their own. */
  minimumAge: 18,
} as const;

/** How to reach the safeguarding team, as text. */
export const safeguardingContact = () => `email ${LEGAL.safeguardingEmail || CONTACT.email} or use ${BRAND.website.replace(/^https?:\/\//, '')}/contact`;
