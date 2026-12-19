// A randomized run of finance operations through the real store (demo backend). Whatever happens, three things must hold:
//   1. the cumulative balance is exactly opening + payments + donations - expenses, in whole piasters (no month closing);
//   2. every change adds exactly one record to the change log, under the editor's e-mail;
//   3. editing, deleting and restoring never leave the screen's numbers different from the ledger.
// The generator is seeded, so a failure can be replayed by running the same seed again.
import test from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../public/js/', import.meta.url);
globalThis.location = { search: '', hash: '', href: 'http://localhost/' };
const { createBackend } = await import(new URL('data/backend-demo.js', root));
const { createStore } = await import(new URL('store.js', root));
const { CONFIG } = await import(new URL('config.js', root));
const { todayISO } = await import(new URL('lib/dates.js', root));

const flush = (ms = 70) => new Promise((r) => setTimeout(r, ms));

/** Small seeded random generator (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cents = (n) => Math.round(n * 100);

async function start() {
  const backend = await createBackend({ serviceId: CONFIG.serviceId, serviceName: 'اختبار', today: todayISO() });
  const store = createStore(backend, CONFIG);
  store.start();
  for (let i = 0; i < 60 && !(store.state.phase === 'ready' && store.state.financeConfig && store.state.loaded.members); i++) await flush(120);
  assert.equal(store.state.phase, 'ready');
  assert.ok(store.state.financeConfig, 'finance is set up in the demo data');
  return store;
}

for (const seed of [7, 2026]) {
  test(`random finance operations keep the balance exact and log every change once (seed ${seed})`, async () => {
    const store = await start();
    const S = store.state;
    const A = store.actions;
    const rand = rng(seed);
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const randomAmount = () => (1 + Math.floor(rand() * 40000)) / 100; // 0.01 .. 400.00 with piasters
    const today = todayISO();
    const servants = S.members.filter((m) => m.kind === 'servant');
    assert.ok(servants.length >= 4);

    // the model: what the ledger should contain, in piasters
    const model = new Map(S.ledger.map((e) => [e.id, { type: e.type, c: cents(e.amount) }]));
    const opening = cents(S.financeConfig.openingBalance);
    const deleted = [];
    const logCount = async () => (await A.loadLog({ limit: 100000 })).length;
    let logs = await logCount();

    const expectedBalance = () => {
      let c = opening;
      for (const { type, c: v } of model.values()) c += type === 'expense' ? -v : v;
      return c;
    };
    const verify = async (what, expectedLogDelta) => {
      await flush();
      const fin = store.finance();
      assert.equal(S.ledger.length, model.size, `${what}: entry count`);
      assert.equal(cents(fin.totals.balance), expectedBalance(), `${what}: balance`);
      const parts = fin.totals.payments + fin.totals.donations - fin.totals.expenses + fin.totals.opening;
      assert.equal(cents(parts), expectedBalance(), `${what}: balance = opening + payments + donations - expenses`);
      const now = await logCount();
      assert.equal(now - logs, expectedLogDelta, `${what}: log entries added`);
      logs = now;
    };

    const month = (back = 0) => {
      const [y, m] = today.slice(0, 7).split('-').map(Number);
      const idx = y * 12 + (m - 1) - back;
      return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
    };

    for (let step = 0; step < 55; step++) {
      const roll = rand();
      const ids = [...model.keys()];
      let what;
      let delta = 0;

      if (roll < 0.28) {
        const amount = randomAmount();
        const spread = rand() < 0.6;
        const res = A.addPayment({ memberId: pick(servants).id, month: month(Math.floor(rand() * 6)), amount, date: today }, { spread });
        assert.equal(res.ok, true, `payment: ${JSON.stringify(res)}`);
        assert.equal(res.ids.length, res.parts.length);
        assert.equal(res.parts.reduce((s, p) => s + cents(p.amount), 0), cents(amount), 'a spread payment is split without losing or inventing a piaster');
        res.ids.forEach((id, i) => model.set(id, { type: 'payment', c: cents(res.parts[i].amount) }));
        delta = res.ids.length;
        what = `step ${step} payment ${amount}${spread ? ' (spread)' : ''}`;
      } else if (roll < 0.42) {
        const amount = randomAmount();
        const donorType = pick(['servant', 'priest', 'other']);
        const res = A.addDonation({ donorType, memberId: donorType === 'servant' ? pick(servants).id : '', donorName: donorType === 'other' ? 'فاعل خير' : '', amount, date: today });
        assert.equal(res.ok, true, `donation: ${JSON.stringify(res)}`);
        model.set(res.id, { type: 'donation', c: cents(amount) });
        delta = 1;
        what = `step ${step} donation ${amount}`;
      } else if (roll < 0.58) {
        const amount = randomAmount();
        const res = A.addExpense({ category: pick(['gifts', 'drinks', 'food', 'bookings', 'other']), amount, date: today, title: 'مصروف تجريبي' });
        assert.equal(res.ok, true, `expense: ${JSON.stringify(res)}`);
        model.set(res.id, { type: 'expense', c: cents(amount) });
        delta = 1;
        what = `step ${step} expense ${amount}`;
      } else if (roll < 0.76 && ids.length) {
        const id = pick(ids);
        const amount = randomAmount();
        const res = A.updateEntry(id, { amount });
        assert.equal(res.ok, true, `edit: ${JSON.stringify(res)}`);
        if (!res.unchanged) {
          model.get(id).c = cents(amount);
          delta = 1;
        }
        what = `step ${step} edit ${id} -> ${amount}`;
      } else if (roll < 0.92 && ids.length) {
        const id = pick(ids);
        const old = S.ledger.find((e) => e.id === id);
        const res = A.deleteEntry(id);
        assert.equal(res.ok, true);
        deleted.push({ id, type: old.type, c: model.get(id).c });
        model.delete(id);
        delta = 1;
        what = `step ${step} delete ${id}`;
      } else if (deleted.length) {
        await flush();
        const gone = deleted.splice(Math.floor(rand() * deleted.length), 1)[0];
        const log = (await A.loadLog({ limit: 100000 })).find((l) => l.action === 'delete' && l.entryId === gone.id);
        assert.ok(log, 'the delete is in the change log');
        const res = A.restoreEntry(log);
        assert.equal(res.ok, true, `restore: ${JSON.stringify(res)}`);
        model.set(gone.id, { type: gone.type, c: gone.c });
        delta = 1;
        what = `step ${step} restore ${gone.id}`;
      } else {
        continue; // nothing to edit / delete / restore yet
      }
      await verify(what, delta);
    }

    // every log record names the editor, and a deleted entry can only be restored once
    const log = await A.loadLog({ limit: 100000 });
    assert.ok(log.length >= 30, 'the run produced a real history');
    assert.ok(log.every((l) => l.by === S.me.email && l.at > 0), 'each record carries the editor and the time');
    const again = deleted.length ? log.find((l) => l.action === 'delete' && l.entryId === deleted[0].id) : null;
    if (again) {
      A.restoreEntry(again);
      await flush();
      assert.equal(A.restoreEntry(again).ok, false, 'restoring an entry that is back already is refused');
    }
  });
}

test('an edit that changes nothing writes nothing, and a missing entry is refused', async () => {
  const store = await start();
  const A = store.actions;
  const S = store.state;
  const entry = S.ledger.find((e) => e.type === 'expense');
  const before = (await A.loadLog({ limit: 100000 })).length;
  assert.equal(A.updateEntry(entry.id, { amount: entry.amount }).unchanged, true);
  assert.equal(A.updateEntry('no-such-entry', { amount: 5 }).ok, false);
  assert.equal(A.deleteEntry('no-such-entry').ok, false);
  await flush();
  assert.equal((await A.loadLog({ limit: 100000 })).length, before);
});
