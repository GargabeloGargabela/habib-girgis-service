// The attendance card of a service: its own logo and its own two title lines, text that always fits, and a page of cards
// that does not repeat a large picture inside every card.
import test from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../public/js/', import.meta.url);
const { cardSvg, headLines, cardLogo, LOGO_URL, CARD } = await import(new URL('ui/qr.js', root));
const { effectiveConfig } = await import(new URL('lib/identity.js', root));
const { CONFIG } = await import(new URL('config.js', root));

const member = { id: 'm1', name: 'مريم جرجس', phone: '01001234567', kind: 'member', qr: 'ABCDEFGH2345' };
const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const otherPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mNk+M/wn4EIwDiqEAAL4wP+GvDMDQAAAABJRU5ErkJggg==';

const configOf = (service, logo = null) => effectiveConfig(CONFIG, service, logo);

test('the card carries the title lines of its own service', () => {
  const a = cardSvg(member, configOf({ id: 'p4', name: 'الصف الرابع', cardTitle: 'الصف الرابع الابتدائي', cardSubtitle: 'بنات' }));
  const b = cardSvg(member, configOf({ id: 'p5', name: 'الصف الخامس', cardTitle: 'الصف الخامس الابتدائي', cardSubtitle: 'ذكور' }));
  assert.ok(a.includes('الصف الرابع الابتدائي') && a.includes('بنات'));
  assert.ok(b.includes('الصف الخامس الابتدائي') && b.includes('ذكور'));
  assert.ok(!a.includes('الخامس') && !b.includes('الرابع'), 'nothing leaks from one service to the other');
});

test('a service made before the platform keeps the card lines of config.js', () => {
  const svg = cardSvg(member, configOf({ id: 'habib-girgis', name: 'خدمة قديمة' }));
  assert.ok(svg.includes(CONFIG.card.title) && svg.includes(CONFIG.card.subtitle));
});

test('without a logo of its own a service shows the app\'s logo', () => {
  assert.equal(cardLogo(configOf({ id: 'p4', name: 'س' })), LOGO_URL);
  const svg = cardSvg(member, configOf({ id: 'p4', name: 'س', cardTitle: 'ت', cardSubtitle: 'ف' }));
  assert.ok(svg.includes(`href="${LOGO_URL}"`));
});

test('a service logo is what the card shows, through one short in-memory address instead of the long data address', () => {
  const cfg = configOf({ id: 'p4', name: 'س', cardTitle: 'ت', cardSubtitle: 'ف' }, tinyPng);
  assert.equal(cardLogo(cfg), tinyPng);
  const svg = cardSvg(member, cfg);
  assert.ok(!svg.includes('base64'), 'the picture itself is not copied into every card');
  assert.match(svg, /<image href="blob:/);
  assert.equal(cardSvg(member, cfg), svg, 'the same card is drawn the same way (cached)');
  const other = cardSvg(member, configOf({ id: 'p4', name: 'س', cardTitle: 'ت', cardSubtitle: 'ف' }, otherPng));
  assert.notEqual(other, svg, 'another logo makes another card');
  const sheet = Array.from({ length: 30 }, (_, i) => cardSvg({ ...member, id: `m${i}`, qr: `ABCDEFGH${1000 + i}` }, cfg)).join('');
  assert.match(sheet, /blob:/);
  assert.ok(sheet.length < 30 * 30000, 'a printed sheet of thirty cards stays small');
});

test('a logo address handed in directly is used as it is', () => {
  const svg = cardSvg(member, configOf({ id: 'p4', name: 'س', cardTitle: 'ت' }), { logo: 'custom/logo.png' });
  assert.ok(svg.includes('href="custom/logo.png"'));
});

test('headLines: both lines, an empty one is left out, a long one shrinks and then ends with an ellipsis', () => {
  const two = headLines({ title: 'أسرة', subtitle: 'بنات' });
  assert.deepEqual(two.map((l) => [l.text, l.y, l.size]), [['أسرة', CARD.titleY, CARD.sizes.title], ['بنات', CARD.subtitleY, CARD.sizes.subtitle]]);
  assert.deepEqual(headLines({ title: '  ', subtitle: 'بنات' }).map((l) => l.text), ['بنات'], 'a blank title leaves only the subtitle');
  assert.deepEqual(headLines({}), []);
  assert.deepEqual(headLines(undefined), []);

  const medium = headLines({ title: 'ا'.repeat(40) })[0];
  assert.ok(medium.size < CARD.sizes.title && medium.size >= CARD.sizes.title * CARD.minHeadScale, 'shrunk, but not below the smallest allowed size');
  assert.ok(!medium.text.endsWith('…'));

  const huge = headLines({ title: 'ا'.repeat(200), subtitle: 'ب'.repeat(200) });
  for (const l of huge) {
    assert.ok(l.text.endsWith('…'), 'cut with an ellipsis');
    assert.ok(l.text.length < 200);
  }
  assert.equal(huge[0].size, CARD.sizes.title * CARD.minHeadScale, 'the smallest size is used before cutting');
});

test('text from the database cannot break the card markup', () => {
  const svg = cardSvg(member, configOf({ id: 'p4', name: 'س', cardTitle: '<script>alert(1)</script>', cardSubtitle: '"><image href="x">' }));
  assert.ok(!svg.includes('<script>'));
  assert.ok(!svg.includes('"><image href="x">'));
  assert.ok(svg.includes('&lt;script&gt;'));
});
