/** Tests: the locked Live config and the safety rules in Ayuda's prompt. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { liveConnectConfig } from './live.js';

const NOW = new Date('2026-12-11T19:30:00Z');

test('voice sessions are audio-only with transcripts for on-screen captions and crisis checks', () => {
  const config = liveConnectConfig('Aoede', { now: NOW });
  assert.deepEqual(config.responseModalities, ['AUDIO']);
  assert.ok(config.inputAudioTranscription);
  assert.ok(config.outputAudioTranscription);
  assert.equal(typeof config.systemInstruction, 'string');
});

test('the voice prompt keeps safety boundaries and crisis referral', () => {
  const prompt = String(liveConnectConfig('Aoede', { now: NOW }).systemInstruction);
  assert.match(prompt, /not a therapist/);
  assert.match(prompt, /never claim to be human/);
  assert.match(prompt, /findahelpline\.com/);
  assert.match(prompt, /0800 678 678/);
  assert.match(prompt, /112/);
  assert.match(prompt, /Do not diagnose/);
});

test('find_counsellors is offered only when the directory has verified professionals', () => {
  const closed = liveConnectConfig('Aoede', { now: NOW, directoryOpen: false });
  assert.equal(closed.tools, undefined);
  assert.doesNotMatch(String(closed.systemInstruction), /find_counsellors/);
  assert.match(String(closed.systemInstruction), /never invent one/);

  const open = liveConnectConfig('Aoede', { now: NOW, directoryOpen: true });
  const names = open.tools?.flatMap((tool) => ('functionDeclarations' in tool ? tool.functionDeclarations ?? [] : []).map((f) => f.name));
  assert.deepEqual(names, ['find_counsellors']);
  assert.match(String(open.systemInstruction), /find_counsellors/);
});

test('each session prompt carries the date and time in Ghana', () => {
  const prompt = String(liveConnectConfig('Aoede', { now: NOW }).systemInstruction);
  assert.match(prompt, /Friday 11 December 2026, 19:30 in Ghana/);
  assert.match(prompt, /evening/);
});
