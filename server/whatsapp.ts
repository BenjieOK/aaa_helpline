/**
 * WhatsApp reminders through WAHA (WhatsApp HTTP API, https://waha.devlike.pro),
 * a self-hosted service that runs a WhatsApp Web session for one phone number
 * and lets this server send messages from it. It costs nothing per message.
 *
 * IMPORTANT: WAHA is not an official WhatsApp product. It works by acting as
 * WhatsApp Web, which WhatsApp's terms don't allow for automated messaging, so
 * the number it uses can be banned at any time. To keep the risk low:
 *   - use a dedicated number (never the main helpline or a personal number);
 *   - message only people who asked for it and entered the code we sent them;
 *   - keep volume low and spaced out (see WAHA_GAP_MS and WAHA_DAILY_LIMIT);
 *   - never rely on WhatsApp alone: the app's in-app and email reminders still work.
 * The official, paid route is the Meta WhatsApp Cloud API (utility templates).
 *
 * Setup (see docs/WHATSAPP.md):
 *   WAHA_URL       where WAHA runs, e.g. https://waha.example.org (no trailing slash)
 *   WAHA_API_KEY   the WAHA_API_KEY you started WAHA with (sent as X-Api-Key)
 *   WAHA_SESSION   the WAHA session name (default "default")
 *   WAHA_GAP_MS    minimum gap between messages (default 5000; a random 0–3 s is added)
 *   WAHA_DAILY_LIMIT  most messages per day from this server (default 150)
 */

export const whatsappEnabled = () => Boolean(process.env.WAHA_URL && process.env.WAHA_API_KEY);

export class WhatsAppError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

const gapMs = () => Math.max(1000, Number(process.env.WAHA_GAP_MS) || 5000);
const dailyLimit = () => Math.max(1, Number(process.env.WAHA_DAILY_LIMIT) || 150);

/** WhatsApp chat id for international digits: 233241234567 → 233241234567@c.us */
export const chatIdFor = (digits: string) => `${digits}@c.us`;

let queue: Promise<unknown> = Promise.resolve();
let lastSentAt = 0;
let day = '';
let sentToday = 0;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Test hook: resets the pacing and daily count. */
export function resetWhatsAppPacing(): void {
  queue = Promise.resolve();
  lastSentAt = 0;
  day = '';
  sentToday = 0;
}

/**
 * Sends one text message. Messages go out one at a time, at least WAHA_GAP_MS
 * apart (plus a little randomness, so they don't look machine-timed), and no
 * more than WAHA_DAILY_LIMIT a day.
 */
export function sendWhatsApp(digits: string, text: string, options: { fetchImpl?: typeof fetch; gap?: number } = {}): Promise<void> {
  const run = async () => {
    if (!whatsappEnabled()) throw new WhatsAppError('WhatsApp is not set up on this server.');
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) { day = today; sentToday = 0; }
    if (sentToday >= dailyLimit()) throw new WhatsAppError('Daily WhatsApp limit reached.');

    const gap = options.gap ?? gapMs() + Math.floor(Math.random() * 3000);
    const waitFor = lastSentAt + gap - Date.now();
    if (waitFor > 0) await wait(waitFor);

    const base = process.env.WAHA_URL!.replace(/\/$/, '');
    const response = await (options.fetchImpl ?? fetch)(`${base}/api/sendText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': process.env.WAHA_API_KEY! },
      body: JSON.stringify({ session: process.env.WAHA_SESSION || 'default', chatId: chatIdFor(digits), text, linkPreview: false }),
      signal: AbortSignal.timeout(20_000),
    });
    lastSentAt = Date.now();
    if (!response.ok) throw new WhatsAppError(`WAHA send failed (${response.status}).`, response.status);
    sentToday += 1;
  };
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

/** Whether the WAHA session is connected and ready to send. Null if WAHA can't be reached. */
export async function whatsappStatus(fetchImpl: typeof fetch = fetch): Promise<'ready' | 'not_ready' | null> {
  if (!whatsappEnabled()) return null;
  try {
    const base = process.env.WAHA_URL!.replace(/\/$/, '');
    const response = await fetchImpl(`${base}/api/sessions/${encodeURIComponent(process.env.WAHA_SESSION || 'default')}`, {
      headers: { 'X-Api-Key': process.env.WAHA_API_KEY! },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return 'not_ready';
    const session = await response.json() as { status?: string };
    return session.status === 'WORKING' ? 'ready' : 'not_ready';
  } catch {
    return null;
  }
}
