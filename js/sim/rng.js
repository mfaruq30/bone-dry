// Seeded random numbers for the simulation (mulberry32). Same seed, same race.
// The generator is itself a function, so it can stand in wherever Math.random would be passed.

/**
 * Makes a seeded generator. Calling it returns a float in [0, 1).
 * @param {number|string} seed
 * @returns {(() => number) & { range(a: number, b: number): number, int(n: number): number, chance(p: number): boolean,
 *   sign(): 1|-1, pick<T>(list: T[]): T, normal(mean?: number, sd?: number): number, shuffle<T>(list: T[]): T[],
 *   fork(label: number|string): any, state: number }}
 */
export function createRng(seed = 1) {
  let s = typeof seed === 'string' ? hashSeed(seed) : seed >>> 0;

  const rng = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  rng.range = (a, b) => a + (b - a) * rng();
  rng.int = (n) => Math.floor(rng() * n);              // 0 .. n-1
  rng.chance = (p) => rng() < p;
  rng.sign = () => (rng() < 0.5 ? -1 : 1);
  rng.pick = (list) => list[Math.floor(rng() * list.length)];
  // Box-Muller. 1 - rng() keeps log() away from zero.
  rng.normal = (mean = 0, sd = 1) => mean + sd * Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  rng.shuffle = (list) => {
    for (let i = list.length - 1; i > 0; i--) { const j = rng.int(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
    return list;
  };
  // An independent stream that does not advance this one: adding a feature must not change every other roll.
  rng.fork = (label) => createRng((hashSeed(String(label)) ^ Math.imul(s, 0x9e3779b1)) >>> 0);
  Object.defineProperty(rng, 'state', { get: () => s, set: (v) => { s = v >>> 0; } });
  return rng;
}

/** FNV-1a hash of a string to a 32-bit seed. */
export function hashSeed(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
