// Even frames on any panel. The browser calls us once per refresh (240 times a second on a gaming laptop, 60 on battery);
// we draw every Nth refresh, with the smallest N the machine can really hold. A steady 80 looks better than a 120 that stumbles.
const WINDOW = 64, SLOWEST = 1000 / 28;                            // refreshes watched to measure the panel; never plan for less than 30 frames a second

/** @returns {{ watch(now: number): void, due(now: number, want: number): number, spent(ms: number): void, reset(): void, readonly every: number, readonly refresh: number, readonly interval: number }} */
export function createPacer() {
  const seen = new Float64Array(WINDOW), sort = new Float64Array(WINDOW), cost = new Float64Array(WINDOW), rank = new Float64Array(WINDOW);
  let n = 0, last = 0, drawn = 0, refresh = 1000 / 60, extra = 0, frames = 0, late = 0, costs = 0, calm = 0, patience = 6, wanted = 0, since = 0, tried = false;
  const base = () => Math.max(1, Math.round(1000 / wanted / refresh)), plan = () => (base() + extra) * refresh;
  const step = (by) => { extra += by; tried = by < 0; frames = late = calm = since = 0; };

  /** The panel's own beat. Heavy frames swallow refreshes, so look at the quick quarter, and do not mistake a multiple of the known beat for a slower panel. */
  function measure() {
    const m = Math.min(n, WINDOW); sort.set(seen); const r = sort.subarray(0, m).sort()[m >> 2], k = r / refresh; if (Math.abs(k - 1) < 0.1) { refresh = r; return; }
    if (n > WINDOW && k > 1 && Math.abs(k - Math.round(k)) < 0.06) return; refresh = r; extra = frames = late = 0;
  }

  /** A second has passed: are we keeping up, or could we do better? */
  function judge() {
    const m = Math.min(costs, WINDOW); rank.set(cost); const heavy = m ? rank.subarray(0, m).sort()[Math.floor(m * 0.95)] : 0;
    if (late > frames * 0.08 && plan() + refresh <= SLOWEST) { if (tried && since < 4) patience = Math.min(60, patience * 2); step(1); return; }      // fell straight back: wait longer before the next try
    calm = extra > 0 && heavy < (plan() - refresh) * 0.72 ? calm + 1 : 0; if (calm >= patience) step(-1); else since++;
    frames = late = 0;
  }

  return {
    /** Only looks at the panel. Call it for every refresh while the game still loads: once heavy frames are drawn, single refreshes are hard to see. */
    watch(now) { const gap = now - last; last = now; if (gap > 0.5 && gap < 100) { seen[n++ % WINDOW] = gap; if (n % 16 === 0) measure(); } },
    /** Call for every refresh with its timestamp. Returns the milliseconds since the last drawn frame, or 0 to skip this one. want: frames a second worth drawing. */
    due(now, want) {
      if (want !== wanted) { wanted = want; extra = 0; patience = 6; tried = false; since = frames = late = 0; }
      this.watch(now); const dt = now - drawn; if (dt < plan() - refresh * 0.6) return 0;
      drawn = now; if (dt > 250) return dt;                         // the tab was away
      frames++; if (dt > plan() + refresh * 0.5) late++; if (n > WINDOW && frames * plan() >= 1000) judge();
      return dt;
    },
    /** What the last drawn frame cost: the slower of processor and graphics chip. */
    spent(ms) { cost[costs++ % WINDOW] = ms; },
    /** Forget lateness, for example after a loading pause. */
    reset() { frames = late = 0; },
    get every() { return base() + extra; }, get refresh() { return refresh; }, get interval() { return plan(); },
  };
}
