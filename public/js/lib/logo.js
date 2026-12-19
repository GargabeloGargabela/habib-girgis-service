// Turns a picture the person picked into a small square logo that fits the database limit (firestore.rules keeps a logo
// under MAX_LOGO_CHARS characters). The planning is pure, so it is tested without a browser; only shrinkLogo() touches a canvas.
import { checkLogo } from './identity.js';

/** A picture file bigger than this is refused before it is decoded (a huge photo can exhaust the memory of a phone). */
export const MAX_SOURCE_BYTES = 12 * 1024 * 1024;

/** The sizes and encodings tried in turn, best first. The first result that fits the limit wins. */
export const LOGO_ATTEMPTS = Object.freeze([
  { size: 320, type: 'image/png' },
  { size: 256, type: 'image/png' },
  { size: 320, type: 'image/webp', quality: 0.9 },
  { size: 256, type: 'image/webp', quality: 0.85 },
  { size: 320, type: 'image/jpeg', quality: 0.9 },
  { size: 256, type: 'image/jpeg', quality: 0.85 },
  { size: 192, type: 'image/jpeg', quality: 0.8 },
  { size: 128, type: 'image/jpeg', quality: 0.8 },
]);

/** Fill behind a JPEG logo (JPEG has no transparency): the navy of the card the logo sits on. */
export const JPEG_BACKDROP = '#0b233f';

/**
 * Where a picture of w x h lands inside a square canvas: as large as possible (never enlarged beyond its own size),
 * nothing cut off, centred. The card stretches the logo into a square, so the stored picture must be a square.
 */
export function fitInSquare(w, h, size) {
  const side = Math.max(16, Math.min(size, Math.max(w, h)));
  const scale = Math.min(side / w, side / h);
  const dw = Math.max(1, Math.round(w * scale));
  const dh = Math.max(1, Math.round(h * scale));
  return { side, dx: Math.floor((side - dw) / 2), dy: Math.floor((side - dh) / 2), dw, dh };
}

/** The in-between sizes when a big picture is shrunk: halving each time keeps the edges smooth. The last step is the target. */
export function shrinkSteps(w, h, dw, dh) {
  const steps = [];
  let cw = w;
  let ch = h;
  while (cw / 2 >= dw && ch / 2 >= dh) {
    cw = Math.round(cw / 2);
    ch = Math.round(ch / 2);
    steps.push({ w: cw, h: ch });
  }
  steps.push({ w: dw, h: dh });
  return steps;
}

const TOO_COMPLEX = 'تعذّر تصغير الصورة إلى الحجم المسموح. اختر صورة أبسط (شعار بخلفية واحدة وتفاصيل أقل).';

/**
 * Runs the attempts in order and returns the first picture the rules accept: { dataUrl } or { error }.
 * `encode(attempt)` returns a data address or null. A browser that cannot write webp answers with a png: that attempt is skipped.
 */
export function pickLogo(encode, attempts = LOGO_ATTEMPTS) {
  for (const attempt of attempts) {
    let url = null;
    try {
      url = encode(attempt);
    } catch (_) {
      url = null;
    }
    if (typeof url !== 'string' || !url.startsWith(`data:${attempt.type};`)) continue;
    if (checkLogo(url) === '') return { dataUrl: url };
  }
  return { error: TOO_COMPLEX };
}

// ---------- the part that needs a browser ----------

/** Decodes a picture file. Resolves { source, width, height, done }. */
async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close?.() };
    } catch (_) {
      /* some formats (an SVG, for one) only decode through an image element: try that below */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('decode'));
      img.src = url;
    });
    return { source: img, width: img.naturalWidth || 512, height: img.naturalHeight || 512, done: () => {} }; // an SVG without a size reports 0
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Draws the picture into a square canvas for one attempt and returns it as a data address. */
function render(pic, attempt) {
  const { side, dx, dy, dw, dh } = fitInSquare(pic.width, pic.height, attempt.size);
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const g = canvas.getContext('2d');
  if (attempt.type === 'image/jpeg') {
    g.fillStyle = JPEG_BACKDROP;
    g.fillRect(0, 0, side, side);
  }
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  let from = pic.source;
  let fw = pic.width;
  let fh = pic.height;
  for (const step of shrinkSteps(pic.width, pic.height, dw, dh).slice(0, -1)) {
    const tmp = document.createElement('canvas');
    tmp.width = step.w;
    tmp.height = step.h;
    const tg = tmp.getContext('2d');
    tg.imageSmoothingQuality = 'high';
    tg.drawImage(from, 0, 0, fw, fh, 0, 0, step.w, step.h);
    from = tmp;
    fw = step.w;
    fh = step.h;
  }
  g.drawImage(from, 0, 0, fw, fh, dx, dy, dw, dh);
  return canvas.toDataURL(attempt.type, attempt.quality);
}

/** The picture file the person picked -> { dataUrl } (small, square, accepted by the rules) or { error } (an Arabic message). */
export async function shrinkLogo(file) {
  if (!file) return { error: 'لم يتم اختيار صورة' };
  if (file.type && !/^image\//.test(file.type)) return { error: 'اختر ملف صورة (PNG أو JPEG أو WebP)' };
  if (file.size > MAX_SOURCE_BYTES) return { error: 'حجم الصورة كبير جداً (الحد الأقصى 12 ميجابايت)' };
  let pic;
  try {
    pic = await decode(file);
  } catch (_) {
    return { error: 'تعذّر قراءة هذه الصورة. جرّب صورة أخرى بصيغة PNG أو JPEG.' };
  }
  try {
    return pickLogo((attempt) => render(pic, attempt));
  } finally {
    pic.done();
  }
}
