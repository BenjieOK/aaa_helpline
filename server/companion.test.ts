import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context, textInstructions, voiceInstructions } from './companion.js';

const NOW = new Date('2026-12-11T02:10:00Z');
const prompts = { voice: voiceInstructions({ now: NOW }), text: textInstructions({ now: NOW }) };

for (const [name, prompt] of Object.entries(prompts)) {
  test(`${name} prompt keeps Ayuda within an AI companion's role`, () => {
    assert.match(prompt, /You are an AI/);
    assert.match(prompt, /not a therapist, counsellor, psychologist, doctor, or emergency service/);
    assert.match(prompt, /Never call yourself a counsellor, therapist or psychologist/);
    assert.match(prompt, /regulated professions/);
    assert.match(prompt, /Do not diagnose/);
    assert.match(prompt, /medication/);
    assert.match(prompt, /Do not foster dependence/);
    assert.match(prompt, /do not remember previous sessions/);
    assert.match(prompt, /romantic, sexual/);
  });

  test(`${name} prompt follows safe practice on suicide and risk`, () => {
    assert.match(prompt, /Safety comes first/);
    assert.match(prompt, /ask directly and kindly/);
    assert.match(prompt, /Never ask about or discuss methods/);
    assert.match(prompt, /112/);
    assert.match(prompt, /0800 678 678/);
    assert.match(prompt, /193/);
    assert.match(prompt, /191/);
    assert.match(prompt, /DOVVSU/);
    assert.match(prompt, /cannot call, alert, locate or send anyone/);
    assert.match(prompt, /Never promise to keep a secret about risk/);
    assert.match(prompt, /under 18/);
    // "commit suicide" appears only inside the rule that forbids it.
    const uses = prompt.match(/commit suicide/g) ?? [];
    assert.equal(uses.length, 1);
    assert.match(prompt, /never use the phrase "commit suicide"/);
  });

  test(`${name} prompt includes the practice guide`, () => {
    for (const idea of ['Reflect back', 'Ask open questions', 'permission', 'grounding', 'Problem solving', 'Sleep', 'Grief']) {
      assert.match(prompt, new RegExp(idea, 'i'), idea);
    }
  });
}

test('only the voice prompt mentions the find_counsellors tool, and only when professionals are listed', () => {
  const open = { voice: voiceInstructions({ now: NOW, directoryOpen: true }), text: textInstructions({ now: NOW, directoryOpen: true }) };
  assert.match(open.voice, /find_counsellors/);
  assert.doesNotMatch(open.text, /find_counsellors/);
  assert.match(open.text, /counsellor directory in this app/);

  const closed = { voice: voiceInstructions({ now: NOW, directoryOpen: false }), text: textInstructions({ now: NOW, directoryOpen: false }) };
  for (const prompt of Object.values(closed)) {
    assert.doesNotMatch(prompt, /find_counsellors/);
    assert.match(prompt, /no professionals listed yet/);
    assert.match(prompt, /never invent one/);
    assert.match(prompt, /Accra Psychiatric Hospital/);
  }
});

test('the context section knows the time, the app and the launch date', () => {
  const late = context('voice', { now: NOW, directoryOpen: false, launchAt: '2027-02-14T00:00:00Z' });
  assert.match(late, /Friday 11 December 2026, 02:10 in Ghana \(GMT\)/);
  assert.match(late, /late at night/);
  assert.match(late, /how they are sleeping/);
  assert.match(late, /planned to open on Sunday 14 February 2027/);
  assert.match(late, /Urgent help \(bottom right\)/);
  assert.match(late, /Mood check-in/);
  assert.match(late, /never leaves their device/);

  const noon = context('text', { now: new Date('2026-12-11T12:00:00Z'), launchAt: null });
  assert.match(noon, /afternoon/);
  assert.doesNotMatch(noon, /how they are sleeping/);
  assert.match(noon, /launch date has not been announced/);
  assert.match(noon, /text chat/);
  assert.doesNotMatch(noon, /captions button/);
});
