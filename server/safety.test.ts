/** Tests: crisis keyword routing and chat request validation. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CRISIS_RESPONSE, detectRisk, isCrisisMessage, parseChatMessages, RISK_RESPONSES } from './safety.js';

test('direct self-harm statements are routed to crisis support', () => {
  assert.equal(isCrisisMessage('I want to kill myself'), true);
  assert.equal(isCrisisMessage('I have been thinking about suicide'), true);
  assert.match(CRISIS_RESPONSE, /findahelpline\.com/);
  assert.match(CRISIS_RESPONSE, /not sent to the AI model/);
});

test('ordinary distress is not automatically treated as an emergency', () => {
  assert.equal(isCrisisMessage('I have been feeling anxious about work'), false);
});

test('many ways of expressing suicidal thoughts are caught, including curly apostrophes', () => {
  for (const text of [
    "I don’t want to live anymore", 'I want to die', 'everyone would be better off dead without me', 'I just want to end it all',
    "there's no reason to live", "I can't go on like this", "I can't keep myself safe tonight", 'thinking of taking my own life', 'kms',
    "I don't see the point. Everyone would be better off without me", 'how many paracetamol would it take', 'sometimes I wish I was dead',
  ]) assert.equal(detectRisk(text), 'suicide', text);
});

test('self-harm, harm to others, abuse and medical emergencies are told apart', () => {
  assert.equal(detectRisk('I have been cutting myself again'), 'self_harm');
  assert.equal(detectRisk("I'm going to hurt him when he gets home"), 'harm_to_others');
  assert.equal(detectRisk('My husband beats me when he is drunk'), 'abuse');
  assert.equal(detectRisk('I was raped last year'), 'abuse');
  assert.equal(detectRisk('I took too many pills an hour ago'), 'medical');
  assert.equal(detectRisk('I think I overdosed'), 'medical');
  assert.equal(detectRisk('I took 20 tablets an hour ago'), 'medical');
  assert.equal(detectRisk('I took all my sleeping pills'), 'medical');
});

test('common figures of speech do not trigger crisis support', () => {
  for (const text of [
    'This job is killing me', "I'm dying to see my sister", 'I killed it at the presentation', 'my feet hurt',
    "I don't want to hurt her feelings", 'kill them with kindness', 'I could die laughing', 'skills workshop',
    'I took 2 tablets for my headache', 'the team would be better off without this meeting', 'how many tablets should I take for a cold',
  ]) assert.equal(detectRisk(text), null, text);
});

test('every fixed reply points to a real person and says it bypassed the AI', () => {
  for (const [kind, reply] of Object.entries(RISK_RESPONSES)) {
    assert.match(reply, /112/, kind);
    assert.match(reply, /not sent to the AI model/, kind);
    assert.doesNotMatch(reply, /commit(?:ted)? suicide/i, kind);
  }
  assert.match(RISK_RESPONSES.abuse, /not your fault/);
  assert.match(RISK_RESPONSES.abuse, /DOVVSU/);
  assert.match(RISK_RESPONSES.medical, /193/);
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
