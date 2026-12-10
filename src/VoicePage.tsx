/**
 * The main screen: a full-screen voice/video session with Ayuda.
 *
 * Layout follows the reference "info booth" call screen: name pill at the top,
 * the floating particle sphere in the middle, status and captions under it,
 * call controls at the bottom, a session indicator bottom-left and an
 * always-visible Urgent help button bottom-right. Overlays: consent, info,
 * crisis contacts, Ayuda's counsellor suggestions, the directory, counsellor
 * profiles, the end-of-session summary and the text chat.
 *
 * State lives in two hooks: useLiveCall (the Gemini session) and useCamera
 * (camera + on-device expression reading). The Talk / Mood check-in tabs sit
 * above the name pill. A check-in passed from the Mood tab is shown under the
 * sphere and mentioned in Ayuda's greeting when the session starts.
 *
 * Before a session: a short welcome, starter topics (tapping one starts the
 * session with that topic) and three reassurances. During a session: the
 * latest words of the last two turns as captions, and "Full conversation" to
 * scroll back through everything said so far.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { captionTail, TOPICS, type Caption } from './liveText';
import { BRAND, COMPANION_NAME } from '../shared/brand';
import { ChatPanel } from './ChatPanel';
import type { Counsellor } from '../shared/counsellors';
import { CounsellorPanel, CounsellorProfile, DirectorySheet } from './Counsellors';
import { EXPRESSIONS, type Expression } from './expression';
import { Orb, type OrbMode } from './Orb';
import { PolicyLink } from './Policy';
import { SessionSummary } from './SessionSummary';
import { talkActivity, trackActivity } from './analytics';
import { CrisisContacts, Icon, LogoBadge, Sheet } from './ui';
import { useCamera } from './useCamera';
import { useLiveCall } from './useLiveCall';
import { WaitlistLine } from './Waitlist';

const CONSENT_KEY = 'aaa-voice-consent';

/** Live mm:ss timer for the session indicator. */
function Duration({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return <>{String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}</>;
}

/** Mirrored camera preview with the on-device expression estimate. */
function CameraTile({ camera, live }: { camera: ReturnType<typeof useCamera>; live: boolean }) {
  const expression: Expression | null = camera.faceVisible ? camera.expression : null;
  return (
    <figure className="camera-tile">
      <video ref={camera.attachVideo} autoPlay playsInline muted aria-label="Your camera preview" />
      <figcaption>
        {expression ? (
          <span className="expression-chip" title="Estimated on your device from facial movement. Not a diagnosis.">
            <Icon>{EXPRESSIONS[expression].icon}</Icon> Looks {EXPRESSIONS[expression].label.toLowerCase()}
          </span>
        ) : (
          <span className="expression-chip is-muted">
            <Icon>face</Icon> {camera.readerReady ? 'Looking for your face…' : 'Starting expression reading…'}
          </span>
        )}
        {live && <span className="seen-chip"><Icon>visibility</Icon> {COMPANION_NAME} can see you</span>}
      </figcaption>
    </figure>
  );
}

/** The full conversation, newest at the bottom; follows new lines unless the person has scrolled up. */
function Transcript({ captions }: { captions: Caption[] }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  useEffect(() => {
    const box = boxRef.current;
    if (box && pinnedRef.current) box.scrollTop = box.scrollHeight;
  }, [captions]);
  return (
    <div
      ref={boxRef}
      className="transcript live-transcript"
      aria-live="polite"
      onScroll={(event) => {
        const box = event.currentTarget;
        pinnedRef.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
      }}
    >
      {captions.map((line) => (
        <p key={line.id} className={`is-${line.role}`}><strong>{line.role === 'assistant' ? COMPANION_NAME : 'You'}</strong>{line.text}</p>
      ))}
    </div>
  );
}

/** A check-in the person chose to talk about: a description for Ayuda and a label to show. */
export type PendingCheckIn = { context: string; label: string };

/**
 * The session screen. See the file header for the layout. It stays mounted
 * (just hidden) while the Mood check-in tab is open, so a live session keeps going.
 */
export function VoicePage({ hidden, tabs, dark, onToggleTheme, checkIn, onClearCheckIn, onLiveChange }: {
  hidden: boolean;
  tabs: ReactNode;
  dark: boolean;
  onToggleTheme: () => void;
  /** Set when the person pressed "Talk to Ayuda about this" on a check-in. */
  checkIn: PendingCheckIn | null;
  onClearCheckIn: () => void;
  onLiveChange: (live: boolean) => void;
}) {
  const camera = useCamera();
  const call = useLiveCall({ captureFrame: camera.captureFrame });
  const toggleTheme = onToggleTheme;
  const [sheet, setSheet] = useState<'consent' | 'info' | 'transcript' | null>(null);
  /** A starter topic picked before consent was given, to start with once they agree. */
  const [pendingTopic, setPendingTopic] = useState<string | undefined>();
  const [agreed, setAgreed] = useState(false);
  const [typing, setTyping] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [panelOpen, setPanelOpen] = useState(false);
  const [profile, setProfile] = useState<Counsellor | null>(null);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [expressionSummary, setExpressionSummary] = useState<Record<Expression, number> | null>(null);
  const cameraUsedRef = useRef(false);

  const live = call.status === 'live';
  useEffect(() => { onLiveChange(live); }, [live, onLiveChange]);
  const mode: OrbMode = call.status === 'connecting' ? 'connecting'
    : !live ? 'idle'
      : call.speaking ? 'speaking' : 'listening';

  const statusLabel = call.status === 'connecting' ? 'Connecting…'
    : !live ? 'Ready when you are'
      : call.speaking ? `${COMPANION_NAME} is speaking`
        : call.muted ? 'Microphone muted' : 'Listening';

  // Show new suggestions as soon as Ayuda finds them.
  useEffect(() => { if (call.counsellors.length) setPanelOpen(true); }, [call.counsellors]);

  if (live && camera.on && camera.faceVisible) cameraUsedRef.current = true;

  // When a session ends, keep the expression mix for the summary, then turn the camera off.
  useEffect(() => {
    if (!call.summary) return;
    trackActivity(talkActivity(call.summary, cameraUsedRef.current));
    setExpressionSummary(cameraUsedRef.current ? camera.expressionSummary() : null);
    cameraUsedRef.current = false;
    camera.stop();
    setPanelOpen(false);
  }, [call.summary]);

  const requestCall = (topic?: string) => {
    let agreed = false;
    try { agreed = sessionStorage.getItem(CONSENT_KEY) === 'yes'; } catch { /* private mode */ }
    if (agreed) start(topic);
    else {
      setPendingTopic(topic);
      setSheet('consent');
    }
  };

  // Starts the session, passing along a check-in or topic the person chose.
  const start = (topic?: string) => {
    void call.startCall({ checkIn: checkIn?.context, topic });
    if (checkIn) onClearCheckIn();
  };

  const acceptConsent = () => {
    try { sessionStorage.setItem(CONSENT_KEY, 'yes'); } catch { /* private mode */ }
    setSheet(null);
    start(pendingTopic);
    setPendingTopic(undefined);
  };

  const lastTwo = call.captions.slice(-2);
  const idle = call.status === 'idle';
  const message = call.error || call.notice || camera.error;

  return (
    <div className={`voice-page ${idle ? 'is-idle' : ''}`} hidden={hidden}>
      <div className="voice-backdrop" aria-hidden="true" />

      <header className="voice-top">
        <a className="badge-link" href="/" aria-label={`${BRAND.product}, home`}><LogoBadge size={48} /></a>
        <div className="voice-top-center">
          {tabs}
          <div className="persona-pill">
            <span className={`persona-avatar ${live ? 'is-live' : ''}`} aria-hidden="true" />
            <span className="persona-copy">
              <strong>{COMPANION_NAME}</strong>
              <span>from {BRAND.product}</span>
            </span>
          </div>
        </div>
        <div className="voice-top-actions">
          <button type="button" className="glass-button" onClick={toggleTheme} aria-label={`Use ${dark ? 'light' : 'dark'} theme`}>
            <Icon>{dark ? 'light_mode' : 'dark_mode'}</Icon>
          </button>
          <button type="button" className="glass-button" onClick={() => setSheet('info')} aria-label={`About ${COMPANION_NAME}, privacy and support lines`}>
            <Icon>info</Icon>
          </button>
          <button
            type="button"
            className="glass-button"
            onClick={() => { if (live) call.endCall(); setTyping(true); }}
            aria-label="Type instead of talking"
            title="Type instead"
          >
            <Icon>keyboard</Icon>
          </button>
          <button
            type="button"
            className={`glass-button ${call.counsellors.length > 0 && !panelOpen ? 'has-dot' : ''}`}
            onClick={() => (call.counsellors.length > 0 && !panelOpen ? setPanelOpen(true) : setDirectoryOpen(true))}
            aria-label={call.counsellors.length > 0 && !panelOpen ? `Show counsellors ${COMPANION_NAME} suggested` : 'Browse counsellors and therapists'}
            title="Counsellors & therapists"
          >
            <Icon>groups</Icon>
          </button>
        </div>
      </header>

      <main className="voice-stage">
        <h1 className="sr-only">Talk with {COMPANION_NAME}, an AI wellbeing companion from {BRAND.product}</h1>
        <Orb mode={mode} dark={dark} getLevel={call.getLevel} />

        <div className="voice-status" role="status" aria-live="polite">
          {idle ? <span className="sr-only">{statusLabel}</span> : (
            <span className={`status-chip status-${mode} ${call.muted && live ? 'is-muted' : ''}`}>{statusLabel}</span>
          )}
        </div>

        <div className="captions" aria-live="off">
          {!live && call.status === 'idle' && checkIn && (
            <p className="caption-checkin">
              <Icon>sentiment_calm</Icon>
              <span>{COMPANION_NAME} will know you're feeling <strong>{checkIn.label.toLowerCase()}</strong> from your check-in. Press <strong>Start session</strong> when you're ready.</span>
              <button type="button" onClick={onClearCheckIn} aria-label="Don't share my check-in"><Icon>close</Icon></button>
            </p>
          )}
          {idle && !checkIn && (
            <div className="talk-welcome">
              <h2>What's on your mind?</h2>
              <p className="caption-hint">Pick a topic to begin, or press <strong>Start session</strong> and just talk. You can turn on video at any time.</p>
              <div className="topic-chips" role="group" aria-label="Start a session about">
                {TOPICS.map((topic) => (
                  <button key={topic.id} type="button" onClick={() => requestCall(topic.id)}>
                    <Icon>{topic.icon}</Icon>{topic.label}
                  </button>
                ))}
              </div>
              <WaitlistLine source="talk" />
            </div>
          )}
          {live && showCaptions && lastTwo.length === 0 && (
            <p className="caption-hint">Connected. {COMPANION_NAME} will say hello, then just speak naturally.</p>
          )}
          {live && showCaptions && lastTwo.map((caption) => (
            <p key={caption.id} className={`caption caption-${caption.role}`}>
              <span>{caption.role === 'assistant' ? COMPANION_NAME : 'You'}</span>{captionTail(caption.text, caption.role === 'assistant' ? 170 : 120)}
            </p>
          ))}
          {live && showCaptions && call.captions.length > 0 && (
            <button type="button" className="caption-more" onClick={() => setSheet('transcript')}>
              <Icon>notes</Icon> Full conversation
            </button>
          )}
          {message && (
            <p className={`caption-message ${call.error || camera.error ? 'is-error' : ''}`} role="alert">
              {message}
              <button type="button" onClick={() => { call.dismissNotice(); camera.clearError(); }} aria-label="Dismiss"><Icon>close</Icon></button>
            </p>
          )}
        </div>
      </main>

      {panelOpen && call.counsellors.length > 0 && (
        <CounsellorPanel
          counsellors={call.counsellors}
          onClose={() => setPanelOpen(false)}
          onOpen={setProfile}
          onBrowse={() => setDirectoryOpen(true)}
        />
      )}

      {camera.on && <CameraTile camera={camera} live={live} />}

      <footer className="voice-controls">
        <div className="session-indicator">
          {live && call.startedAt
            ? <><span className="session-dot is-live" />Live · <Duration since={call.startedAt} /></>
            : <><Icon>lock</Icon>Private · not recorded</>}
        </div>

        <div className="control-row">
          <button
            type="button"
            className={`round-control ${call.muted ? 'is-off' : ''}`}
            onClick={call.toggleMute}
            disabled={!live}
            aria-pressed={call.muted}
            aria-label={call.muted ? 'Unmute microphone' : 'Mute microphone'}
          >
            <Icon>{call.muted ? 'mic_off' : 'mic'}</Icon>
          </button>
          {live || call.status === 'connecting' ? (
            <button type="button" className="call-button end" onClick={call.endCall}>
              <Icon>call_end</Icon> End session
            </button>
          ) : (
            <button type="button" className="call-button" onClick={() => requestCall()}>
              <Icon>call</Icon> Start session
            </button>
          )}
          <button
            type="button"
            className={`round-control ${camera.on ? 'is-active' : ''}`}
            onClick={camera.toggle}
            disabled={camera.starting}
            aria-pressed={camera.on}
            aria-label={camera.on ? 'Turn camera off' : 'Turn camera on'}
          >
            <Icon>{camera.on ? 'videocam' : 'videocam_off'}</Icon>
          </button>
          <button
            type="button"
            className={`round-control ${showCaptions ? '' : 'is-off'}`}
            onClick={() => setShowCaptions((value) => !value)}
            aria-pressed={showCaptions}
            aria-label={showCaptions ? 'Hide captions' : 'Show captions'}
          >
            <Icon>{showCaptions ? 'closed_caption' : 'closed_caption_disabled'}</Icon>
          </button>
        </div>

        <button type="button" className="urgent-button" onClick={call.showCrisis}>
          <Icon>support</Icon> Urgent help
        </button>
      </footer>

      <p className="voice-footnote">{COMPANION_NAME} is an AI companion from {BRAND.org}, not a therapist or emergency service. <PolicyLink /></p>

      {sheet === 'consent' && (
        <Sheet title="Before we start" icon="favorite" onClose={() => { setSheet(null); setPendingTopic(undefined); }}>
          <ul className="consent-list">
            <li><Icon>smart_toy</Icon><span>{COMPANION_NAME} is an <strong>AI companion</strong>, not a person, therapist or emergency service.</span></li>
            <li><Icon>graphic_eq</Icon><span>Your voice, and your video if you turn the camera on, are streamed to <strong>Google Gemini</strong> so {COMPANION_NAME} can hear and see you. This app does not record or store your session.</span></li>
            <li><Icon>face</Icon><span>With the camera on, your facial expression is also estimated <strong>on your device</strong>. It's a gentle cue, not a diagnosis.</span></li>
            <li><Icon>mail</Icon><span>At the end you can choose to get the transcript and a short rating survey by email.</span></li>
            <li><Icon>support</Icon><span>If you are in danger, use <strong>Urgent help</strong> at any time to reach a real person.</span></li>
            <li><Icon>person</Icon><span>{COMPANION_NAME} is for adults (18+). If you're younger, please use it with a parent or guardian's permission and talk to a trusted adult too.</span></li>
          </ul>
          <label className="check-row consent-check">
            <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <span>I'm 18 or over (or have a parent or guardian's permission), and I accept the <PolicyLink>Safeguarding policy & terms of use</PolicyLink>.</span>
          </label>
          <div className="sheet-actions consent-actions">
            <button type="button" className="sheet-secondary consent-type" onClick={() => { setSheet(null); setPendingTopic(undefined); setTyping(true); }}><Icon>keyboard</Icon> Type instead</button>
            <button type="button" className="call-button" onClick={acceptConsent} disabled={!agreed}><Icon>call</Icon> I understand, start</button>
          </div>
        </Sheet>
      )}

      {sheet === 'info' && (
        <Sheet title={`About ${COMPANION_NAME}`} icon="info" onClose={() => setSheet(null)}>
          <p className="sheet-copy">
            {COMPANION_NAME} is {BRAND.org}'s AI wellbeing companion. Talk out loud, or turn on video so {COMPANION_NAME} can notice how you seem. It listens, reflects back what it hears, can suggest small next steps or a breathing exercise, and can recommend counsellors and therapists from the {BRAND.org} directory. Download the {BRAND.org} app to review their full profiles and book. It cannot diagnose, give medical advice, or contact anyone for you.
          </p>
          <p className="sheet-copy">
            <strong>Privacy.</strong> During a session your voice and video go to Google Gemini to generate replies. Expression reading happens on your device. Captions stay in this browser tab unless you ask for them by email at the end. This app keeps no recordings or transcripts.
          </p>
          <h3 className="sheet-subhead">If you need a person now</h3>
          <CrisisContacts />
          <p className="fine-print"><PolicyLink>Read our safeguarding policy & terms of use</PolicyLink></p>
        </Sheet>
      )}

      {sheet === 'transcript' && (
        <Sheet title="Conversation so far" icon="notes" onClose={() => setSheet(null)}>
          <Transcript captions={call.captions} />
          <p className="fine-print">Only in this browser tab. It isn't saved unless you choose to email it at the end.</p>
        </Sheet>
      )}

      {call.crisis && (
        <Sheet title="You deserve support right now" icon="support" tone="crisis" onClose={call.hideCrisis}>
          <p className="sheet-copy">
            If you are struggling or may not be safe, a real person can help in ways an AI cannot. {COMPANION_NAME} is still here if you want to keep talking.
          </p>
          <CrisisContacts />
        </Sheet>
      )}

      {call.summary && (
        <SessionSummary
          summary={call.summary}
          expressions={expressionSummary}
          onClose={() => { call.clearSummary(); setExpressionSummary(null); }}
          onOpenCounsellor={setProfile}
          onBrowse={() => setDirectoryOpen(true)}
        />
      )}

      {directoryOpen && <DirectorySheet onClose={() => setDirectoryOpen(false)} onOpen={setProfile} />}
      {profile && <CounsellorProfile counsellor={profile} onClose={() => setProfile(null)} />}

      {typing && <ChatPanel onClose={() => setTyping(false)} />}
    </div>
  );
}
