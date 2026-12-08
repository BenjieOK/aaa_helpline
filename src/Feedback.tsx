/**
 * The rating card shown at the end of a voice session and after a mood
 * check-in: 1–5 stars, then an optional review. Sent to /api/feedback and
 * shown in the Care Console.
 */
import { useId, useState, type FormEvent } from 'react';
import { sendFeedback, type FeedbackKind } from './analytics';
import { Icon } from './ui';

const WORDS = ['', 'Not helpful', 'Could be better', 'Okay', 'Helpful', 'Really helpful'];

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

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!score) return;
    setState('sending');
    setError('');
    try {
      await sendFeedback({ kind, id, ticket, score, comment });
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

  const shown = hover || score;
  return (
    <form className="feedback-card" onSubmit={submit}>
      <div className="feedback-head">
        <h3>{title}</h3>
        <p>{prompt}</p>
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
