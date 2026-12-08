import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendCaption, captionTail, greetingNote, TOPICS, type Caption } from './liveText.js';

const ids = () => {
  let next = 1;
  return () => next++;
};

test('chunks join the open turn of the same speaker', () => {
  const id = ids();
  let captions: Caption[] = [];
  captions = appendCaption(captions, 'assistant', 'Hello', false, id);
  captions = appendCaption(captions, 'assistant', ' there,', true, id);
  captions = appendCaption(captions, 'assistant', ' how are you?', true, id);
  assert.deepEqual(captions, [{ id: 1, role: 'assistant', text: 'Hello there, how are you?' }]);
});

test('a closed turn starts a new caption even for the same speaker', () => {
  // The bug this fixes: captions got stuck on the first sentences because
  // every later chunk from Ayuda was glued onto the first caption forever.
  const id = ids();
  let captions: Caption[] = [];
  captions = appendCaption(captions, 'assistant', 'First answer.', false, id);
  captions = appendCaption(captions, 'assistant', 'Second answer.', false, id);
  assert.equal(captions.length, 2);
  assert.equal(captions[1].text, 'Second answer.');
});

test('a change of speaker always starts a new caption', () => {
  const id = ids();
  let captions: Caption[] = [];
  captions = appendCaption(captions, 'user', 'I feel tired', false, id);
  captions = appendCaption(captions, 'assistant', 'That sounds hard.', true, id);
  assert.deepEqual(captions.map((c) => c.role), ['user', 'assistant']);
});

test('empty and whitespace-only chunks are ignored, and leading space is trimmed', () => {
  const id = ids();
  let captions: Caption[] = [];
  captions = appendCaption(captions, 'user', '', false, id);
  captions = appendCaption(captions, 'user', '   ', false, id);
  assert.equal(captions.length, 0);
  captions = appendCaption(captions, 'user', '  Hi', false, id);
  assert.equal(captions[0].text, 'Hi');
});

test('chunks that split a word are joined without an extra space', () => {
  const id = ids();
  let captions = appendCaption([], 'assistant', 'Some', false, id);
  captions = appendCaption(captions, 'assistant', 'times', true, id);
  assert.equal(captions[0].text, 'Sometimes');
});

test('the transcript keeps only the most recent captions', () => {
  const id = ids();
  let captions: Caption[] = [];
  for (let i = 0; i < 10; i++) captions = appendCaption(captions, i % 2 ? 'user' : 'assistant', `line ${i}`, false, id, 4);
  assert.equal(captions.length, 4);
  assert.equal(captions[0].text, 'line 6');
  assert.equal(captions.at(-1)?.text, 'line 9');
});

test('captionTail shows the latest words of a long caption', () => {
  assert.equal(captionTail('Short and sweet.'), 'Short and sweet.');
  const long = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
  const tail = captionTail(long, 50);
  assert.ok(tail.startsWith('…'));
  assert.ok(tail.endsWith('word59'), 'ends with the newest word');
  assert.ok(tail.length <= 51);
  assert.match(tail, /^…word\d+ /, 'starts at a whole word');
  assert.equal(captionTail('  lots   of\n space  '), 'lots of space');
});

test('greetingNote asks Ayuda to greet, and mentions a check-in or topic', () => {
  const plain = greetingNote();
  assert.match(plain, /^\(The caller has just connected\./);
  assert.match(plain, /Please greet them now\.\)$/);

  const checkIn = greetingNote({ checkIn: 'They feel Low, tagged work' });
  assert.match(checkIn, /They feel Low, tagged work\./);
  assert.match(checkIn, /gently mention their check-in/);

  const topic = greetingNote({ topic: 'sleep' });
  assert.match(topic, /"Can't sleep"/);
  assert.match(topic, /without assuming any details/);

  assert.match(greetingNote({ topic: 'counsellor' }), /find_counsellors/);
  assert.equal(greetingNote({ topic: 'not-a-topic' }), plain, 'unknown topics are ignored');
});

test('topics have unique ids and a label, icon and note', () => {
  assert.equal(new Set(TOPICS.map((t) => t.id)).size, TOPICS.length);
  for (const t of TOPICS) assert.ok(t.label && t.icon && t.note, t.id);
});
