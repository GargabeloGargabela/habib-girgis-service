// The login index ("this e-mail belongs to that service") is how the app finds a person's service when it opens.
// Every team entry made inside the app is written together with its index entry, but a team entry made before the
// platform existed, or by hand in the Firebase console, has none. This file works out which entries are missing; the
// store writes them. Nothing here reads or writes data, so it can be tested on its own.
import { membershipPath } from './identity.js';

/** The key that stands for one index entry in a set. */
export const indexKey = (email, serviceId) => `${email}|${serviceId}`;

/**
 * True when the team entry's id can be used as the e-mail of an index entry: lower case, one "@" and nothing that would
 * break a document path. (The rules refuse anything else, so an entry like that is reported, never written.)
 */
export const isIndexable = (id) => {
  const v = String(id ?? '');
  return v === v.toLowerCase() && /^[^\s/@]+@[^\s/@]+$/.test(v);
};

/**
 * Works out the index entries that are missing.
 *  - staff:   every team entry found in every service: [{ serviceId, id }] (`id` is the e-mail the entry is filed under);
 *  - indexed: the index entries that already exist, as indexKey() strings (any iterable);
 *  - by, nowMs: who repairs and when: both are stamped on each new entry, as the rules require.
 * Returns { checked, missing: [{ email, serviceId }], skipped: [{ id, serviceId }], ops } where `ops` holds one batch operation
 * per missing entry. The same person in two services needs one entry for each; the same entry twice is counted once.
 */
export function planIndexRepair({ staff, indexed, by, nowMs }) {
  const have = new Set(indexed);
  const seen = new Set();
  const plan = { checked: 0, missing: [], skipped: [], ops: [] };
  for (const { serviceId, id } of staff) {
    if (!isIndexable(id)) {
      plan.skipped.push({ id: String(id ?? ''), serviceId });
      continue;
    }
    const key = indexKey(id, serviceId);
    if (seen.has(key)) continue;
    seen.add(key);
    plan.checked++;
    if (have.has(key)) continue;
    plan.missing.push({ email: id, serviceId });
    plan.ops.push({ op: 'set', path: membershipPath(id, serviceId), data: { email: id, serviceId, updatedAt: nowMs, updatedBy: by } });
  }
  return plan;
}
