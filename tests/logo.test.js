// The logo shrinking plan (pure part): where a picture lands in the square, the in-between sizes, and the "first attempt that fits" loop.
// The canvas part is exercised in a real browser by tests/e2e-platform.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../public/js/', import.meta.url);
const { fitInSquare, shrinkSteps, pickLogo, LOGO_ATTEMPTS, MAX_SOURCE_BYTES, JPEG_BACKDROP } = await import(new URL('lib/logo.js', root));
const { checkLogo, MAX_LOGO_CHARS } = await import(new URL('lib/identity.js', root));

test('fitInSquare: nothing is cut off, the picture is centred, and a small picture is not enlarged', () => {
  assert.deepEqual(fitInSquare(400, 200, 320), { side: 320, dx: 0, dy: 80, dw: 320, dh: 160 }, 'a wide picture sits in the middle with bands above and below');
  assert.deepEqual(fitInSquare(200, 400, 320), { side: 320, dx: 80, dy: 0, dw: 160, dh: 320 }, 'a tall picture gets bands at the sides');
  assert.deepEqual(fitInSquare(1000, 1000, 256), { side: 256, dx: 0, dy: 0, dw: 256, dh: 256 });
  assert.deepEqual(fitInSquare(100, 60, 320), { side: 100, dx: 0, dy: 20, dw: 100, dh: 60 }, 'a tiny picture keeps its own size (enlarging only adds bytes)');
  const thin = fitInSquare(1, 1000, 320);
  assert.equal(thin.dw, 1, 'never a zero-width picture');
  for (const [w, h, size] of [[640, 480, 320], [37, 911, 256], [4000, 3000, 192], [16, 16, 128]]) {
    const r = fitInSquare(w, h, size);
    assert.ok(r.dw <= r.side && r.dh <= r.side && r.dx >= 0 && r.dy >= 0 && r.dx + r.dw <= r.side && r.dy + r.dh <= r.side, `${w}x${h} stays inside its square`);
  }
});

test('shrinkSteps: halving down to the target, never below it, ending exactly on it', () => {
  const steps = shrinkSteps(4000, 3000, 320, 240);
  assert.deepEqual(steps.at(-1), { w: 320, h: 240 });
  assert.deepEqual(steps.slice(0, -1), [{ w: 2000, h: 1500 }, { w: 1000, h: 750 }, { w: 500, h: 375 }], 'each in-between step is still at least the target size');
  for (const s of steps) assert.ok(s.w >= 320 && s.h >= 240);
  assert.deepEqual(shrinkSteps(320, 240, 320, 240), [{ w: 320, h: 240 }], 'already the right size: one step');
  assert.deepEqual(shrinkSteps(500, 500, 320, 320), [{ w: 320, h: 320 }], 'less than double: straight to the target');
});

const dataUrl = (type, chars) => `data:${type};base64,` + 'A'.repeat(chars);

test('pickLogo: the first attempt whose result the rules accept wins, and the rest are not tried', () => {
  const calls = [];
  const res = pickLogo((a) => {
    calls.push(`${a.type}@${a.size}`);
    return a.size === 320 ? dataUrl(a.type, MAX_LOGO_CHARS) : dataUrl(a.type, 1000); // too big at 320, fine at 256
  });
  assert.equal(res.error, undefined);
  assert.equal(checkLogo(res.dataUrl), '');
  assert.deepEqual(calls, ['image/png@320', 'image/png@256'], 'png 320 was too big, png 256 fits, nothing after it');
});

test('pickLogo: a browser that cannot write webp answers with a png, which is skipped, not mistaken for webp', () => {
  const asked = [];
  const res = pickLogo((a) => {
    asked.push(a.type);
    if (a.type === 'image/png') return dataUrl('image/png', MAX_LOGO_CHARS); // every png is too big
    if (a.type === 'image/webp') return dataUrl('image/png', 10); // no webp support: the browser returns a png instead
    return dataUrl('image/jpeg', 500);
  });
  assert.match(res.dataUrl, /^data:image\/jpeg;/, 'ends on the first jpeg, the webp answers were rejected');
  assert.ok(asked.includes('image/webp'));
});

test('pickLogo: an encoder that throws or answers nothing does not stop the loop; when nothing fits there is an Arabic message', () => {
  let n = 0;
  const res = pickLogo(() => {
    n++;
    if (n % 2) throw new Error('canvas is tainted');
    return null;
  });
  assert.equal(n, LOGO_ATTEMPTS.length, 'every attempt was tried');
  assert.equal(res.dataUrl, undefined);
  assert.match(res.error, /[؀-ۿ]/, 'the message is Arabic');
  assert.equal(pickLogo(() => dataUrl('image/png', MAX_LOGO_CHARS + 1)).error !== undefined, true, 'a result over the limit is never accepted');
});

test('the attempts are sane: allowed types only, quality in range, the last resort is small and a jpeg', () => {
  assert.ok(LOGO_ATTEMPTS.length >= 4);
  for (const a of LOGO_ATTEMPTS) {
    assert.ok(['image/png', 'image/webp', 'image/jpeg'].includes(a.type), a.type);
    assert.ok(a.size >= 64 && a.size <= 512);
    if (a.quality !== undefined) assert.ok(a.quality > 0 && a.quality <= 1);
    assert.equal(checkLogo(dataUrl(a.type, 10)), '', 'the rules accept this type');
  }
  assert.equal(LOGO_ATTEMPTS[0].type, 'image/png', 'the best quality is tried first');
  const last = LOGO_ATTEMPTS.at(-1);
  assert.equal(last.type, 'image/jpeg');
  assert.ok(last.size <= Math.min(...LOGO_ATTEMPTS.map((a) => a.size)) + 64);
  assert.ok(MAX_SOURCE_BYTES >= 1024 * 1024);
  assert.match(JPEG_BACKDROP, /^#[0-9a-f]{6}$/i);
});
