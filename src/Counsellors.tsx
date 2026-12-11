/**
 * Counsellor & therapist UI: compact cards, the full profile (availability,
 * fees, rating, testimonials), Ayuda's suggestions panel, the browsable
 * directory, and the AnyAdvice app call to action (the waitlist until the app
 * is in the stores).
 *
 * Data comes from shared/counsellors.ts: verified professionals only, and
 * empty until the first ones are approved, when the directory shows a "coming
 * soon" screen instead. Booking happens in the AnyAdvice app, so every view
 * points people to the waitlist or the app.
 */
import { useMemo, useState } from 'react';
import {
  APP_LIVE, APP_NAME, APP_STORE_URL, BRAND, COMPANION_NAME, PLAY_STORE_URL,
} from '../shared/brand';
import type { WaitlistSource } from '../shared/waitlist';
import {
  CONCERNS, COUNSELLORS, DIRECTORY_OPEN, KIND_LABELS, KINDS, concernLabel, formatLabel, nextOpening, weeklyHours,
  type Counsellor, type CounsellorMatch, type ProfessionalKind,
} from '../shared/counsellors';
import { CrisisContacts, Icon, Sheet } from './ui';
import { WaitlistAppCta } from './Waitlist';

/** "Dr. Akosua Mensah" → "AM", for the avatar circle. */
function initials(name: string) {
  return name.replace(/^(Rev\.\s*)?(Dr\.\s*)?/, '').split(/\s+/).map((part) => part[0]).slice(0, 2).join('');
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="stars" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => {
        // Full, half or empty star; empty stars are the same glyph, unfilled and dimmed in CSS.
        const glyph = rating >= n - 0.25 ? 'star' : rating >= n - 0.75 ? 'star_half' : 'star';
        const empty = rating < n - 0.75;
        return <span key={n} className={empty ? 'is-empty' : ''}><Icon>{glyph}</Icon></span>;
      })}
    </span>
  );
}

/** Rating, review count and fee in one line, reused by cards and profiles. */
function Vitals({ counsellor }: { counsellor: Counsellor }) {
  return (
    <div className="counsellor-vitals">
      {counsellor.reviewCount > 0 ? (
        <span className="counsellor-rating" aria-label={`Rated ${counsellor.rating} out of 5 from ${counsellor.reviewCount} reviews`}>
          <Icon>star</Icon>{counsellor.rating.toFixed(1)} <small>({counsellor.reviewCount})</small>
        </span>
      ) : <span className="counsellor-rating is-new"><Icon>new_releases</Icon>New</span>}
      <span className="counsellor-price">GH₵{counsellor.priceGhs}<small>/{counsellor.sessionMinutes} min</small></span>
    </div>
  );
}

/**
 * Where to book. Until the app is in the stores (APP_LIVE in shared/brand.ts),
 * this is the "coming soon" box that opens the waitlist; then it shows the
 * store buttons.
 */
export function AppCta({ compact = false, source = 'counsellors' }: { compact?: boolean; source?: WaitlistSource }) {
  if (!APP_LIVE) return <WaitlistAppCta compact={compact} source={source} />;
  return (
    <div className={`app-cta ${compact ? 'is-compact' : ''}`}>
      <span className="app-cta-icon"><Icon>install_mobile</Icon></span>
      <div className="app-cta-copy">
        <strong>Book in the {APP_NAME}</strong>
        {!compact && <span>Download the app to review full profiles, see live availability and book a session securely, anonymously if you prefer.</span>}
      </div>
      <div className="app-cta-actions">
        {APP_STORE_URL && <a className="store-button" href={APP_STORE_URL} target="_blank" rel="noreferrer"><Icon>phone_iphone</Icon> App Store</a>}
        {PLAY_STORE_URL && <a className="store-button" href={PLAY_STORE_URL} target="_blank" rel="noreferrer"><Icon>android</Icon> Google Play</a>}
      </div>
    </div>
  );
}

/** Compact card: who, rating, fee, next opening and matching concerns. Click to open the full profile. */
export function CounsellorCard({ counsellor, onOpen }: { counsellor: Counsellor | CounsellorMatch; onOpen?: (c: Counsellor) => void }) {
  const matched = 'matched' in counsellor ? counsellor.matched : [];
  const reason = 'reason' in counsellor ? counsellor.reason : counsellor.bio;
  const opening = nextOpening(counsellor);
  return (
    <article className="counsellor-card">
      <div className="counsellor-head">
        <span className="counsellor-avatar" aria-hidden="true">{initials(counsellor.name)}</span>
        <div className="counsellor-id">
          <strong>{counsellor.name}</strong>
          <span>{counsellor.title}</span>
        </div>
      </div>
      <Vitals counsellor={counsellor} />
      <p className="counsellor-reason">{reason}</p>
      <div className="counsellor-tags">
        {counsellor.specialties.slice(0, 4).map((s) => (
          <span key={s} className={matched.includes(s) ? 'is-match' : ''}>{concernLabel(s)}</span>
        ))}
      </div>
      <dl className="counsellor-facts">
        <div><dt><Icon>event_available</Icon></dt><dd>{opening ? `Next: ${opening.label}` : 'No openings this week'}</dd></div>
        <div><dt><Icon>videocam</Icon></dt><dd>{counsellor.formats.map(formatLabel).join(' · ')}</dd></div>
        <div><dt><Icon>translate</Icon></dt><dd>{counsellor.languages.join(', ')}</dd></div>
        <div><dt><Icon>location_on</Icon></dt><dd>{counsellor.location}</dd></div>
      </dl>
      <div className="counsellor-actions">
        {counsellor.crisisTrained && <span className="counsellor-badge"><Icon>verified_user</Icon> Crisis-trained</span>}
        {onOpen && (
          <button type="button" className="text-button" onClick={() => onOpen(counsellor)}>
            Profile & reviews <Icon>arrow_forward</Icon>
          </button>
        )}
      </div>
    </article>
  );
}

/** Full profile: bio, fees, weekly hours, approaches and testimonials, and where to book. */
export function CounsellorProfile({ counsellor, onClose }: { counsellor: Counsellor; onClose: () => void }) {
  const opening = nextOpening(counsellor);
  const week = weeklyHours(counsellor);
  return (
    <Sheet title={counsellor.name} icon="badge" onClose={onClose} wide>
      <div className="profile">
        <div className="profile-top">
          <span className="counsellor-avatar large" aria-hidden="true">{initials(counsellor.name)}</span>
          <div>
            <p className="profile-title">{counsellor.title}</p>
            <div className="profile-rating">
              {counsellor.reviewCount > 0 ? (
                <>
                  <Stars rating={counsellor.rating} />
                  <strong>{counsellor.rating.toFixed(1)}</strong>
                  <span>from {counsellor.reviewCount} reviews · {counsellor.yearsExperience} years' experience</span>
                </>
              ) : <span>New on {BRAND.org} · {counsellor.yearsExperience} years' experience</span>}
            </div>
            {counsellor.crisisTrained && <span className="counsellor-badge"><Icon>verified_user</Icon> Crisis-trained</span>}
          </div>
        </div>

        <p className="sheet-copy">{counsellor.bio}</p>

        <div className="profile-grid">
          <section>
            <h3 className="sheet-subhead"><Icon>payments</Icon> Fees</h3>
            <p className="profile-fee"><strong>GH₵{counsellor.priceGhs}</strong> per {counsellor.sessionMinutes}-minute session</p>
            <p className="fine-print">{counsellor.slidingScale ? 'Offers a sliding scale: lower fees if cost is a barrier.' : 'Fixed fee.'}</p>
            <h3 className="sheet-subhead"><Icon>videocam</Icon> Sessions</h3>
            <p className="profile-line">{counsellor.formats.map(formatLabel).join(' · ')}</p>
            <p className="profile-line">{counsellor.location}</p>
            <p className="profile-line">Speaks {counsellor.languages.join(', ')}</p>
          </section>
          <section>
            <h3 className="sheet-subhead"><Icon>schedule</Icon> Available times <small>(Ghana time)</small></h3>
            {opening && <p className="profile-next">Next opening: <strong>{opening.label}</strong></p>}
            <table className="hours-table">
              <tbody>
                {week.map((row) => (
                  <tr key={row.day} className={row.ranges.length ? '' : 'is-off'}>
                    <th scope="row">{row.day}</th>
                    <td>{row.ranges.length ? row.ranges.join(', ') : 'Not available'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        <h3 className="sheet-subhead">Works with</h3>
        <div className="counsellor-tags">
          {counsellor.specialties.map((s) => <span key={s}>{concernLabel(s)}</span>)}
          {counsellor.approaches.map((a) => <span key={a} className="is-approach">{a}</span>)}
        </div>

        {counsellor.testimonials.length > 0 && (
          <>
            <h3 className="sheet-subhead">What clients say</h3>
            <div className="testimonials">
              {counsellor.testimonials.map((t) => (
                <figure key={t.quote} className="testimonial">
                  <Stars rating={t.rating} />
                  <blockquote>“{t.quote}”</blockquote>
                  <figcaption>{t.author} · {t.when}</figcaption>
                </figure>
              ))}
            </div>
          </>
        )}

        <AppCta />
        <p className="fine-print">Registration, identity and safeguarding checked by {BRAND.org} before listing. You can still check a professional's licence with their regulator.</p>
      </div>
    </Sheet>
  );
}

/** Floating panel with the professionals Ayuda just suggested during the session. */
export function CounsellorPanel({ counsellors, onClose, onOpen, onBrowse }: {
  counsellors: CounsellorMatch[];
  onClose: () => void;
  onOpen: (c: Counsellor) => void;
  onBrowse: () => void;
}) {
  return (
    <aside className="counsellor-panel" aria-label="Suggested counsellors">
      <header>
        <div>
          <span className="eyebrow">{COMPANION_NAME.toUpperCase()} SUGGESTS</span>
          <h2>Counsellors who may fit</h2>
        </div>
        <button type="button" className="glass-button small" onClick={onClose} aria-label="Hide suggestions"><Icon>close</Icon></button>
      </header>
      <div className="counsellor-list">
        {counsellors.length
          ? counsellors.map((c) => <CounsellorCard key={c.id} counsellor={c} onOpen={onOpen} />)
          : <p className="counsellor-empty">No close match in the directory yet. The {BRAND.org} care team can help you find someone.</p>}
        <button type="button" className="browse-button" onClick={onBrowse}><Icon>groups</Icon> Browse all counsellors & therapists</button>
      </div>
      <div className="panel-footer">
        <AppCta compact />
      </div>
    </aside>
  );
}

type SortKey = 'recommended' | 'rating' | 'price' | 'soonest';

/** The whole directory with filters by kind, concern, format, language and sort. */
export function DirectorySheet({ onClose, onOpen, initialConcern = '' }: {
  onClose: () => void;
  onOpen: (c: Counsellor) => void;
  /** Pre-selects the topic filter, e.g. from a mood check-in. */
  initialConcern?: string;
}) {
  const [kind, setKind] = useState<ProfessionalKind | 'all'>('all');
  const [concern, setConcern] = useState(initialConcern);
  const [format, setFormat] = useState('');
  const [language, setLanguage] = useState('');
  const [sort, setSort] = useState<SortKey>('recommended');
  const [query, setQuery] = useState('');

  const languages = useMemo(() => [...new Set(COUNSELLORS.flatMap((c) => c.languages))].sort(), []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = COUNSELLORS.filter((c) =>
      (kind === 'all' || c.kind === kind)
      && (!concern || c.specialties.includes(concern as Counsellor['specialties'][number]))
      && (!format || c.formats.includes(format as Counsellor['formats'][number]))
      && (!language || c.languages.includes(language))
      && (!q || `${c.name} ${c.title} ${c.bio} ${c.approaches.join(' ')} ${c.specialties.map(concernLabel).join(' ')}`.toLowerCase().includes(q)));
    const soon = (c: Counsellor) => {
      const o = nextOpening(c);
      return o ? o.daysAway * 1440 + Number(o.time.replace(':', '')) : Infinity;
    };
    const sorters: Record<SortKey, (a: Counsellor, b: Counsellor) => number> = {
      recommended: (a, b) => b.rating * Math.log(b.reviewCount + 1) - a.rating * Math.log(a.reviewCount + 1),
      rating: (a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount,
      price: (a, b) => a.priceGhs - b.priceGhs,
      soonest: (a, b) => soon(a) - soon(b),
    };
    return [...list].sort(sorters[sort]);
  }, [concern, format, kind, language, query, sort]);

  if (!DIRECTORY_OPEN) return <DirectoryComingSoon onClose={onClose} />;

  return (
    <Sheet title="Counsellors & therapists" icon="groups" onClose={onClose} wide>
      <p className="sheet-copy">Browse {COUNSELLORS.length} {COUNSELLORS.length === 1 ? 'professional' : 'professionals'} on {BRAND.org}. Open a profile to see their available times, fees, ratings and what clients say.</p>
      <div className="directory-kinds" role="tablist" aria-label="Type of professional">
        {(['all', ...KINDS] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'is-on' : ''} onClick={() => setKind(k)}>
            {k === 'all' ? 'All' : KIND_LABELS[k]}
          </button>
        ))}
      </div>
      <div className="directory-filters">
        <label><span className="sr-only">Search</span>
          <input type="search" placeholder="Search name, approach or topic" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <label><span className="sr-only">Topic</span>
          <select value={concern} onChange={(e) => setConcern(e.target.value)}>
            <option value="">Any topic</option>
            {CONCERNS.map((c) => <option key={c} value={c}>{concernLabel(c)}</option>)}
          </select>
        </label>
        <label><span className="sr-only">Format</span>
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="">Any format</option>
            <option value="video">Video</option>
            <option value="voice">Voice</option>
            <option value="in_person">In person</option>
          </select>
        </label>
        <label><span className="sr-only">Language</span>
          <select value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="">Any language</option>
            {languages.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>
        <label><span className="sr-only">Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="recommended">Recommended</option>
            <option value="rating">Highest rated</option>
            <option value="price">Lowest fee</option>
            <option value="soonest">Soonest available</option>
          </select>
        </label>
      </div>
      <p className="directory-count" aria-live="polite">{results.length} {results.length === 1 ? 'result' : 'results'}</p>
      <div className="directory-grid">
        {results.map((c) => <CounsellorCard key={c.id} counsellor={c} onOpen={onOpen} />)}
        {results.length === 0 && <p className="counsellor-empty">No one matches those filters. Try removing one.</p>}
      </div>
      <AppCta />
      <p className="fine-print">Every professional's registration, identity and safeguarding training is checked before they're listed.</p>
    </Sheet>
  );
}

/** What the directory shows before the first verified professionals are listed. */
function DirectoryComingSoon({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Counsellors & therapists" icon="groups" onClose={onClose} wide>
      <div className="directory-soon">
        <span className="directory-soon-icon" aria-hidden="true"><Icon>verified_user</Icon></span>
        <h3>We're welcoming our first verified professionals</h3>
        <p>
          Every counsellor, therapist and psychologist on {BRAND.org} is checked first: their registration with the regulator,
          their identity, an interview and safeguarding training. They'll appear here as soon as they're approved.
        </p>
        <ul className="directory-soon-steps">
          <li><Icon>notifications_active</Icon><span><strong>Hear when you can book.</strong> Join the waitlist below and we'll let you know.</span></li>
          <li><Icon>graphic_eq</Icon><span><strong>Talk now.</strong> {COMPANION_NAME} is here any time to listen and help you think things through.</span></li>
          <li><Icon>work</Icon><span><strong>Are you a professional?</strong> <a href="/join-as-a-professional">Apply to join {BRAND.org}</a>.</span></li>
        </ul>
      </div>
      <AppCta />
      <h3 className="sheet-subhead">If you need a person now</h3>
      <CrisisContacts />
    </Sheet>
  );
}
