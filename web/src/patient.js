// Reading testnet patiently. For reads only: a read moves nothing, so asking
// again is always safe. Never use this around anything that signs or sends.

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** `read()`'s answer, or a rejection if none comes within `limit` ms. */
function within(read, limit) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('no answer in time')), limit); });
  return Promise.race([read(), late]).finally(() => clearTimeout(timer));
}

/**
 * Runs `read` until it answers, up to `tries` times, waiting 1, 2, 3...
 * seconds in between; an attempt with no answer in `limit` ms counts as
 * failed. Throws the last failure. `wanted()` false stops it early (the
 * screen has moved on).
 */
export async function patiently(read, { tries = 4, limit = 20_000, sleep = wait, wanted = () => true } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await within(read, limit);
    } catch (e) {
      if (i >= tries || !wanted()) throw e;
      await sleep(1_000 * i);
    }
  }
}
