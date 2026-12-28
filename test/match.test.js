import { test } from 'node:test';
import assert from 'node:assert/strict';
import { match } from '../src/match.js';

const slip = (name, street) => ({ name, street });
const text = t => ({ text: t, ocr: false });

test('matches across order, case and abbreviations', () => {
  const r = match([slip('Nathan   Brown', '2324 Eggleston Road'), slip('Susan Madison', '2665 N. Victoria St')],
    [text('SUSAN MADISON 2665 N VICTORIA STREET'), text('NATHAN BROWN 2324 EGGLESTON RD')]);
  assert.deepEqual(r.map(x => x.label), [1, 0]);
});
test('a different house number never matches', () => {
  assert.equal(match([slip('Ann Lee', '12 Main St')], [text('ANN LEE 112 MAIN ST')])[0].label, null);
});
test('one OCR error is accepted and flagged', () => {
  const r = match([slip('Nanii Milani', '3476 Milburn Ave')], [{ text: 'NANI MILANI 3476 MILBURN AVE', ocr: true }]);
  assert.equal(r[0].label, 0); assert.ok(r[0].note);
});
test('two orders for one person get one label each and are flagged', () => {
  const s = slip('Ann Lee', '12 Main St');
  const r = match([s, s], [text('ANN LEE 12 MAIN ST'), text('ANN LEE 12 MAIN ST')]);
  assert.deepEqual(r.map(x => x.label), [0, 1]); assert.ok(r[0].note && r[1].note);
});
