/**
 * Counsellor & therapist directory, plus the matching Ayuda uses to recommend people.
 *
 * DEMO DATA. Every profile, schedule, rating and testimonial below is a sample
 * record, not a real professional or a real review. The UI and emails label them
 * as samples. Replace this list with verified, licensed professionals and real
 * reviews (from the AnyAdvice platform) before launch; keep the `Counsellor`
 * shape, or map your data into it, and the rest of the app keeps working.
 *
 * Shared by the browser (cards, profiles, directory, tool calls) and the server
 * (session emails).
 */

/** What someone may want help with. Also the enum the AI's find_counsellors tool may use. */
export const CONCERNS = [
  'anxiety', 'panic', 'depression', 'stress', 'burnout', 'trauma', 'grief', 'self_harm',
  'relationships', 'couples', 'family', 'parenthood', 'loneliness', 'self_esteem',
  'social_anxiety', 'academic', 'career', 'anger', 'financial', 'substance', 'sleep',
  'health', 'life_change', 'eating', 'ocd', 'identity',
] as const;
export type Concern = typeof CONCERNS[number];

export const FORMATS = ['video', 'voice', 'in_person'] as const;
export type SessionFormat = typeof FORMATS[number];

/** Kind of professional, used for the directory filter. */
export const KINDS = ['counsellor', 'therapist', 'psychologist', 'psychiatrist', 'coach'] as const;
export type ProfessionalKind = typeof KINDS[number];
export const KIND_LABELS: Record<ProfessionalKind, string> = {
  counsellor: 'Counsellors',
  therapist: 'Therapists',
  psychologist: 'Psychologists',
  psychiatrist: 'Psychiatrists',
  coach: 'Coaches',
};

/** 0 = Sunday … 6 = Saturday, like Date.getUTCDay(). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** A weekly block when the professional takes sessions, in Ghana time (GMT, no daylight saving). */
export type AvailabilityBlock = { day: Weekday; from: string; to: string };

export type Testimonial = { quote: string; author: string; rating: number; when: string };

export type Counsellor = {
  id: string;
  name: string;
  kind: ProfessionalKind;
  title: string;
  bio: string;
  specialties: Concern[];
  approaches: string[];
  languages: string[];
  formats: SessionFormat[];
  /** Fee per session in Ghana cedis. */
  priceGhs: number;
  sessionMinutes: number;
  slidingScale: boolean;
  location: string;
  schedule: AvailabilityBlock[];
  yearsExperience: number;
  rating: number;
  reviewCount: number;
  crisisTrained: boolean;
  /** Sample testimonials (demo). */
  testimonials: Testimonial[];
};

/** A directory entry chosen for someone, with which of their concerns it covers and why. */
export type CounsellorMatch = Counsellor & { matched: Concern[]; reason: string };

/**
 * Builds a weekly schedule from short strings such as "Mon-Fri 09:00-13:00" or
 * "Tue,Thu 17:00-20:00", to keep the sample data readable.
 */
function hours(...specs: string[]): AvailabilityBlock[] {
  const blocks: AvailabilityBlock[] = [];
  for (const spec of specs) {
    const [days, range] = spec.split(' ');
    const [from, to] = range.split('-');
    const dayList = days.split(',').flatMap((part) => {
      const [start, end] = part.split('-').map((d) => WEEKDAYS.indexOf(d as typeof WEEKDAYS[number]));
      if (end === undefined) return [start];
      return Array.from({ length: end - start + 1 }, (_, i) => start + i);
    });
    for (const day of dayList) blocks.push({ day: day as Weekday, from, to });
  }
  return blocks;
}

export const COUNSELLORS: Counsellor[] = [
  {
    id: 'demo-1', name: 'Dr. Akosua Mensah', kind: 'psychologist', title: 'Clinical Psychologist',
    bio: 'Helps adults through depression, anxiety and trauma with structured, compassionate CBT. Trained in crisis support and works closely with psychiatrists when medication may help.',
    specialties: ['depression', 'anxiety', 'trauma', 'self_harm', 'grief', 'panic'],
    approaches: ['CBT', 'Trauma-informed care'], languages: ['English', 'Twi'],
    formats: ['video', 'voice', 'in_person'], priceGhs: 350, sessionMinutes: 50, slidingScale: false, location: 'Accra and online',
    schedule: hours('Mon,Wed,Fri 09:00-13:00', 'Tue,Thu 14:00-18:00'),
    yearsExperience: 14, rating: 4.9, reviewCount: 126, crisisTrained: true,
    testimonials: [
      { quote: 'She helped me understand my panic attacks instead of fearing them. I finally sleep through the night.', author: 'Client, 29', rating: 5, when: '3 weeks ago' },
      { quote: 'Calm, patient and never rushed me. The breathing tools actually work.', author: 'Anonymous client', rating: 5, when: '2 months ago' },
    ],
  },
  {
    id: 'demo-2', name: 'Kwame Boateng', kind: 'counsellor', title: 'Licensed Professional Counsellor',
    bio: 'Works with professionals facing burnout, work stress, anger and money worries. Practical, down-to-earth sessions with clear next steps.',
    specialties: ['burnout', 'career', 'stress', 'anger', 'financial', 'anxiety'],
    approaches: ['Solution-focused therapy', 'CBT'], languages: ['English', 'Twi', 'Ga'],
    formats: ['video', 'voice'], priceGhs: 250, sessionMinutes: 50, slidingScale: true, location: 'Online',
    schedule: hours('Mon-Thu 17:00-21:00', 'Sat 09:00-13:00'),
    yearsExperience: 9, rating: 4.8, reviewCount: 88, crisisTrained: false,
    testimonials: [
      { quote: 'Evening sessions after work made this possible for me. I set boundaries at work for the first time.', author: 'Banker, Accra', rating: 5, when: '1 month ago' },
      { quote: 'Straight talking and kind. Helped me get my temper under control.', author: 'Anonymous client', rating: 4, when: '4 months ago' },
    ],
  },
  {
    id: 'demo-3', name: 'Efua Asante', kind: 'therapist', title: 'Marriage & Family Therapist',
    bio: 'Supports couples and families through conflict, separation and new parenthood, helping everyone feel heard.',
    specialties: ['relationships', 'couples', 'family', 'parenthood'],
    approaches: ['Emotionally focused therapy', 'Family systems'], languages: ['English', 'Fante'],
    formats: ['video', 'in_person'], priceGhs: 300, sessionMinutes: 60, slidingScale: false, location: 'Cape Coast and online',
    schedule: hours('Tue-Fri 10:00-16:00'),
    yearsExperience: 11, rating: 4.9, reviewCount: 64, crisisTrained: false,
    testimonials: [
      { quote: 'We came close to separating. Efua gave us a way to talk without fighting.', author: 'Couple, married 8 years', rating: 5, when: '2 weeks ago' },
      { quote: 'Our teenage son actually looks forward to family sessions.', author: 'Parent, Cape Coast', rating: 5, when: '3 months ago' },
    ],
  },
  {
    id: 'demo-4', name: 'Abdul-Rahman Iddrisu', kind: 'psychologist', title: 'Counselling Psychologist',
    bio: 'Specialises in anxiety, panic and confidence, especially for students and young adults.',
    specialties: ['anxiety', 'panic', 'social_anxiety', 'academic', 'self_esteem'],
    approaches: ['CBT', 'Acceptance and commitment therapy'], languages: ['English', 'Hausa', 'Dagbani'],
    formats: ['video', 'voice', 'in_person'], priceGhs: 200, sessionMinutes: 50, slidingScale: true, location: 'Tamale and online',
    schedule: hours('Mon-Fri 08:00-12:00', 'Wed 15:00-19:00'),
    yearsExperience: 7, rating: 4.7, reviewCount: 51, crisisTrained: true,
    testimonials: [
      { quote: 'Exam season used to wreck me. Now I have a plan for when the panic starts.', author: 'University student', rating: 5, when: '1 week ago' },
      { quote: 'Being able to speak Hausa in sessions made a big difference.', author: 'Anonymous client', rating: 4, when: '5 months ago' },
    ],
  },
  {
    id: 'demo-5', name: 'Nana Ama Frimpong', kind: 'counsellor', title: 'Grief & Trauma Counsellor',
    bio: 'Gentle, steady support after loss, illness, or a frightening experience. Moves at your pace.',
    specialties: ['grief', 'trauma', 'health', 'life_change', 'loneliness', 'self_harm'],
    approaches: ['Trauma-informed care', 'Narrative therapy'], languages: ['English', 'Twi'],
    formats: ['video', 'voice', 'in_person'], priceGhs: 280, sessionMinutes: 50, slidingScale: true, location: 'Kumasi and online',
    schedule: hours('Mon,Tue,Thu 09:00-15:00', 'Sat 10:00-13:00'),
    yearsExperience: 12, rating: 4.9, reviewCount: 97, crisisTrained: true,
    testimonials: [
      { quote: 'After my mother passed I could not function. Nana Ama sat with my grief without trying to fix it.', author: 'Client, Kumasi', rating: 5, when: '1 month ago' },
      { quote: 'I felt safe from the very first session.', author: 'Anonymous client', rating: 5, when: '6 months ago' },
    ],
  },
  {
    id: 'demo-6', name: 'Selorm Agbeko', kind: 'coach', title: 'Certified Mental Health Coach',
    bio: 'Practical coaching for stress, sleep, low confidence and big life changes. Good first step if therapy feels like a lot.',
    specialties: ['stress', 'burnout', 'self_esteem', 'loneliness', 'life_change', 'sleep'],
    approaches: ['Coaching', 'Mindfulness'], languages: ['English', 'Ewe'],
    formats: ['video', 'voice'], priceGhs: 150, sessionMinutes: 45, slidingScale: true, location: 'Online',
    schedule: hours('Mon-Sat 06:30-09:00', 'Sun 16:00-19:00'),
    yearsExperience: 5, rating: 4.6, reviewCount: 40, crisisTrained: false,
    testimonials: [
      { quote: 'Early morning sessions before work. Small habits, big difference.', author: 'Nurse, Ho', rating: 5, when: '2 weeks ago' },
      { quote: 'Friendly and encouraging. I would have liked a bit more structure.', author: 'Anonymous client', rating: 4, when: '3 months ago' },
    ],
  },
  {
    id: 'demo-7', name: 'Dr. Yaa Darko', kind: 'psychiatrist', title: 'Consultant Psychiatrist',
    bio: 'Medical assessment and ongoing care for severe depression, panic, sleep and substance use, including medication review.',
    specialties: ['depression', 'self_harm', 'substance', 'panic', 'health', 'sleep', 'ocd'],
    approaches: ['Psychiatric assessment', 'Medication review'], languages: ['English', 'Twi'],
    formats: ['video', 'in_person'], priceGhs: 600, sessionMinutes: 45, slidingScale: false, location: 'Accra',
    schedule: hours('Tue,Thu 09:00-12:00', 'Fri 13:00-17:00'),
    yearsExperience: 18, rating: 4.8, reviewCount: 143, crisisTrained: true,
    testimonials: [
      { quote: 'Explained every option clearly and never made me feel judged about medication.', author: 'Client, 41', rating: 5, when: '1 month ago' },
      { quote: 'Hard to get an appointment, but worth the wait.', author: 'Anonymous client', rating: 4, when: '2 months ago' },
    ],
  },
  {
    id: 'demo-8', name: 'Kojo Appiah', kind: 'counsellor', title: 'Addiction & Recovery Counsellor',
    bio: 'Non-judgemental support for alcohol, drug and gambling problems, and their effect on families.',
    specialties: ['substance', 'anger', 'family', 'financial'],
    approaches: ['Motivational interviewing', 'Relapse prevention'], languages: ['English', 'Twi', 'Ga'],
    formats: ['voice', 'in_person'], priceGhs: 220, sessionMinutes: 50, slidingScale: true, location: 'Accra and online',
    schedule: hours('Mon-Fri 18:00-21:00', 'Sun 14:00-18:00'),
    yearsExperience: 10, rating: 4.7, reviewCount: 58, crisisTrained: true,
    testimonials: [
      { quote: 'Kojo has walked this road himself. Six months sober and counting.', author: 'Client in recovery', rating: 5, when: '3 weeks ago' },
      { quote: 'He helped our whole family understand what my brother was going through.', author: 'Family member', rating: 5, when: '4 months ago' },
    ],
  },
  {
    id: 'demo-9', name: 'Esi Quaye', kind: 'counsellor', title: 'Youth & Student Counsellor',
    bio: 'Helps teens and students with exam stress, friendships, family pressure and self-worth.',
    specialties: ['academic', 'social_anxiety', 'self_esteem', 'family', 'stress', 'loneliness'],
    approaches: ['Person-centred therapy', 'CBT'], languages: ['English', 'Fante', 'Twi'],
    formats: ['video', 'voice'], priceGhs: 120, sessionMinutes: 45, slidingScale: true, location: 'Online',
    schedule: hours('Mon-Fri 15:00-19:00', 'Sat 10:00-14:00'),
    yearsExperience: 6, rating: 4.8, reviewCount: 72, crisisTrained: false,
    testimonials: [
      { quote: 'She actually gets what it is like to be a student now.', author: 'SHS student', rating: 5, when: '1 week ago' },
      { quote: 'Affordable and after school hours, which matters for us.', author: 'Parent, Takoradi', rating: 5, when: '2 months ago' },
    ],
  },
  {
    id: 'demo-10', name: 'Dr. Kofi Owusu-Ansah', kind: 'psychologist', title: 'Clinical Psychologist (OCD & Anxiety)',
    bio: 'Evidence-based treatment for OCD, health anxiety and intrusive thoughts using exposure and response prevention.',
    specialties: ['ocd', 'anxiety', 'panic', 'health'],
    approaches: ['Exposure and response prevention', 'CBT'], languages: ['English', 'Twi'],
    formats: ['video', 'in_person'], priceGhs: 400, sessionMinutes: 50, slidingScale: false, location: 'Accra (East Legon) and online',
    schedule: hours('Mon,Wed 13:00-18:00', 'Sat 09:00-12:00'),
    yearsExperience: 13, rating: 4.9, reviewCount: 81, crisisTrained: true,
    testimonials: [
      { quote: 'I spent years hiding my checking rituals. ERP with Dr. Kofi gave me my time back.', author: 'Client, 34', rating: 5, when: '1 month ago' },
      { quote: 'Challenging work, but he explains why every step matters.', author: 'Anonymous client', rating: 5, when: '5 months ago' },
    ],
  },
  {
    id: 'demo-11', name: 'Adjoa Bediako', kind: 'therapist', title: 'Perinatal & Women’s Health Therapist',
    bio: 'Support through pregnancy, birth, loss and early parenthood, including postnatal depression and anxiety.',
    specialties: ['parenthood', 'depression', 'anxiety', 'grief', 'health', 'relationships'],
    approaches: ['Interpersonal therapy', 'Compassion-focused therapy'], languages: ['English', 'Twi', 'Ga'],
    formats: ['video', 'voice', 'in_person'], priceGhs: 320, sessionMinutes: 50, slidingScale: true, location: 'Tema and online',
    schedule: hours('Mon-Thu 10:00-14:00', 'Fri 10:00-12:00'),
    yearsExperience: 10, rating: 4.9, reviewCount: 69, crisisTrained: true,
    testimonials: [
      { quote: 'I didn’t know what postnatal depression was until Adjoa explained it. I feel like myself again.', author: 'New mother', rating: 5, when: '2 weeks ago' },
      { quote: 'Voice sessions during the baby’s naps were a lifesaver.', author: 'Anonymous client', rating: 5, when: '3 months ago' },
    ],
  },
  {
    id: 'demo-12', name: 'Yaw Darkwa', kind: 'therapist', title: 'Psychotherapist (LGBTQ+ affirming)',
    bio: 'A safe, confidential space to explore identity, relationships, family pressure and faith without judgement.',
    specialties: ['identity', 'relationships', 'family', 'depression', 'anxiety', 'loneliness'],
    approaches: ['Affirmative therapy', 'Psychodynamic therapy'], languages: ['English', 'Twi'],
    formats: ['video', 'voice'], priceGhs: 270, sessionMinutes: 50, slidingScale: true, location: 'Online only',
    schedule: hours('Tue-Sat 12:00-17:00'),
    yearsExperience: 8, rating: 4.8, reviewCount: 47, crisisTrained: true,
    testimonials: [
      { quote: 'For the first time I could say everything out loud. Completely confidential.', author: 'Anonymous client', rating: 5, when: '1 month ago' },
      { quote: 'Respectful of my faith and my questions at the same time.', author: 'Client, 26', rating: 5, when: '4 months ago' },
    ],
  },
  {
    id: 'demo-13', name: 'Mariam Seidu', kind: 'counsellor', title: 'Eating & Body Image Counsellor',
    bio: 'Helps people heal their relationship with food and their body, working alongside doctors and dietitians.',
    specialties: ['eating', 'self_esteem', 'anxiety', 'depression'],
    approaches: ['CBT-E', 'Compassion-focused therapy'], languages: ['English', 'Hausa'],
    formats: ['video', 'voice'], priceGhs: 260, sessionMinutes: 50, slidingScale: true, location: 'Online',
    schedule: hours('Mon,Wed,Fri 16:00-20:00', 'Sun 10:00-13:00'),
    yearsExperience: 7, rating: 4.7, reviewCount: 33, crisisTrained: false,
    testimonials: [
      { quote: 'Mariam never made me feel ashamed. Meals are not a battle anymore.', author: 'Client, 22', rating: 5, when: '3 weeks ago' },
      { quote: 'Patient and kind with a hard topic.', author: 'Anonymous client', rating: 4, when: '2 months ago' },
    ],
  },
  {
    id: 'demo-14', name: 'Rev. Dr. Emmanuel Tetteh', kind: 'counsellor', title: 'Pastoral & Bereavement Counsellor',
    bio: 'Faith-sensitive counselling for grief, family conflict and life transitions, for people of any or no faith.',
    specialties: ['grief', 'family', 'couples', 'life_change', 'loneliness'],
    approaches: ['Pastoral counselling', 'Person-centred therapy'], languages: ['English', 'Ga', 'Twi', 'Ewe'],
    formats: ['voice', 'in_person'], priceGhs: 100, sessionMinutes: 60, slidingScale: true, location: 'Accra (Osu)',
    schedule: hours('Mon-Fri 08:00-11:00', 'Sat 08:00-12:00'),
    yearsExperience: 22, rating: 4.8, reviewCount: 112, crisisTrained: false,
    testimonials: [
      { quote: 'He respected that I am not religious and still helped me grieve my father.', author: 'Client, Osu', rating: 5, when: '1 month ago' },
      { quote: 'Wise and gentle. Our family is speaking again.', author: 'Family client', rating: 5, when: '6 months ago' },
    ],
  },
  {
    id: 'demo-15', name: 'Dr. Comfort Nkansah', kind: 'psychiatrist', title: 'Child & Adolescent Psychiatrist',
    bio: 'Assessment and care for children and teens with mood, attention, sleep and behaviour difficulties, with parents involved.',
    specialties: ['depression', 'anxiety', 'academic', 'family', 'sleep', 'self_harm'],
    approaches: ['Psychiatric assessment', 'Family-based care'], languages: ['English', 'Twi'],
    formats: ['video', 'in_person'], priceGhs: 550, sessionMinutes: 60, slidingScale: false, location: 'Kumasi',
    schedule: hours('Wed,Thu 09:00-15:00'),
    yearsExperience: 15, rating: 4.9, reviewCount: 58, crisisTrained: true,
    testimonials: [
      { quote: 'Took our daughter’s worries seriously and explained everything in plain language.', author: 'Parent, Kumasi', rating: 5, when: '2 weeks ago' },
      { quote: 'Thorough assessment and a clear plan with the school.', author: 'Anonymous parent', rating: 5, when: '3 months ago' },
    ],
  },
  {
    id: 'demo-16', name: 'Nii Armah Lamptey', kind: 'therapist', title: 'Trauma Therapist (EMDR)',
    bio: 'Specialist trauma therapy for accidents, violence, abuse and loss using EMDR and somatic approaches.',
    specialties: ['trauma', 'anxiety', 'sleep', 'anger', 'grief'],
    approaches: ['EMDR', 'Somatic experiencing'], languages: ['English', 'Ga'],
    formats: ['video', 'in_person'], priceGhs: 380, sessionMinutes: 60, slidingScale: false, location: 'Accra (Labone) and online',
    schedule: hours('Mon,Tue 14:00-19:00', 'Thu 09:00-13:00'),
    yearsExperience: 11, rating: 4.8, reviewCount: 54, crisisTrained: true,
    testimonials: [
      { quote: 'The nightmares after my accident have almost stopped.', author: 'Client, 38', rating: 5, when: '1 month ago' },
      { quote: 'EMDR felt strange at first; Nii made it feel safe.', author: 'Anonymous client', rating: 4, when: '4 months ago' },
    ],
  },
  {
    id: 'demo-17', name: 'Afia Konadu', kind: 'coach', title: 'Career & Wellbeing Coach',
    bio: 'For people stuck, burnt out or facing a big decision at work: values, confidence and a realistic plan.',
    specialties: ['career', 'burnout', 'stress', 'self_esteem', 'life_change', 'financial'],
    approaches: ['Coaching', 'Positive psychology'], languages: ['English', 'Twi'],
    formats: ['video', 'voice'], priceGhs: 180, sessionMinutes: 45, slidingScale: false, location: 'Online',
    schedule: hours('Tue,Thu 18:00-21:00', 'Sat 09:00-15:00'),
    yearsExperience: 6, rating: 4.6, reviewCount: 29, crisisTrained: false,
    testimonials: [
      { quote: 'I left a job that was making me ill, with a plan. Best decision this year.', author: 'Professional, Accra', rating: 5, when: '3 weeks ago' },
      { quote: 'Practical homework every week kept me moving.', author: 'Anonymous client', rating: 4, when: '2 months ago' },
    ],
  },
  {
    id: 'demo-18', name: 'Dela Kumah', kind: 'counsellor', title: 'Peer Support & Wellbeing Counsellor',
    bio: 'Low-cost, friendly support for loneliness, low mood and everyday stress. A gentle place to start talking.',
    specialties: ['loneliness', 'stress', 'depression', 'self_esteem', 'sleep'],
    approaches: ['Peer support', 'Mindfulness'], languages: ['English', 'Ewe', 'Twi'],
    formats: ['video', 'voice'], priceGhs: 60, sessionMinutes: 40, slidingScale: true, location: 'Online',
    schedule: hours('Sun-Sat 19:00-22:00'),
    yearsExperience: 4, rating: 4.5, reviewCount: 36, crisisTrained: false,
    testimonials: [
      { quote: 'Available late in the evening when I struggle most.', author: 'Anonymous client', rating: 5, when: '1 week ago' },
      { quote: 'Easy to talk to and very affordable.', author: 'Student, Ho', rating: 4, when: '1 month ago' },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Labels                                                               */
/* ------------------------------------------------------------------ */

const LABELS: Partial<Record<Concern, string>> = {
  self_harm: 'self-harm', social_anxiety: 'social anxiety', life_change: 'life changes',
  self_esteem: 'self-esteem', ocd: 'OCD', identity: 'identity & LGBTQ+', eating: 'eating & body image',
  academic: 'school & exams', substance: 'alcohol & drugs', health: 'health worries',
};
/** Human-readable name for a concern id, e.g. "self_harm" → "self-harm". */
export const concernLabel = (concern: string) => LABELS[concern as Concern] ?? concern.replace(/_/g, ' ');
export const formatLabel = (format: SessionFormat) => (format === 'in_person' ? 'in person' : format);

/* ------------------------------------------------------------------ */
/* Availability                                                         */
/* ------------------------------------------------------------------ */

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const toTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export type Opening = { daysAway: number; day: Weekday; time: string; label: string };

/**
 * The next time this person has a free block, from `now`, in Ghana time (GMT).
 * Openings start on the next full hour. Demo logic: it doesn't know about
 * existing bookings; the AnyAdvice app has the live calendar.
 */
export function nextOpening(counsellor: Pick<Counsellor, 'schedule'>, now = new Date()): Opening | null {
  const today = now.getUTCDay();
  const minuteNow = now.getUTCHours() * 60 + now.getUTCMinutes();
  for (let daysAway = 0; daysAway < 8; daysAway++) {
    const day = ((today + daysAway) % 7) as Weekday;
    const blocks = counsellor.schedule.filter((b) => b.day === day).sort((a, b) => toMinutes(a.from) - toMinutes(b.from));
    for (const block of blocks) {
      let start = toMinutes(block.from);
      if (daysAway === 0) start = Math.max(start, Math.ceil((minuteNow + 1) / 60) * 60);
      if (start + 30 <= toMinutes(block.to)) {
        const time = toTime(start);
        const label = daysAway === 0 ? `Today ${time}` : daysAway === 1 ? `Tomorrow ${time}` : `${WEEKDAYS[day]} ${time}`;
        return { daysAway, day, time, label };
      }
    }
  }
  return null;
}

/** Weekly hours grouped by day, Monday first, e.g. [{ day: 'Mon', ranges: ['09:00–13:00'] }]. */
export function weeklyHours(counsellor: Pick<Counsellor, 'schedule'>): { day: string; ranges: string[] }[] {
  const order: Weekday[] = [1, 2, 3, 4, 5, 6, 0];
  return order.map((day) => ({
    day: WEEKDAYS[day],
    ranges: counsellor.schedule.filter((b) => b.day === day).map((b) => `${b.from}–${b.to}`),
  }));
}

/* ------------------------------------------------------------------ */
/* Matching                                                             */
/* ------------------------------------------------------------------ */

export type MatchRequest = { concerns: string[]; format?: string; language?: string; urgent?: boolean; maxPriceGhs?: number };

/**
 * Picks the best `limit` professionals for what someone described.
 * Score: +3 per matching specialty, + rating, +1.5 for preferred format and
 * language, +2 for crisis training when urgent, a small penalty for being
 * further away in time, and a penalty for going over the stated budget.
 * With no recognisable concerns it falls back to the best rated.
 */
export function matchCounsellors(request: MatchRequest, limit = 3, now = new Date()): CounsellorMatch[] {
  const wanted = new Set(request.concerns.filter((c): c is Concern => (CONCERNS as readonly string[]).includes(c)));
  const format = (FORMATS as readonly string[]).includes(request.format ?? '') ? request.format as SessionFormat : undefined;
  const language = request.language?.trim().toLowerCase();

  return COUNSELLORS
    .map((counsellor) => {
      const matched = counsellor.specialties.filter((s) => wanted.has(s));
      let score = matched.length * 3 + counsellor.rating;
      if (format && counsellor.formats.includes(format)) score += 1.5;
      if (language && counsellor.languages.some((l) => l.toLowerCase() === language)) score += 1.5;
      if (request.urgent && counsellor.crisisTrained) score += 2;
      if (request.maxPriceGhs && counsellor.priceGhs > request.maxPriceGhs) score -= 3;
      score -= (nextOpening(counsellor, now)?.daysAway ?? 7) * 0.15;
      const reason = matched.length
        ? `Works with ${matched.map(concernLabel).join(', ')}`
        : `Broad experience · ${counsellor.approaches[0]}`;
      return { ...counsellor, matched, reason, score };
    })
    .filter((c) => wanted.size === 0 || c.matched.length > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score: _score, ...match }) => match);
}

/** Looks up directory entries by id (used by the server to build the session email). */
export function counsellorsById(ids: unknown): Counsellor[] {
  if (!Array.isArray(ids)) return [];
  return ids.slice(0, 6).map((id) => COUNSELLORS.find((c) => c.id === id)).filter((c): c is Counsellor => Boolean(c));
}
