/**
 * /reminders: opened from links in reminder emails and WhatsApp messages.
 *   ?confirm=<token>  turns email reminders on (the double opt-in link)
 *   ?stop=<token>     stops email or WhatsApp reminders
 * Both act only when the person presses the button, so email link scanners
 * that open every link can't confirm or stop anything.
 */
import { useState } from 'react';
import { BRAND } from '../shared/brand';
import { minuteLabel, type ContactChannel } from '../shared/reminders';
import { confirmEmailReminders, stopContactReminders } from './reminders';
import { Icon, LogoLockup, ThemeToggle } from './ui';

type Done = { kind: 'confirmed'; address: string; what: string } | { kind: 'stopped'; channel: ContactChannel };

export function ReminderLinkPage() {
  const params = new URLSearchParams(window.location.search);
  const confirmToken = params.get('confirm');
  const stopToken = params.get('stop');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Done | null>(null);

  const run = async (action: () => Promise<Done>) => {
    setBusy(true);
    setError('');
    try { setDone(await action()); } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'That did not work. Please try again.');
    } finally { setBusy(false); }
  };

  const confirm = () => run(async () => {
    const result = await confirmEmailReminders(confirmToken!);
    const what = [result.prefs.daily ? `a check-in reminder every day at ${minuteLabel(result.prefs.dailyMinute)}` : '', result.prefs.weekly ? 'a summary on Sunday evenings' : '']
      .filter(Boolean).join(' and ');
    return { kind: 'confirmed', address: result.address, what };
  });
  const stop = () => run(async () => ({ kind: 'stopped', channel: await stopContactReminders(stopToken!) }));

  return (
    <div className="rate-page">
      <header className="site-header">
        <LogoLockup />
        <ThemeToggle />
      </header>
      <main className="rate-main">
        <section className="rate-card">
          {done?.kind === 'confirmed' ? (
            <>
              <span className="rate-done"><Icon>mark_email_read</Icon></span>
              <h1>Reminders are on</h1>
              <p>We'll email <strong>{done.address}</strong> {done.what}. Every email has a link to stop.</p>
              <a className="call-button" href="/mood?checkin"><Icon>mood</Icon> Check in now</a>
            </>
          ) : done?.kind === 'stopped' ? (
            <>
              <span className="rate-done"><Icon>notifications_off</Icon></span>
              <h1>Reminders stopped</h1>
              <p>We won't send you any more {done.channel === 'email' ? 'emails' : 'WhatsApp messages'} about check-ins, and we've deleted your {done.channel === 'email' ? 'email address' : 'number'} from our reminder list.</p>
              <a className="call-button" href="/"><Icon>home</Icon> Back to {BRAND.product}</a>
            </>
          ) : confirmToken ? (
            <>
              <span className="eyebrow">{BRAND.product.toUpperCase()}</span>
              <h1>Turn on email reminders?</h1>
              <p>You asked for check-in reminders by email. Press the button to start them. You can stop at any time.</p>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button type="button" className="call-button" disabled={busy} onClick={() => void confirm()}>
                <Icon>check</Icon> {busy ? 'Turning on…' : 'Confirm reminders'}
              </button>
            </>
          ) : stopToken ? (
            <>
              <span className="eyebrow">{BRAND.product.toUpperCase()}</span>
              <h1>Stop check-in reminders?</h1>
              <p>We'll stop sending reminders and summaries here and delete this address from our reminder list. Reminders on your device, if any, aren't affected.</p>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button type="button" className="call-button" disabled={busy} onClick={() => void stop()}>
                <Icon>notifications_off</Icon> {busy ? 'Stopping…' : 'Yes, stop them'}
              </button>
              <p className="rate-keep"><a href="/">No, keep them</a></p>
            </>
          ) : (
            <>
              <h1>This link isn't complete</h1>
              <p>Please open the link from your email or WhatsApp message again, or change your reminders in the app.</p>
              <a className="call-button" href="/mood?sheet=reminders"><Icon>notifications</Icon> Reminder settings</a>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
