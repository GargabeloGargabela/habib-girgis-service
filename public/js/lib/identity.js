// What makes one service look different from another (its name, the two lines on the card, its logo), and the rules for
// service ids. Pure functions: no screen and no database in here.

/** The logo of the app itself (a file of the app, so it also works offline): shown where a service has no logo of its own. */
export const DEFAULT_LOGO = 'icons/icon-192.png';

/** A service id is a short English word: it is part of the database path and of firestore.rules (keep the two in sync). */
export const SERVICE_ID_RE = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;

/** '' when the id is fine, otherwise an Arabic message that says what to fix. */
export function checkServiceId(id) {
  const v = String(id ?? '');
  if (!v) return 'اكتب معرّف الخدمة';
  if (!SERVICE_ID_RE.test(v)) return 'المعرّف: حروف إنجليزية صغيرة وأرقام وشرطة (-) فقط، من حرفين إلى 40، ولا يبدأ ولا ينتهي بشرطة';
  return '';
}

/**
 * The settings every screen reads (`ctx.config`): the app's static settings with the opened service's own identity on top.
 * A service made by hand before the platform existed has no card lines of its own, so it keeps the ones from config.js.
 */
export function effectiveConfig(base, service, logo = null) {
  const card = base.card || {};
  return {
    ...base,
    serviceId: service?.id || base.serviceId,
    serviceName: service?.name || base.serviceName,
    card: {
      title: service && service.cardTitle !== undefined ? service.cardTitle : card.title,
      subtitle: service && service.cardSubtitle !== undefined ? service.cardSubtitle : card.subtitle,
    },
    logo: logo || null,
  };
}

/** The path of the login-index entry that says "this e-mail belongs to this service" (written together with the team entry). */
export function membershipPath(email, serviceId) {
  return `userServices/${email}/services/${serviceId}`;
}

/** The collection that holds one person's login-index entries (one entry per service the person belongs to). */
export const membershipsPath = (email) => `userServices/${email}/services`;

/** The largest logo the rules accept, in characters of its data address. Keep in sync with validBranding in firestore.rules. */
export const MAX_LOGO_CHARS = 150000;
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

/** '' when the logo can be stored, otherwise an Arabic message that says why not. */
export function checkLogo(dataUrl) {
  const v = String(dataUrl ?? '');
  if (!LOGO_RE.test(v)) return 'صيغة الصورة غير مدعومة (المسموح: PNG أو JPEG أو WebP)';
  if (v.length > MAX_LOGO_CHARS) return 'الصورة كبيرة جداً، اختر صورة أصغر';
  return '';
}

/**
 * Where a person lands right after signing in, decided from what has been heard so far (call it again whenever an answer arrives).
 *  - owner:      true / false when the platform answered, null while it has not;
 *  - members:    ids of the services in the person's login index, null while unknown. An EMPTY answer from the local cache is
 *                not an answer (the caller leaves it null until the server has spoken);
 *  - defaultId:  the service of this installation (config.js), tried when the login index knows nothing about the person;
 *  - remembered: the service this person had open a moment ago in this browser tab (a reload keeps the place);
 *  - graceOver:  the owner answer is taking long although the person already belongs to a service: stop waiting for it;
 *  - slow:       nothing has been heard for a while (no connection): try the service of this installation.
 * Returns { kind: 'wait' | 'platform' | 'choose' | 'denied' } or { kind: 'service', id, legacy?, tentative? }.
 */
export function decideLanding({ owner = null, members = null, defaultId = null, remembered = null, graceOver = false, slow = false } = {}) {
  if (owner === true) return remembered ? { kind: 'service', id: remembered } : { kind: 'platform' };
  const ownerSettled = owner === false || graceOver;
  if (members && members.length && ownerSettled) {
    if (members.length === 1) return { kind: 'service', id: members[0] };
    return remembered && members.includes(remembered) ? { kind: 'service', id: remembered } : { kind: 'choose' };
  }
  if (owner === false && members && members.length === 0) {
    return defaultId ? { kind: 'service', id: defaultId, legacy: true } : { kind: 'denied' };
  }
  if (slow && defaultId) return { kind: 'service', id: defaultId, legacy: true, tentative: true };
  return { kind: 'wait' };
}
