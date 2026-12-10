/**
 * Applications from mental health professionals who want to offer sessions on
 * the AnyAdvice app: the choices on the form, the review statuses and the
 * verification checklist. Shared by the form, the server and the Care Console.
 *
 * The regulator list is a starting point: confirm it with your clinical lead
 * and lawyer (see docs/TODO.md).
 */

export const PROFESSIONS = [
  { id: 'counsellor', label: 'Counsellor', icon: 'forum' },
  { id: 'counselling_psychologist', label: 'Counselling psychologist', icon: 'psychology' },
  { id: 'clinical_psychologist', label: 'Clinical psychologist', icon: 'psychology_alt' },
  { id: 'psychotherapist', label: 'Psychotherapist', icon: 'self_improvement' },
  { id: 'psychiatrist', label: 'Psychiatrist', icon: 'medical_services' },
  { id: 'mental_health_nurse', label: 'Mental health nurse', icon: 'medical_information' },
  { id: 'social_worker', label: 'Clinical social worker', icon: 'diversity_3' },
  { id: 'coach', label: 'Wellbeing or life coach', icon: 'flag' },
  { id: 'other', label: 'Other mental health professional', icon: 'more_horiz' },
] as const;
export type Profession = typeof PROFESSIONS[number]['id'];

export const REGULATORS = [
  { id: 'gpc', label: 'Ghana Psychology Council' },
  { id: 'mdc', label: 'Medical and Dental Council (Ghana)' },
  { id: 'nmc', label: 'Nursing and Midwifery Council (Ghana)' },
  { id: 'other_gh', label: 'Another Ghanaian regulator or professional body' },
  { id: 'abroad', label: 'A regulator outside Ghana' },
  { id: 'none', label: 'Not registered with a regulator' },
] as const;
export type Regulator = typeof REGULATORS[number]['id'];

export const QUALIFICATIONS = [
  { id: 'certificate', label: 'Certificate' },
  { id: 'diploma', label: 'Diploma' },
  { id: 'bachelors', label: "Bachelor's degree" },
  { id: 'masters', label: "Master's degree" },
  { id: 'doctorate', label: 'Doctorate (PhD, PsyD, MD)' },
] as const;
export type Qualification = typeof QUALIFICATIONS[number]['id'];

export const SPECIALISMS = [
  { id: 'anxiety', label: 'Anxiety & stress' },
  { id: 'depression', label: 'Depression' },
  { id: 'trauma', label: 'Trauma & PTSD' },
  { id: 'grief', label: 'Grief & loss' },
  { id: 'relationships', label: 'Relationships & couples' },
  { id: 'family', label: 'Family' },
  { id: 'youth', label: 'Children & young people' },
  { id: 'addiction', label: 'Addiction & substance use' },
  { id: 'work', label: 'Work, career & burnout' },
  { id: 'self_esteem', label: 'Self-esteem & identity' },
  { id: 'abuse', label: 'Abuse & violence' },
  { id: 'serious_illness', label: 'Serious mental illness' },
] as const;
export type Specialism = typeof SPECIALISMS[number]['id'];

export const LANGUAGES = [
  { id: 'en', label: 'English' },
  { id: 'tw', label: 'Twi' },
  { id: 'ga', label: 'Ga' },
  { id: 'ee', label: 'Ewe' },
  { id: 'fat', label: 'Fante' },
  { id: 'ha', label: 'Hausa' },
  { id: 'dag', label: 'Dagbani' },
  { id: 'fr', label: 'French' },
  { id: 'other', label: 'Other' },
] as const;
export type Language = typeof LANGUAGES[number]['id'];

export const SESSION_FORMATS = [
  { id: 'chat', label: 'Text chat', icon: 'chat' },
  { id: 'voice', label: 'Voice call', icon: 'call' },
  { id: 'video', label: 'Video call', icon: 'videocam' },
] as const;
export type SessionFormat = typeof SESSION_FORMATS[number]['id'];

export const HOURS = [
  { id: '1_5', label: '1–5 hours a week' },
  { id: '6_10', label: '6–10 hours a week' },
  { id: '11_20', label: '11–20 hours a week' },
  { id: '20_plus', label: 'More than 20 hours a week' },
] as const;
export type Hours = typeof HOURS[number]['id'];

/* ── Review ──────────────────────────────────────────────────────────────── */

export const APPLICATION_STATUSES = [
  { id: 'new', label: 'New', icon: 'fiber_new', tone: 'info' },
  { id: 'reviewing', label: 'In review', icon: 'manage_search', tone: 'info' },
  { id: 'needs_info', label: 'Needs info', icon: 'help', tone: 'warn' },
  { id: 'approved', label: 'Approved', icon: 'verified', tone: 'good' },
  { id: 'rejected', label: 'Declined', icon: 'block', tone: 'bad' },
] as const;
export type ApplicationStatus = typeof APPLICATION_STATUSES[number]['id'];

/** What a reviewer confirms before approving. `required` ones must be ticked to approve. */
export const VERIFICATION_CHECKS = [
  { id: 'registration', label: 'Registration confirmed with the regulator', detail: 'Search the register or contact the regulator; check the name and number match and the licence is current.', required: true },
  { id: 'identity', label: 'Identity checked', detail: 'Government ID (Ghana Card or passport) matches the name on the application.', required: true },
  { id: 'qualification', label: 'Qualifications seen', detail: 'Certificates for the highest qualification.', required: false },
  { id: 'interview', label: 'Interview done', detail: 'A video interview covering approach, boundaries and crisis handling.', required: true },
  { id: 'references', label: 'References checked', detail: 'Two professional references, one from a supervisor.', required: false },
  { id: 'safeguarding', label: 'Safeguarding agreed', detail: 'Read and agreed to the safeguarding policy and the crisis escalation steps.', required: true },
] as const;
export type VerificationCheck = typeof VERIFICATION_CHECKS[number]['id'];

/** Coaches without a regulator can't have their registration checked, so it isn't required for them. */
export const requiredChecks = (profession: Profession, regulator: Regulator): VerificationCheck[] =>
  VERIFICATION_CHECKS.filter((c) => c.required && !(c.id === 'registration' && profession === 'coach' && regulator === 'none')).map((c) => c.id);

export const labelFor = <T extends { id: string; label: string }>(list: readonly T[], id: string | undefined): string =>
  list.find((item) => item.id === id)?.label ?? (id ?? '');

export const BIO_MAX = 800;
export const FEE_MAX = 5000;
