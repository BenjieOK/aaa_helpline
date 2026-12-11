import assert from 'node:assert/strict';
import test from 'node:test';
import { parseLastRating } from './rated';

test('a remembered rating is read back only when it is one we wrote', () => {
  assert.deepEqual(parseLastRating('{"score":4,"at":"2026-12-11T09:00:00.000Z"}'), { score: 4, at: '2026-12-11T09:00:00.000Z' });
  for (const bad of [null, '', 'nope', '{}', '{"score":0,"at":"2026-12-11"}', '{"score":6,"at":"2026-12-11"}', '{"score":2.5,"at":"2026-12-11"}', '{"score":3,"at":"soon"}', '{"score":3}']) {
    assert.equal(parseLastRating(bad), null, String(bad));
  }
});
