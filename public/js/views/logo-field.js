// The "service logo" part of a form: the picture in use, a button that picks a new one (it is shrunk on the spot) and a button
// that goes back to the app's own logo. A pick is only remembered here; the screen that owns the form saves it with its other fields.
import { html } from '../lib/util.js';
import { icon } from '../ui/kit.js';
import { shrinkLogo } from '../lib/logo.js';
import { DEFAULT_LOGO } from '../lib/identity.js';

/** The markup. `current` is the logo now in use (a data address) or null for the app's own logo. */
export const logoField = (current = null) => html`<div class="logo-field" data-logo>
  <div class="label">شعار الخدمة</div>
  <div class="logo-row">
    <img class="logo-preview" data-logo-preview src="${current || DEFAULT_LOGO}" alt="" width="72" height="72">
    <div class="stack tight">
      <label class="btn soft sm">${icon('upload', 18)} اختيار صورة<input type="file" accept="image/*" data-logo-file hidden></label>
      <button type="button" class="btn ghost sm" data-logo-reset ${current ? '' : 'hidden'}>العودة للشعار الافتراضي</button>
    </div>
  </div>
  <span class="hint">الأفضل صورة مربعة أو دائرية. تُصغَّر تلقائياً قبل الحفظ.</span>
  <span class="err" data-logo-err hidden></span>
</div>`;

/**
 * Wires the block found inside `scope` (call it once per block). `stored` is the logo saved now, if already known.
 * Returns { change, setStored(url) }. `change` is what saving should do about the logo: undefined = nothing, a data address = replace it,
 * null = remove it. `setStored` is for a stored logo that arrives late (it is read from the database after the sheet opened).
 */
export function bindLogoField(scope, stored = null) {
  const box = scope.querySelector('[data-logo]');
  const preview = box.querySelector('[data-logo-preview]');
  const reset = box.querySelector('[data-logo-reset]');
  const input = box.querySelector('[data-logo-file]');
  const err = box.querySelector('[data-logo-err]');
  let picked; // undefined = untouched, a data address, or null (= go back to the app's logo)

  const say = (message) => {
    err.textContent = message || '';
    err.hidden = !message;
  };
  const paint = () => {
    const shown = picked === undefined ? stored : picked;
    preview.src = shown || DEFAULT_LOGO;
    reset.hidden = !shown;
  };

  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = ''; // the same file can be chosen again
    if (!file) return;
    say('');
    box.classList.add('busy');
    const res = await shrinkLogo(file);
    box.classList.remove('busy');
    if (res.error) return say(res.error);
    picked = res.dataUrl;
    paint();
  });
  reset.addEventListener('click', () => {
    picked = null;
    say('');
    paint();
  });

  return {
    get change() {
      if (picked === undefined || picked === stored || (picked === null && !stored)) return undefined; // nothing to write
      return picked;
    },
    setStored(url) {
      stored = url || null;
      paint();
    },
  };
}
