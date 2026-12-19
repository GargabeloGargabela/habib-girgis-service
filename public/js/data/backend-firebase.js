// The only file that talks to Firebase. Everything else uses the small interface below, which the
// demo backend (backend-demo.js) implements too:
//   onAuthChange(cb) signIn() signOut()
//   useService(id) serviceId     which service the calls below talk about (the platform owner can switch; null = none)
//   watchDoc(path, onData(doc|null, meta), onError)      path '' = the service document
//   watchCollection(name, query, onData(docs, meta), onError)
//   getCollection(name, query) -> Promise<docs>
//   newId(name) set(name, id, data, {merge}) update(name, id, patch) remove(name, id)
//   setService(data) serverTimestamp()
//   batch([{op, collection, id, data, merge} | {op, path, data, merge}])   `path` is a full document path from the database
//                                                                           root, e.g. services/<id>/members/<id> (any service)
//   watchRootDoc(path, onData, onError) watchRootCollection(path, onData, onError) getRootDoc(path) getRootCollection(path)
//                                               platform level: owners/<email>, services, userServices/<email>/services
//                                               (getRootCollection reads from the server only and fails when offline)
// Documents come back as plain objects { id, ...fields, _pending, _cache } with timestamps as ms.
import { SDK_VERSIONS, sdkBase } from './firebase-sdk.js';

async function loadSdk() {
  let last;
  for (const version of SDK_VERSIONS) {
    try {
      const base = sdkBase(version);
      const [app, auth, fs] = await Promise.all([
        import(`${base}/firebase-app.js`),
        import(`${base}/firebase-auth.js`),
        import(`${base}/firebase-firestore.js`),
      ]);
      return { version, app, auth, fs };
    } catch (e) {
      last = e;
    }
  }
  throw Object.assign(new Error('sdk-load-failed'), { code: 'sdk-load-failed', cause: last });
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;

/** Firestore Timestamp -> ms, recursively. */
function plain(v) {
  if (v && typeof v.toMillis === 'function') return v.toMillis();
  if (Array.isArray(v)) return v.map(plain);
  if (isPlainObject(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

/** Drops undefined values (Firestore rejects them) and our own `_meta`/`id` keys; keeps FieldValue sentinels intact. */
function prepare(v, top = false) {
  if (Array.isArray(v)) return v.map((x) => prepare(x));
  if (!isPlainObject(v)) return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (x === undefined) continue;
    if (top && (k.startsWith('_') || k === 'id')) continue;
    out[k] = prepare(x);
  }
  return out;
}

export async function createBackend({ firebase: firebaseConfig, serviceId: initialServiceId = null }) {
  const { version, app: A, auth: Au, fs: F } = await loadSdk();
  const app = A.initializeApp(firebaseConfig);
  const auth = Au.getAuth(app);

  let db;
  let persistence = 'persistent';
  try {
    // IndexedDB cache = the app keeps working with no connection; queued writes are sent later.
    db = F.initializeFirestore(app, {
      localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
    });
  } catch (e) {
    console.warn('Offline cache unavailable, falling back to memory cache', e);
    persistence = 'memory';
    db = F.getFirestore(app);
  }

  // The service the calls talk about. The store sets it when a service is opened (a platform owner can open several in turn).
  let serviceId = initialServiceId;
  const current = () => {
    if (!serviceId) throw Object.assign(new Error('no-service-open'), { code: 'no-service-open' });
    return serviceId;
  };
  const col = (name) => F.collection(db, 'services', current(), name);
  const refOf = (name, id) => F.doc(db, 'services', current(), name, id);
  const pathRef = (path) => (path ? F.doc(db, 'services', current(), ...path.split('/')) : F.doc(db, 'services', current()));
  const rootDoc = (path) => F.doc(db, ...path.split('/'));
  const rootCol = (path) => F.collection(db, ...path.split('/'));
  const buildQuery = (name, { where = [], orderBy = null, limit = null } = {}) => {
    const parts = where.map(([field, op, value]) => F.where(field, op, value));
    if (orderBy) parts.push(F.orderBy(orderBy[0], orderBy[1] || 'asc'));
    if (limit) parts.push(F.limit(limit));
    return F.query(col(name), ...parts);
  };
  const norm = (snap) => ({
    id: snap.id,
    ...plain(snap.data({ serverTimestamps: 'estimate' })),
    _pending: snap.metadata.hasPendingWrites,
    _cache: snap.metadata.fromCache,
  });

  let authError = null;
  // Completes a sign-in that used the redirect fallback; popup sign-ins don't need it.
  Au.getRedirectResult(auth).catch((e) => {
    authError = e;
  });

  return {
    mode: 'firebase',
    get serviceId() {
      return serviceId;
    },
    useService(id) {
      serviceId = id || null;
    },
    info: { sdkVersion: version, persistence },
    takeAuthError() {
      const e = authError;
      authError = null;
      return e;
    },

    onAuthChange(cb) {
      return Au.onAuthStateChanged(auth, (u) =>
        cb(u ? { email: String(u.email || '').toLowerCase(), name: u.displayName || '', photo: u.photoURL || '' } : null),
      );
    },

    async signIn() {
      const provider = new Au.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        await Au.signInWithPopup(auth, provider);
      } catch (e) {
        if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return;
        if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
          await Au.signInWithRedirect(auth, provider);
          return;
        }
        throw e;
      }
    },

    async signOut() {
      await Au.signOut(auth);
      // Don't leave members' data on a shared phone after an explicit sign-out.
      try {
        await F.terminate(db);
        await F.clearIndexedDbPersistence(db);
      } catch (e) {
        console.warn('Could not clear the local cache', e);
      }
    },

    watchDoc(path, onData, onError) {
      return F.onSnapshot(
        pathRef(path),
        { includeMetadataChanges: true },
        (snap) => onData(snap.exists() ? norm(snap) : null, { fromCache: snap.metadata.fromCache }),
        (err) => onError && onError(err),
      );
    },

    watchCollection(name, query, onData, onError) {
      return F.onSnapshot(
        buildQuery(name, query),
        { includeMetadataChanges: true },
        (snap) => onData(snap.docs.map(norm), { fromCache: snap.metadata.fromCache }),
        (err) => onError && onError(err),
      );
    },

    async getCollection(name, query) {
      const snap = await F.getDocs(buildQuery(name, query));
      return snap.docs.map(norm);
    },

    // Platform level: documents outside the opened service (the owners list, the services, the login index).
    watchRootDoc(path, onData, onError) {
      return F.onSnapshot(
        rootDoc(path),
        { includeMetadataChanges: true },
        (snap) => onData(snap.exists() ? norm(snap) : null, { fromCache: snap.metadata.fromCache }),
        (err) => onError && onError(err),
      );
    },

    watchRootCollection(path, onData, onError) {
      return F.onSnapshot(
        rootCol(path),
        { includeMetadataChanges: true },
        (snap) => onData(snap.docs.map(norm), { fromCache: snap.metadata.fromCache }),
        (err) => onError && onError(err),
      );
    },

    async getRootDoc(path) {
      const snap = await F.getDoc(rootDoc(path));
      return snap.exists() ? norm(snap) : null;
    },

    /** A whole collection outside the opened service, read from the server and never from the local copy (a maintenance tool must not act on stale data). */
    async getRootCollection(path) {
      const snap = await F.getDocsFromServer(rootCol(path));
      return snap.docs.map(norm);
    },

    newId: (name) => F.doc(col(name)).id,
    serverTimestamp: () => F.serverTimestamp(),

    set: (name, id, data, { merge = false } = {}) => F.setDoc(refOf(name, id), prepare(data, true), merge ? { merge: true } : {}),
    update: (name, id, patch) => F.updateDoc(refOf(name, id), prepare(patch, true)),
    remove: (name, id) => F.deleteDoc(refOf(name, id)),
    setService: (data) => F.setDoc(F.doc(db, 'services', current()), prepare(data, true), { merge: true }),

    batch(ops) {
      const b = F.writeBatch(db);
      for (const o of ops) {
        const ref = o.path ? rootDoc(o.path) : refOf(o.collection, o.id);
        if (o.op === 'set') b.set(ref, prepare(o.data, true), o.merge ? { merge: true } : {});
        else if (o.op === 'update') b.update(ref, prepare(o.data, true));
        else if (o.op === 'delete') b.delete(ref);
        else throw new Error('Unknown batch op: ' + o.op);
      }
      return b.commit();
    },
  };
}
