// Camera QR scanning. Uses the browser's built-in BarcodeDetector when it exists (Chrome on Android),
// otherwise jsQR - loaded on first use from a local copy (js/vendor/jsQR.min.js) or a CDN, and then
// cached by the service worker so it keeps working offline.

const JSQR_URLS = [
  'js/vendor/jsQR.min.js',
  'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js',
  'https://unpkg.com/jsqr@1.4.0/dist/jsQR.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js',
];
export const JSQR_CANDIDATES = JSQR_URLS;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL(src, document.baseURI).href;
    s.crossOrigin = 'anonymous';
    s.onload = resolve;
    s.onerror = () => {
      s.remove();
      reject(new Error('load-failed'));
    };
    document.head.appendChild(s);
  });
}

let jsqrPromise = null;
export function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (!jsqrPromise) {
    jsqrPromise = (async () => {
      for (const url of JSQR_URLS) {
        try {
          await loadScript(url);
          if (typeof window.jsQR === 'function') return window.jsQR;
        } catch (_) {
          /* try the next source */
        }
      }
      throw Object.assign(new Error('jsqr-unavailable'), { code: 'jsqr-unavailable' });
    })();
    jsqrPromise.catch(() => {
      jsqrPromise = null; // allow a retry once the connection is back
    });
  }
  return jsqrPromise;
}

async function nativeDetector() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (!formats.includes('qr_code')) return null;
    return new window.BarcodeDetector({ formats: ['qr_code'] });
  } catch (_) {
    return null;
  }
}

export function cameraProblem(err) {
  if (!window.isSecureContext) return 'الكاميرا لا تعمل إلا من رابط آمن (https).';
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'لم يتم السماح باستخدام الكاميرا. فعّل الإذن من إعدادات المتصفح ثم أعد المحاولة.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'لا توجد كاميرا متاحة في هذا الجهاز.';
    case 'NotReadableError':
      return 'الكاميرا مستخدمة في تطبيق آخر. أغلقه وأعد المحاولة.';
    default:
      return err?.code === 'jsqr-unavailable'
        ? 'تعذّر تحميل قارئ الكود. اتصل بالإنترنت مرة واحدة ثم أعد المحاولة.'
        : 'تعذّر تشغيل الكاميرا.';
  }
}

/**
 * Starts the camera on `video` and calls onCode(text) for every QR found (the same text is not
 * repeated within 2.5 s). Resolves to { stop, setTorch, supportsTorch, engine }.
 */
export async function startScanner({ video, onCode }) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no-camera-api'), { name: 'NotFoundError' });
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  try {
    await video.play();
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }

  let native = null;
  let jsqr = null;
  try {
    native = await nativeDetector();
    if (!native) jsqr = await loadJsQR();
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let stopped = false;
  let busy = false;
  let timer = 0;
  let lastText = '';
  let lastAt = 0;
  const found = (text) => {
    const t = performance.now();
    if (text === lastText && t - lastAt < 2500) return;
    lastText = text;
    lastAt = t;
    onCode(text);
  };

  async function tick() {
    if (stopped) return;
    if (!busy && video.readyState >= 2 && video.videoWidth) {
      busy = true;
      try {
        if (native) {
          const codes = await native.detect(video);
          if (codes[0]?.rawValue) found(codes[0].rawValue);
        } else {
          const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const res = jsqr(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          if (res?.data) found(res.data);
        }
      } catch (_) {
        /* a bad frame is not an error */
      }
      busy = false;
    }
    timer = setTimeout(() => requestAnimationFrame(tick), native ? 80 : 130);
  }
  tick();

  const track = stream.getVideoTracks()[0];
  const supportsTorch = !!track?.getCapabilities?.().torch;
  return {
    engine: native ? 'native' : 'jsqr',
    supportsTorch,
    async setTorch(on) {
      if (!supportsTorch) return false;
      try {
        await track.applyConstraints({ advanced: [{ torch: !!on }] });
        return true;
      } catch (_) {
        return false;
      }
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    },
  };
}

/** Reads a QR from a photo (fallback when the live camera isn't available). Returns text or null. */
export async function scanImageFile(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const native = await nativeDetector();
  if (native) {
    const codes = await native.detect(canvas);
    return codes[0]?.rawValue || null;
  }
  const jsqr = await loadJsQR();
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsqr(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data || null;
}
