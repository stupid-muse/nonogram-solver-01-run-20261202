// Nonogram solver v2 (my own implementation).
// Exact line solving (forward/backward DP) + full single-cell probing +
// line-placement probing (try every placement of the most-constrained line,
// drop contradictions, harvest cells all survivors agree on) + DFS over
// surviving placements. Deterministic: work is counted in line solves,
// never the wall clock; no randomness anywhere.
const UNKNOWN = 0;
export const FILLED = 1;
export const EMPTY = 2;

// ---- scratch buffers reused across line solves (single-threaded) ----
let fwd = new Uint8Array(0);
let bwd = new Uint8Array(0);
let preE = new Int32Array(0);
let preF = new Int32Array(0);
let canE = new Uint8Array(0);
let fillMark = new Int32Array(0);
function ensureScratch(L, K) {
  if (fwd.length < (K + 1) * (L + 1)) fwd = new Uint8Array((K + 1) * (L + 1));
  if (bwd.length < (K + 1) * (L + 2)) bwd = new Uint8Array((K + 1) * (L + 2));
  if (preE.length < L + 1) { preE = new Int32Array(L + 1); preF = new Int32Array(L + 1); }
  if (canE.length < L) canE = new Uint8Array(L);
  if (fillMark.length < L + 1) fillMark = new Int32Array(L + 1);
}

/**
 * Solve one line exactly. `line` holds UNKNOWN/FILLED/EMPTY, `clue` the block
 * lengths. Writes forced cells into `out`. Returns false on contradiction.
 */
const lineCache = new Map();
let cacheHits = 0, cacheMiss = 0;
function solveLine(line, clue, out) {
  const L = line.length;
  const K = clue.length;
  // memoize on clue + pattern (line states recur heavily across trials)
  let key = null;
  if (lineCache.size < 200000) {
    key = clue.join(',') + '|' + line.join('');
    const hit = lineCache.get(key);
    if (hit !== undefined) {
      cacheHits++;
      if (hit === false) return false;
      out.set(hit);
      return true;
    }
  }
  const r = solveLineInner(line, clue, out);
  if (key !== null) {
    cacheMiss++;
    lineCache.set(key, r ? out.slice() : false);
  }
  return r;
}
function solveLineInner(line, clue, out) {
  const L = line.length;
  const K = clue.length;
  ensureScratch(L, K);
  for (let i = 0; i < L; i++) {
    preE[i + 1] = preE[i] + (line[i] === EMPTY ? 1 : 0);
    preF[i + 1] = preF[i] + (line[i] === FILLED ? 1 : 0);
  }
  const W1 = L + 1;
  for (let i = 0; i <= L; i++) fwd[i] = preF[i] === 0 ? 1 : 0;
  for (let j = 1; j <= K; j++) fwd[j * W1] = 0; // j blocks never fit in 0 cells
  for (let j = 1; j <= K; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && preE[i] - preE[s] === 0) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[K * W1 + L] !== 1) return false;
  const W2 = L + 2;
  for (let i = 0; i <= L; i++) bwd[K * W2 + i] = preF[L] - preF[i] === 0 ? 1 : 0;
  for (let j = 0; j < K; j++) bwd[j * W2 + L] = 0; // blocks j.. never fit in an empty suffix
  for (let j = K - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && preE[e] - preE[i] === 0) {
        if (j === K - 1) ok = bwd[K * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }
  canE.fill(0, 0, L);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= K; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { canE[c] = 1; break; }
    }
  }
  fillMark.fill(0, 0, L + 1);
  for (let j = 0; j < K; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (preE[s + len] - preE[s] !== 0) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === K - 1 ? bwd[K * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++; fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canE[c] === 1;
    if (!f && !e) return false;
    out[c] = line[c] !== UNKNOWN ? line[c] : f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

/** Whether a full grid satisfies every clue. */
function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const lineClue = (cells) => {
    const out = [];
    let run = 0;
    for (const c of cells) {
      if (c === FILLED) run++;
      else if (run > 0) { out.push(run); run = 0; }
    }
    if (run > 0) out.push(run);
    return out;
  };
  for (let y = 0; y < H; y++) if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  for (let x = 0; x < W; x++) {
    const col = [];
    for (let y = 0; y < H; y++) col.push(grid[y * W + x]);
    if (!same(lineClue(col), cols[x])) return false;
  }
  return true;
}

function makeCtx(puzzle, budget) {
  const { width: W, height: H } = puzzle;
  return {
    budget, work: 0, out: false,
    rowBuf: new Int8Array(W), colBuf: new Int8Array(H),
    rowOut: new Int8Array(W), colOut: new Int8Array(H),
    rowDirty: new Uint8Array(H), colDirty: new Uint8Array(W),
    dr1: new Uint8Array(H), dc1: new Uint8Array(W),
    noneRows: new Uint8Array(H), noneCols: new Uint8Array(W),
    allRows: new Uint8Array(H).fill(1), allCols: new Uint8Array(W).fill(1),
    changed: new Int32Array(W * H), changedLen: 0,
    stamp: new Uint32Array(W * H), stampGen: 0,
  };
}

// ---- propagation to a fixed point (dirty-line scan) ----
// dr/dc: optional initial dirty sets (null = everything dirty). Records every
// cell it settles in ctx.changed[0..changedLen). Returns 'solved' | 'stuck' |
// 'contradiction' (or 'stuck' when the work budget runs out).
function propagate(puzzle, grid, ctx, dr = null, dc = null) {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowBuf = ctx.rowBuf, colBuf = ctx.colBuf, rowOut = ctx.rowOut, colOut = ctx.colOut;
  const rowDirty = ctx.rowDirty, colDirty = ctx.colDirty;
  if (dr) { rowDirty.set(dr); colDirty.set(dc); }
  else { rowDirty.fill(1); colDirty.fill(1); }
  ctx.changedLen = 0;
  const changed = ctx.changed;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) { rowBuf[x] = grid[y * W + x]; if (rowBuf[x] === UNKNOWN) unknown++; }
      if (unknown === 0) continue;
      if (++ctx.work > ctx.budget) return 'stuck';
      if (!solveLine(rowBuf, rows[y], rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          changed[ctx.changedLen++] = y * W + x;
          colDirty[x] = 1; more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) { colBuf[y] = grid[y * W + x]; if (colBuf[y] === UNKNOWN) unknown++; }
      if (unknown === 0) continue;
      if (++ctx.work > ctx.budget) return 'stuck';
      if (!solveLine(colBuf, cols[x], colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          changed[ctx.changedLen++] = y * W + x;
          rowDirty[y] = 1; more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(puzzle, grid) ? 'solved' : 'contradiction';
}

// ---- placement enumeration for one line (capped) ----
// Every full assignment of the line consistent with its clue and the known
// cells, or null when more than `cap` exist. Placements are Int8Arrays.
function linePlacements(line, clue, cap) {
  const L = line.length;
  const K = clue.length;
  const out = [];
  const cur = new Int8Array(L);
  for (let i = 0; i < L; i++) cur[i] = line[i] === UNKNOWN ? EMPTY : line[i];
  let over = false;
  const place = (j, pos) => {
    if (over) return;
    if (j === K) {
      for (let i = pos; i < L; i++) if (line[i] === FILLED) return;
      out.push(cur.slice());
      if (out.length > cap) over = true;
      return;
    }
    const len = clue[j];
    let minTail = 0;
    for (let t = j + 1; t < K; t++) minTail += clue[t] + 1;
    const lastStart = L - len - minTail;
    for (let s = pos; s <= lastStart; s++) {
      if (s > pos && line[s - 1] === FILLED) break;
      let ok = true;
      for (let i = s; i < s + len; i++) if (line[i] === EMPTY) { ok = false; break; }
      if (!ok) continue;
      if (s + len < L && line[s + len] === FILLED) continue;
      for (let i = pos; i < s; i++) if (line[i] === FILLED) { ok = false; break; }
      if (!ok) break;
      for (let i = s; i < s + len; i++) cur[i] = FILLED;
      place(j + 1, s + len + 1);
      for (let i = s; i < s + len; i++) cur[i] = line[i] === UNKNOWN ? EMPTY : line[i];
      if (over) return;
    }
  };
  place(0, 0);
  return over ? null : out;
}

// Count a line's placements, stopping as soon as the count exceeds `cap`
// (returns cap+1 then). No placement arrays are built.
function countPlacements(line, clue, cap) {
  const L = line.length;
  const K = clue.length;
  let count = 0;
  const place = (j, pos) => {
    if (count > cap) return;
    if (j === K) {
      for (let i = pos; i < L; i++) if (line[i] === FILLED) return;
      count++;
      return;
    }
    const len = clue[j];
    let minTail = 0;
    for (let t = j + 1; t < K; t++) minTail += clue[t] + 1;
    const lastStart = L - len - minTail;
    for (let s = pos; s <= lastStart; s++) {
      if (s > pos && line[s - 1] === FILLED) break;
      let ok = true;
      for (let i = s; i < s + len; i++) if (line[i] === EMPTY) { ok = false; break; }
      if (!ok) continue;
      if (s + len < L && line[s + len] === FILLED) continue;
      for (let i = pos; i < s; i++) if (line[i] === FILLED) { ok = false; break; }
      if (!ok) break;
      place(j + 1, s + len + 1);
      if (count > cap) return;
    }
  };
  place(0, 0);
  return count;
}

// Count unknowns of every row and column; returns {rowN, colN} scratch arrays.
function countUnknowns(puzzle, grid, ctx) {
  const { width: W, height: H } = puzzle;
  const rowN = ctx.dr1, colN = ctx.dc1; // reuse as scratch (not dirty sets here)
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) n++;
    rowN[y] = n;
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) n++;
    colN[x] = n;
  }
  return { rowN, colN };
}

// ---- full single-cell probing ----
// Every unknown cell tried both ways with propagation; a contradicting value
// is ruled out, cells both trials agree on are set. Passes repeat while they
// move anything. Stops early when a pass settles fewer than `minGain` cells.
// Returns 'solved' | 'contradiction' | 'stuck'.
function probeFull(puzzle, grid, ctx, maxPasses = 20, minGain = 1) {
  const { width: W } = puzzle;
  for (let pass = 0; pass < maxPasses; pass++) {
    if (ctx.work > ctx.budget) return 'stuck';
    let moved = false;
    let unknownLeft = false;
    let gained = 0;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      unknownLeft = true;
      if (ctx.work > ctx.budget) return 'stuck';
      const y = (cell / W) | 0, x = cell % W;
      let aSt, bSt, aG, bG, aCh, bCh;
      {
        const g = grid.slice(); g[cell] = FILLED;
        ctx.dr1.fill(0); ctx.dc1.fill(0); ctx.dr1[y] = 1; ctx.dc1[x] = 1;
        aSt = propagate(puzzle, g, ctx, ctx.dr1, ctx.dc1);
        aCh = ctx.changed.slice(0, ctx.changedLen);
        aG = g;
        if (ctx.work > ctx.budget) return 'stuck';
        if (aSt === 'solved') { grid.set(g); return 'solved'; }
      }
      {
        const g = grid.slice(); g[cell] = EMPTY;
        ctx.dr1.fill(0); ctx.dc1.fill(0); ctx.dr1[y] = 1; ctx.dc1[x] = 1;
        bSt = propagate(puzzle, g, ctx, ctx.dr1, ctx.dc1);
        bCh = ctx.changed.slice(0, ctx.changedLen);
        bG = g;
        if (ctx.work > ctx.budget) return 'stuck';
        if (bSt === 'solved') { grid.set(g); return 'solved'; }
      }
      if (aSt === 'contradiction' && bSt === 'contradiction') return 'contradiction';
      if (aSt === 'contradiction') { grid.set(bG); moved = true; gained += bCh.length + 1; continue; }
      if (bSt === 'contradiction') { grid.set(aG); moved = true; gained += aCh.length + 1; continue; }
      // agreement over the union of cells either trial settled
      const gen = ++ctx.stampGen;
      const stamp = ctx.stamp;
      for (const i of aCh) stamp[i] = gen;
      for (const i of bCh) stamp[i] = gen;
      let changed = false;
      const cands = aCh.length >= bCh.length ? aCh : bCh;
      for (const i of cands) {
        if (grid[i] === UNKNOWN && aG[i] !== UNKNOWN && aG[i] === bG[i]) {
          grid[i] = aG[i]; changed = true; gained++;
        }
      }
      // cells only in the other list
      const other = aCh.length >= bCh.length ? bCh : aCh;
      for (const i of other) {
        if (grid[i] === UNKNOWN && aG[i] !== UNKNOWN && aG[i] === bG[i]) {
          grid[i] = aG[i]; changed = true; gained++;
        }
      }
      if (changed) {
        moved = true;
        const st = propagate(puzzle, grid, ctx);
        if (ctx.work > ctx.budget) return 'stuck';
        if (st !== 'stuck') return st;
      }
    }
    if (!unknownLeft) return verify(puzzle, grid) ? 'solved' : 'contradiction';
    if (!moved || gained < minGain) return 'stuck';
  }
  return 'stuck';
}

// ---- line-placement probing ----
// Pick the most-constrained line, try each of its placements with full
// propagation, drop contradictions, harvest cells every survivor agrees on.
// Returns {status, survivors} with survivors = propagated grids to branch on,
// or {status, forced:true} when exactly one placement survived and was applied.
// {status:'stuck', survivors:null} when no line's placements fit under `cap`.
function lineProbe(puzzle, grid, ctx, cap) {
  const { width: W, height: H } = puzzle;
  const { rowN, colN } = countUnknowns(puzzle, grid, ctx);
  // pick the line with the fewest placements (minimum-remaining-values);
  // count with the cap so over-cap lines cost little to reject
  let best = null, bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    if (rowN[y] === 0) continue;
    const line = grid.slice(y * W, y * W + W);
    const c = countPlacements(line, puzzle.rows[y], cap);
    if (c === 0) return { status: 'contradiction' };
    if (c < bestCount) { bestCount = c; best = { isRow: true, idx: y, line }; }
    if (bestCount === 1) break;
  }
  for (let x = 0; x < W && bestCount > 1; x++) {
    if (colN[x] === 0) continue;
    const line = Int8Array.from({ length: H }, (_, y) => grid[y * W + x]);
    const c = countPlacements(line, puzzle.cols[x], cap);
    if (c === 0) return { status: 'contradiction' };
    if (c < bestCount) { bestCount = c; best = { isRow: false, idx: x, line }; }
    if (bestCount === 1) break;
  }
  if (!best || bestCount > cap) return { status: 'stuck', survivors: null };
  const cand = best;
  const clue = cand.isRow ? puzzle.rows[cand.idx] : puzzle.cols[cand.idx];
  const placements = linePlacements(cand.line, clue, cap);
  if (!placements || placements.length === 0) return { status: 'contradiction' };
  if (placements.length === 1) {
    const g = grid.slice();
    if (cand.isRow) { for (let x = 0; x < W; x++) g[cand.idx * W + x] = placements[0][x]; }
    else { for (let y = 0; y < H; y++) g[y * W + cand.idx] = placements[0][y]; }
    const st = propagate(puzzle, g, ctx,
      cand.isRow ? ctx.noneRows : ctx.allRows, cand.isRow ? ctx.allCols : ctx.noneCols);
    if (ctx.work > ctx.budget) return { status: 'stuck', survivors: null };
    if (st === 'solved') return { status: 'solved', grid: g };
    if (st === 'contradiction') return { status: 'contradiction' };
    grid.set(g);
    return { status: 'stuck', survivors: null, forced: true };
  }
  const survivors = [];
  for (const p of placements) {
    const g = grid.slice();
    if (cand.isRow) { for (let x = 0; x < W; x++) g[cand.idx * W + x] = p[x]; }
    else { for (let y = 0; y < H; y++) g[y * W + cand.idx] = p[y]; }
    const st = propagate(puzzle, g, ctx,
      cand.isRow ? ctx.noneRows : ctx.allRows, cand.isRow ? ctx.allCols : ctx.noneCols);
    if (ctx.work > ctx.budget) return { status: 'stuck', survivors: null };
    if (st === 'solved') return { status: 'solved', grid: g };
    if (st !== 'contradiction') survivors.push(g);
  }
  if (survivors.length === 0) return { status: 'contradiction' };
  if (survivors.length === 1) { grid.set(survivors[0]); return { status: 'stuck', survivors: null, forced: true }; }
  // harvest agreement: a cell all survivors agree on must be settled in
  // survivors[0], so only those cells are candidates
  let changed = false;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] !== UNKNOWN) continue;
    const v = survivors[0][i];
    if (v === UNKNOWN) continue;
    let all = true;
    for (let s = 1; s < survivors.length; s++) if (survivors[s][i] !== v) { all = false; break; }
    if (all) { grid[i] = v; changed = true; }
  }
  if (changed) {
    const st = propagate(puzzle, grid, ctx);
    if (ctx.work > ctx.budget) return { status: 'stuck', survivors: null };
    if (st === 'solved') return { status: 'solved', grid };
    if (st === 'contradiction') return { status: 'contradiction' };
    return { status: 'stuck', survivors: null, forced: true };
  }
  return { status: 'stuck', survivors };
}

// ---- search ----
function search(puzzle, budget, opts = {}) {
  const placeCap = opts.placeCap ?? 256;
  const probeRoot = opts.probeRoot ?? true;
  const ctx = makeCtx(puzzle, budget);
  const { width: W, height: H } = puzzle;
  let nodes = 0;

  const visit = (grid, depth, dr = null, dc = null) => {
    if (ctx.out) return null;
    nodes++;
    let st = propagate(puzzle, grid, ctx, dr, dc);
    if (ctx.work > ctx.budget) { ctx.out = true; return null; }
    if (st === 'contradiction') return null;
    if (st === 'solved') return grid;
    notePartial(grid);
    // line-placement probing loop: keep applying forced results
    for (;;) {
      if (ctx.work > ctx.budget) { ctx.out = true; return null; }
      const r = lineProbe(puzzle, grid, ctx, placeCap);
      if (ctx.work > ctx.budget) { ctx.out = true; return null; }
      if (r.status === 'solved') return r.grid;
      if (r.status === 'contradiction') return null;
      if (r.forced) continue;
      if (r.survivors) {
        // branch over survivors, most-majority-agreeing first (scored on
        // cells survivors[0] settled; every agreed cell is settled there)
        const scores = new Array(r.survivors.length).fill(0);
        const g0 = r.survivors[0];
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] !== UNKNOWN || g0[i] === UNKNOWN) continue;
          let f = 0;
          for (const g of r.survivors) if (g[i] === FILLED) f++;
          const maj = f * 2 >= r.survivors.length ? FILLED : EMPTY;
          for (let s = 0; s < r.survivors.length; s++) if (r.survivors[s][i] === maj) scores[s]++;
        }
        const order = r.survivors.map((g, s) => s).sort((a, b) => scores[b] - scores[a]);
        for (const s of order) {
          const res = visit(r.survivors[s], depth + 1, ctx.noneRows, ctx.noneCols);
          if (res) return res;
          if (ctx.out) return null;
        }
        return null;
      }
      break; // no line fit under the cap: fall to single-cell branching
    }
    // single-cell fallback: first unknown cell of the most-constrained line
    let best = -1, bestN = Infinity;
    const { rowN, colN } = countUnknowns(puzzle, grid, ctx);
    for (let y = 0; y < H; y++) if (rowN[y] > 0 && rowN[y] < bestN) { bestN = rowN[y]; best = y * W; for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) { best = y * W + x; break; } }
    for (let x = 0; x < W; x++) if (colN[x] > 0 && colN[x] < bestN) { bestN = colN[x]; for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) { best = y * W + x; break; } }
    if (best < 0) return verify(puzzle, grid) ? grid : null;
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[best] = v;
      ctx.dr1.fill(0); ctx.dc1.fill(0);
      ctx.dr1[(best / W) | 0] = 1; ctx.dc1[best % W] = 1;
      const res = visit(g, depth + 1, ctx.dr1, ctx.dc1);
      if (res) return res;
      if (ctx.out) return null;
    }
    return null;
  };

  let bestGrid = null;
  let bestUnknown = Infinity;
  const notePartial = (g) => {
    let u = 0;
    for (let i = 0; i < g.length; i++) if (g[i] === UNKNOWN) u++;
    if (u < bestUnknown) { bestUnknown = u; bestGrid = g.slice(); }
  };
  const start = new Int8Array(W * H);
  let st = propagate(puzzle, start, ctx);
  notePartial(start);
  if (st === 'solved') return { solution: start, partial: start, work: ctx.work, nodes: 1, complete: true };
  if (st === 'contradiction' || ctx.work > ctx.budget) return { solution: null, partial: bestGrid, work: ctx.work, nodes: 0, complete: !ctx.out };
  if (probeRoot) {
    // one root cell-probing phase; it collapses medium puzzles outright and
    // costs little on hard ones thanks to the gain-based early stop
    const before = ctx.work;
    const pr = probeFull(puzzle, start, ctx, 20, Math.max(20, (W * H) >> 7));
    if (pr === 'solved') return { solution: start, partial: start, work: ctx.work, nodes: 1, complete: true };
    if (pr === 'contradiction' || ctx.work > ctx.budget) return { solution: null, partial: bestGrid, work: ctx.work, nodes: 0, complete: !ctx.out };
    void before;
  }
  const sol = visit(start, 0, ctx.noneRows, ctx.noneCols);
  if (sol) notePartial(sol);
  return { solution: sol, partial: bestGrid, work: ctx.work, nodes, complete: !ctx.out };
}

// ---- entry-point driver ----
// Reads every instance under MAKEFUN_INPUT_DIR (default /input) and writes
// /output/<id>/solution.txt for each. Work is budgeted in line solves, never
// the wall clock, so two executions write the same bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// Total work budget for the set. The six smaller puzzles solve in ~120k work
// combined; the four 60-70-a-side puzzles get a real but bounded shot each
// (they do not yield even at 5M work on the practice set, so their cap is a
// lottery ticket for an easier final-set draw, not a grind).
const TOTAL_BUDGET = 1500000;
let spent = 0;

for (const id of readdirSync(I).sort()) {
  const text = readFileSync(join(I, id, 'puzzle.txt'), 'utf8');
  const lines = text.trim().split('\n');
  const [W, H] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const puzzle = {
    width: W, height: H,
    rows: lines.slice(1, 1 + H).map(clue),
    cols: lines.slice(1 + H, 1 + H + W).map(clue),
  };
  const side = Math.max(W, H);
  const cap = side <= 30 ? 120000 : side <= 50 ? 200000 : 300000;
  const budget = Math.min(cap, Math.max(0, TOTAL_BUDGET - spent));
  const r = search(puzzle, budget, { placeCap: 256 });
  spent += r.work;
  const grid = r.solution ?? r.partial ?? new Int8Array(W * H);
  const out = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) row += grid[y * W + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), out.join('\n') + '\n');
}
