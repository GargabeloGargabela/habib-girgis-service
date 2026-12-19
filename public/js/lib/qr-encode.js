// Dependency-free QR Code (Model 2) encoder: byte mode, versions 1-10, ECC levels L/M/Q/H.
// Used offline in the browser to draw member QR cards. Verified by decoding with OpenCV
// (see tests/verify_qr_decode.py).

const ECC_INDEX = { L: 0, M: 1, Q: 2, H: 3 };
const ECC_FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };
const MAX_VERSION = 10;

// Indexed [ecc][version]; index 0 unused.
const ECC_CODEWORDS_PER_BLOCK = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18], // L
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26], // M
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24], // Q
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28], // H
];
const NUM_BLOCKS = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4], // L
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5], // M
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8], // Q
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8], // H
];

// Number of modules available for data + EC (everything except function patterns).
function rawModules(ver) {
  let n = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const a = Math.floor(ver / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (ver >= 7) n -= 36;
  }
  return n;
}

function eccInfo(ver, ecc) {
  const i = ECC_INDEX[ecc];
  const total = Math.floor(rawModules(ver) / 8);
  const blocks = NUM_BLOCKS[i][ver];
  const eccLen = ECC_CODEWORDS_PER_BLOCK[i][ver];
  return { total, blocks, eccLen, dataCodewords: total - blocks * eccLen };
}

export function qrCapacityBytes(version, ecc) {
  const { dataCodewords } = eccInfo(version, ecc);
  const countBits = version <= 9 ? 8 : 16;
  return Math.floor((dataCodewords * 8 - 4 - countBits) / 8);
}

// ---- Reed-Solomon over GF(256), polynomial 0x11D ----
function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function rsDivisor(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 2);
  }
  return result;
}

function rsRemainder(data, divisor) {
  const result = new Array(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ result.shift();
    result.push(0);
    divisor.forEach((coef, i) => {
      result[i] ^= gfMul(coef, factor);
    });
  }
  return result;
}

// ---- Codeword construction ----
function dataCodewordsFor(bytes, version, ecc) {
  const { dataCodewords } = eccInfo(version, ecc);
  const bits = [];
  const put = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  put(0b0100, 4); // byte mode
  put(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const capBits = dataCodewords * 8;
  put(0, Math.min(4, capBits - bits.length)); // terminator
  put(0, (8 - (bits.length % 8)) % 8); // byte-align
  for (let pad = 0xec; bits.length < capBits; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = new Array(dataCodewords).fill(0);
  bits.forEach((b, i) => {
    data[i >>> 3] |= b << (7 - (i & 7));
  });
  return data;
}

function interleaveWithEcc(data, version, ecc) {
  const { total, blocks: numBlocks, eccLen } = eccInfo(version, ecc);
  const numShort = numBlocks - (total % numBlocks);
  const shortLen = Math.floor(total / numBlocks);
  const divisor = rsDivisor(eccLen);
  const blocks = [];
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1));
    k += dat.length;
    const ec = rsRemainder(dat, divisor);
    if (i < numShort) dat.push(0); // placeholder so all blocks have equal length
    blocks.push(dat.concat(ec));
  }
  const out = [];
  for (let i = 0; i < blocks[0].length; i++) {
    blocks.forEach((block, j) => {
      // skip the placeholder byte of short blocks
      if (i !== shortLen - eccLen || j >= numShort) out.push(block[i]);
    });
  }
  return out;
}

// ---- Matrix ----
function alignmentPositions(ver) {
  if (ver === 1) return [];
  const n = Math.floor(ver / 7) + 2;
  const step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
  const result = [6];
  for (let pos = ver * 4 + 10; result.length < n; pos -= step) result.splice(1, 0, pos);
  return result;
}

const bit = (x, i) => ((x >>> i) & 1) === 1;

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

const PAT_A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
const PAT_B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];

function penalty(m, size) {
  let score = 0;
  const line = new Array(size);
  for (let dir = 0; dir < 2; dir++) {
    for (let a = 0; a < size; a++) {
      for (let b = 0; b < size; b++) line[b] = dir === 0 ? m[a * size + b] : m[b * size + a];
      let run = 1;
      for (let b = 1; b < size; b++) {
        if (line[b] === line[b - 1]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
      for (let b = 0; b + 11 <= size; b++) {
        let pa = true;
        let pb = true;
        for (let k = 0; k < 11; k++) {
          if (line[b + k] !== PAT_A[k]) pa = false;
          if (line[b + k] !== PAT_B[k]) pb = false;
        }
        if (pa) score += 40;
        if (pb) score += 40;
      }
    }
  }
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = m[y * size + x];
      if (c === m[y * size + x + 1] && c === m[(y + 1) * size + x] && c === m[(y + 1) * size + x + 1]) score += 3;
    }
  }
  let dark = 0;
  for (let i = 0; i < m.length; i++) dark += m[i];
  const total = size * size;
  score += Math.max(0, Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
}

export function encodeQR(text, opts = {}) {
  const ecc = opts.ecc || 'Q';
  if (!(ecc in ECC_INDEX)) throw new RangeError('Unknown ECC level: ' + ecc);
  const minV = opts.minVersion ?? 1;
  const maxV = opts.maxVersion ?? MAX_VERSION;
  if (!(minV >= 1 && maxV <= MAX_VERSION && minV <= maxV)) {
    throw new RangeError('Version range must be within 1..' + MAX_VERSION);
  }
  const bytes = new TextEncoder().encode(String(text));
  let version = -1;
  for (let v = minV; v <= maxV; v++) {
    if (bytes.length <= qrCapacityBytes(v, ecc)) {
      version = v;
      break;
    }
  }
  if (version < 0) throw new RangeError('Data too long for QR versions ' + minV + '-' + maxV);

  const size = version * 4 + 17;
  const modules = new Uint8Array(size * size);
  const isFn = new Uint8Array(size * size);
  const setFn = (x, y, dark) => {
    modules[y * size + x] = dark ? 1 : 0;
    isFn[y * size + x] = 1;
  };

  // Timing patterns
  for (let i = 0; i < size; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }
  // Finder patterns with separators
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) setFn(x, y, dist !== 2 && dist !== 4);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  // Alignment patterns
  const pos = alignmentPositions(version);
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) setFn(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }

  const drawFormat = (mask) => {
    const d = (ECC_FORMAT_BITS[ecc] << 3) | mask;
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((d << 10) | rem) ^ 0x5412;
    for (let i = 0; i <= 5; i++) setFn(8, i, bit(bits, i));
    setFn(8, 7, bit(bits, 6));
    setFn(8, 8, bit(bits, 7));
    setFn(7, 8, bit(bits, 8));
    for (let i = 9; i < 15; i++) setFn(14 - i, 8, bit(bits, i));
    for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, bit(bits, i));
    for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, bit(bits, i));
    setFn(8, size - 8, true); // the always-dark module
  };
  drawFormat(0); // reserve the area; rewritten once the mask is chosen

  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, bit(bits, i));
      setFn(b, a, bit(bits, i));
    }
  }

  // Place data in the zig-zag order
  const codewords = interleaveWithEcc(dataCodewordsFor(bytes, version, ecc), version, ecc);
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFn[y * size + x] && k < codewords.length * 8) {
          modules[y * size + x] = bit(codewords[k >>> 3], 7 - (k & 7)) ? 1 : 0;
          k++;
        }
      }
    }
  }

  const applyMask = (mask) => {
    const f = MASKS[mask];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!isFn[y * size + x] && f(x, y)) modules[y * size + x] ^= 1;
      }
    }
  };
  let best = 0;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    applyMask(mask);
    drawFormat(mask);
    const s = penalty(modules, size);
    if (s < bestScore) {
      bestScore = s;
      best = mask;
    }
    applyMask(mask); // undo
  }
  applyMask(best);
  drawFormat(best);

  return { version, size, ecc, mask: best, modules };
}

const escapeXml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

export function qrToSvg(qr, opts = {}) {
  const { margin = 4, dark = '#000', light = '#fff', title = '' } = opts;
  const { size, modules } = qr;
  const w = size + margin * 2;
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
      d += `M${x + margin} ${y + margin}h${x2 - x}v1h-${x2 - x}z`;
      x = x2;
    }
  }
  const t = title ? `<title>${escapeXml(title)}</title>` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${w}" shape-rendering="crispEdges" role="img">` +
    `${t}<rect width="${w}" height="${w}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`
  );
}

export function qrToCanvas(qr, canvas, opts = {}) {
  const { scale = 8, margin = 4, dark = '#000', light = '#fff' } = opts;
  const { size, modules } = qr;
  const px = (size + margin * 2) * scale;
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = dark;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y * size + x]) ctx.fillRect((x + margin) * scale, (y + margin) * scale, scale, scale);
    }
  }
  return canvas;
}
