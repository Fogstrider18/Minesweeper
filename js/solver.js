/*
 * Minesweeper logic solver.
 *
 * Board knowledge is an Int16Array `state` of length w*h:
 *   UNKNOWN (-1)  cell not revealed and not known to be a mine
 *   MINE    (-2)  cell known to be a mine
 *   0..8          revealed number
 *
 * Deductions are graded by how much reasoning they need:
 *   1  Basic     one number on its own (all hidden neighbours are mines / all are safe)
 *   2  Pattern   two numbers together (1-1, 1-2, 1-2-1, 1-2-2-1 and friends)
 *   3  Advanced  a number with every number that touches it (triangles, chains)
 *   4  Expert    a whole frontier region at once, plus the remaining mine count
 *
 * Works in a browser window and in a Web Worker (attaches to self.MS).
 */
(function (root) {
  'use strict';
  var MS = root.MS || (root.MS = {});

  var UNKNOWN = -1, MINE = -2;
  var LEVEL_NAMES = ['', 'Basic', 'Pattern', 'Advanced', 'Expert'];

  var nbCache = {};
  function neighbors(w, h) {
    var key = w + 'x' + h;
    if (nbCache[key]) return nbCache[key];
    var n = w * h, out = new Array(n);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var list = [];
        for (var dy = -1; dy <= 1; dy++) {
          for (var dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            var nx = x + dx, ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < w && ny < h) list.push(ny * w + nx);
          }
        }
        out[y * w + x] = list;
      }
    }
    nbCache[key] = out;
    return out;
  }

  /* ---------- constraints ---------- */

  // Returns array of {cell, cells:[unknown neighbours], v:remaining mines}, or null if inconsistent.
  function buildConstraints(w, h, state) {
    var nb = neighbors(w, h), cons = [];
    for (var i = 0; i < state.length; i++) {
      var s = state[i];
      if (s < 0) continue;
      var list = nb[i], unk = [], m = 0;
      for (var k = 0; k < list.length; k++) {
        var t = state[list[k]];
        if (t === UNKNOWN) unk.push(list[k]);
        else if (t === MINE) m++;
      }
      if (!unk.length) { if (m !== s) return null; continue; }
      var v = s - m;
      if (v < 0 || v > unk.length) return null;
      cons.push({ cell: i, cells: unk, v: v });
    }
    return cons;
  }

  function cellIndex(cons) {
    // map cell -> list of constraint indices
    var map = new Map();
    for (var c = 0; c < cons.length; c++) {
      var cells = cons[c].cells;
      for (var k = 0; k < cells.length; k++) {
        var l = map.get(cells[k]);
        if (!l) map.set(cells[k], l = []);
        l.push(c);
      }
    }
    return map;
  }

  function makeDed(level, safe, mines, reasons) {
    return { level: level, safe: safe, mines: mines, reasons: reasons };
  }

  /* ---------- level 1 ---------- */
  function level1(cons) {
    var out = [];
    for (var c = 0; c < cons.length; c++) {
      var k = cons[c];
      if (k.v === 0) out.push(makeDed(1, k.cells.slice(), [], [k.cell]));
      else if (k.v === k.cells.length) out.push(makeDed(1, [], k.cells.slice(), [k.cell]));
    }
    return out;
  }

  /* ---------- level 2 ---------- */
  function level2(cons, cmap) {
    var out = [];
    for (var a = 0; a < cons.length; a++) {
      var A = cons[a];
      var partners = new Set();
      for (var k = 0; k < A.cells.length; k++) {
        var l = cmap.get(A.cells[k]);
        for (var j = 0; j < l.length; j++) if (l[j] > a) partners.add(l[j]);
      }
      partners.forEach(function (b) {
        var B = cons[b];
        var setB = new Set(B.cells);
        var I = [], Ao = [], Bo = [];
        for (var q = 0; q < A.cells.length; q++) (setB.has(A.cells[q]) ? I : Ao).push(A.cells[q]);
        var setA = new Set(A.cells);
        for (q = 0; q < B.cells.length; q++) if (!setA.has(B.cells[q])) Bo.push(B.cells[q]);
        var lo = Math.max(0, A.v - Ao.length, B.v - Bo.length);
        var hi = Math.min(I.length, A.v, B.v);
        if (lo > hi) return;
        var safe = [], mines = [];
        if (Ao.length) {
          if (A.v - lo === 0) safe = safe.concat(Ao);
          else if (A.v - hi === Ao.length) mines = mines.concat(Ao);
        }
        if (Bo.length) {
          if (B.v - lo === 0) safe = safe.concat(Bo);
          else if (B.v - hi === Bo.length) mines = mines.concat(Bo);
        }
        if (hi === 0) safe = safe.concat(I);
        else if (lo === I.length) mines = mines.concat(I);
        if (safe.length || mines.length) out.push(makeDed(2, safe, mines, [A.cell, B.cell]));
      });
    }
    return out;
  }

  /* ---------- constraint satisfaction search ---------- */

  /*
   * vars: cell ids; cons: [{cells, v}] whose cells are all in vars.
   * opts.lo / opts.hi: bounds on total mines among vars (optional).
   * opts.interior / opts.remaining: for mine-count reasoning on cells outside vars.
   * opts.budget: node limit.
   * Returns null if inconsistent, {aborted:true} if over budget, else
   * {safe:[cells], mines:[cells], interiorSafe:bool, interiorMine:bool}.
   */
  function csp(vars, cons, opts) {
    opts = opts || {};
    var nv = vars.length, nc = cons.length;
    var idx = new Map();
    for (var i = 0; i < nv; i++) idx.set(vars[i], i);
    var cv = new Array(nc), target = new Int32Array(nc);
    var varCons = new Array(nv);
    for (i = 0; i < nv; i++) varCons[i] = [];
    for (var c = 0; c < nc; c++) {
      var cells = cons[c].cells, arr = new Array(cells.length);
      for (var k = 0; k < cells.length; k++) { arr[k] = idx.get(cells[k]); varCons[arr[k]].push(c); }
      cv[c] = arr; target[c] = cons[c].v;
    }
    var budget = opts.budget || 200000, nodes = 0, aborted = false;
    var assign = new Int8Array(nv).fill(-1);
    var mineCnt = new Int32Array(nc), unCnt = new Int32Array(nc);
    var total = 0, unassigned = nv;
    var trail = [];
    var lo = opts.lo == null ? 0 : opts.lo, hi = opts.hi == null ? nv : opts.hi;

    function reset() {
      assign.fill(-1); mineCnt.fill(0);
      for (var c = 0; c < nc; c++) unCnt[c] = cv[c].length;
      total = 0; unassigned = nv; trail.length = 0;
    }

    function set(v, val, queue) {
      assign[v] = val; trail.push(v); unassigned--;
      if (val) total++;
      // Update every constraint of v before reporting a conflict: unset() undoes
      // all of them, so stopping halfway would leave the counters wrong.
      var lst = varCons[v], ok = true;
      for (var j = 0; j < lst.length; j++) {
        var cc = lst[j];
        unCnt[cc]--; if (val) mineCnt[cc]++;
        if (mineCnt[cc] > target[cc] || mineCnt[cc] + unCnt[cc] < target[cc]) ok = false;
        else if (unCnt[cc] && (mineCnt[cc] === target[cc] || mineCnt[cc] + unCnt[cc] === target[cc])) queue.push(cc);
      }
      if (total > hi || total + unassigned < lo) ok = false;
      return ok;
    }

    function unset(mark) {
      while (trail.length > mark) {
        var v = trail.pop(), val = assign[v];
        assign[v] = -1; unassigned++;
        if (val) total--;
        var lst = varCons[v];
        for (var j = 0; j < lst.length; j++) { unCnt[lst[j]]++; if (val) mineCnt[lst[j]]--; }
      }
    }

    function assignProp(v, val) {
      var queue = [];
      if (!set(v, val, queue)) return false;
      while (queue.length) {
        var cc = queue.pop();
        if (!unCnt[cc]) continue;
        var fill = mineCnt[cc] === target[cc] ? 0 : (mineCnt[cc] + unCnt[cc] === target[cc] ? 1 : -1);
        if (fill < 0) continue;
        var arr = cv[cc];
        for (var j = 0; j < arr.length; j++) {
          if (assign[arr[j]] === -1 && !set(arr[j], fill, queue)) return false;
        }
      }
      // mine-count bound propagation
      if (total === hi && unassigned) {
        for (var q = 0; q < nv; q++) if (assign[q] === -1 && !set(q, 0, queue)) return false;
        return drain(queue);
      }
      if (total + unassigned === lo && unassigned) {
        for (q = 0; q < nv; q++) if (assign[q] === -1 && !set(q, 1, queue)) return false;
        return drain(queue);
      }
      return true;
    }
    function drain(queue) {
      while (queue.length) {
        var cc = queue.pop();
        if (!unCnt[cc]) continue;
        var fill = mineCnt[cc] === target[cc] ? 0 : (mineCnt[cc] + unCnt[cc] === target[cc] ? 1 : -1);
        if (fill < 0) continue;
        var arr = cv[cc];
        for (var j = 0; j < arr.length; j++) if (assign[arr[j]] === -1 && !set(arr[j], fill, queue)) return false;
      }
      return true;
    }

    var next = 0;
    function search() {
      if (++nodes > budget) { aborted = true; return false; }
      var v = -1;
      for (var q = 0; q < nv; q++) if (assign[q] === -1) { v = q; break; }
      if (v < 0) return total >= lo && total <= hi;
      for (var t = 0; t < 2; t++) {
        var val = t, mark = trail.length;
        if (assignProp(v, val) && search()) return true;
        unset(mark);
        if (aborted) return false;
      }
      return false;
    }

    // Find a solution with optional forced variable. Returns array copy or null.
    function find(forceVar, forceVal, lo2, hi2) {
      reset();
      var olo = lo, ohi = hi;
      if (lo2 != null) lo = lo2;
      if (hi2 != null) hi = hi2;
      var ok = true;
      if (lo > hi) ok = false;
      if (ok && forceVar >= 0) ok = assignProp(forceVar, forceVal);
      else if (ok) ok = drain([]) && total <= hi && total + unassigned >= lo;
      if (ok) ok = search();
      var res = ok ? { a: Int8Array.from(assign), total: total } : null;
      lo = olo; hi = ohi;
      return res;
    }

    var seenMine = new Uint8Array(nv), seenSafe = new Uint8Array(nv);
    var minT = Infinity, maxT = -Infinity;
    function record(sol) {
      for (var q = 0; q < nv; q++) { if (sol.a[q]) seenMine[q] = 1; else seenSafe[q] = 1; }
      if (sol.total < minT) minT = sol.total;
      if (sol.total > maxT) maxT = sol.total;
    }

    var first = find(-1, 0);
    if (aborted) return { aborted: true };
    if (!first) return null;
    record(first);
    var safe = [], mines = [];
    for (var v = 0; v < nv; v++) {
      if (!seenSafe[v]) {
        var s = find(v, 0);
        if (aborted) return { aborted: true };
        if (s) record(s); else { mines.push(vars[v]); continue; }
      }
      if (!seenMine[v]) {
        var s2 = find(v, 1);
        if (aborted) return { aborted: true };
        if (s2) record(s2); else safe.push(vars[v]);
      }
    }
    var interiorSafe = false, interiorMine = false;
    if (opts.interior > 0) {
      var R = opts.remaining, N = opts.interior;
      // interior mines = R - total. All interior safe iff total is always R.
      if (minT >= R) {
        var s3 = find(-1, 0, null, R - 1);
        if (aborted) return { aborted: true };
        if (s3) record(s3); else interiorSafe = true;
      }
      if (maxT <= R - N) {
        var s4 = find(-1, 0, R - N + 1, null);
        if (aborted) return { aborted: true };
        if (s4) record(s4); else interiorMine = true;
      }
    }
    return { safe: safe, mines: mines, interiorSafe: interiorSafe, interiorMine: interiorMine };
  }

  /* ---------- level 3 ---------- */
  function level3(cons, cmap, limitOne) {
    var out = [];
    for (var a = 0; a < cons.length; a++) {
      var cluster = new Set([a]);
      var A = cons[a];
      for (var k = 0; k < A.cells.length; k++) {
        var l = cmap.get(A.cells[k]);
        for (var j = 0; j < l.length; j++) cluster.add(l[j]);
      }
      if (cluster.size < 3) continue; // pairs are level 2
      var cl = [], varSet = new Set();
      cluster.forEach(function (c) {
        cl.push(cons[c]);
        for (var q = 0; q < cons[c].cells.length; q++) varSet.add(cons[c].cells[q]);
      });
      if (varSet.size > 28) continue;
      var vars = Array.from(varSet);
      var r = csp(vars, cl, { budget: 20000 });
      if (!r || r.aborted) continue;
      if (r.safe.length || r.mines.length) {
        out.push(makeDed(3, r.safe, r.mines, cl.map(function (x) { return x.cell; })));
        if (limitOne) return out;
      }
    }
    return out;
  }

  /* ---------- level 4 ---------- */
  function components(cons, cmap) {
    var seen = new Uint8Array(cons.length), comps = [];
    for (var s = 0; s < cons.length; s++) {
      if (seen[s]) continue;
      var stack = [s], comp = [];
      seen[s] = 1;
      while (stack.length) {
        var c = stack.pop();
        comp.push(c);
        var cells = cons[c].cells;
        for (var k = 0; k < cells.length; k++) {
          var l = cmap.get(cells[k]);
          for (var j = 0; j < l.length; j++) if (!seen[l[j]]) { seen[l[j]] = 1; stack.push(l[j]); }
        }
      }
      comps.push(comp);
    }
    return comps;
  }

  function orderVars(compCons) {
    // order variables by constraint adjacency for better propagation
    var seen = new Set(), order = [];
    for (var i = 0; i < compCons.length; i++) {
      var cells = compCons[i].cells;
      for (var k = 0; k < cells.length; k++) if (!seen.has(cells[k])) { seen.add(cells[k]); order.push(cells[k]); }
    }
    return order;
  }

  function level4(state, cons, cmap, totalMines, budget) {
    var out = [];
    var comps = components(cons, cmap);
    var allVars = [];
    for (var ci = 0; ci < comps.length; ci++) {
      var cc = comps[ci].map(function (c) { return cons[c]; });
      // sort constraints spatially so neighbouring constraints are adjacent
      cc.sort(function (a, b) { return a.cell - b.cell; });
      var vars = orderVars(cc);
      allVars = allVars.concat(vars);
      if (cc.length < 2) continue;
      var r = csp(vars, cc, { budget: budget });
      if (!r || r.aborted) continue;
      if (r.safe.length || r.mines.length) out.push(makeDed(4, r.safe, r.mines, cc.map(function (x) { return x.cell; })));
    }
    if (out.length || totalMines == null) return out;

    // Mine-count reasoning across the whole board.
    var known = 0, unknownCells = [];
    for (var i = 0; i < state.length; i++) {
      if (state[i] === MINE) known++;
      else if (state[i] === UNKNOWN) unknownCells.push(i);
    }
    var remaining = totalMines - known;
    var frontier = new Set(allVars);
    var interior = unknownCells.filter(function (c) { return !frontier.has(c); });
    if (allVars.length > 120) return out;
    var sorted = cons.slice().sort(function (a, b) { return a.cell - b.cell; });
    var vars2 = orderVars(sorted);
    var r2 = csp(vars2, sorted, {
      budget: budget, lo: Math.max(0, remaining - interior.length), hi: remaining,
      interior: interior.length, remaining: remaining
    });
    if (!r2 || r2.aborted) return out;
    var safe = r2.safe.slice(), mines = r2.mines.slice();
    if (r2.interiorSafe) safe = safe.concat(interior);
    if (r2.interiorMine) mines = mines.concat(interior);
    if (!vars2.length && interior.length) {
      if (remaining === 0) safe = interior.slice();
      else if (remaining === interior.length) mines = interior.slice();
    }
    if (safe.length || mines.length) {
      var d = makeDed(4, safe, mines, sorted.map(function (x) { return x.cell; }));
      d.count = true;
      out.push(d);
    }
    return out;
  }

  /*
   * Smallest set of numbers that still proves a deduction (for hints).
   * Starts from the deduction's numbers and drops any whose removal still leaves
   * every shown safe cell and mine forced, trying the ones furthest away first.
   * Mine-count deductions need the whole board, so they are left alone.
   */
  function minimizeReasons(w, h, state, ded) {
    if (ded.count || ded.reasons.length < 2 || ded.reasons.length > 40) return ded.reasons;
    var cons = buildConstraints(w, h, state);
    if (!cons) return ded.reasons;
    var byCell = new Map();
    cons.forEach(function (k) { byCell.set(k.cell, k); });
    var keep = ded.reasons.filter(function (c) { return byCell.has(c); });
    var targets = ded.safe.concat(ded.mines);
    function proves(list) {
      var cl = list.map(function (c) { return byCell.get(c); }), vs = new Set();
      cl.forEach(function (k) { k.cells.forEach(function (x) { vs.add(x); }); });
      for (var t = 0; t < targets.length; t++) if (!vs.has(targets[t])) return false;
      var r = csp(Array.from(vs), cl, { budget: 20000 });
      if (!r || r.aborted) return false;
      var S = new Set(r.safe), M = new Set(r.mines);
      return ded.safe.every(function (c) { return S.has(c); }) && ded.mines.every(function (c) { return M.has(c); });
    }
    if (!proves(keep)) return ded.reasons;
    function dist(c) {
      var x = c % w, y = (c - x) / w, best = Infinity;
      targets.forEach(function (t) { var tx = t % w, ty = (t - tx) / w; best = Math.min(best, Math.max(Math.abs(tx - x), Math.abs(ty - y))); });
      return best;
    }
    keep.slice().sort(function (a, b) { return dist(b) - dist(a); }).forEach(function (c) {
      var trial = keep.filter(function (x) { return x !== c; });
      if (trial.length && proves(trial)) keep = trial;
    });
    return keep;
  }

  /*
   * The shortest, most direct explanation for a deduction: the fewest numbers
   * that prove it, and among those the ones closest to the answer, with no
   * flags around them (so the hint doesn't lean on the player's own flags)
   * and the smallest values. Falls back to minimizeReasons if the search
   * gets too big.
   */
  function shortestReasons(w, h, state, ded) {
    if (ded.count || !ded.reasons.length) return ded.reasons;
    var cons = buildConstraints(w, h, state);
    if (!cons) return ded.reasons;
    var nb = neighbors(w, h), targets = ded.safe.concat(ded.mines);
    function dist(c) {
      var x = c % w, y = (c - x) / w, best = Infinity;
      targets.forEach(function (t) { var tx = t % w, ty = (t - tx) / w; best = Math.min(best, Math.max(Math.abs(tx - x), Math.abs(ty - y))); });
      return best;
    }
    var cand = cons.filter(function (k) { return dist(k.cell) <= 3; }).map(function (k) {
      var flags = nb[k.cell].some(function (x) { return state[x] === MINE; });
      return { k: k, score: dist(k.cell) + (flags ? 3 : 0) + state[k.cell] * .3 };
    }).sort(function (a, b) { return a.score - b.score; }).slice(0, 16);
    var tset = new Set(targets), calls = 0, LIMIT = 4000;
    function proves(list) {
      var vs = new Set(), cl = list.map(function (o) { return o.k; });
      cl.forEach(function (k) { k.cells.forEach(function (x) { vs.add(x); }); });
      for (var t = 0; t < targets.length; t++) if (!vs.has(targets[t])) return false;
      calls++;
      var r = csp(Array.from(vs), cl, { budget: 20000 });
      if (!r || r.aborted) return false;
      var S = new Set(r.safe), M = new Set(r.mines);
      return ded.safe.every(function (c) { return S.has(c); }) && ded.mines.every(function (c) { return M.has(c); });
    }
    for (var size = 1; size <= Math.min(6, cand.length); size++) {
      var best = null, bestScore = Infinity, idx = [];
      for (var i = 0; i < size; i++) idx.push(i);
      while (true) {
        var list = idx.map(function (j) { return cand[j]; });
        var sc = list.reduce(function (a, o) { return a + o.score; }, 0);
        if (sc < bestScore && proves(list)) { best = list; bestScore = sc; }
        if (calls > LIMIT) return minimizeReasons(w, h, state, ded);
        var p = size - 1;
        while (p >= 0 && idx[p] === cand.length - size + p) p--;
        if (p < 0) break;
        idx[p]++;
        for (var q = p + 1; q < size; q++) idx[q] = idx[q - 1] + 1;
      }
      if (best) return best.map(function (o) { return o.k.cell; });
    }
    return minimizeReasons(w, h, state, ded);
  }

  /*
   * Find deductions at the lowest level that has any, up to maxLevel.
   * Returns {level, list:[deductions]} or {level:0, list:[]} when stuck,
   * or null when the knowledge is inconsistent.
   */
  function deduce(w, h, state, totalMines, maxLevel, opts) {
    opts = opts || {};
    var cons = buildConstraints(w, h, state);
    if (!cons) return null;
    var list = level1(cons);
    if (list.length) return { level: 1, list: list };
    if (maxLevel < 2) return { level: 0, list: [] };
    var cmap = cellIndex(cons);
    list = level2(cons, cmap);
    if (list.length) return { level: 2, list: list };
    if (maxLevel < 3) return { level: 0, list: [] };
    list = level3(cons, cmap, opts.limitOne);
    if (list.length) return { level: 3, list: list };
    if (maxLevel < 4) return { level: 0, list: [] };
    list = level4(state, cons, cmap, totalMines, opts.budget || 150000);
    if (list.length) return { level: 4, list: list };
    // Endgame with no constraints at all (e.g. only isolated hidden cells left)
    return { level: 0, list: [] };
  }

  /* ---------- board helpers ---------- */
  function countNumbers(w, h, mines) {
    var nb = neighbors(w, h), nums = new Int8Array(w * h);
    for (var i = 0; i < nums.length; i++) {
      if (mines[i]) { nums[i] = -1; continue; }
      var c = 0, l = nb[i];
      for (var k = 0; k < l.length; k++) c += mines[l[k]];
      nums[i] = c;
    }
    return nums;
  }

  // Reveal cell i into state with flood fill of zeros; returns list of newly revealed cells.
  function reveal(w, h, nums, state, i) {
    var nb = neighbors(w, h), out = [];
    if (state[i] >= 0) return out;
    var stack = [i];
    state[i] = nums[i]; out.push(i);
    while (stack.length) {
      var c = stack.pop();
      if (nums[c] !== 0) continue;
      var l = nb[c];
      for (var k = 0; k < l.length; k++) {
        var t = l[k];
        if (state[t] === UNKNOWN) { state[t] = nums[t]; out.push(t); stack.push(t); }
      }
    }
    return out;
  }

  /*
   * Play a board to completion with logic only.
   * Returns {solved, maxLevel, counts:[0,n1,n2,n3,n4], state}
   */
  function simulate(w, h, mines, start, maxLevel, totalMines) {
    var n = w * h, nums = countNumbers(w, h, mines);
    var state = new Int16Array(n).fill(UNKNOWN);
    var safeLeft = n - totalMines;
    safeLeft -= reveal(w, h, nums, state, start).length;
    var counts = [0, 0, 0, 0, 0], used = 0;
    while (safeLeft > 0) {
      var d = deduce(w, h, state, totalMines, maxLevel);
      if (!d || !d.level) return { solved: false, maxLevel: used, counts: counts, state: state, nums: nums };
      counts[d.level]++;
      if (d.level > used) used = d.level;
      var lim = d.level >= 3 ? 1 : d.list.length; // apply advanced deductions one at a time
      for (var q = 0; q < lim; q++) {
        var ded = d.list[q];
        for (var a = 0; a < ded.mines.length; a++) state[ded.mines[a]] = MINE;
        for (var b = 0; b < ded.safe.length; b++) {
          var c = ded.safe[b];
          if (mines[c]) throw new Error('solver error: mine marked safe');
          if (state[c] === UNKNOWN) safeLeft -= reveal(w, h, nums, state, c).length;
        }
      }
    }
    return { solved: true, maxLevel: used, counts: counts, state: state, nums: nums };
  }

  MS.minimizeReasons = minimizeReasons;
  MS.shortestReasons = shortestReasons;
  MS.UNKNOWN = UNKNOWN;
  MS.MINE = MINE;
  MS.LEVEL_NAMES = LEVEL_NAMES;
  MS.neighbors = neighbors;
  MS.buildConstraints = buildConstraints;
  MS.deduce = deduce;
  MS.countNumbers = countNumbers;
  MS.reveal = reveal;
  MS.simulate = simulate;
  MS.csp = csp;
})(typeof self !== 'undefined' ? self : this);
