/**
 * The AnyAdvice app waitlist: the choices people can pick and the checks the
 * browser and the server both use.
 *
 * Joining takes three fields (name, email, consent) and an optional phone.
 * The survey asks the same questions, with the same choices and wording, as
 * the survey on anyadvice.org, so answers from both can be compared. Every
 * answer is optional.
 */

export type WaitlistRole = 'client' | 'professional';

export const WAITLIST_ROLES: { id: WaitlistRole; label: string; icon: string }[] = [
  { id: 'client', label: "I'm looking for support", icon: 'favorite' },
  { id: 'professional', label: "I'm a counsellor or therapist", icon: 'badge' },
];

/** The type of counselling someone is interested in, or a professional offers (as on anyadvice.org). */
export const WAITLIST_INTERESTS = [
  { id: 'individual', label: 'Individual counselling', icon: 'person' },
  { id: 'couples', label: 'Couples therapy', icon: 'favorite' },
  { id: 'family', label: 'Family counselling', icon: 'family_restroom' },
  { id: 'coaching', label: 'Mental health coaching', icon: 'flag' },
  { id: 'career', label: 'Career counselling', icon: 'work' },
  { id: 'anxiety', label: 'Anxiety & stress', icon: 'waves' },
  { id: 'depression', label: 'Depression support', icon: 'cloud' },
  { id: 'trauma', label: 'Trauma recovery', icon: 'spa' },
  { id: 'other', label: 'Other', icon: 'edit' },
] as const;
export type WaitlistInterest = typeof WAITLIST_INTERESTS[number]['id'];

export const WAITLIST_FORMATS = [
  { id: 'chat', label: 'Text chat', icon: 'chat' },
  { id: 'voice', label: 'Voice call', icon: 'call' },
  { id: 'video', label: 'Video call', icon: 'videocam' },
  { id: 'any', label: 'No preference', icon: 'help' },
] as const;
export type WaitlistFormat = typeof WAITLIST_FORMATS[number]['id'];

/** Professionals only: where they are with registration (Ghana Psychology Council or equivalent). */
export const WAITLIST_LICENCE = [
  { id: 'registered', label: 'Registered / licensed', icon: 'verified' },
  { id: 'in_progress', label: 'Registration in progress', icon: 'pending' },
  { id: 'not_yet', label: 'Not yet', icon: 'schedule' },
] as const;
export type WaitlistLicence = typeof WAITLIST_LICENCE[number]['id'];

/* ── The survey (the same questions as the anyadvice.org survey, all optional) ── */

export const WAITLIST_FREQUENCY = [
  { id: 'weekly', label: 'Weekly', detail: 'Regular weekly sessions', icon: 'event' },
  { id: 'fortnightly', label: 'Every two weeks', detail: 'Fortnightly check-ins', icon: 'calendar_view_week' },
  { id: 'monthly', label: 'Monthly', detail: 'A once-a-month touchpoint', icon: 'nightlight' },
  { id: 'as_needed', label: 'As needed', detail: 'Only when I feel I need it', icon: 'bolt' },
] as const;
export type WaitlistFrequency = typeof WAITLIST_FREQUENCY[number]['id'];

export const WAITLIST_PAYMENT = [
  { id: 'free', label: "Free only, I wouldn't pay", detail: 'Only if the app is completely free', icon: 'money_off' },
  { id: 'freemium', label: 'Freemium: free basics, pay for more', detail: "I'd pay for premium features or more sessions", icon: 'auto_awesome' },
  { id: 'subscription', label: 'Yes, a monthly subscription', detail: 'A monthly fee for full access', icon: 'calendar_month' },
  { id: 'per_session', label: 'Yes, pay per session', detail: 'I prefer to pay only when I use it', icon: 'confirmation_number' },
] as const;
export type WaitlistPayment = typeof WAITLIST_PAYMENT[number]['id'];

/** Budget (clients) or usual fee (professionals) per session, in Ghana cedis. 500 means 500 or more. */
export const BUDGET = { min: 100, max: 500, step: 50 } as const;
export const budgetLabel = (ghs: number) => `GH₵${ghs}${ghs >= BUDGET.max ? '+' : ''}`;
/** The price bands shown under the slider, as on anyadvice.org. */
export const BUDGET_BANDS = ['Budget', 'Mid-range', 'Standard', 'Premium', 'Top tier'] as const;
export const budgetBand = (ghs: number) => BUDGET_BANDS[ghs <= 150 ? 0 : ghs <= 250 ? 1 : ghs <= 350 ? 2 : ghs < 500 ? 3 : 4];

export const WAITLIST_AGES = [
  { id: '18_24', label: '18–24' },
  { id: '25_34', label: '25–34' },
  { id: '35_44', label: '35–44' },
  { id: '45_54', label: '45–54' },
  { id: '55_plus', label: '55+' },
  { id: 'under_18', label: 'Under 18' },
  { id: 'prefer_not', label: 'Prefer not to say' },
] as const;
export type WaitlistAge = typeof WAITLIST_AGES[number]['id'];

export const WAITLIST_HEARD = [
  { id: 'social', label: 'Social media', icon: 'share' },
  { id: 'friend', label: 'Friend or family', icon: 'record_voice_over' },
  { id: 'search', label: 'Search engine', icon: 'search' },
  { id: 'helpline', label: 'This helpline or Ayuda', icon: 'graphic_eq' },
  { id: 'other', label: 'Other', icon: 'language' },
] as const;
export type WaitlistHeard = typeof WAITLIST_HEARD[number]['id'];

export const NOTES_MAX = 500;

/** Everything the survey can hold. Every answer is optional. */
export type WaitlistSurvey = {
  interests: WaitlistInterest[];
  formats: WaitlistFormat[];
  licence?: WaitlistLicence;
  frequency?: WaitlistFrequency;
  payment?: WaitlistPayment;
  budget?: number;
  age?: WaitlistAge;
  heard?: WaitlistHeard;
  notes?: string;
};

export const labelOf = (options: readonly { id: string; label: string }[], id: string | undefined) => options.find((o) => o.id === id)?.label ?? id ?? '';

/** Where in the app someone joined from, for the Care Console. */
export const WAITLIST_SOURCES = {
  mood: 'Mood page',
  talk: 'Talk page',
  summary: 'After a voice session',
  counsellors: 'Counsellor suggestions',
  email: 'Session email',
  page: 'Waitlist page',
  share: 'Shared link',
  other: 'Other',
} as const;
export type WaitlistSource = keyof typeof WAITLIST_SOURCES;

export const isWaitlistSource = (value: unknown): value is WaitlistSource =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(WAITLIST_SOURCES, value);

export const interestLabel = (id: string) => WAITLIST_INTERESTS.find((i) => i.id === id)?.label ?? id;
export const formatLabel = (id: string) => WAITLIST_FORMATS.find((f) => f.id === id)?.label ?? id;
export const licenceLabel = (id: string) => WAITLIST_LICENCE.find((l) => l.id === id)?.label ?? id;

export const WAITLIST_EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
/** Digits, spaces, dashes, brackets and a leading +; 7 to 15 digits (E.164 maximum). */
export const isPhone = (value: string) => /^\+?[\d\s()-]{7,22}$/.test(value) && (value.match(/\d/g)?.length ?? 0) >= 7 && (value.match(/\d/g)?.length ?? 0) <= 15;
