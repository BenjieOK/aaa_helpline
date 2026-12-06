/**
 * The on-device mood log. Check-ins are kept only in this browser
 * (localStorage) and are never sent to the server, except the parts the person
 * chooses to share (a check-in for Ayuda, or check-ins without notes for an AI
 * summary).
 */
import { sanitizeEntry, type MoodEntry } from '../shared/mood';

const STORAGE_KEY = 'aaa-mood-log';
const MAX_ENTRIES = 1000;

/** Reads the log, newest first. Ignores anything malformed or unknown. */
export function loadMoodLog(): MoodEntry[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((raw) => sanitizeEntry(raw, true))
      .filter((entry): entry is MoodEntry => entry !== null)
      .sort((a, b) => b.at.localeCompare(a.at));
  } catch {
    return [];
  }
}

export function saveMoodLog(entries: MoodEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch { /* storage full or private mode: the check-in still shows for this visit */ }
}
