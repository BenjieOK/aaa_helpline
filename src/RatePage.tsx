/**
 * /rate: opened from the 1–5 links in the session email. The score from the
 * link is pre-selected; the rating is saved only when the person presses Send,
 * so email link scanners can't submit ratings by visiting the link.
 */
import { useState, type FormEvent } from 'react';
import { BRAND, COMPANION_NAME } from '../shared/brand';
import { Icon, LogoLockup, ThemeToggle } from './ui';

const LABELS = ['', 'Not helpful', 'A little helpful', 'Somewhat helpful', 'Helpful', 'Very helpful'];

/** Star rating with an optional comment, posted to /api/ratings with the token from the link. */
export function RatePage() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('t') ?? '';
  const initial = Number(params.get('s'));
  const [score, setScore] = useState(initial >= 1 && initial <= 5 ? initial : 0);
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'saved'>('idle');
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setState('sending');
    setError('');
    try {
      const response = await fetch('/api/ratings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, score, comment: comment || undefined }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || 'Your rating could not be saved.');
      setState('saved');
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Your rating could not be saved.');
      setState('idle');
    }
  };

  return (
    <div className="rate-page">
      <header className="site-header">
        <LogoLockup />
        <ThemeToggle />
      </header>
      <main className="rate-main">
        <section className="rate-card">
          {!token ? (
            <>
              <h1>This link isn't complete</h1>
              <p>Please open the rating link from your session email again.</p>
            </>
          ) : state === 'saved' ? (
            <>
              <span className="rate-done"><Icon>favorite</Icon></span>
              <h1>Thank you</h1>
              <p>Your feedback helps us make {COMPANION_NAME} kinder and more useful.</p>
              <a className="call-button" href="/talk"><Icon>call</Icon> Talk to {COMPANION_NAME} again</a>
            </>
          ) : (
            <form onSubmit={submit}>
              <span className="eyebrow">{BRAND.product.toUpperCase()}</span>
              <h1>How helpful was your session with {COMPANION_NAME}?</h1>
              <div className="rate-scale" role="radiogroup" aria-label="Rating from 1 to 5">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={score === value}
                    aria-label={`${value}: ${LABELS[value]}`}
                    className={score >= value ? 'is-on' : ''}
                    onClick={() => setScore(value)}
                  >
                    <Icon>star</Icon>
                  </button>
                ))}
              </div>
              <p className="rate-label">{score ? LABELS[score] : 'Choose a rating'}</p>
              <label htmlFor="rate-comment">Anything you'd like to tell us? <span>(optional)</span></label>
              <textarea
                id="rate-comment"
                rows={4}
                maxLength={1000}
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder="What helped, or what could be better? Please don't include names or contact details."
              />
              {error && <p className="form-error" role="alert">{error}</p>}
              <button className="call-button" type="submit" disabled={!score || state === 'sending'}>
                {state === 'sending' ? 'Sending…' : 'Send feedback'}
              </button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
