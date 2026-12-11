/**
 * Mood check-in: the first home tab, modelled on a "state of mind" log.
 *
 *   1. Start:    log an Emotion (right now) or a Mood (overall today); past check-ins,
 *                insights and reminder settings.
 *   2. Scale:    a slider from Depressed to Excited. The particle sphere from the
 *                session screen changes colour and liveliness as it moves. Optionally
 *                the camera reads the person's expression on the device and suggests a point.
 *   3. Feelings: what best describes it (chips that suit the chosen point).
 *   4. Triggers: what's behind it, where they are, and an optional private note.
 *   5. Done:     a summary. Sad check-ins offer Ayuda, a counsellor and, at the
 *                Depressed end, the crisis lines.
 *   Insights:    patterns for 7 days / 30 days / all time (time of day, places,
 *                what lifts them, what brings them down, what sets off anger), a
 *                safety-first recommendation and, on request, an AI summary.
 *
 * Check-ins are stored on this device (see moodLog.ts). People can choose to
 * sign in and back them up across devices, without their private notes (see cloud.ts).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { BRAND, COMPANION_NAME } from '../shared/brand';
import type { Counsellor } from '../shared/counsellors';
import {
  analyseMoods, checkInStreak, dailyAverages, DEFAULT_MOOD_VALUE, describeForAyuda, FACE_SUGGESTIONS, FEELINGS_SHOWN, feelingsFor,
  feelingEmoji, inPeriod, isSad, levelIndex, levelOf, levelValue, MOOD_LEVELS, moodTint, moreCautious, needsSupport, PLACES, placeIcon,
  suggestedConcern, TIMES_OF_DAY, TRIGGERS, triggerIcon,
  type FaceRead, type MoodAnalysis, type MoodEntry, type MoodKind, type Pattern, type RecommendationKind,
} from '../shared/mood';
import { minuteLabel, REMINDER_INTERVALS, type ContactChannel } from '../shared/reminders';
import { useCloud, type Cloud } from './cloud';
import { CounsellorProfile, DirectorySheet } from './Counsellors';
import { PolicyLink } from './Policy';
import { rememberEmail, trackActivity } from './analytics';
import { FeedbackCard } from './Feedback';
import { WaitlistCard } from './Waitlist';
import { FloatingFaces, MoodFace } from './MoodFace';
import { EXPRESSIONS } from './expression';
import { loadMoodLog, saveMoodLog } from './moodLog';
import { Orb } from './Orb';
import {
  CONTACTS_EVENT, disableReminders, enableReminders, loadContactStates, loadReminderSettings, needsHomeScreen, notificationsSupported,
  reminderChannels, requestEmailReminders, requestWhatsAppCode, saveContactState, stopContactReminders, testReminder,
  useCheckInNudge, useLocalReminders, verifyWhatsAppCode, type ContactStates, type ReminderChannels, type ReminderSettings,
} from './reminders';
import { CrisisContacts, Icon, LogoBadge, Sheet } from './ui';
import { useCamera } from './useCamera';

type Step = 'start' | 'scale' | 'feelings' | 'triggers' | 'done' | 'insights';

const KIND_COPY: Record<MoodKind, { title: string; prompt: string; detail: string; icon: string }> = {
  emotion: { title: 'Emotion', prompt: "Choose how you're feeling right now", detail: 'How you feel right now', icon: 'schedule' },
  mood: { title: 'Mood', prompt: "Choose how you've felt overall today", detail: "How you've felt overall today", icon: 'wb_twilight' },
};

const PERIODS: { days: number | null; label: string; long: string }[] = [
  { days: 7, label: '7 days', long: 'last 7 days' },
  { days: 30, label: '30 days', long: 'last 30 days' },
  { days: null, label: 'All time', long: 'all your check-ins' },
];

const timeLabel = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function dayLabel(date: Date): string {
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  if (date.toDateString() === tomorrow.toDateString()) return 'Tomorrow';
  return date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

/** A greeting for the time of day. */
function greeting(date: Date): string {
  const hour = date.getHours();
  if (hour < 5) return 'Still up?';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 22) return 'Good evening';
  return 'Winding down?';
}

/** Back / title / close row used inside the flow. */
function FlowNav({ title, onBack, onClose }: { title?: string; onBack?: () => void; onClose: () => void }) {
  return (
    <div className="mood-nav">
      {onBack ? <button type="button" className="glass-button" onClick={onBack} aria-label="Back"><Icon>chevron_left</Icon></button> : <span />}
      <strong>{title}</strong>
      <button type="button" className="glass-button" onClick={onClose} aria-label="Close"><Icon>close</Icon></button>
    </div>
  );
}

/** Selectable chips (multi-select unless the caller toggles one value). */
function Chips({ options, selected, onToggle, icons, emoji, label }: {
  options: string[];
  selected: string[];
  onToggle: (option: string) => void;
  icons?: (option: string) => string;
  /** A face drawn before each option (feelings). */
  emoji?: (option: string) => string | undefined;
  label: string;
}) {
  return (
    <div className="mood-chips" role="group" aria-label={label}>
      {options.map((option) => {
        const on = selected.includes(option);
        return (
          <button key={option} type="button" className={on ? 'is-on' : ''} aria-pressed={on} onClick={() => onToggle(option)}>
            {icons && <Icon>{icons(option)}</Icon>}
            {emoji?.(option) && <span className="chip-emoji" aria-hidden="true">{emoji(option)}</span>}
            {option}
          </button>
        );
      })}
    </div>
  );
}

/** One-line description of a period for Ayuda (fixed labels only, never notes). */
function describePeriodForAyuda(analysis: MoodAnalysis, period: string): string {
  const parts = [`Over the ${period} they logged ${analysis.count} check-ins, mostly "${levelOf(analysis.average).label}"`];
  if (analysis.lowers.length) parts.push(`often brought down by: ${analysis.lowers.map((p) => p.label).join(', ')}`);
  if (analysis.lifts.length) parts.push(`lifted by: ${analysis.lifts.map((p) => p.label).join(', ')}`);
  if (analysis.anger.length) parts.push(`anger came with: ${analysis.anger.map((p) => p.label).join(', ')}`);
  return parts.join('; ');
}

/** The mood check-in tab. `onTalk` switches to the session tab with a short description for Ayuda. */
export function MoodPage({ tabs, dark, onToggleTheme, onTalk }: {
  tabs: ReactNode;
  dark: boolean;
  onToggleTheme: () => void;
  onTalk: (context: string, label: string) => void;
}) {
  const [log, setLog] = useState<MoodEntry[]>(loadMoodLog);
  const [step, setStep] = useState<Step>('start');
  const [kind, setKind] = useState<MoodKind>('emotion');
  const [value, setValue] = useState(DEFAULT_MOOD_VALUE);
  const [feelings, setFeelings] = useState<string[]>([]);
  const [triggers, setTriggers] = useState<string[]>([]);
  const [place, setPlace] = useState<string | undefined>();
  const [note, setNote] = useState('');
  const [showAllFeelings, setShowAllFeelings] = useState(false);
  const [saved, setSaved] = useState<MoodEntry | null>(null);
  /** Backup turned itself on with this check-in: say so on the done screen. */
  const [backupStarted, setBackupStarted] = useState(false);
  const [sheet, setSheet] = useState<'crisis' | 'directory' | 'reminders' | 'sync' | null>(null);
  const [directoryConcern, setDirectoryConcern] = useState('');
  const [profile, setProfile] = useState<Counsellor | null>(null);
  const [reminders, setReminders] = useState<ReminderSettings>(loadReminderSettings);
  const [now, setNow] = useState(() => new Date());
  const camera = useCamera();
  const faceRef = useRef<FaceRead | undefined>(undefined);
  /** When this check-in was started, for how long it took (analytics). */
  const flowStartRef = useRef<number | null>(null);
  const pulseRef = useRef(0);
  const mainRef = useRef<HTMLElement>(null);

  useLocalReminders(reminders);
  const nudge = useCheckInNudge(log[0] ? Date.parse(log[0].at) : null);

  // Links from reminders: ?checkin=0-7 (a face in the email), ?checkin (WhatsApp,
  // notifications), ?view=insights (weekly summary), ?sheet=reminders ("Change times").
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const level = params.get('checkin');
    if (level !== null) {
      const index = Number(level);
      if (level !== '' && Number.isInteger(index) && index >= 0 && index < MOOD_LEVELS.length) setValue(levelValue(index));
      setStep('scale');
    } else if (params.get('view') === 'insights') setStep('insights');
    else if (params.get('sheet') === 'reminders') setSheet('reminders');
    else return;
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
  }, []);
  // Let the reminder on the Talk tab know about a new check-in or new reminder settings.
  useEffect(() => { window.dispatchEvent(new Event('aaa-checkin-nudge')); }, [log, reminders]);

  // Optional backup across devices. Syncs on sign-in and when the app comes back into view.
  const cloud = useCloud();
  const logRef = useRef(log);
  logRef.current = log;
  const applyLog = useCallback((next: MoodEntry[]) => {
    logRef.current = next;
    setLog(next);
    saveMoodLog(next);
  }, []);
  const { sync, user: cloudUser } = cloud;
  const syncNow = useCallback(() => sync(() => logRef.current, applyLog), [sync, applyLog]);
  useEffect(() => {
    if (!cloudUser) return;
    void syncNow();
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - last > 60_000) {
        last = Date.now();
        void syncNow();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [cloudUser?.id, syncNow]);

  // Keep the clock on the Emotion option current.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 20_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [step]);
  useEffect(() => { if (step === 'scale' && flowStartRef.current === null) flowStartRef.current = Date.now(); }, [step]);
  // Someone signed in to back up check-ins: their later sessions can be seen together (policy section 9).
  useEffect(() => { rememberEmail(cloud.user?.email); }, [cloud.user?.email]);

  // The camera is only for the scale step: turn it off when moving on.
  useEffect(() => { if (step !== 'scale') camera.stop(); }, [step]);

  // Remember the latest expression seen while logging, to save with the check-in.
  const face: FaceRead | null = camera.on && camera.faceVisible ? camera.expression : null;
  if (face) faceRef.current = face;

  const tint = moodTint(value);
  const level = levelOf(value);
  const feelingOptions = feelingsFor(value);
  const visibleFeelings = showAllFeelings ? feelingOptions : feelingOptions.slice(0, FEELINGS_SHOWN);
  const week = useMemo(() => dailyAverages(log), [log]);
  const streak = useMemo(() => checkInStreak(log, now), [log, now]);
  const todayCount = log.filter((entry) => new Date(entry.at).toDateString() === now.toDateString()).length;

  // Moving the slider sends a small ripple through the sphere.
  const getLevel = () => {
    pulseRef.current *= 0.93;
    return pulseRef.current;
  };

  const resetFlow = () => {
    setStep('start');
    setValue(DEFAULT_MOOD_VALUE);
    setFeelings([]);
    setTriggers([]);
    setPlace(undefined);
    setNote('');
    setShowAllFeelings(false);
    faceRef.current = undefined;
    flowStartRef.current = null;
  };

  const changeValue = (next: number) => {
    // Feelings chosen for the other side of the scale no longer fit.
    if (feelingsFor(next) !== feelingsFor(value)) setFeelings([]);
    pulseRef.current = Math.min(0.55, pulseRef.current + 0.12);
    setValue(next);
  };

  /** Starts a check-in from a tapped face, at that face's level. */
  const startAt = (next: number) => {
    changeValue(next);
    setStep('scale');
  };

  /** Moves the slider to where the face reading suggests and pre-selects a matching feeling. */
  const useFace = (read: FaceRead) => {
    const suggestion = FACE_SUGGESTIONS[read];
    if (suggestion.value === null) return;
    changeValue(suggestion.value);
    setFeelings(suggestion.feelings.filter((f) => feelingsFor(suggestion.value!).includes(f)));
  };

  const toggle = (list: string[], set: (next: string[]) => void) => (option: string) =>
    set(list.includes(option) ? list.filter((item) => item !== option) : [...list, option]);

  const save = () => {
    const entry: MoodEntry = {
      id: crypto.randomUUID?.() ?? String(Date.now()),
      kind,
      value: Math.round(value * 1000) / 1000,
      feelings,
      triggers,
      place,
      face: faceRef.current,
      note: note.trim() ? note.trim().slice(0, 1000) : undefined,
      at: new Date().toISOString(),
    };
    applyLog([entry, ...log]);
    cloud.pushEntry(entry);
    // Backup is on by default: the first check-in starts it (unless turned off), and the sync uploads the whole log.
    setBackupStarted(false);
    if (!cloud.user) void cloud.autoBackup().then(setBackupStarted);
    const began = flowStartRef.current ?? Date.now();
    // Usage record: the level and categories only, never the note.
    trackActivity({
      kind: 'mood', id: entry.id, startedAt: began, durationSec: Math.round((Date.now() - began) / 1000),
      moodValue: entry.value, moodKind: entry.kind, triggers: entry.triggers, place: entry.place, feelings: entry.feelings.length, face: entry.face,
    });
    flowStartRef.current = null;
    setSaved(entry);
    setStep('done');
  };

  const remove = (id: string) => {
    applyLog(log.filter((entry) => entry.id !== id));
    cloud.removeEntry(id);
  };

  const clearAll = async () => {
    const where = cloud.user ? 'from this device and your backup' : 'from this device';
    if (!window.confirm(`Delete all your check-ins ${where}? This cannot be undone.`)) return;
    if (cloud.user) {
      try { await cloud.removeAll(); } catch (error) {
        window.alert(error instanceof Error ? error.message : 'Your backup could not be deleted right now.');
        return;
      }
    }
    applyLog([]);
  };

  const openDirectory = (concern: string) => {
    setDirectoryConcern(concern);
    setSheet('directory');
  };

  const shownValue = step === 'done' && saved ? saved.value : step === 'start' || step === 'insights' ? (log[0]?.value ?? value) : value;
  const shownTint = moodTint(shownValue);
  // Text on a selected chip: white on the blue (sad) side, dark on the green-to-coral (happy) side.
  const pageStyle = {
    '--tint-a': shownTint.a, '--tint-b': shownTint.b, '--tint-ink': levelIndex(shownValue) >= 3 ? '#14101a' : '#ffffff',
  } as CSSProperties;

  return (
    <div className={`mood-page step-${step}`} style={pageStyle}>
      <div className="mood-backdrop" aria-hidden="true" />

      <header className="mood-top">
        <a className="badge-link" href="/" aria-label={`${BRAND.product}, home`}><LogoBadge size={48} /></a>
        {tabs}
        <div className="mood-top-actions">
          {cloud.available && (
            <button
              type="button"
              className={`glass-button ${cloud.user ? 'is-on' : ''}`}
              onClick={() => setSheet('sync')}
              aria-label={cloud.user ? 'Backup is on. Manage it' : cloud.off ? 'Backup is off. Turn it on' : 'Back up and sync your check-ins'}
              title="Backup & sync"
            >
              <Icon>{cloud.syncing ? 'cloud_sync' : cloud.user ? 'cloud_done' : 'cloud'}</Icon>
            </button>
          )}
          <button
            type="button"
            className={`glass-button ${reminders.enabled ? 'is-on' : ''}`}
            onClick={() => setSheet('reminders')}
            aria-label={reminders.enabled ? 'Check-in reminders are on. Change them' : 'Set check-in reminders'}
            title="Reminders"
          >
            <Icon>{reminders.enabled ? 'notifications_active' : 'notifications'}</Icon>
          </button>
          <button type="button" className="glass-button" onClick={onToggleTheme} aria-label={`Use ${dark ? 'light' : 'dark'} theme`}>
            <Icon>{dark ? 'light_mode' : 'dark_mode'}</Icon>
          </button>
        </div>
      </header>

      <main className="mood-main" ref={mainRef}>
        <h1 className="sr-only">Mood check-in</h1>

        {step === 'start' && (
          <section className="mood-card">
            {nudge.due && (
              <div className="checkin-nudge is-inline" role="status">
                <span className="checkin-nudge-icon"><Icon>notifications_active</Icon></span>
                <span className="checkin-nudge-copy"><strong>Time for your check&#8209;in</strong><small>Tap a face below.</small></span>
                <button type="button" className="checkin-nudge-later" onClick={nudge.later}>Later</button>
              </div>
            )}
            <div className="mood-hello">
              <span>{greeting(now)}</span>
              {streak > 1 && <span className="mood-streak"><Icon>local_fire_department</Icon>{streak}-day streak</span>}
              {streak <= 1 && todayCount > 0 && <span className="mood-streak is-today"><Icon>check_circle</Icon>Checked in today</span>}
            </div>
            <h2 className="mood-title">{kind === 'emotion' ? 'How are you feeling right now?' : 'How has today felt overall?'}</h2>
            <div className="mood-kind-switch" role="radiogroup" aria-label="What would you like to log?">
              {(['emotion', 'mood'] as MoodKind[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={kind === option}
                  className={kind === option ? 'is-on' : ''}
                  onClick={() => setKind(option)}
                >
                  <strong><Icon>{KIND_COPY[option].icon}</Icon>{option === 'emotion' ? 'Right now' : 'Today overall'}</strong>
                  <small>{KIND_COPY[option].title}{option === 'emotion' ? ` · ${timeLabel(now)}` : ''}</small>
                </button>
              ))}
            </div>
            <FloatingFaces onPick={startAt} label={(i) => `${MOOD_LEVELS[i].label}. Start a check-in here`} />
            <p className="face-hint">Tap the face that feels closest. You can fine-tune it next.</p>
            <button type="button" className="mood-slider-start" onClick={() => setStep('scale')}>
              <Icon>linear_scale</Icon><span>Not sure? Use the slider</span>
            </button>

            {!reminders.enabled && (
              <button type="button" className="mood-reminder-cta" onClick={() => setSheet('reminders')}>
                <Icon>notifications</Icon>
                <span><strong>Remind me to check in</strong><small>Get a gentle notification on your phone or computer.</small></span>
                <Icon>chevron_right</Icon>
              </button>
            )}

            <WaitlistCard source="mood" />

            <MoodHistory log={log} week={week} backedUp={Boolean(cloud.user)} onRemove={remove} onClear={() => void clearAll()} onInsights={() => setStep('insights')} />
          </section>
        )}

        {step === 'scale' && (
          <section className="mood-card is-scale">
            <FlowNav title={KIND_COPY[kind].title} onBack={() => setStep('start')} onClose={resetFlow} />
            <h2 className="mood-prompt">{KIND_COPY[kind].prompt}</h2>
            <Orb mode="listening" dark={dark} getLevel={getLevel} tint={tint} className="orb-mood" />
            <p className="mood-level" aria-live="polite"><MoodFace value={value} size={42} />{level.label}</p>
            <div className="mood-slider">
              <input
                type="range"
                min={0}
                max={1000}
                step={1}
                value={Math.round(value * 1000)}
                onChange={(event) => changeValue(Number(event.target.value) / 1000)}
                aria-label="How you feel, from depressed to excited"
                aria-valuetext={level.label}
              />
              <div className="mood-scale-faces" role="group" aria-label="Or tap a face">
                {MOOD_LEVELS.map((step, i) => {
                  const on = levelIndex(value) === i;
                  return (
                    <button
                      key={step.label}
                      type="button"
                      className={on ? 'is-on' : ''}
                      style={{ left: `${(levelValue(i) * 100).toFixed(3)}%` }}
                      onClick={() => changeValue(levelValue(i))}
                      aria-label={step.label}
                      aria-pressed={on}
                    >
                      <MoodFace value={levelValue(i)} size={30} />
                    </button>
                  );
                })}
              </div>
              <div className="mood-slider-ends" aria-hidden="true"><span>Depressed</span><span>Excited</span></div>
            </div>
            <FaceReader camera={camera} face={face} onUse={useFace} />
            <button type="button" className="call-button mood-next" onClick={() => setStep('feelings')}>Next</button>
          </section>
        )}

        {step === 'feelings' && (
          <section className="mood-card">
            <FlowNav onBack={() => setStep('scale')} onClose={resetFlow} />
            <div className="mood-mini">
              <Orb mode="listening" dark={dark} getLevel={getLevel} tint={tint} className="orb-mini" />
              <p className="mood-level"><MoodFace value={value} size={32} />{level.label}</p>
            </div>
            <h2 className="mood-question">What best describes this feeling?</h2>
            <p className="mood-hint">Choose as many as fit.</p>
            <Chips label="Feelings" options={visibleFeelings} selected={feelings} onToggle={toggle(feelings, setFeelings)} emoji={feelingEmoji} />
            {feelingOptions.length > FEELINGS_SHOWN && (
              <button type="button" className="mood-more" onClick={() => setShowAllFeelings((open) => !open)}>
                {showAllFeelings ? 'Show less' : 'Show more'} <Icon>{showAllFeelings ? 'expand_less' : 'chevron_right'}</Icon>
              </button>
            )}
            <button type="button" className="call-button mood-next" onClick={() => setStep('triggers')}>
              {feelings.length ? 'Next' : 'Skip'}
            </button>
          </section>
        )}

        {step === 'triggers' && (
          <section className="mood-card">
            <FlowNav onBack={() => setStep('feelings')} onClose={resetFlow} />
            <div className="mood-mini">
              <Orb mode="listening" dark={dark} getLevel={getLevel} tint={tint} className="orb-mini" />
              <p className="mood-level"><MoodFace value={value} size={32} />{level.label}</p>
              {feelings.length > 0 && <p className="mood-sub">{feelings.join(', ')}</p>}
            </div>
            <h2 className="mood-question">What's behind this?</h2>
            <p className="mood-hint">Choose what's having the biggest impact on you, or what happened before you felt this way.</p>
            <Chips label="Triggers and events" options={TRIGGERS.map((t) => t.label)} selected={triggers} onToggle={toggle(triggers, setTriggers)} icons={triggerIcon} />
            <h2 className="mood-question">Where are you?</h2>
            <p className="mood-hint">Helps you see where you tend to feel better or worse. Your location is never read.</p>
            <Chips
              label="Where you are"
              options={PLACES.map((p) => p.label)}
              selected={place ? [place] : []}
              onToggle={(option) => setPlace((current) => (current === option ? undefined : option))}
              icons={placeIcon}
            />
            <label className="mood-note" htmlFor="mood-note">
              What happened? <span>(optional, stays on this device)</span>
            </label>
            <textarea
              id="mood-note"
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="A few words about what led to this…"
            />
            <button type="button" className="call-button mood-next" onClick={save}>Done</button>
          </section>
        )}

        {step === 'done' && saved && (
          <section className="mood-card is-done">
            <Orb mode="listening" dark={dark} getLevel={getLevel} tint={moodTint(saved.value)} className="orb-mini" />
            <p className="mood-saved"><Icon>check_circle</Icon> Logged</p>
            <h2 className="mood-title">{levelOf(saved.value).label}</h2>
            <p className="mood-sub">
              {KIND_COPY[saved.kind].detail} · {timeLabel(new Date(saved.at))}{saved.place ? ` · ${saved.place}` : ''}
            </p>
            {(saved.feelings.length > 0 || saved.triggers.length > 0 || saved.face) && (
              <div className="mood-tags">
                {saved.feelings.map((f) => <span key={f}>{f}</span>)}
                {saved.triggers.map((t) => <span key={t} className="is-trigger"><Icon>{triggerIcon(t)}</Icon>{t}</span>)}
                {saved.face && <span className="is-trigger"><Icon>{EXPRESSIONS[saved.face].icon}</Icon>Face looked {EXPRESSIONS[saved.face].label.toLowerCase()}</span>}
              </div>
            )}

            {backupStarted && cloud.user?.anonymous && (
              <p className="backup-note" role="status">
                <Icon>cloud_done</Icon>
                <span><strong>Backed up privately.</strong> Your check-ins are saved securely so they aren't lost; private notes stay on this device.</span>
                <button type="button" className="text-button" onClick={() => setSheet('sync')}>Manage</button>
              </p>
            )}

            <DoneMessage
              entry={saved}
              onTalk={() => onTalk(describeForAyuda(saved), levelOf(saved.value).label)}
              onDirectory={() => openDirectory(suggestedConcern(saved))}
              onCrisis={() => setSheet('crisis')}
            />

            <FeedbackCard
              key={saved.id}
              kind="mood"
              id={saved.id}
              title="How was this check-in?"
              prompt="Rate the check-in and tell us what would make it better."
            />

            <div className="mood-done-links">
              <button type="button" className="sheet-secondary" onClick={() => { resetFlow(); setSaved(null); }}>
                <Icon>history</Icon> See all check-ins
              </button>
              {log.length >= 2 && (
                <button type="button" className="sheet-secondary" onClick={() => { resetFlow(); setSaved(null); setStep('insights'); }}>
                  <Icon>insights</Icon> See insights
                </button>
              )}
            </div>
          </section>
        )}

        {step === 'insights' && (
          <Insights
            log={log}
            onBack={() => setStep('start')}
            onTalk={onTalk}
            onDirectory={openDirectory}
            onCrisis={() => setSheet('crisis')}
          />
        )}
      </main>

      <p className="voice-footnote">
        <span className="hide-phone">{cloud.user ? 'Check-ins are saved on this device and backed up privately (private notes stay here).' : cloud.off || !cloud.available || cloud.autoFailed ? 'Check-ins and notes stay on this device; we keep only a simple usage record.' : 'Check-ins are backed up privately after your first one; private notes stay on this device.'} </span>
        {COMPANION_NAME} is an AI companion, not a therapist or emergency service. <PolicyLink /> · <a className="footnote-link" href="/contact">Contact</a>
      </p>

      {sheet === 'crisis' && (
        <Sheet title="You deserve support right now" icon="support" tone="crisis" onClose={() => setSheet(null)}>
          <p className="sheet-copy">If you are struggling or may not be safe, a real person can help in ways an app cannot.</p>
          <CrisisContacts />
        </Sheet>
      )}
      {sheet === 'directory' && (
        <DirectorySheet onClose={() => setSheet(null)} onOpen={setProfile} initialConcern={directoryConcern} />
      )}
      {sheet === 'reminders' && (
        <ReminderSheet settings={reminders} onChange={setReminders} onClose={() => setSheet(null)} />
      )}
      {sheet === 'sync' && (
        <SyncSheet cloud={cloud} count={log.length} onSync={syncNow} onDeleted={() => applyLog([])} onClose={() => setSheet(null)} />
      )}
      {profile && <CounsellorProfile counsellor={profile} onClose={() => setProfile(null)} />}
    </div>
  );
}

/** Optional on-device expression reading on the scale step, with a "Use this" suggestion. */
function FaceReader({ camera, face, onUse }: {
  camera: ReturnType<typeof useCamera>;
  face: FaceRead | null;
  onUse: (face: FaceRead) => void;
}) {
  if (!camera.on) {
    return (
      <div className="face-reader">
        <button type="button" className="face-start" onClick={camera.toggle} disabled={camera.starting}>
          <Icon>face</Icon> {camera.starting ? 'Starting camera…' : 'Read my expression'}
        </button>
        <p className="mood-small"><Icon>lock</Icon> Uses your camera on this device only. Nothing is recorded or sent.</p>
        {camera.error && <p className="form-error" role="alert">{camera.error}</p>}
      </div>
    );
  }
  const suggestion = face ? FACE_SUGGESTIONS[face] : null;
  return (
    <div className="face-reader is-on">
      <video ref={camera.attachVideo} autoPlay playsInline muted aria-label="Your camera preview" />
      <div className="face-copy" aria-live="polite">
        {face && suggestion ? (
          <>
            <strong><Icon>{EXPRESSIONS[face].icon}</Icon> You look {suggestion.label}</strong>
            <span>{suggestion.value === null ? 'Move the slider to where it feels right.' : `That's close to "${levelOf(suggestion.value).label}". Does that fit?`}</span>
          </>
        ) : (
          <span>{camera.readerReady ? 'Looking for your face…' : 'Starting expression reading…'}</span>
        )}
      </div>
      {face && suggestion && suggestion.value !== null && (
        <button type="button" className="face-use" onClick={() => onUse(face)}>Use this</button>
      )}
      <button type="button" className="glass-button small" onClick={camera.stop} aria-label="Turn camera off"><Icon>videocam_off</Icon></button>
    </div>
  );
}

/** What to offer after saving: support for sad check-ins, a light word for happy ones. */
function DoneMessage({ entry, onTalk, onDirectory, onCrisis }: {
  entry: MoodEntry;
  onTalk: () => void;
  onDirectory: () => void;
  onCrisis: () => void;
}) {
  const heavy = needsSupport(entry);
  const talk = (
    <button type="button" className="call-button" onClick={onTalk}>
      <Icon>graphic_eq</Icon> Talk to {COMPANION_NAME} about this
    </button>
  );

  if (heavy) {
    return (
      <div className="mood-support is-heavy">
        <p><strong>That sounds really heavy.</strong> You don't have to carry it alone. {COMPANION_NAME} can listen now, and a counsellor can help you work through it.</p>
        {talk}
        <div className="mood-support-row">
          <button type="button" className="sheet-secondary" onClick={onDirectory}><Icon>groups</Icon> Find a counsellor</button>
          <button type="button" className="urgent-button" onClick={onCrisis}><Icon>support</Icon> Urgent help</button>
        </div>
        <p className="mood-small">{COMPANION_NAME} will know what you logged here, but not your note.</p>
      </div>
    );
  }
  if (isSad(entry.value)) {
    return (
      <div className="mood-support">
        <p>Thank you for checking in. Naming a feeling is a good first step. Would it help to talk it through?</p>
        {talk}
        <button type="button" className="sheet-secondary" onClick={onDirectory}><Icon>groups</Icon> Find a counsellor</button>
        <p className="mood-small">{COMPANION_NAME} will know what you logged here, but not your note.</p>
      </div>
    );
  }
  return (
    <div className="mood-support is-light">
      <p>{levelIndex(entry.value) >= 4 ? 'Good to hear. Noticing what lifts you makes it easier to come back to.' : 'Thanks for checking in. Small, regular check-ins help you spot patterns over time.'}</p>
    </div>
  );
}

/** Past check-ins: a seven-day strip and the list, with a way into Insights. */
function MoodHistory({ log, week, backedUp, onRemove, onClear, onInsights }: {
  log: MoodEntry[];
  week: { date: Date; value: number | null }[];
  backedUp: boolean;
  onRemove: (id: string) => void;
  onClear: () => void;
  onInsights: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  if (!log.length) {
    return (
      <section className="mood-history is-empty">
        <p>Your check-ins will appear here. A quick check-in each day helps you notice patterns and what affects how you feel.</p>
      </section>
    );
  }
  const shown = showAll ? log : log.slice(0, 8);

  return (
    <section className="mood-history" aria-labelledby="mood-history-title">
      <div className="mood-history-head">
        <h2 id="mood-history-title">Your check-ins</h2>
        <button type="button" className="mood-insights-button" onClick={onInsights}><Icon>insights</Icon> Insights</button>
      </div>

      <ol className="mood-week" aria-label="The last seven days">
        {week.map(({ date, value }) => (
          <li key={date.toISOString()}>
            {value === null ? <span className="mood-dot is-empty" aria-hidden="true" /> : <MoodFace value={value} size={30} />}
            <span aria-hidden="true">{date.toLocaleDateString([], { weekday: 'narrow' })}</span>
            <span className="sr-only">{date.toLocaleDateString([], { weekday: 'long' })}: {value === null ? 'no check-in' : levelOf(value).label}</span>
          </li>
        ))}
      </ol>

      <ul className="mood-list">
        {shown.map((entry) => {
          const at = new Date(entry.at);
          return (
            <li key={entry.id}>
              <MoodFace value={entry.value} />
              <div>
                <strong>{levelOf(entry.value).label}</strong>
                <span className="mood-list-meta">{KIND_COPY[entry.kind].title} · {dayLabel(at)}, {timeLabel(at)}{entry.place ? ` · ${entry.place}` : ''}</span>
                {(entry.feelings.length > 0 || entry.triggers.length > 0) && (
                  <span className="mood-list-tags">{[...entry.feelings, ...entry.triggers].join(' · ')}</span>
                )}
                {entry.note && <span className="mood-list-note">“{entry.note}”</span>}
              </div>
              <button type="button" className="glass-button small" onClick={() => onRemove(entry.id)} aria-label={`Delete the check-in from ${dayLabel(at)} at ${timeLabel(at)}`}>
                <Icon>delete</Icon>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mood-history-actions">
        {log.length > shown.length && <button type="button" className="sheet-secondary" onClick={() => setShowAll(true)}>Show all {log.length}</button>}
        <button type="button" className="sheet-secondary" onClick={onClear}><Icon>delete_sweep</Icon> Clear all</button>
      </div>
      <p className="mood-small"><Icon>lock</Icon> {backedUp
        ? 'Backed up to your account. Only you can see it. Private notes stay on this device.'
        : `Saved only in this browser, and your notes never leave it. ${BRAND.org} gets only a basic usage record: your mood, the time and the tags you picked.`}</p>
    </section>
  );
}

type AiInsight = { summary: string; patterns: string[]; recommendation: { kind: RecommendationKind; text: string }; tips: string[] };

const RECOMMENDATION_COPY: Record<RecommendationKind, { title: string; icon: string }> = {
  counsellor: { title: 'Consider talking to a counsellor', icon: 'support_agent' },
  watch: { title: 'Keep an eye on how you feel', icon: 'visibility' },
  keep_going: { title: 'Keep up the good energy', icon: 'bolt' },
};

/** A list of patterns, each with its average mood. */
function PatternRows({ rows, label }: { rows: (Pattern & { icon: string; sub?: string })[]; label: string }) {
  const best = rows.reduce<Pattern | null>((top, row) => (!top || row.average > top.average ? row : top), null);
  const worst = rows.reduce<Pattern | null>((low, row) => (!low || row.average < low.average ? row : low), null);
  return (
    <ul className="insight-rows" aria-label={label}>
      {rows.map((row) => (
        <li key={row.label}>
          <span className="insight-row-icon"><Icon>{row.icon}</Icon></span>
          <span className="insight-row-name">{row.label}{row.sub && <small>{row.sub}</small>}</span>
          <span className="insight-row-mood"><MoodFace value={row.average} size={20} />{levelOf(row.average).label}</span>
          <span className="insight-row-count">{row.count}×</span>
          {rows.length > 1 && row === best && <span className="insight-flag is-best">Happiest</span>}
          {rows.length > 1 && row === worst && worst !== best && <span className="insight-flag is-worst">Hardest</span>}
        </li>
      ))}
    </ul>
  );
}

/** Patterns for a period, the recommendation, and an optional AI summary. */
function Insights({ log, onBack, onTalk, onDirectory, onCrisis }: {
  log: MoodEntry[];
  onBack: () => void;
  onTalk: (context: string, label: string) => void;
  onDirectory: (concern: string) => void;
  onCrisis: () => void;
}) {
  const [periodIndex, setPeriodIndex] = useState(0);
  const [ai, setAi] = useState<AiInsight | null>(null);
  const [aiState, setAiState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [aiError, setAiError] = useState('');
  const period = PERIODS[periodIndex];
  const entries = useMemo(() => inPeriod(log, period.days), [log, period.days]);
  const analysis = useMemo(() => analyseMoods(entries), [entries]);

  useEffect(() => { setAi(null); setAiState('idle'); }, [periodIndex, log]);

  const askAi = async () => {
    setAiState('loading');
    setAiError('');
    try {
      const response = await fetch('/api/mood/insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Notes and ids stay on the device.
        body: JSON.stringify({
          entries: entries.slice(0, 150).map(({ kind, value, feelings, triggers, place, face, at }) => ({ kind, value, feelings, triggers, place, face, at })),
          periodLabel: period.long,
          tzOffset: new Date().getTimezoneOffset(),
        }),
      });
      const result = await response.json().catch(() => ({})) as AiInsight & { error?: string };
      if (!response.ok) throw new Error(result.error || 'The summary could not be written right now.');
      setAi(result);
      setAiState('idle');
    } catch (error) {
      setAiError(error instanceof Error ? error.message : 'The summary could not be written right now.');
      setAiState('error');
    }
  };

  const kind = analysis ? (ai ? moreCautious(ai.recommendation.kind, analysis.recommendation.kind) : analysis.recommendation.kind) : 'keep_going';
  const heavyInPeriod = entries.some(needsSupport);

  return (
    <section className="mood-card insights">
      <FlowNav title="Insights" onBack={onBack} onClose={onBack} />
      <div className="insight-periods" role="tablist" aria-label="Period">
        {PERIODS.map((item, i) => (
          <button key={item.label} type="button" role="tab" aria-selected={i === periodIndex} className={i === periodIndex ? 'is-on' : ''} onClick={() => setPeriodIndex(i)}>
            {item.label}
          </button>
        ))}
      </div>

      {!analysis || analysis.count < 2 ? (
        <p className="insight-empty">
          {analysis ? 'One check-in so far in this period.' : 'No check-ins in this period yet.'} Log a few more and your patterns will appear here.
        </p>
      ) : (
        <>
          <div className="insight-overview">
            <MoodFace value={analysis.average} size={64} />
            <div>
              <span className="insight-kicker">Mostly</span>
              <strong>{levelOf(analysis.average).label}</strong>
              <span>
                {analysis.count} check-ins · {analysis.trend > 0.08 ? 'brighter lately' : analysis.trend < -0.08 ? 'dipping lately' : 'fairly steady'}
              </span>
            </div>
          </div>
          <div className="insight-share" role="img" aria-label={`${Math.round(analysis.sadShare * 100)}% on the sad side, ${Math.round(analysis.happyShare * 100)}% on the happy side`}>
            <span className="is-sad" style={{ flexGrow: analysis.sadShare }} />
            <span className="is-mid" style={{ flexGrow: Math.max(0, 1 - analysis.sadShare - analysis.happyShare) }} />
            <span className="is-happy" style={{ flexGrow: analysis.happyShare }} />
          </div>
          <div className="insight-share-legend" aria-hidden="true">
            <span>Sad side {Math.round(analysis.sadShare * 100)}%</span>
            <span>Happy side {Math.round(analysis.happyShare * 100)}%</span>
          </div>

          <RecommendationCard
            kind={kind}
            reasons={analysis.recommendation.reasons}
            aiText={ai && ai.recommendation.kind === kind ? ai.recommendation.text : ''}
            lowers={analysis.lowers.map((p) => p.label)}
            lifts={analysis.lifts.map((p) => p.label)}
            showCrisis={heavyInPeriod}
            onDirectory={() => onDirectory(analysis.recommendation.concern)}
            onTalk={() => onTalk(describePeriodForAyuda(analysis, period.long), `mostly ${levelOf(analysis.average).label.toLowerCase()} over the ${period.long}`)}
            onCrisis={onCrisis}
          />

          <section className="insight-ai">
            <h3><Icon>auto_awesome</Icon> {COMPANION_NAME}'s summary</h3>
            {ai ? (
              <>
                <p>{ai.summary}</p>
                {ai.patterns.length > 0 && <ul>{ai.patterns.map((item) => <li key={item}>{item}</li>)}</ul>}
                {ai.tips.length > 0 && (
                  <>
                    <h4>Small things to try</h4>
                    <ul className="insight-tips">{ai.tips.map((item) => <li key={item}><Icon>lightbulb</Icon>{item}</li>)}</ul>
                  </>
                )}
                <p className="mood-small">Written by AI from your check-ins. It may get things wrong and is not a diagnosis.</p>
              </>
            ) : (
              <>
                <p className="insight-ai-intro">Get a short, written interpretation of how you've been feeling over the {period.long}, the triggers behind your happy, sad and angry moments, and what might help.</p>
                <button type="button" className="call-button" onClick={askAi} disabled={aiState === 'loading'}>
                  <Icon>auto_awesome</Icon> {aiState === 'loading' ? 'Writing your summary…' : 'Write my summary'}
                </button>
                {aiState === 'error' && <p className="form-error" role="alert">{aiError}</p>}
                <p className="mood-small">Sends these {Math.min(entries.length, 150)} check-ins to Google Gemini, without your notes. Nothing is stored.</p>
              </>
            )}
          </section>

          {analysis.byTimeOfDay.length > 0 && (
            <section className="insight-section">
              <h3>Time of day</h3>
              <PatternRows
                label="Mood by time of day"
                rows={analysis.byTimeOfDay.map((p) => {
                  const time = TIMES_OF_DAY.find((t) => t.id === p.id)!;
                  return { ...p, label: time.label, sub: time.hours, icon: time.icon };
                })}
              />
            </section>
          )}

          {analysis.byPlace.length > 0 && (
            <section className="insight-section">
              <h3>Places</h3>
              <PatternRows label="Mood by place" rows={analysis.byPlace.map((p) => ({ ...p, icon: placeIcon(p.label) }))} />
            </section>
          )}

          <section className="insight-section">
            <h3>Triggers</h3>
            <TriggerGroup title="What lifts you up" icon="trending_up" items={analysis.lifts} empty="Nothing clear yet. Add what's behind your happy check-ins." />
            <TriggerGroup title="What brings you down" icon="trending_down" items={analysis.lowers} empty="Nothing clear yet." />
            <TriggerGroup title="What comes with anger or frustration" icon="local_fire_department" items={analysis.anger} empty="No angry or frustrated check-ins with a trigger." />
          </section>

          {analysis.faces.length > 0 && (
            <section className="insight-section">
              <h3>Your face while logging</h3>
              <p className="mood-hint">
                {analysis.faces.map((f) => `${EXPRESSIONS[f.face].label} ${f.count}×`).join(' · ')}. Read on your device; a gentle cue, not a diagnosis.
              </p>
            </section>
          )}
        </>
      )}
    </section>
  );
}

function TriggerGroup({ title, icon, items, empty }: { title: string; icon: string; items: Pattern[]; empty: string }) {
  return (
    <div className="trigger-group">
      <h4><Icon>{icon}</Icon>{title}</h4>
      {items.length ? (
        <div className="mood-tags is-left">
          {items.map((item) => <span key={item.label} className="is-trigger"><Icon>{triggerIcon(item.label)}</Icon>{item.label} <small>{item.count}×</small></span>)}
        </div>
      ) : <p className="mood-hint">{empty}</p>}
    </div>
  );
}

/** The recommendation: see a counsellor, keep an eye on it, or keep up the good energy. */
function RecommendationCard({ kind, reasons, aiText, lowers, lifts, showCrisis, onDirectory, onTalk, onCrisis }: {
  kind: RecommendationKind;
  reasons: string[];
  aiText: string;
  lowers: string[];
  lifts: string[];
  showCrisis: boolean;
  onDirectory: () => void;
  onTalk: () => void;
  onCrisis: () => void;
}) {
  const copy = RECOMMENDATION_COPY[kind];
  return (
    <section className={`insight-recommendation is-${kind}`}>
      <h3><Icon>{copy.icon}</Icon>{copy.title}</h3>
      {aiText ? <p>{aiText}</p> : <ul>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
      {kind === 'keep_going' && (lifts.length > 0 || lowers.length > 0) && (
        <p>
          {lifts.length > 0 && <>Keep making room for <strong>{lifts.join(', ')}</strong>. </>}
          {lowers.length > 0 && <>Where you can, limit or prepare for <strong>{lowers.join(', ')}</strong>.</>}
        </p>
      )}
      {kind === 'watch' && lowers.length > 0 && <p>Watch how <strong>{lowers.join(', ')}</strong> affect you, and plan something kind for yourself around them.</p>}
      <div className="insight-actions">
        {kind === 'counsellor' && <button type="button" className="call-button" onClick={onDirectory}><Icon>groups</Icon> Find a counsellor</button>}
        <button type="button" className={kind === 'counsellor' ? 'sheet-secondary' : 'call-button'} onClick={onTalk}><Icon>graphic_eq</Icon> Talk to {COMPANION_NAME}</button>
        {kind === 'watch' && <button type="button" className="sheet-secondary" onClick={onDirectory}><Icon>groups</Icon> Find a counsellor</button>}
        {showCrisis && <button type="button" className="urgent-button" onClick={onCrisis}><Icon>support</Icon> Urgent help</button>}
      </div>
    </section>
  );
}

/** Reminder settings: how often, between which hours, on/off and a test notification. */
function ReminderSheet({ settings, onChange, onClose }: {
  settings: ReminderSettings;
  onChange: (settings: ReminderSettings) => void;
  onClose: () => void;
}) {
  const pad = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  const [everyMinutes, setEveryMinutes] = useState(settings.everyMinutes);
  const [from, setFrom] = useState(pad(settings.fromMinute));
  const [to, setTo] = useState(pad(settings.toMinute));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(settings.enabled
    ? `Reminders are on: ${REMINDER_INTERVALS.find((o) => o.minutes === settings.everyMinutes)?.label.toLowerCase()}, ${minuteLabel(settings.fromMinute)}–${minuteLabel(settings.toMinute)}.`
    : '');
  const [error, setError] = useState('');
  const toMinute = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
  const homeScreen = needsHomeScreen();
  const supported = notificationsSupported();

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try { await action(); } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Something went wrong. Please try again.');
    } finally { setBusy(false); }
  };

  const turnOn = () => run(async () => {
    const fromMinute = toMinute(from);
    const toMinuteValue = everyMinutes >= 1440 ? (fromMinute + 60) % 1440 : toMinute(to);
    if (fromMinute === toMinuteValue) throw new Error('Choose different start and end times.');
    const { settings: next, nextAt } = await enableReminders({ everyMinutes, fromMinute, toMinute: toMinuteValue });
    onChange(next);
    setMessage(`Reminders are on. Next one: ${dayLabel(new Date(nextAt))}, ${timeLabel(new Date(nextAt))}.${next.mode === 'local' ? ' They only arrive while this app is open, because this browser or server does not support push.' : ' They arrive even when the app is closed.'}`);
  });

  const [tab, setTab] = useState<'device' | ContactChannel>('device');
  const [channels, setChannels] = useState<ReminderChannels | null>(null);
  const [contacts, setContacts] = useState<ContactStates>(loadContactStates);
  useEffect(() => { void reminderChannels().then(setChannels); }, []);
  useEffect(() => {
    const refresh = () => setContacts(loadContactStates());
    window.addEventListener(CONTACTS_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => { window.removeEventListener(CONTACTS_EVENT, refresh); window.removeEventListener('storage', refresh); };
  }, []);
  const tabs: { id: 'device' | ContactChannel; label: string; icon: string; on: boolean }[] = [
    { id: 'device', label: 'This device', icon: 'notifications', on: settings.enabled },
    ...(channels?.email || contacts.email ? [{ id: 'email' as const, label: 'Email', icon: 'mail', on: contacts.email?.status === 'on' }] : []),
    ...(channels?.whatsapp || contacts.whatsapp ? [{ id: 'whatsapp' as const, label: 'WhatsApp', icon: 'chat', on: contacts.whatsapp?.status === 'on' }] : []),
  ];

  return (
    <Sheet title="Check-in reminders" icon="notifications" onClose={onClose}>
      {tabs.length > 1 && (
        <div className="insight-periods reminder-tabs" role="tablist" aria-label="Where to get reminders">
          {tabs.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? 'is-on' : ''} onClick={() => setTab(item.id)}>
              {item.label}{item.on && <span className="reminder-tab-dot" aria-label="(on)" />}
            </button>
          ))}
        </div>
      )}
      {tab !== 'device' ? <ContactReminderPanel channel={tab} state={contacts[tab]} /> : (<>
      <p className="sheet-copy">Get a gentle notification on this device to log how you feel. Regular check-ins make your insights more useful.</p>
      {homeScreen && (
        <p className="reminder-note"><Icon>ios_share</Icon><span>On iPhone or iPad, first tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. Open {BRAND.org} from your Home Screen and turn reminders on there.</span></p>
      )}
      {!supported && !homeScreen && <p className="reminder-note"><Icon>block</Icon><span>This browser doesn't support notifications.</span></p>}

      <div className="reminder-form">
        <label>
          How often
          <select value={everyMinutes} onChange={(event) => setEveryMinutes(Number(event.target.value))}>
            {REMINDER_INTERVALS.map((option) => <option key={option.minutes} value={option.minutes}>{option.label}</option>)}
          </select>
        </label>
        <label>
          {everyMinutes >= 1440 ? 'At' : 'From'}
          <input type="time" value={from} onChange={(event) => setFrom(event.target.value)} required />
        </label>
        {everyMinutes < 1440 && (
          <label>
            Until
            <input type="time" value={to} onChange={(event) => setTo(event.target.value)} required />
          </label>
        )}
      </div>
      {everyMinutes < 1440 && <p className="mood-hint">No reminders outside these hours.</p>}

      {message && <p className="reminder-ok" role="status"><Icon>check_circle</Icon>{message}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="sheet-actions">
        {settings.enabled && (
          <>
            <button type="button" className="sheet-secondary" disabled={busy} onClick={() => run(async () => { onChange(await disableReminders(settings)); setMessage('Reminders are off.'); })}>
              Turn off
            </button>
            <button type="button" className="sheet-secondary" disabled={busy} onClick={() => run(async () => { await testReminder(settings); setMessage('Test notification sent.'); })}>
              Send a test
            </button>
          </>
        )}
        <button type="button" className="call-button" disabled={busy || !supported} onClick={turnOn}>
          <Icon>notifications_active</Icon> {settings.enabled ? 'Save' : 'Turn on reminders'}
        </button>
      </div>
      <p className="mood-small"><Icon>lock</Icon> Only this device's notification address and your schedule are stored for reminders. No mood data.</p>
      </>)}
    </Sheet>
  );
}

const CHANNEL_COPY: Record<ContactChannel, { intro: string; label: string; placeholder: string; type: string; autoComplete: string; privacy: string }> = {
  email: {
    intro: 'A daily email with eight faces: tap the one that fits and your check-in opens. Plus, if you like, a short Sunday summary of how many check-ins you did.',
    label: 'Your email',
    placeholder: 'you@example.com',
    type: 'email',
    autoComplete: 'email',
    privacy: 'We store your email, your times and this device’s id (to count check-ins for the summary). Never your moods. Every email has a Stop link.',
  },
  whatsapp: {
    intro: 'A short WhatsApp message with a link to check in, and, if you like, a Sunday summary. We’ll send a code first to check the number is yours.',
    label: 'Your WhatsApp number',
    placeholder: '024 123 4567',
    type: 'tel',
    autoComplete: 'tel',
    privacy: 'We store your number, your times and this device’s id. Never your moods. Every message has a Stop link. Don’t use a phone others can read.',
  },
};

/** Email or WhatsApp reminders: choose what and when, then confirm the address. */
function ContactReminderPanel({ channel, state }: { channel: ContactChannel; state: ContactStates[ContactChannel] }) {
  const copy = CHANNEL_COPY[channel];
  const pad = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  const [address, setAddress] = useState(state?.status === 'pending' ? state.address : '');
  const [daily, setDaily] = useState(state?.prefs.daily ?? true);
  const [time, setTime] = useState(pad(state?.prefs.dailyMinute ?? 19 * 60));
  const [weekly, setWeekly] = useState(state?.prefs.weekly ?? true);
  const [codeToken, setCodeToken] = useState<{ token: string; address: string } | null>(null);
  const [code, setCode] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try { await action(); } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Something went wrong. Please try again.');
    } finally { setBusy(false); }
  };
  const prefs = () => {
    const [h, m] = time.split(':').map(Number);
    return { daily, dailyMinute: h * 60 + m, weekly };
  };
  const what = (p: { daily: boolean; dailyMinute: number; weekly: boolean }) =>
    [p.daily ? `every day at ${minuteLabel(p.dailyMinute)}` : '', p.weekly ? 'a Sunday summary' : ''].filter(Boolean).join(' and ');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!daily && !weekly) { setError('Choose a daily reminder, a weekly summary, or both.'); return; }
    void run(async () => {
      if (channel === 'email') {
        await requestEmailReminders(address, prefs());
        setEditing(false);
      } else {
        setCodeToken(await requestWhatsAppCode(address, prefs()));
        setCode('');
      }
    });
  };
  const verify = (event: FormEvent) => {
    event.preventDefault();
    if (!codeToken) return;
    void run(async () => {
      await verifyWhatsAppCode(codeToken.token, code);
      setCodeToken(null);
      setEditing(false);
    });
  };
  const stop = () => run(async () => {
    if (state?.stopToken) await stopContactReminders(state.stopToken);
    else saveContactState(channel, null);
    setMessage(channel === 'email' ? 'Email reminders are off.' : 'WhatsApp reminders are off.');
  });

  if (state?.status === 'on' && !editing) {
    return (
      <>
        <p className="reminder-note is-on"><Icon>{channel === 'email' ? 'mark_email_read' : 'mark_chat_read'}</Icon>
          <span>{channel === 'email' ? 'Emails' : 'WhatsApp messages'} go to <strong>{state.address}</strong>: {what(state.prefs)}.</span></p>
        {message && <p className="reminder-ok" role="status"><Icon>check_circle</Icon>{message}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="sheet-secondary" disabled={busy} onClick={() => void stop()}>Stop</button>
          <button type="button" className="call-button" disabled={busy} onClick={() => { setEditing(true); setMessage(''); }}><Icon>edit</Icon> Change</button>
        </div>
      </>
    );
  }

  if (codeToken) {
    return (
      <form onSubmit={verify}>
        <p className="reminder-note"><Icon>sms</Icon><span>We sent a 6-digit code on WhatsApp to <strong>{codeToken.address}</strong>. Enter it here. It works for 15 minutes.</span></p>
        <div className="reminder-form is-single">
          <label>
            Code
            <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} value={code} onChange={(event) => setCode(event.target.value)} required autoFocus />
          </label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="sheet-secondary" disabled={busy} onClick={() => { setCodeToken(null); setError(''); }}>Back</button>
          <button type="submit" className="call-button" disabled={busy || code.replace(/\s/g, '').length !== 6}><Icon>verified</Icon> Turn on</button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={submit}>
      <p className="sheet-copy">{copy.intro}</p>
      {state?.status === 'pending' && !editing && !error && (
        <p className="reminder-note"><Icon>mark_email_unread</Icon><span>We sent a confirmation email to <strong>{state.address}</strong>. Tap <strong>Confirm reminders</strong> in it to start. Not there? Check spam, or send it again.</span></p>
      )}
      <div className="reminder-form is-contact">
        <label className="reminder-address">
          {copy.label}
          <input type={copy.type} inputMode={channel === 'whatsapp' ? 'tel' : 'email'} autoComplete={copy.autoComplete} placeholder={copy.placeholder}
            value={address} onChange={(event) => setAddress(event.target.value)} required maxLength={channel === 'email' ? 254 : 30} />
        </label>
      </div>
      <div className="reminder-choices">
        <label className="reminder-choice">
          <input type="checkbox" checked={daily} onChange={(event) => setDaily(event.target.checked)} />
          <span><strong>Daily check-in reminder</strong><small>A gentle nudge at the time you choose</small></span>
          <input type="time" aria-label="Daily reminder time" value={time} disabled={!daily} onChange={(event) => setTime(event.target.value)} required={daily} />
        </label>
        <label className="reminder-choice">
          <input type="checkbox" checked={weekly} onChange={(event) => setWeekly(event.target.checked)} />
          <span><strong>Weekly summary</strong><small>Sunday evening: how many check-ins you did, and a kind word</small></span>
        </label>
      </div>
      {message && <p className="reminder-ok" role="status"><Icon>check_circle</Icon>{message}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="sheet-actions">
        {editing && <button type="button" className="sheet-secondary" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>}
        <button type="submit" className="call-button" disabled={busy}>
          <Icon>{channel === 'email' ? 'send' : 'sms'}</Icon> {busy ? 'Sending…' : channel === 'email' ? (state?.status === 'pending' && !editing ? 'Send again' : 'Send confirmation') : 'Send me a code'}
        </button>
      </div>
      <p className="mood-small reminder-privacy"><Icon>lock</Icon> {copy.privacy}</p>
    </form>
  );
}

/** Backup & sync: sign in with an emailed code (or link), then sync, sign out or delete. */
function SyncSheet({ cloud, count, onSync, onDeleted, onClose }: {
  cloud: Cloud;
  count: number;
  onSync: () => Promise<void>;
  onDeleted: () => void;
  onClose: () => void;
}) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try { await action(); } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Something went wrong. Please try again.');
    } finally { setBusy(false); }
  };

  const send = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await cloud.sendCode(email);
      setSentTo(email.trim());
      setCode('');
    });
  };

  const verify = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => { await cloud.verifyCode(sentTo, code); });
  };

  const emailForm = (button: string) => !sentTo ? (
    <form className="sync-form" onSubmit={send}>
      <label>
        Email
        <input type="email" autoComplete="email" inputMode="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
      </label>
      <button type="submit" className="call-button" disabled={busy || !email.includes('@')}><Icon>mail</Icon> {busy ? 'Sending…' : button}</button>
    </form>
  ) : (
    <form className="sync-form" onSubmit={verify}>
      <p className="reminder-note"><Icon>mark_email_read</Icon><span>We sent an email to <strong>{sentTo}</strong>. Enter the code from it, or open its link on this device.</span></p>
      <label>
        Code
        <input
          type="text" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9 ]{6,12}" maxLength={12}
          value={code} onChange={(event) => setCode(event.target.value)} placeholder="123456"
        />
      </label>
      <button type="submit" className="call-button" disabled={busy || code.replace(/\s/g, '').length < 6}><Icon>login</Icon> {busy ? 'Checking…' : 'Confirm'}</button>
      <button type="button" className="sheet-secondary" disabled={busy} onClick={() => { setSentTo(''); setError(''); }}>Use a different email</button>
    </form>
  );

  const turnOffButton = (
    <button
      type="button"
      className="sync-danger"
      disabled={busy}
      onClick={() => {
        if (!window.confirm('Turn off backup? Your backed-up check-ins are deleted; the ones on this device stay here.')) return;
        void run(async () => { await cloud.turnOff(); onClose(); });
      }}
    >
      <Icon>cloud_off</Icon> Turn off backup
    </button>
  );

  if (cloud.user?.anonymous) {
    const synced = cloud.lastSynced ? new Date(cloud.lastSynced) : null;
    return (
      <Sheet title="Backup is on" icon="cloud_done" onClose={onClose}>
        <p className="sheet-copy">
          Your check-ins are backed up privately, linked to this device. Add your email to keep them if you lose or change your phone, and to see them on your other devices.
          {synced ? ` Last backed up ${dayLabel(synced).toLowerCase()} at ${timeLabel(synced)}.` : ''}
        </p>
        <ul className="sync-points">
          <li><Icon>lock</Icon>Only you can see your check-ins.</li>
          <li><Icon>edit_off</Icon>Private notes stay on this device and are never uploaded.</li>
          <li><Icon>delete</Icon>Turn it off at any time; the backup is deleted.</li>
        </ul>
        {emailForm('Add my email')}
        {(error || cloud.error) && <p className="form-error" role="alert">{error || cloud.error}</p>}
        {message && <p className="reminder-ok" role="status"><Icon>check_circle</Icon>{message}</p>}
        {turnOffButton}
      </Sheet>
    );
  }

  if (cloud.user) {
    const synced = cloud.lastSynced ? new Date(cloud.lastSynced) : null;
    return (
      <Sheet title="Backup & sync" icon="cloud_done" onClose={onClose}>
        <p className="reminder-ok sync-account"><Icon>verified_user</Icon><span>Signed in as <strong>{cloud.user.email}</strong></span></p>
        <p className="sheet-copy">
          Your check-ins are backed up and appear on any device where you sign in with this email.
          {synced ? ` Last synced ${dayLabel(synced).toLowerCase()} at ${timeLabel(synced)}.` : ''}
        </p>
        {(error || cloud.error) && <p className="form-error" role="alert">{error || cloud.error}</p>}
        {message && <p className="reminder-ok" role="status"><Icon>check_circle</Icon>{message}</p>}
        <div className="sheet-actions">
          <button type="button" className="sheet-secondary" disabled={busy} onClick={() => run(async () => { await cloud.signOut(); onClose(); })}>
            Sign out
          </button>
          <button type="button" className="call-button" disabled={busy || cloud.syncing} onClick={() => run(async () => { await onSync(); setMessage('Up to date.'); })}>
            <Icon>sync</Icon> {cloud.syncing ? 'Syncing…' : 'Sync now'}
          </button>
        </div>
        <p className="mood-small"><Icon>lock</Icon> Private notes are never uploaded. Only you can read your backup.</p>
        <button
          type="button"
          className="sync-danger"
          disabled={busy}
          onClick={() => {
            if (!window.confirm('Delete your account and all backed-up check-ins? Check-ins on this device are deleted too. This cannot be undone.')) return;
            void run(async () => { await cloud.deleteAccount(); onDeleted(); onClose(); });
          }}
        >
          <Icon>delete_forever</Icon> Delete my account and backup
        </button>
      </Sheet>
    );
  }

  return (
    <Sheet title="Back up your check-ins" icon="cloud" onClose={onClose}>
      <p className="sheet-copy">
        {cloud.off ? 'Backup is off on this device. ' : ''}Keep your check-ins safe if you lose or change your phone.
        {count > 0 ? ` The ${count} ${count === 1 ? 'check-in' : 'check-ins'} on this device will be backed up.` : ''}
      </p>
      <ul className="sync-points">
        <li><Icon>lock</Icon>Only you can see your check-ins.</li>
        <li><Icon>edit_off</Icon>Private notes stay on this device and are never uploaded.</li>
        <li><Icon>delete</Icon>You can turn it off and delete the backup at any time.</li>
      </ul>
      {cloud.off && !sentTo && (
        <button type="button" className="call-button sync-turn-on" disabled={busy} onClick={() => run(async () => { await cloud.turnOn(); setMessage('Backup is on.'); })}>
          <Icon>cloud_upload</Icon> {busy ? 'Turning on…' : 'Turn backup on'}
        </button>
      )}
      {cloud.off && !sentTo && <p className="sync-or">or sign in with your email to use it on all your devices</p>}
      {emailForm('Email me a code')}
      {(error || cloud.error) && <p className="form-error" role="alert">{error || cloud.error}</p>}
      {message && <p className="reminder-ok" role="status"><Icon>check_circle</Icon>{message}</p>}
    </Sheet>
  );
}
