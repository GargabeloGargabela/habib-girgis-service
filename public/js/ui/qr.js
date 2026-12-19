// Member QR codes and the attendance card: a navy card with a gold frame, the service logo, the person's name,
// the card type and the phone number (the same look as the card the service head designed).
// The card exists in two forms that share ONE layout table, so they always look the same:
//   cardSvg()    vector markup for the screen and for printing (sharp at any size)
//   cardCanvas() a bitmap with the same layout, used for the picture people share or save (works in every browser)
import { encodeQR } from '../lib/qr-encode.js';
import { makeQrPayload } from '../lib/ids.js';
import { downloadBlob, esc } from '../lib/util.js';
import { KIND } from '../lib/labels.js';

export const payloadOf = (member, config) => makeQrPayload(config.qrPrefix, member.qr);

const qrCache = new Map();
/** The QR matrix ({ size, modules }) of a member (cached per payload). */
export function qrMatrix(member, config) {
  const payload = payloadOf(member, config);
  if (!qrCache.has(payload)) qrCache.set(payload, encodeQR(payload, { ecc: 'Q' }));
  return qrCache.get(payload);
}

// ---------- the layout (all numbers are in a 600 x 820 design space) ----------
export const CARD = {
  W: 600,
  H: 820,
  navy: '#0b233f',
  gold: '#c99f3c',
  title: '#d1a53d',
  cream: '#f5ecd2',
  white: '#ffffff',
  grey: '#c5ccd6',
  font: '"Segoe UI", system-ui, -apple-system, "Noto Sans Arabic", "Noto Naskh Arabic", Tahoma, Arial, sans-serif',
  outer: { x: 18, y: 18, w: 564, h: 784, r: 36, line: 8 }, // thick gold frame
  inner: { x: 29.5, y: 29.5, w: 541, h: 761, r: 26, line: 2 }, // thin gold frame
  logo: { cx: 300, cy: 112, size: 136, ring: 3 },
  titleY: 217,
  subtitleY: 248,
  box: { x: 120, y: 275, size: 360, r: 24, line: 4 }, // white box around the code
  qrSize: 288, // the code itself, centred in the box (the white margin around it is its quiet zone)
  maxNameWidth: 456,
  maxHeadWidth: 480, // the two lines under the logo must stay inside the thin frame
  minHeadScale: 0.72, // they shrink to this share of their size before being cut with an ellipsis
  sizes: { title: 26.5, subtitle: 20, role: 22, phone: 17.5, names: [33, 30, 28, 26, 24], twoLines: 24 }, // font sizes in design pixels
};
const qrOrigin = () => ({ x: CARD.box.x + (CARD.box.size - CARD.qrSize) / 2, y: CARD.box.y + (CARD.box.size - CARD.qrSize) / 2 });

/** Where the app's own logo image lives (resolved from this file, so it works under any base path). */
export const LOGO_URL = new URL('../../icons/icon-512.png', import.meta.url).href;

/** The logo printed on a card: the picture of the service the card belongs to, or the app's own logo when it has none. */
export const cardLogo = (config) => config?.logo || LOGO_URL;

const blobHrefs = new Map(); // data address -> short address (blob:) of the same picture
/**
 * A logo stored in the database is a long data address (up to ~150 KB of text). Repeating it inside every card of a printed
 * sheet would make the page huge, so the cards point at ONE in-memory copy of the picture instead.
 */
function shortHref(src) {
  if (!/^data:/.test(src) || typeof URL?.createObjectURL !== 'function' || typeof atob !== 'function') return src;
  if (blobHrefs.has(src)) return blobHrefs.get(src);
  try {
    const [head, body] = src.split(',');
    const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
    const href = URL.createObjectURL(new Blob([bytes], { type: /^data:([^;]+)/.exec(head)?.[1] || 'image/png' }));
    if (blobHrefs.size >= 6) {
      const [oldKey, oldHref] = blobHrefs.entries().next().value;
      blobHrefs.delete(oldKey);
      URL.revokeObjectURL(oldHref);
      svgCache.clear(); // cached cards may still point at the address that was just released
    }
    blobHrefs.set(src, href);
    return href;
  } catch (_) {
    return src; // a damaged picture: the card falls back to showing the long address as it is
  }
}

const roleLabel = (member) => `كارت حضور ${KIND[member.kind] || KIND.member}`;

// ---------- text fitting ----------
let meter = null;
function measure(text, px, weight) {
  try {
    meter ||= document.createElement('canvas').getContext('2d');
    meter.font = `${weight} ${px}px ${CARD.font}`;
    return meter.measureText(text).width;
  } catch (_) {
    return String(text).length * px * 0.56; // no canvas (tests, very old browsers): a safe estimate
  }
}

/** Cuts `text` with an ellipsis until it fits `max` pixels. */
function ellipsize(text, px, weight, max) {
  let t = text;
  while (t.length > 1 && measure(`${t}…`, px, weight) > max) t = t.slice(0, -1).trimEnd();
  return `${t}…`;
}

/** The name on one line when it fits (shrinking a little if needed), otherwise on two lines. */
export function nameLayout(name, max = CARD.maxNameWidth) {
  const text = String(name || '').replace(/\s+/g, ' ').trim();
  for (const size of CARD.sizes.names) if (measure(text, size, 800) <= max) return { lines: [text], size };
  const size = CARD.sizes.twoLines;
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (measure(next, size, 800) > max && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > 2) lines.splice(1, lines.length, lines.slice(1).join(' '));
  return { lines: lines.map((l) => (measure(l, size, 800) > max ? ellipsize(l, size, 800, max) : l)), size };
}

/**
 * The two lines under the logo (the service's own title and subtitle), each shrunk to fit between the frames and cut with an
 * ellipsis only when even the smallest size is too wide. An empty line is left out.
 */
export function headLines(card = {}) {
  const lines = [
    { text: card.title, size: CARD.sizes.title, weight: 800, y: CARD.titleY, fill: CARD.title },
    { text: card.subtitle, size: CARD.sizes.subtitle, weight: 600, y: CARD.subtitleY, fill: CARD.cream },
  ];
  return lines
    .map((l) => ({ ...l, text: String(l.text ?? '').replace(/\s+/g, ' ').trim() }))
    .filter((l) => l.text)
    .map((l) => {
      const min = l.size * CARD.minHeadScale;
      let size = l.size;
      while (size > min && measure(l.text, size, l.weight) > CARD.maxHeadWidth) size = Math.max(min, size - 0.5);
      return measure(l.text, size, l.weight) > CARD.maxHeadWidth ? { ...l, size, text: ellipsize(l.text, size, l.weight, CARD.maxHeadWidth) } : { ...l, size };
    });
}

/** Baselines of the text under the code, for a one- or two-line name, with or without a phone number. */
export function infoRows(lines, hasPhone) {
  if (lines.length === 2) return { names: [680, 710], roleY: 746, phoneY: 775 };
  return hasPhone ? { names: [696], roleY: 738, phoneY: 771 } : { names: [704], roleY: 748, phoneY: 0 };
}

// ---------- vector card ----------
const xml = (s) => esc(String(s ?? ''));

function modulesPath({ size, modules }) {
  let d = '';
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      if (!modules[y * size + x]) {
        x++;
        continue;
      }
      let x2 = x;
      while (x2 < size && modules[y * size + x2]) x2++;
      d += `M${x} ${y}h${x2 - x}v1h-${x2 - x}z`;
      x = x2;
    }
  }
  return d;
}

const svgCache = new Map();
/** The card as SVG markup. `logo` is the image address (by default the logo of the service the card belongs to). */
export function cardSvg(member, config, { logo = cardLogo(config) } = {}) {
  const card = config.card || {};
  const href = shortHref(logo);
  const key = [payloadOf(member, config), member.name, member.phone, member.kind, card.title, card.subtitle, href].join('|');
  if (svgCache.has(key)) return svgCache.get(key);

  const { W, H, outer, inner, box } = CARD;
  const qr = qrMatrix(member, config);
  const o = qrOrigin();
  const k = CARD.qrSize / qr.size;
  const layout = nameLayout(member.name);
  const rows = infoRows(layout.lines, !!member.phone);
  const text = (x, y, size, weight, fill, content) =>
    `<text x="${x}" y="${y}" text-anchor="middle" direction="rtl" font-family='${CARD.font}' font-size="${size}" font-weight="${weight}" fill="${fill}">${xml(content)}</text>`;
  const { cx, cy, size: ls, ring } = CARD.logo;

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="card-art" role="img" aria-label="${xml(`${roleLabel(member)}: ${member.name}`)}">` +
    `<rect width="${W}" height="${H}" fill="${CARD.navy}"/>` +
    `<rect x="${outer.x}" y="${outer.y}" width="${outer.w}" height="${outer.h}" rx="${outer.r}" fill="none" stroke="${CARD.gold}" stroke-width="${outer.line}"/>` +
    `<rect x="${inner.x}" y="${inner.y}" width="${inner.w}" height="${inner.h}" rx="${inner.r}" fill="none" stroke="${CARD.gold}" stroke-width="${inner.line}" opacity="0.85"/>` +
    `<image href="${xml(href)}" x="${cx - ls / 2}" y="${cy - ls / 2}" width="${ls}" height="${ls}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${ls / 2 - ring / 2 + 0.5}" fill="none" stroke="${CARD.gold}" stroke-width="${ring}"/>` +
    headLines(card).map((l) => text(W / 2, l.y, l.size, l.weight, l.fill, l.text)).join('') +
    `<rect x="${box.x}" y="${box.y}" width="${box.size}" height="${box.size}" rx="${box.r}" fill="${CARD.white}" stroke="${CARD.gold}" stroke-width="${box.line}"/>` +
    `<path transform="translate(${o.x} ${o.y}) scale(${k})" d="${modulesPath(qr)}" fill="${CARD.navy}" shape-rendering="crispEdges"/>` +
    layout.lines.map((l, i) => text(W / 2, rows.names[i], layout.size, 800, CARD.white, l)).join('') +
    text(W / 2, rows.roleY, CARD.sizes.role, 700, CARD.gold, roleLabel(member)) +
    (member.phone ? text(W / 2, rows.phoneY, CARD.sizes.phone, 500, CARD.grey, member.phone).replace('direction="rtl"', 'direction="ltr"') : '') +
    `</svg>`;
  if (svgCache.size > 600) svgCache.clear();
  svgCache.set(key, svg);
  return svg;
}

// ---------- bitmap card ----------
const logoPromises = new Map();
/** Loads a logo once per address (the app's own logo is part of the app files, a service's logo comes with its data). Resolves null if it cannot be read. */
const loadLogo = (src) => {
  if (!logoPromises.has(src)) {
    if (logoPromises.size >= 6) logoPromises.delete(logoPromises.keys().next().value);
    logoPromises.set(
      src,
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
      }),
    );
  }
  return logoPromises.get(src);
};

function roundedRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** The card drawn on a canvas (`scale` 2 gives 1200 x 1640 pixels, sharp enough for a phone screen or a print). */
export async function cardCanvas(member, config, { scale = 2 } = {}) {
  const logo = (await loadLogo(cardLogo(config))) || (config?.logo ? await loadLogo(LOGO_URL) : null); // a damaged service logo falls back to the app's
  const card = config.card || {};
  const { W, H, outer, inner, box } = CARD;
  const c = document.createElement('canvas');
  c.width = W * scale;
  c.height = H * scale;
  const g = c.getContext('2d');
  g.scale(scale, scale);
  g.direction = 'rtl';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const font = (px, weight) => `${weight} ${px}px ${CARD.font}`;

  g.fillStyle = CARD.navy;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = CARD.gold;
  g.lineWidth = outer.line;
  roundedRect(g, outer.x, outer.y, outer.w, outer.h, outer.r);
  g.stroke();
  g.globalAlpha = 0.85;
  g.lineWidth = inner.line;
  roundedRect(g, inner.x, inner.y, inner.w, inner.h, inner.r);
  g.stroke();
  g.globalAlpha = 1;

  const { cx, cy, size: ls, ring } = CARD.logo;
  if (logo) g.drawImage(logo, cx - ls / 2, cy - ls / 2, ls, ls);
  g.lineWidth = ring;
  g.beginPath();
  g.arc(cx, cy, ls / 2 - ring / 2 + 0.5, 0, Math.PI * 2);
  g.stroke();

  const put = (content, y, px, weight, fill, dir = 'rtl') => {
    g.direction = dir;
    g.font = font(px, weight);
    g.fillStyle = fill;
    g.fillText(content, W / 2, y);
  };
  for (const l of headLines(card)) put(l.text, l.y, l.size, l.weight, l.fill);

  g.fillStyle = CARD.white;
  g.strokeStyle = CARD.gold;
  g.lineWidth = box.line;
  roundedRect(g, box.x, box.y, box.size, box.size, box.r);
  g.fill();
  g.stroke();

  const qr = qrMatrix(member, config);
  const o = qrOrigin();
  const k = CARD.qrSize / qr.size;
  g.fillStyle = CARD.navy;
  const edge = (i) => Math.round((o.x + i * k) * scale) / scale; // whole device pixels: no hairline gaps between modules
  const edgeY = (i) => Math.round((o.y + i * k) * scale) / scale;
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.modules[y * qr.size + x]) g.fillRect(edge(x), edgeY(y), edge(x + 1) - edge(x), edgeY(y + 1) - edgeY(y));
    }
  }

  const layout = nameLayout(member.name);
  const rows = infoRows(layout.lines, !!member.phone);
  layout.lines.forEach((l, i) => put(l, rows.names[i], layout.size, 800, CARD.white));
  put(roleLabel(member), rows.roleY, CARD.sizes.role, 700, CARD.gold);
  if (member.phone) put(member.phone, rows.phoneY, CARD.sizes.phone, 500, CARD.grey, 'ltr');
  return c;
}

const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

/** The card as a PNG file (a Blob). */
export async function cardBlob(member, config) {
  return toBlob(await cardCanvas(member, config));
}

/** File name of the saved picture: plain ASCII, because some browsers drop Arabic letters from download names. */
const cardFileName = (member) => `card-${String(member.id).replace(/[^A-Za-z0-9_-]/g, '')}.png`;

/** Saves the card picture to the device. */
export async function saveCard(member, config) {
  downloadBlob(cardFileName(member), await cardBlob(member, config));
}

/** Shares the card through the phone's share sheet when possible, otherwise downloads it. */
export async function shareCard(member, config) {
  const blob = await cardBlob(member, config);
  const file = new File([blob], cardFileName(member), { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: member.name });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  downloadBlob(cardFileName(member), blob);
  return 'downloaded';
}
