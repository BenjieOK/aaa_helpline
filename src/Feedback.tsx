/**
 * The rating card shown at the end of a voice session and after a mood
 * check-in: 1–5 stars, then an optional review. Sent to /api/feedback and
 * shown in the Care Console.
 *
 * The full card shows until someone on this device has rated that kind of
 * experience. After that it is one short line with the last rating that asks
 * who is rating: the same person (this one felt different) or someone else on
 * a shared device, whose rating is sent without the device's id or email.
 */
import { useId, useState, type FormEvent } from 'react';
import { sendFeedback, type FeedbackKind } from './analytics';
import { lastRating, rememberRating, type LastRating } from './rated';
import { Icon } from './ui';

const WORDS = ['', 'Not helpful', 'Could be better', 'Okay', 'Helpful', 'Really helpful'];

type Who = 'me' | 'someone-else';

/** "today", "yesterday", "on 3 Dec". */
function when(at: string, now = new Date()): string {
  const day = (d: Date) => Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000);
  const then = new Date(at);
  const days = day(now) - day(then);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `on ${then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}

/** The short line shown once this device has rated before. */
function RatedBefore({ last, thing, onPick }: { last: LastRating; thing: string; onPick: (who: Who) => void }) {
  return (
    <div className="feedback-card is-again">
      <p className="feedback-again-last">
        <Icon>star</Icon>
        <span>A {thing} was rated <strong>{last.score}/5</strong> ({WORDS[last.score]}) on this device {when(last.at)}.</span>
      </p>
      <p className="feedback-again-ask">Rate this one too? Who's rating?</p>
      <div className="feedback-again-choices">
        <button type="button" className="chip-button" onClick={() => onPick('me')}><Icon>person</Icon>Me again</button>
        <button type="button" className="chip-button" onClick={() => onPick('someone-else')}><Icon>group</Icon>Someone else</button>
      </div>
    </div>
  );
}

export function FeedbackCard({ kind, id, ticket, title, prompt }: {
  kind: FeedbackKind;
  id: string;
  ticket?: string | null;
  title: string;
  prompt: string;
}) {
  const [score, setScore] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const name = useId();
  const [last] = useState(() => lastRating(kind));
  const [who, setWho] = useState<Who | null>(null);
  const thing = kind === 'mood' ? 'check-in' : 'session';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!score) return;
    setState('sending');
    setError('');
    try {
      await sendFeedback({ kind, id, ticket, score, comment, someoneElse: who === 'someone-else' });
      rememberRating(kind, score);
      setState('sent');
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Your feedback could not be sent.');
      setState('idle');
    }
  };

  if (state === 'sent') {
    return (
      <div className="feedback-card is-sent" role="status">
        <Icon>favorite</Icon>
        <div><strong>Thank you for your feedback</strong><span>It helps us make this better for everyone.</span></div>
      </div>
    );
  }

  if (last && !who) return <RatedBefore last={last} thing={thing} onPick={setWho} />;

  const shown = hover || score;
  const heading = who === 'me' ? `How was this ${thing}?` : who === 'someone-else' ? `Your rating for this ${thing}` : title;
  const note = who === 'me'
    ? `Your earlier rating stays as it was. This one is saved separately.`
    : who === 'someone-else'
      ? `It's kept separate from anyone else who uses this device.`
      : prompt;
  return (
    <form className="feedback-card" onSubmit={submit}>
      <div className="feedback-head">
        <h3>{heading}</h3>
        <p>{note}{who && <> <button type="button" className="text-button feedback-change" onClick={() => { setWho(null); setScore(0); }}>Change</button></>}</p>
      </div>
      <fieldset className="feedback-stars" onMouseLeave={() => setHover(0)}>
        <legend className="sr-only">{title}</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={n <= shown ? 'is-on' : ''} onMouseEnter={() => setHover(n)}>
            <input type="radio" name={name} value={n} checked={score === n} onChange={() => setScore(n)} />
            <Icon>star</Icon>
            <span className="sr-only">{n} {n === 1 ? 'star' : 'stars'}: {WORDS[n]}</span>
          </label>
        ))}
        <span className="feedback-word" aria-hidden="true">{shown ? WORDS[shown] : 'Tap a star'}</span>
      </fieldset>
      {score > 0 && (
        <>
          <label className="feedback-comment">
            <span>Tell us more <small>(optional)</small></span>
            <textarea
              rows={3}
              maxLength={1000}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              placeholder={score >= 4 ? 'What helped most?' : 'What could we do better?'}
            />
          </label>
          <p className="fine-print">Please don't include names or contact details. Reviews are read by the AnyAdvice team.</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="call-button feedback-send" disabled={state === 'sending'}>
            {state === 'sending' ? 'Sending…' : <><Icon>send</Icon> Send feedback</>}
          </button>
        </>
      )}
    </form>
  );
}
