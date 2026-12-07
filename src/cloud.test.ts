/** Tests: what check-in sync uploads, and how the device log and the backup are merged. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { MoodEntry } from '../shared/mood.js';
import { fromRow, mergeLogs, toRow } from './cloud.js';

const entry = (id: string, at: string, over: Partial<MoodEntry> = {}): MoodEntry => ({
  id, kind: 'emotion', value: 0.5, feelings: ['Calm'], triggers: ['Work'], at: new Date(at).toISOString(), ...over,
});

test('the private note is never uploaded', () => {
  const row = toRow(entry('a', '2026-12-01T10:00:00Z', { note: 'private', place: 'Home', face: 'calm' }));
  assert.equal('note' in row, false);
  assert.equal(JSON.stringify(row).includes('private'), false);
  assert.deepEqual(fromRow(row), entry('a', '2026-12-01T10:00:00Z', { place: 'Home', face: 'calm', note: undefined }));
});

test('rows from the backup are checked like any other input', () => {
  const row = { ...toRow(entry('b', '2026-12-01T10:00:00Z')), feelings: ['Calm', '<script>'], kind: 'emotion' as const };
  assert.deepEqual(fromRow(row)?.feelings, ['Calm']);
  assert.equal(fromRow({ ...row, value: 7 }), null);
});

test('first sync: everything on the device is uploaded and backup-only check-ins are added', () => {
  const local = [entry('l1', '2026-12-03T09:00:00Z', { note: 'mine' })];
  const remote = [entry('r1', '2026-12-02T09:00:00Z')];
  const { merged, upload, deleteRemote } = mergeLogs(local, remote, { synced: [], pendingDeletes: [] }, false);
  assert.deepEqual(merged.map((e) => e.id), ['l1', 'r1']);
  assert.deepEqual(upload.map((e) => e.id), ['l1']);
  assert.deepEqual(deleteRemote, []);
  assert.equal(merged[0].note, 'mine', 'the device copy (with its note) is kept');
});

test('a check-in deleted on another device is removed here', () => {
  const local = [entry('kept', '2026-12-03T09:00:00Z'), entry('gone', '2026-12-02T09:00:00Z')];
  const remote = [entry('kept', '2026-12-03T09:00:00Z')];
  const { merged, upload } = mergeLogs(local, remote, { synced: ['kept', 'gone'], pendingDeletes: [] }, false);
  assert.deepEqual(merged.map((e) => e.id), ['kept']);
  assert.deepEqual(upload, []);
});

test('an old check-in beyond a cut-off backup read is not mistaken for a delete', () => {
  const local = [entry('old', '2025-01-01T09:00:00Z')];
  const remote = [entry('new', '2026-12-03T09:00:00Z')];
  const { merged } = mergeLogs(local, remote, { synced: ['old', 'new'], pendingDeletes: [] }, true);
  assert.deepEqual(merged.map((e) => e.id), ['new', 'old']);
});

test('a delete made offline is sent on the next sync and not brought back', () => {
  const remote = [entry('x', '2026-12-03T09:00:00Z'), entry('y', '2026-12-02T09:00:00Z')];
  const local = [entry('y', '2026-12-02T09:00:00Z')];
  const { merged, deleteRemote } = mergeLogs(local, remote, { synced: ['x', 'y'], pendingDeletes: ['x'] }, false);
  assert.deepEqual(merged.map((e) => e.id), ['y']);
  assert.deepEqual(deleteRemote, ['x']);
});
