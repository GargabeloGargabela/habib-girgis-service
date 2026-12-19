import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeQR, qrToSvg, qrCapacityBytes } from '../public/js/lib/qr-encode.js';

const at = (qr, x, y) => qr.modules[y * qr.size + x];

test('size follows 17 + 4*version and finder patterns sit in three corners', () => {
  const qr = encodeQR('HG-7F3K9Q2M4XPA', { ecc: 'Q' });
  assert.equal(qr.size, 17 + 4 * qr.version);
  for (const [ox, oy] of [
    [0, 0],
    [qr.size - 7, 0],
    [0, qr.size - 7],
  ]) {
    for (let d = 0; d < 7; d++) {
      assert.equal(at(qr, ox + d, oy), 1);
      assert.equal(at(qr, ox + d, oy + 6), 1);
      assert.equal(at(qr, ox, oy + d), 1);
      assert.equal(at(qr, ox + 6, oy + d), 1);
    }
    assert.equal(at(qr, ox + 1, oy + 1), 0); // light ring
    assert.equal(at(qr, ox + 3, oy + 3), 1); // dark centre
  }
});

test('timing patterns alternate and the dark module is set', () => {
  const qr = encodeQR('timing', { ecc: 'M' });
  for (let i = 8; i < qr.size - 8; i++) {
    assert.equal(at(qr, i, 6), i % 2 === 0 ? 1 : 0);
    assert.equal(at(qr, 6, i), i % 2 === 0 ? 1 : 0);
  }
  assert.equal(at(qr, 8, qr.size - 8), 1);
});

test('version selection: capacity fits, capacity+1 moves up', () => {
  for (const ecc of ['L', 'M', 'Q', 'H']) {
    for (let v = 1; v <= 9; v++) {
      const cap = qrCapacityBytes(v, ecc);
      assert.equal(encodeQR('a'.repeat(cap), { ecc, minVersion: v, maxVersion: v }).version, v);
      assert.equal(encodeQR('a'.repeat(cap + 1), { ecc }).version > v, true);
    }
  }
});

test('too long data throws RangeError', () => {
  assert.throws(() => encodeQR('x'.repeat(300), { ecc: 'L' }), RangeError);
  assert.throws(() => encodeQR('x', { ecc: 'Z' }), RangeError);
});

test('output is deterministic and minVersion is honoured', () => {
  const a = encodeQR('same', { ecc: 'Q' });
  const b = encodeQR('same', { ecc: 'Q' });
  assert.deepEqual(Array.from(a.modules), Array.from(b.modules));
  assert.equal(encodeQR('x', { ecc: 'Q', minVersion: 5 }).version, 5);
});

test('qrToSvg is well formed with a single path', () => {
  const svg = qrToSvg(encodeQR('svg <test> & "quote"', { ecc: 'M' }), { title: 'a<b' });
  assert.match(svg, /^<svg [^>]*viewBox="0 0 \d+ \d+"/);
  assert.equal((svg.match(/<path /g) || []).length, 1);
  assert.match(svg, /<title>a&lt;b<\/title>/);
  assert.ok(svg.endsWith('</svg>'));
});
