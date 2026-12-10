/**
 * /join-as-a-professional: counsellors, psychologists, psychotherapists,
 * psychiatrists, mental health nurses, social workers and coaches apply to
 * offer sessions on the AnyAdvice app. Reviewed in the Care Console
 * (Applications). Four short sections, then a confirmation.
 *
 * No documents are uploaded: ID and certificates are seen on the video
 * interview, and registration is checked with the regulator directly.
 */
import { Fragment, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { APP_NAME, BRAND } from '../shared/brand';
import { countryOptions, DEFAULT_COUNTRY, dialCode, dropFirstZero, flag, splitInternational, toInternational } from '../shared/countries';
import {
  BIO_MAX, HOURS, LANGUAGES, PROFESSIONS, QUALIFICATIONS, REGULATORS, SESSION_FORMATS, SPECIALISMS,
  type Hours, type Language, type Profession, type Qualification, type Regulator, type SessionFormat, type Specialism,
} from '../shared/professionals';
import { PolicyLink } from './Policy';
import { celebrate } from './Waitlist';
import { Icon, LogoLockup, ThemeToggle } from './ui';

const COUNTRIES = countryOptions();

const SECTIONS = [
  { id: 'you', label: 'About you', icon: 'person' },
  { id: 'credentials', label: 'Registration', icon: 'verified' },
  { id: 'practice', label: 'Your practice', icon: 'psychology' },
  { id: 'agree', label: 'Declarations', icon: 'task_alt' },
] as const;

const STEPS = [
  { icon: 'edit_note', title: 'Apply', text: 'About 5 minutes. No documents to upload.' },
  { icon: 'verified_user', title: 'We verify', text: 'We check your registration with your regulator.' },
  { icon: 'videocam', title: 'Video interview', text: 'Show your ID and certificates; talk about how you work.' },
  { icon: 'rocket_launch', title: 'Start seeing clients', text: 'Set your profile, hours and fee when we open.' },
];

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

function Chips<T extends string>({ label, options, value, onChange, hint }: { label: string; options: readonly { id: T; label: string; icon?: string }[]; value: T[]; onChange: (next: T[]) => void; hint?: string }) {
  return (
    <fieldset className="apply-fieldset">
      <legend>{label}{hint && <small> {hint}</small>}</legend>
      <div className="apply-chips">
        {options.map((option) => (
          <button key={option.id} type="button" className={`chip ${value.includes(option.id) ? 'is-on' : ''}`} aria-pressed={value.includes(option.id)} onClick={() => onChange(toggle(value, option.id))}>
            {option.icon && <Icon>{option.icon}</Icon>}{option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Field({ label, htmlFor, children, hint, optional }: { label: string; htmlFor: string; children: ReactNode; hint?: ReactNode; optional?: boolean }) {
  return (
    <div className="email-field">
      <label htmlFor={htmlFor}>{label}{optional && <small className="waitlist-optional"> optional</small>}</label>
      {children}
      {hint && <small className="apply-hint">{hint}</small>}
    </div>
  );
}

function Select<T extends string>({ id, icon, value, onChange, options, placeholder }: { id: string; icon: string; value: T | ''; onChange: (value: T) => void; options: readonly { id: T; label: string }[]; placeholder: string }) {
  return (
    <span className="email-input is-select"><Icon>{icon}</Icon>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as T)} required>
        <option value="" disabled>{placeholder}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      <Icon>expand_more</Icon>
    </span>
  );
}

export function ApplyPage() {
  const id = useId().replace(/[^\w-]/g, '');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [city, setCity] = useState('');
  const [pickedCode, setPickedCode] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [profession, setProfession] = useState<Profession | ''>('');
  const [professionOther, setProfessionOther] = useState('');
  const [regulator, setRegulator] = useState<Regulator | ''>('');
  const [regulatorOther, setRegulatorOther] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [qualification, setQualification] = useState<Qualification | ''>('');
  const [institution, setInstitution] = useState('');
  const [years, setYears] = useState('');
  const [specialisms, setSpecialisms] = useState<Specialism[]>([]);
  const [languages, setLanguages] = useState<Language[]>(['en']);
  const [formats, setFormats] = useState<SessionFormat[]>([]);
  const [hours, setHours] = useState<Hours | ''>('');
  const [fee, setFee] = useState('');
  const [bio, setBio] = useState('');
  const [website, setWebsite] = useState('');
  const [trap, setTrap] = useState('');
  const [consentAccurate, setConsentAccurate] = useState(false);
  const [consentVerify, setConsentVerify] = useState(false);
  const [consentPolicy, setConsentPolicy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => { document.title = `Join as a professional · ${APP_NAME}`; }, []);

  const phoneCode = pickedCode ?? country;
  const savedPhone = phone ? toInternational(phoneCode, phone) : null;
  const typePhone = (value: string) => {
    const split = /^\s*(\+|00)/.test(value) ? splitInternational(value, phoneCode) : null;
    if (split) {
      setPickedCode(split.code);
      setPhone(split.number);
    } else {
      setPhone(dropFirstZero(phoneCode, value));
    }
  };

  // How far along each section is, for the progress rail.
  const progress = useMemo(() => [
    Boolean(firstName && lastName && /\S+@\S+\.\S+/.test(email) && savedPhone),
    Boolean(profession && regulator && (regulator === 'none' || registrationNumber) && qualification && years !== ''),
    Boolean(specialisms.length && languages.length && formats.length && hours && bio.trim().length >= 40),
    consentAccurate && consentVerify && consentPolicy,
  ], [firstName, lastName, email, savedPhone, profession, regulator, registrationNumber, qualification, years, specialisms, languages, formats, hours, bio, consentAccurate, consentVerify, consentPolicy]);
  const ready = progress.filter(Boolean).length;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/api/professionals/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName, lastName, email, country, city, phone, phoneCountry: phoneCode, profession, professionOther, regulator, regulatorOther,
          registrationNumber, qualification, institution, yearsExperience: years === '' ? null : Number(years), specialisms, languages, formats, hours,
          fee: fee === '' ? '' : Number(fee), bio, website, website2: trap, consentAccurate, consentVerify, consentPolicy,
        }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || 'Your application could not be sent. Please try again.');
      setDone(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      requestAnimationFrame(() => celebrate(document.querySelector('.apply-done .waitlist-tick')));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Your application could not be sent. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="apply-page">
      <header className="site-header">
        <LogoLockup suffix="for professionals" />
        <div className="header-actions"><a className="admin-link" href="/waitlist">App waitlist</a><ThemeToggle /></div>
      </header>

      <main className="apply-main">
        {done ? (
          <section className="apply-card apply-done" aria-live="polite">
            <span className="waitlist-tick"><Icon>check</Icon></span>
            <h1>Application received</h1>
            <p>Thank you, {firstName}. We've emailed you a copy of the next steps. A member of our team will review your application, usually within 7 days, and invite you to a short video interview.</p>
            <ol className="apply-steps is-compact">
              {STEPS.slice(1).map((step) => <li key={step.title}><Icon>{step.icon}</Icon><span><strong>{step.title}</strong>{step.text}</span></li>)}
            </ol>
            <a className="call-button" href="/"><Icon>home</Icon>Back to {BRAND.product}</a>
          </section>
        ) : (
          <>
            <section className="apply-hero">
              <span className="eyebrow">FOR MENTAL HEALTH PROFESSIONALS</span>
              <h1>Offer sessions on the {APP_NAME}</h1>
              <p>Counsellors, psychologists, psychotherapists, psychiatrists, mental health nurses, social workers and coaches: reach people across Ghana by chat, voice or video, on your own hours.</p>
              <ol className="apply-steps">
                {STEPS.map((step, i) => <li key={step.title}><span className="apply-step-n">{i + 1}</span><Icon>{step.icon}</Icon><span><strong>{step.title}</strong>{step.text}</span></li>)}
              </ol>
            </section>

            <div className="apply-layout">
              <nav className="apply-rail" aria-label="Application sections">
                <p className="apply-rail-count"><strong>{ready}</strong> of 4 sections done</p>
                <ol>
                  {SECTIONS.map((section, i) => (
                    <li key={section.id} className={progress[i] ? 'is-done' : ''}>
                      <a href={`#${id}-${section.id}`}><Icon>{progress[i] ? 'check_circle' : section.icon}</Icon>{section.label}</a>
                    </li>
                  ))}
                </ol>
              </nav>

              <form className="apply-card apply-form" onSubmit={submit} noValidate>
                <section id={`${id}-you`} className="apply-section">
                  <h2><Icon>person</Icon>About you</h2>
                  <div className="waitlist-name-row">
                    <Field label="First name" htmlFor={`${id}-first`}><span className="email-input"><Icon>person</Icon><input id={`${id}-first`} value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" maxLength={30} required /></span></Field>
                    <Field label="Last name" htmlFor={`${id}-last`}><span className="email-input"><Icon>badge</Icon><input id={`${id}-last`} value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" maxLength={30} required /></span></Field>
                  </div>
                  <Field label="Email" htmlFor={`${id}-email`}><span className="email-input"><Icon>mail</Icon><input id={`${id}-email`} type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={254} placeholder="you@example.com" required /></span></Field>
                  <div className="waitlist-name-row">
                    <Field label="Country" htmlFor={`${id}-country`}>
                      <span className="email-input is-select"><Icon>public</Icon>
                        <select id={`${id}-country`} value={country} onChange={(e) => setCountry(e.target.value)} autoComplete="country">
                          {COUNTRIES.map((option, i) => (
                            <Fragment key={option.code}><option value={option.code}>{option.name}</option>{i === 0 && <option disabled value="">──────────</option>}</Fragment>
                          ))}
                        </select>
                        <Icon>expand_more</Icon>
                      </span>
                    </Field>
                    <Field label="Town or city" htmlFor={`${id}-city`} optional><span className="email-input"><Icon>location_on</Icon><input id={`${id}-city`} value={city} onChange={(e) => setCity(e.target.value)} autoComplete="address-level2" maxLength={60} placeholder="Accra" /></span></Field>
                  </div>
                  <Field label="Phone" htmlFor={`${id}-phone`} hint={savedPhone ? <><Icon>check_circle</Icon>We'll call {savedPhone}</> : 'Without the first 0. For arranging your interview.'}>
                    <div className="waitlist-phone-row">
                      <span className="email-input is-select is-code">
                        <span className="dial-shown" aria-hidden="true"><span className="dial-flag">{flag(phoneCode)}</span>+{dialCode(phoneCode)}</span>
                        <select aria-label="Country code" value={phoneCode} onChange={(e) => setPickedCode(e.target.value)} autoComplete="tel-country-code">
                          {COUNTRIES.map((option, i) => (
                            <Fragment key={option.code}><option value={option.code}>{option.name} (+{dialCode(option.code)})</option>{i === 0 && <option disabled value="">──────────</option>}</Fragment>
                          ))}
                        </select>
                        <Icon>expand_more</Icon>
                      </span>
                      <span className="email-input"><Icon>call</Icon><input id={`${id}-phone`} type="tel" inputMode="tel" value={phone} onChange={(e) => typePhone(e.target.value)} autoComplete="tel-national" maxLength={22} placeholder={phoneCode === DEFAULT_COUNTRY ? '24 123 4567' : 'Phone number'} required /></span>
                    </div>
                  </Field>
                </section>

                <section id={`${id}-credentials`} className="apply-section">
                  <h2><Icon>verified</Icon>Registration and training</h2>
                  <div className="apply-professions" role="radiogroup" aria-label="Your profession">
                    {PROFESSIONS.map((p) => (
                      <button key={p.id} type="button" role="radio" aria-checked={profession === p.id} className={`apply-profession ${profession === p.id ? 'is-on' : ''}`} onClick={() => setProfession(p.id)}>
                        <Icon>{p.icon}</Icon>{p.label}
                      </button>
                    ))}
                  </div>
                  {profession === 'other' && (
                    <Field label="Your profession" htmlFor={`${id}-prof-other`}><span className="email-input"><Icon>work</Icon><input id={`${id}-prof-other`} value={professionOther} onChange={(e) => setProfessionOther(e.target.value)} maxLength={60} placeholder="e.g. Art therapist" /></span></Field>
                  )}
                  <Field label="Registered with" htmlFor={`${id}-reg`} hint={regulator === 'none' ? 'Fine for coaches. Licensed professions need a current registration before we can approve them.' : undefined}>
                    <Select id={`${id}-reg`} icon="account_balance" value={regulator} onChange={setRegulator} options={REGULATORS} placeholder="Choose your regulator" />
                  </Field>
                  {(regulator === 'other_gh' || regulator === 'abroad') && (
                    <Field label="Name of the regulator or body" htmlFor={`${id}-reg-other`}><span className="email-input"><Icon>account_balance</Icon><input id={`${id}-reg-other`} value={regulatorOther} onChange={(e) => setRegulatorOther(e.target.value)} maxLength={80} placeholder="e.g. Health and Care Professions Council (UK)" /></span></Field>
                  )}
                  {regulator && regulator !== 'none' && (
                    <Field label="Registration or licence number" htmlFor={`${id}-regno`} hint="We check this with the regulator. It's never shown to clients.">
                      <span className="email-input"><Icon>pin</Icon><input id={`${id}-regno`} value={registrationNumber} onChange={(e) => setRegistrationNumber(e.target.value)} maxLength={40} autoComplete="off" spellCheck={false} /></span>
                    </Field>
                  )}
                  <div className="waitlist-name-row">
                    <Field label="Highest qualification" htmlFor={`${id}-qual`}><Select id={`${id}-qual`} icon="school" value={qualification} onChange={setQualification} options={QUALIFICATIONS} placeholder="Choose" /></Field>
                    <Field label="Years in practice" htmlFor={`${id}-years`}><span className="email-input"><Icon>timeline</Icon><input id={`${id}-years`} type="number" inputMode="numeric" min={0} max={60} value={years} onChange={(e) => setYears(e.target.value.slice(0, 2))} placeholder="5" required /></span></Field>
                  </div>
                  <Field label="Where you trained" htmlFor={`${id}-inst`} optional><span className="email-input"><Icon>account_balance</Icon><input id={`${id}-inst`} value={institution} onChange={(e) => setInstitution(e.target.value)} maxLength={100} placeholder="e.g. University of Ghana" /></span></Field>
                </section>

                <section id={`${id}-practice`} className="apply-section">
                  <h2><Icon>psychology</Icon>Your practice</h2>
                  <Chips label="Areas you work with" hint="choose all that apply" options={SPECIALISMS} value={specialisms} onChange={setSpecialisms} />
                  <Chips label="Languages you offer sessions in" options={LANGUAGES} value={languages} onChange={setLanguages} />
                  <Chips label="How you can offer sessions" options={SESSION_FORMATS} value={formats} onChange={setFormats} />
                  <div className="waitlist-name-row">
                    <Field label="Hours you could offer" htmlFor={`${id}-hours`}><Select id={`${id}-hours`} icon="schedule" value={hours} onChange={setHours} options={HOURS} placeholder="Choose" /></Field>
                    <Field label="Usual fee per session (GH₵)" htmlFor={`${id}-fee`} optional><span className="email-input"><Icon>payments</Icon><input id={`${id}-fee`} type="number" inputMode="numeric" min={0} max={5000} step={10} value={fee} onChange={(e) => setFee(e.target.value)} placeholder="250" /></span></Field>
                  </div>
                  <Field label="How you work" htmlFor={`${id}-bio`} hint={`${bio.trim().length}/${BIO_MAX} · your approach, who you work with, and anything clients should know. Please don't include client details.`}>
                    <textarea id={`${id}-bio`} className="apply-textarea" value={bio} onChange={(e) => setBio(e.target.value.slice(0, BIO_MAX))} rows={5} placeholder="I work with adults facing anxiety, stress and grief, using CBT and person-centred approaches…" required />
                  </Field>
                  <Field label="Website or LinkedIn" htmlFor={`${id}-web`} optional><span className="email-input"><Icon>link</Icon><input id={`${id}-web`} type="url" inputMode="url" value={website} onChange={(e) => setWebsite(e.target.value)} maxLength={200} placeholder="https://" /></span></Field>
                </section>

                <section id={`${id}-agree`} className="apply-section">
                  <h2><Icon>task_alt</Icon>Declarations</h2>
                  <label className="check-row"><input type="checkbox" checked={consentAccurate} onChange={(e) => setConsentAccurate(e.target.checked)} /><span>The information I've given is true and complete.</span></label>
                  <label className="check-row"><input type="checkbox" checked={consentVerify} onChange={(e) => setConsentVerify(e.target.checked)} /><span>{BRAND.org} may check my registration with my regulator and contact my references.</span></label>
                  <label className="check-row"><input type="checkbox" checked={consentPolicy} onChange={(e) => setConsentPolicy(e.target.checked)} /><span>I've read the <PolicyLink>safeguarding policy and privacy terms</PolicyLink>, and agree my details are used to review this application.</span></label>
                </section>

                {/* Hidden from people; bots fill it in and are ignored. */}
                <input className="waitlist-hp" name="website2" value={trap} onChange={(e) => setTrap(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" />

                {error && <p className="form-error" role="alert">{error}</p>}
                <button className="call-button apply-submit" type="submit" disabled={busy}>
                  <Icon>{busy ? 'progress_activity' : 'send'}</Icon>{busy ? 'Sending…' : 'Send my application'}
                </button>
                <p className="fine-print apply-fine"><Icon>lock</Icon>Please don't upload or email copies of your ID. We'll see it on the video call. Your details are only used to review your application.</p>
              </form>
            </div>
          </>
        )}
      </main>
      <footer className="site-footer"><span>{BRAND.org} · {APP_NAME}</span><a href="/">Back to {BRAND.product}</a></footer>
    </div>
  );
}
