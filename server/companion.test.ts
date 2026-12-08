import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textInstructions, voiceInstructions } from './companion.js';

const prompts = { voice: voiceInstructions(), text: textInstructions() };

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

test('only the voice prompt mentions the find_counsellors tool', () => {
  assert.match(prompts.voice, /find_counsellors/);
  assert.doesNotMatch(prompts.text, /find_counsellors/);
  assert.match(prompts.text, /counsellor directory in this app/);
});
