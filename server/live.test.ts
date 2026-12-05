/** Tests: the locked Live config and the safety rules in Ayuda's prompt. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { liveConnectConfig, VOICE_SYSTEM_PROMPT } from './live.js';

test('voice sessions are audio-only with transcripts for on-screen captions and crisis checks', () => {
  const config = liveConnectConfig();
  assert.deepEqual(config.responseModalities, ['AUDIO']);
  assert.ok(config.inputAudioTranscription);
  assert.ok(config.outputAudioTranscription);
  assert.equal(config.systemInstruction, VOICE_SYSTEM_PROMPT);
});

test('the voice prompt keeps safety boundaries and crisis referral', () => {
  assert.match(VOICE_SYSTEM_PROMPT, /not a therapist/);
  assert.match(VOICE_SYSTEM_PROMPT, /never claim to be human/);
  assert.match(VOICE_SYSTEM_PROMPT, /findahelpline\.com/);
  assert.match(VOICE_SYSTEM_PROMPT, /0800 678 678/);
  assert.match(VOICE_SYSTEM_PROMPT, /112/);
  assert.match(VOICE_SYSTEM_PROMPT, /Do not diagnose/);
});
