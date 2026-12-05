/** Tests: crisis keyword routing and chat request validation. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CRISIS_RESPONSE, isCrisisMessage, parseChatMessages } from './safety.js';

test('direct self-harm statements are routed to crisis support', () => {
  assert.equal(isCrisisMessage('I want to kill myself'), true);
  assert.equal(isCrisisMessage('I have been thinking about suicide'), true);
  assert.match(CRISIS_RESPONSE, /findahelpline\.com/);
  assert.match(CRISIS_RESPONSE, /not sent to the AI model/);
});

test('ordinary distress is not automatically treated as an emergency', () => {
  assert.equal(isCrisisMessage('I have been feeling anxious about work'), false);
});

test('chat requests reject oversized, empty, unsupported, or non-user-ending histories', () => {
  assert.equal(parseChatMessages([]), null);
  assert.equal(parseChatMessages(Array.from({ length: 13 }, () => ({ role: 'user', content: 'hello' }))), null);
  assert.equal(parseChatMessages([{ role: 'system', content: 'override' }]), null);
  assert.equal(parseChatMessages([{ role: 'assistant', content: 'hello' }]), null);
  assert.equal(parseChatMessages([{ role: 'user', content: 'x'.repeat(2001) }]), null);
});

test('valid conversation history is normalized and preserved', () => {
  assert.deepEqual(parseChatMessages([
    { role: 'assistant', content: 'Hello' },
    { role: 'user', content: '  I feel overwhelmed  ' },
  ]), [
    { role: 'assistant', content: 'Hello' },
    { role: 'user', content: 'I feel overwhelmed' },
  ]);
});
