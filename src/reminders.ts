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
import { useEffect } from 'react';
import { DEFAULT_SCHEDULE, nextReminderAt, REMINDER_MESSAGES, type ReminderSchedule } from '../shared/reminders';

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

async function showLocalNotification(body: string): Promise<void> {
  const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.register('/sw.js').catch(() => null) : null;
  const options = { body, icon: '/icon-192.png', badge: '/badge-96.png', tag: 'mood-checkin', data: { url: '/mood' } };
  if (registration) await registration.showNotification('Mood check-in', options);
  else new Notification('Mood check-in', options);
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
