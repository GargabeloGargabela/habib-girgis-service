// Reads a JSON array of {text, ecc, minVersion, maxVersion} from stdin and prints the encoded
// matrices as JSON, so the Python verifier can render and decode them with OpenCV.
import { encodeQR } from '../public/js/lib/qr-encode.js';

const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const jobs = JSON.parse(Buffer.concat(chunks).toString('utf8'));
const out = jobs.map((j) => {
  try {
    const qr = encodeQR(j.text, { ecc: j.ecc, minVersion: j.minVersion, maxVersion: j.maxVersion });
    return { ok: true, version: qr.version, size: qr.size, mask: qr.mask, modules: Array.from(qr.modules) };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});
process.stdout.write(JSON.stringify(out));
