"""Decode every QR symbol produced by public/js/lib/qr-encode.js with OpenCV and compare.

Run:  python3 tests/verify_qr_decode.py
"""
import ctypes
import json
import os
import subprocess
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CAP = {  # byte-mode capacity per version 1..10 (L, M, Q, H) - independent of the JS tables
    1: (17, 14, 11, 7), 2: (32, 26, 20, 14), 3: (53, 42, 32, 24), 4: (78, 62, 46, 34),
    5: (106, 84, 60, 44), 6: (134, 106, 74, 58), 7: (154, 122, 86, 64), 8: (192, 152, 108, 84),
    9: (230, 180, 130, 98), 10: (271, 213, 151, 119),
}
ECC = ['L', 'M', 'Q', 'H']


def generate(jobs):
    p = subprocess.run(['node', os.path.join(HERE, 'qr-dump.mjs')], input=json.dumps(jobs).encode(),
                       capture_output=True, check=True)
    return json.loads(p.stdout)


def render(res, scale=10, margin=4):
    n = res['size']
    m = np.array(res['modules'], dtype=np.uint8).reshape(n, n)
    img = np.full((n + 2 * margin, n + 2 * margin), 255, dtype=np.uint8)
    img[margin:margin + n, margin:margin + n] = np.where(m == 1, 0, 255)
    return cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_NEAREST)


det = cv2.QRCodeDetector()
aruco = cv2.QRCodeDetectorAruco()
zb = ctypes.CDLL('/usr/lib/x86_64-linux-gnu/libzbar.so.0')
zb.zbar_image_scanner_create.restype = ctypes.c_void_p
zb.zbar_image_create.restype = ctypes.c_void_p
zb.zbar_image_first_symbol.restype = ctypes.c_void_p
zb.zbar_symbol_get_data.restype = ctypes.c_char_p
zb.zbar_symbol_next.restype = ctypes.c_void_p


def zbar_decode(gray):
    """Independent decoder: libzbar through ctypes (Y800 grayscale image)."""
    h, w = gray.shape
    sc = ctypes.c_void_p(zb.zbar_image_scanner_create())
    zb.zbar_image_scanner_set_config(sc, 0, 0, 1)
    im = ctypes.c_void_p(zb.zbar_image_create())
    zb.zbar_image_set_format(im, ctypes.c_uint(0x30303859))
    zb.zbar_image_set_size(im, w, h)
    buf = gray.tobytes()
    zb.zbar_image_set_data(im, ctypes.c_char_p(buf), ctypes.c_ulong(len(buf)), None)
    zb.zbar_scan_image(sc, im)
    sym = zb.zbar_image_first_symbol(im)
    out = zb.zbar_symbol_get_data(ctypes.c_void_p(sym)).decode('utf-8', 'replace') if sym else ''
    return out


def decode(img):
    """A symbol counts as decoded only when two independent decoders agree (zbar + OpenCV Aruco);
    the legacy OpenCV detector is reported separately because its corner finding is flaky."""
    return {
        'zbar': zbar_decode(img),
        'aruco': aruco.detectAndDecode(img)[0],
        'cv2': det.detectAndDecode(img)[0],
    }


def check(label, jobs, degrade=None):
    results = generate(jobs)
    ok = 0
    bad = []
    for job, res in zip(jobs, results):
        if not res['ok']:
            bad.append((job['text'][:20], job.get('ecc'), res['error']))
            continue
        img = render(res)
        if degrade:
            img = degrade(img)
        got = decode(img)
        if got['zbar'] == job['text'] and got['aruco'] == job['text']:
            ok += 1
            if got['cv2'] != job['text']:
                LEGACY_MISSES.append((label, job['text'][:12], job.get('ecc')))
        else:
            bad.append((job['text'][:20], job.get('ecc'), 'v%d got %r' % (res['version'], {k: v[:20] for k, v in got.items()})))
    print('%-34s %3d/%3d decoded' % (label, ok, len(jobs)))
    for b in bad[:5]:
        print('   FAIL', b)
    return len(jobs), ok


total = good = 0
LEGACY_MISSES = []


def run(label, jobs, degrade=None):
    global total, good
    t, g = check(label, jobs, degrade)
    total += t
    good += g


# 1. every version x ecc, at capacity and a few bytes under it
jobs = []
for v in range(1, 11):
    for i, ecc in enumerate(ECC):
        cap = CAP[v][i]
        for n in sorted({cap, max(1, cap - 1), max(1, cap // 2)}):
            text = ''.join(chr(33 + (k * 7 + v + i) % 90) for k in range(n))
            jobs.append({'text': text, 'ecc': ecc, 'minVersion': v, 'maxVersion': v})
run('all versions/ecc at capacity', jobs)

# 2. typical app payloads
payloads = ['HG-7F3K9Q2M4XPA', 'HG-ABCDEFGHJKMN', 'HG-234567VWXYZ9']
run('app payloads (Q/M)', [{'text': t, 'ecc': e} for t in payloads for e in ('Q', 'M')])

# 3. UTF-8 / Arabic / longer text
run('arabic + long text', [
    {'text': 'مينا جرجس', 'ecc': 'Q'},
    {'text': 'خدمة حبيب جرجس لحديثي التخرج - بطاقة', 'ecc': 'M'},
    {'text': 'x' * 150, 'ecc': 'L'},
    {'text': 'https://example.org/a?b=c&d=e#f', 'ecc': 'H'},
])

# 4. degraded images for the app payload
def down(img):
    small = cv2.resize(img, None, fx=0.4, fy=0.4, interpolation=cv2.INTER_AREA)
    return small

def blur(img):
    return cv2.GaussianBlur(img, (0, 0), 3)

def rotate(img):
    h, w = img.shape
    M = cv2.getRotationMatrix2D((w / 2, h / 2), 7, 1.0)
    return cv2.warpAffine(img, M, (w, h), borderValue=255)

app_jobs = [{'text': t, 'ecc': 'Q'} for t in payloads]
run('degraded: downscale', app_jobs, down)
run('degraded: blur', app_jobs, blur)
run('degraded: rotate 7deg', app_jobs, rotate)

print('TOTAL %d/%d decoded by BOTH zbar and OpenCV-Aruco' % (good, total))
print('(legacy cv2.QRCodeDetector missed %d of those, decoders agree the symbols are valid)' % len(LEGACY_MISSES))
sys.exit(0 if good == total else 1)
