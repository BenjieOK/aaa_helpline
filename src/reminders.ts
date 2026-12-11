/**
 * Check-in reminders in the browser.
 *
 * Preferred: Web Push. The service worker (public/sw.js) subscribes, and the
 * server sends notifications on the schedule even when the app is closed.
 * Fallback: when push isn't available (an older browser, or the server has no
 * push keys) but notifications are, reminders fire from this page while it is
 * open (see useLocalReminders).
 *
 * iPhone and iPad only allow web notifications for apps added to the Home
 * Screen (iOS 16.4+), so the settings explain that step there.
 */
import { useCallback, useEffect, useState } from 'react';
import { checkInDue, DEFAULT_SCHEDULE, nextReminderAt, REMINDER_MESSAGES, snoozeUntil, type ContactChannel, type ContactPrefs, type ReminderSchedule } from '../shared/reminders';
import { clientId } from './analytics';
import { loadMoodLog } from './moodLog';

const SETTINGS_KEY = 'aaa-reminders';

export type ReminderSettings = Omit<ReminderSchedule, 'tzOffset'> & {
  enabled: boolean;
  /** 'push' = from the server, works when closed; 'local' = only while this page is open. */
  mode: 'push' | 'local';
  endpoint?: string;
};

export const DEFAULT_REMINDERS: ReminderSettings = { ...DEFAULT_SCHEDULE, enabled: false, mode: 'push' };

export function loadReminderSettings(): ReminderSettings {
  try {
    return { ...DEFAULT_REMINDERS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') as Partial<ReminderSettings> };
  } catch {
    return DEFAULT_REMINDERS;
  }
}

function saveReminderSettings(settings: ReminderSettings): void {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* private mode */ }
}

export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;
const pushSupported = () => notificationsSupported() && 'serviceWorker' in navigator && 'PushManager' in window;

/** iPhone/iPad Safari outside a Home Screen app, where web notifications aren't allowed. */
export function needsHomeScreen(): boolean {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  return ios && !standalone;
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
  return result;
}

/**
 * Turns reminders on (or updates the schedule). Asks for notification
 * permission, then tries Web Push and falls back to in-page reminders.
 * Returns the saved settings and when the next reminder is due.
 */
export async function enableReminders(schedule: Omit<ReminderSchedule, 'tzOffset'>): Promise<{ settings: ReminderSettings; nextAt: number }> {
  if (!notificationsSupported()) throw new Error("This browser doesn't support notifications.");
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications are blocked. Allow them for this site in your browser or phone settings, then try again.');

  const full: ReminderSchedule = { ...schedule, tzOffset: new Date().getTimezoneOffset() };
  if (pushSupported()) {
    const config = await fetch('/api/reminders/config').then((r) => r.json() as Promise<{ enabled: boolean; publicKey: string | null }>).catch(() => null);
    if (config?.enabled && config.publicKey) {
      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ToBytes(config.publicKey) });
      const { nextAt } = await post<{ nextAt: number }>('/api/reminders', { subscription: subscription.toJSON(), schedule: full });
      const settings: ReminderSettings = { ...schedule, enabled: true, mode: 'push', endpoint: subscription.endpoint };
      saveReminderSettings(settings);
      return { settings, nextAt };
    }
  }
  const settings: ReminderSettings = { ...schedule, enabled: true, mode: 'local' };
  saveReminderSettings(settings);
  return { settings, nextAt: nextReminderAt(full, Date.now()) };
}

/** Turns reminders off here and on the server. */
export async function disableReminders(current: ReminderSettings): Promise<ReminderSettings> {
  if (current.endpoint) await post('/api/reminders/remove', { endpoint: current.endpoint }).catch(() => undefined);
  if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration('/sw.js');
    await (await registration?.pushManager.getSubscription())?.unsubscribe().catch(() => undefined);
  }
  const settings: ReminderSettings = { ...current, enabled: false, endpoint: undefined };
  saveReminderSettings(settings);
  return settings;
}

/** Shows a test notification now (through the server for push, directly otherwise). */
export async function testReminder(settings: ReminderSettings): Promise<void> {
  if (settings.mode === 'push' && settings.endpoint) {
    await post('/api/reminders/test', { endpoint: settings.endpoint });
    return;
  }
  await showLocalNotification('Reminders are on. This is how they will look.');
}

/** The same words as the in-app banner and the server's push (public/sw.js has the buttons too). */
const NOTIFICATION_TITLE = 'Time for your check-in';
const NOTIFICATION_ACTIONS = [{ action: 'checkin', title: 'Check in' }, { action: 'later', title: 'Later' }];

async function showLocalNotification(body: string): Promise<void> {
  const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.register('/sw.js').catch(() => null) : null;
  const options = { body, icon: '/icon-192.png', badge: '/badge-96.png', tag: 'mood-checkin', data: { url: '/mood?checkin' } };
  if (registration) await registration.showNotification(NOTIFICATION_TITLE, { ...options, actions: NOTIFICATION_ACTIONS } as NotificationOptions);
  else new Notification(NOTIFICATION_TITLE, options);
}

/** In-page reminders for the 'local' mode: fire on schedule while the app is open. */
export function useLocalReminders(settings: ReminderSettings): void {
  useEffect(() => {
    if (!settings.enabled || settings.mode !== 'local' || !notificationsSupported() || Notification.permission !== 'granted') return;
    let timer = 0;
    let count = 0;
    const schedule = (): void => {
      const full = { ...settings, tzOffset: new Date().getTimezoneOffset() };
      const wait = Math.min(nextReminderAt(full, Date.now()) - Date.now(), 2 ** 31 - 1);
      timer = window.setTimeout(() => {
        void showLocalNotification(REMINDER_MESSAGES[count++ % REMINDER_MESSAGES.length]).catch(() => undefined);
        schedule();
      }, wait);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [settings]);
}

const SNOOZE_KEY = 'aaa-checkin-snooze';

const readSnooze = (): number => {
  try { return Number(localStorage.getItem(SNOOZE_KEY)) || 0; } catch { return 0; }
};

/**
 * The in-app reminder: true when a check-in is due (see checkInDue), checked
 * every minute, when the app comes back into view and whenever `lastCheckInAt`
 * changes. Works without notification permission, so it also covers iPhones
 * that haven't added the app to the Home Screen. `later` hides it until the
 * next reminder time.
 */
export function useCheckInNudge(lastCheckInAt?: number | null): { due: boolean; message: string; later: () => void } {
  const [due, setDue] = useState(false);
  const check = useCallback(() => {
    const settings = loadReminderSettings();
    const latest = lastCheckInAt !== undefined ? lastCheckInAt : (() => {
      const newest = loadMoodLog()[0];
      return newest ? Date.parse(newest.at) : null;
    })();
    setDue(checkInDue({
      schedule: settings.enabled ? settings : null,
      tzOffset: new Date().getTimezoneOffset(),
      lastCheckInAt: latest,
      now: Date.now(),
      snoozedUntil: readSnooze(),
    }));
  }, [lastCheckInAt]);

  useEffect(() => {
    check();
    const timer = window.setInterval(check, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    window.addEventListener('storage', check);
    window.addEventListener('aaa-checkin-nudge', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
      window.removeEventListener('storage', check);
      window.removeEventListener('aaa-checkin-nudge', check);
    };
  }, [check]);

  const later = useCallback(() => {
    const settings = loadReminderSettings();
    const until = snoozeUntil(settings.enabled ? settings : null, new Date().getTimezoneOffset(), Date.now());
    try { localStorage.setItem(SNOOZE_KEY, String(until)); } catch { /* private mode: hidden for this visit only */ }
    setDue(false);
    // Tell the other reminder on the page (Mood or Talk) to hide too.
    window.dispatchEvent(new Event('aaa-checkin-nudge'));
  }, []);

  // "Later" on a notification (public/sw.js) snoozes the in-app reminder too.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => { if ((event.data as { type?: string } | null)?.type === 'checkin-later') later(); };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [later]);

  const hour = new Date().getHours();
  return { due, message: REMINDER_MESSAGES[hour % REMINDER_MESSAGES.length], later };
}

/* ── Email and WhatsApp reminders ──────────────────────────────────────────── */

/** What this device knows about its email and WhatsApp reminders. */
export type ContactState = {
  /** 'pending': email sent, waiting for Confirm. 'on': confirmed here. */
  status: 'pending' | 'on';
  /** Masked once on ("be***@gmail.com"); the typed address while pending. */
  address: string;
  prefs: Omit<ContactPrefs, 'tzOffset'>;
  /** Lets this device stop them. Only known once confirmed on this device. */
  stopToken?: string;
};
export type ContactStates = Partial<Record<ContactChannel, ContactState>>;

const CONTACTS_KEY = 'aaa-reminder-contacts';
export const CONTACTS_EVENT = 'aaa-reminder-contacts';

export function loadContactStates(): ContactStates {
  try { return JSON.parse(localStorage.getItem(CONTACTS_KEY) || '{}') as ContactStates; } catch { return {}; }
}

export function saveContactState(channel: ContactChannel, state: ContactState | null): ContactStates {
  const next = { ...loadContactStates() };
  if (state) next[channel] = state;
  else delete next[channel];
  try { localStorage.setItem(CONTACTS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  window.dispatchEvent(new Event(CONTACTS_EVENT));
  return next;
}

export type ReminderChannels = { push: boolean; email: boolean; whatsapp: boolean };

/** Which reminder channels this server offers. */
export async function reminderChannels(): Promise<ReminderChannels> {
  const config = await fetch('/api/reminders/config').then((r) => r.json() as Promise<{ enabled?: boolean; email?: boolean; whatsapp?: boolean }>).catch(() => null);
  return { push: Boolean(config?.enabled), email: Boolean(config?.email), whatsapp: Boolean(config?.whatsapp) };
}

const withZone = (prefs: Omit<ContactPrefs, 'tzOffset'>): ContactPrefs => ({ ...prefs, tzOffset: new Date().getTimezoneOffset() });

/** Email: sends the Confirm email. Nothing starts until the link in it is pressed. */
export async function requestEmailReminders(address: string, prefs: Omit<ContactPrefs, 'tzOffset'>): Promise<void> {
  await post('/api/reminders/contact', { channel: 'email', address, prefs: withZone(prefs), clientId: clientId() });
  saveContactState('email', { status: 'pending', address: address.trim().toLowerCase(), prefs });
}

/** WhatsApp step 1: sends a 6-digit code to the number. Returns the token for step 2. */
export async function requestWhatsAppCode(phone: string, prefs: Omit<ContactPrefs, 'tzOffset'>): Promise<{ token: string; address: string }> {
  return post<{ token: string; address: string }>('/api/reminders/contact', { channel: 'whatsapp', address: phone, prefs: withZone(prefs), clientId: clientId() });
}

type Confirmed = { channel: ContactChannel; address: string; prefs: Omit<ContactPrefs, 'tzOffset'>; stopToken: string };

const remember = (result: Confirmed) => saveContactState(result.channel, { status: 'on', address: result.address, prefs: result.prefs, stopToken: result.stopToken });

/** WhatsApp step 2: checks the code and turns the reminders on. */
export async function verifyWhatsAppCode(token: string, code: string): Promise<Confirmed> {
  const result = await post<Confirmed>('/api/reminders/contact/verify', { token, code });
  remember(result);
  return result;
}

/** The Confirm button on the page the email links to. */
export async function confirmEmailReminders(token: string): Promise<Confirmed> {
  const result = await post<Confirmed>('/api/reminders/contact/confirm', { token });
  remember(result);
  return result;
}

/** Stops email or WhatsApp reminders (with the token from confirming, or from a Stop link). */
export async function stopContactReminders(token: string): Promise<ContactChannel> {
  const { channel } = await post<{ channel: ContactChannel }>('/api/reminders/contact/stop', { token });
  const known = loadContactStates()[channel];
  if (known?.stopToken === token || !known?.stopToken) saveContactState(channel, null);
  return channel;
}
