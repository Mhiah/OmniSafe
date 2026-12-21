import test from 'node:test';
import assert from 'node:assert/strict';
import { patiently } from '../src/patient.js';

const noWait = () => { const slept = []; return { slept, sleep: async (ms) => { slept.push(ms); } }; };

test('a read that fails is asked again, and the first answer is used', async () => {
  const { slept, sleep } = noWait();
  let calls = 0;
  assert.equal(await patiently(async () => { calls++; if (calls < 3) throw new Error('500'); return 'now'; }, { sleep }), 'now');
  assert.equal(calls, 3);
  assert.deepEqual(slept, [1_000, 2_000]);
});

test('a read that never answers is given up on and asked again', async () => {
  const { sleep } = noWait();
  let calls = 0;
  assert.equal(await patiently(() => (++calls === 1 ? new Promise(() => {}) : Promise.resolve('now')), { sleep, limit: 20 }), 'now');
  assert.equal(calls, 2);
});

test('it stops after its tries, or once nobody wants the answer, and says why', async () => {
  const { sleep } = noWait();
  let calls = 0;
  const fails = async () => { calls++; throw new Error('500'); };
  await assert.rejects(patiently(fails, { sleep, tries: 3 }), /500/);
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(patiently(fails, { sleep, wanted: () => false }), /500/);
  assert.equal(calls, 1);
});
