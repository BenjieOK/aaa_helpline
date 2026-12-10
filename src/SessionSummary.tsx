/**
 * The "Session ended" sheet: duration, expression mix (if the camera was on),
 * the counsellors Ayuda suggested, the transcript, and the form to email the
 * session (rating survey + optional transcript) to the person, and a card to
 * rate and review the session.
 */
import { useState, type FormEvent } from 'react';
import { COMPANION_NAME } from '../shared/brand';
import type { Counsellor } from '../shared/counsellors';
import { AppCta, CounsellorCard } from './Counsellors';
import { PolicyLink } from './Policy';
import { EXPRESSIONS, type Expression } from './expression';
import { Icon } from './ui';
import { rememberEmail, talkActivity, trackActivity } from './analytics';
import { FeedbackCard } from './Feedback';
import type { SessionSummary as Summary } from './useLiveCall';

function duration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (!m) return `${s} ${s === 1 ? 'second' : 'seconds'}`;
  return `${m} ${m === 1 ? 'minute' : 'minutes'}${s ? ` ${s} ${s === 1 ? 'second' : 'seconds'}` : ''}`;
}

/** Shown after End session if the person was connected. */
export function SessionSummary({ summary, expressions, onClose, onOpenCounsellor, onBrowse }: {
  summary: Summary;
  expressions: Record<Expression, number> | null;
  onClose: () => void;
  onOpenCounsellor: (c: Counsellor) => void;
  onBrowse: () => void;
}) {
  const [email, setEmail] = useState('');
  const [includeTranscript, setIncludeTranscript] = useState(true);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [delivery, setDelivery] = useState('');
  const [error, setError] = useState('');
  const [showTranscript, setShowTranscript] = useState(false);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    setState('sending');
    setError('');
    try {
      const response = await fetch('/api/session/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticket: summary.ticket,
          email,
          includeTranscript,
          // The transcript only leaves the browser when the person asks for it.
          transcript: includeTranscript ? summary.transcript.map(({ role, text }) => ({ role, text })) : [],
          counsellorIds: summary.counsellors.map((c) => c.id),
          durationSec: summary.durationSec,
          startedAt: summary.startedAt,
        }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; delivery?: string };
      if (!response.ok) throw new Error(result.error || 'The email could not be sent.');
      setDelivery(result.delivery ?? 'sent');
      setState('sent');
      // Link this and later sessions to the address they gave (see the policy, section 9).
      rememberEmail(email);
      trackActivity(talkActivity(summary, expressions !== null));
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'The email could not be sent.');
      setState('idle');
    }
  };

  const topExpressions = expressions
    ? (Object.entries(expressions) as [Expression, number][]).filter(([, share]) => share >= 0.08).sort((a, b) => b[1] - a[1]).slice(0, 3)
    : [];

  return (
    <div className="sheet-scrim" role="presentation">
      <section className="sheet summary-sheet" role="dialog" aria-modal="true" aria-labelledby="summary-title">
        <header className="sheet-header">
          <span className="sheet-icon"><Icon>task_alt</Icon></span>
          <h2 id="summary-title">Session ended</h2>
          <button type="button" className="glass-button small" onClick={onClose} aria-label="Close"><Icon>close</Icon></button>
        </header>
        <p className="sheet-copy">
          Thank you for talking with {COMPANION_NAME}. Your session lasted {duration(summary.durationSec)}. Take a moment before you go back to your day.
        </p>

        {topExpressions.length > 0 && (
          <div className="summary-block">
            <h3 className="sheet-subhead">Your expressions on camera</h3>
            <div className="expression-bars">
              {topExpressions.map(([key, share]) => (
                <div key={key}>
                  <span><Icon>{EXPRESSIONS[key].icon}</Icon>{EXPRESSIONS[key].label}</span>
                  <span className="bar"><span style={{ width: `${Math.round(share * 100)}%` }} /></span>
                  <span>{Math.round(share * 100)}%</span>
                </div>
              ))}
            </div>
            <p className="fine-print">Estimated on your device from facial movement. Faces don't always show how we feel.</p>
          </div>
        )}

        {summary.counsellors.length > 0 && (
          <div className="summary-block">
            <h3 className="sheet-subhead">Counsellors {COMPANION_NAME} suggested</h3>
            <div className="summary-counsellors">
              {summary.counsellors.map((c) => <CounsellorCard key={c.id} counsellor={c} onOpen={onOpenCounsellor} />)}
            </div>
            <button type="button" className="browse-button" onClick={onBrowse}><Icon>groups</Icon> Browse all counsellors & therapists</button>
            <AppCta source="summary" />
            <p className="fine-print">Demo directory: sample profiles, not real professionals.</p>
          </div>
        )}

        {summary.transcript.length > 0 && (
          <div className="summary-block">
            <button type="button" className="transcript-toggle" onClick={() => setShowTranscript((v) => !v)} aria-expanded={showTranscript}>
              <Icon>{showTranscript ? 'expand_less' : 'expand_more'}</Icon>
              {showTranscript ? 'Hide' : 'Show'} transcript ({summary.transcript.length} {summary.transcript.length === 1 ? 'turn' : 'turns'})
            </button>
            {showTranscript && (
              <div className="transcript">
                {summary.transcript.map((line) => (
                  <p key={line.id}><strong>{line.role === 'assistant' ? COMPANION_NAME : 'You'}</strong>{line.text}</p>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="summary-block">
          <FeedbackCard
            kind="talk"
            id={summary.id}
            ticket={summary.ticket}
            title={`How was your session with ${COMPANION_NAME}?`}
            prompt="Your rating and review help us improve."
          />
        </div>

        <div className="summary-block email-block">
          {state === 'sent' ? (
            <div className="email-sent" role="status">
              <Icon>mark_email_read</Icon>
              <div>
                <strong>{delivery === 'outbox' ? 'Email saved to the local outbox' : 'Email sent'}</strong>
                <span>
                  {delivery === 'outbox'
                    ? 'No email provider is set up yet, so the email was written to data/outbox on the server.'
                    : `Check ${email} for your ${includeTranscript ? 'transcript and ' : ''}a quick survey to rate this session.`}
                </span>
              </div>
            </div>
          ) : summary.ticket ? (
            <form className="email-form" onSubmit={send}>
              <div className="email-form-head">
                <span className="email-form-icon"><Icon>forward_to_inbox</Icon></span>
                <div>
                  <h3>Get your session by email</h3>
                  <p>A short survey to rate {COMPANION_NAME}{summary.counsellors.length ? ', the counsellors suggested' : ''}{summary.transcript.length ? ', and the transcript if you like' : ''}.</p>
                </div>
              </div>
              <label className="email-field" htmlFor="summary-email">
                <span>Email address</span>
                <span className="email-input">
                  <Icon>mail</Icon>
                  <input
                    id="summary-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    maxLength={254}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? 'summary-email-error' : 'summary-email-note'}
                  />
                </span>
              </label>
              {summary.transcript.length > 0 && (
                <label className="check-row email-check">
                  <input type="checkbox" checked={includeTranscript} onChange={(event) => setIncludeTranscript(event.target.checked)} />
                  <span>
                    <strong>Include the transcript</strong>
                    <small>Everything you and {COMPANION_NAME} said ({summary.transcript.length} {summary.transcript.length === 1 ? 'turn' : 'turns'}). Leave this off if others can read your email.</small>
                  </span>
                </label>
              )}
              {error && <p className="form-error" id="summary-email-error" role="alert">{error}</p>}
              <button type="submit" className="call-button email-send" disabled={state === 'sending' || !email}>
                {state === 'sending' ? 'Sending…' : <><Icon>send</Icon> Email me my session</>}
              </button>
              <p className="fine-print" id="summary-email-note"><Icon>lock</Icon> Sent once. We don't keep your conversation. Your address is linked to your session history so we can improve the service (<PolicyLink>see the policy</PolicyLink>).</p>
            </form>
          ) : (
            <p className="fine-print">Email isn't available for this session.</p>
          )}
        </div>

        <div className="sheet-actions">
          <button type="button" className="sheet-secondary" onClick={onClose}>{state === 'sent' ? 'Done' : 'No thanks'}</button>
        </div>
      </section>
    </div>
  );
}
