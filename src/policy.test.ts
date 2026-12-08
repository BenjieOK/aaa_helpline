import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEGAL } from '../shared/brand.js';
import { POLICY_FOOTER, POLICY_SECTIONS, POLICY_SUMMARY, type PolicyBlock } from '../shared/policy.js';

const text = (blocks: PolicyBlock[]) => blocks.map((block) => (typeof block === 'string' ? block : block.list.join(' '))).join(' ');
const all = [...POLICY_SUMMARY, ...POLICY_SECTIONS.map((s) => `${s.heading} ${text(s.blocks)}`)].join(' ');
const section = (id: string) => {
  const found = POLICY_SECTIONS.find((s) => s.id === id);
  assert.ok(found, `section ${id}`);
  return text(found.blocks);
};

test('sections are numbered in order with unique ids and some content', () => {
  assert.equal(new Set(POLICY_SECTIONS.map((s) => s.id)).size, POLICY_SECTIONS.length);
  POLICY_SECTIONS.forEach((s, i) => {
    assert.ok(s.heading.startsWith(`${i + 1}. `), s.heading);
    assert.ok(s.blocks.length > 0, s.id);
  });
});

test('the policy is clear about emergencies and what Ayuda is not', () => {
  assert.match(all, /112/);
  assert.match(all, /0800 678 678/);
  assert.match(all, /not counselling, therapy, medical care or treatment/);
  assert.match(all, /not a crisis or emergency service/);
  assert.match(all, /cannot call, alert or send anyone/);
  assert.match(all, /no person watches conversations/);
});

test('the policy states the minimum age and the governing law', () => {
  assert.match(all, new RegExp(`${LEGAL.minimumAge}\\+`));
  assert.match(all, /parent or guardian/);
  assert.match(all, /Ghana/);
  assert.match(all, /Data Protection Act/);
});

test('the liability limit keeps the protections the law does not allow us to remove', () => {
  const liability = section('liability');
  assert.match(liability, /GH₵100/);
  assert.match(liability, /death or personal injury/);
  assert.match(liability, /fraud/);
});

test('the footer carries the policy version and effective date', () => {
  assert.match(POLICY_FOOTER, new RegExp(`Version ${LEGAL.policyVersion}`));
  assert.match(POLICY_FOOTER, new RegExp(LEGAL.policyEffective));
});
