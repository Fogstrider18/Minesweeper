/*
 * Board generation.
 *   Standard: mines placed uniformly at random; nothing is protected.
 *   No guess: a starting opening is chosen and the board is reshaped until
 *   the solver can clear it with logic no harder than the difficulty allows,
 *   and (for Medium, Hard, Evil) actually needs logic of that level.
 */
(function (root) {
  'use strict';
  var MS = root.MS || (root.MS = {});

  function rng(seed) {
    // mulberry32
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleInto(arr, rand) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function standard(w, h, count, seed) {
    var rand = rng(seed == null ? (Math.random() * 4294967296) >>> 0 : seed);
    var n = w * h, cells = [];
    for (var i = 0; i < n; i++) cells.push(i);
    shuffleInto(cells, rand);
    var mines = new Uint8Array(n);
    for (i = 0; i < count; i++) mines[cells[i]] = 1;
    return { mines: mines, start: -1 };
  }

  /*
   * opts: {maxLevel 1..4, minLevel 0..4, timeLimit ms, seed}
   * Returns {mines, start, level, counts, attempts} or null if time ran out.
   */
  function noGuess(w, h, count, opts) {
    var MSs = MS;
    var maxLevel = opts.maxLevel || 4, minLevel = opts.minLevel || 0;
    var minCounts = opts.minCounts || [0, 0, 0, 0, 0];
    function meets(res) {
      if (res.maxLevel < minLevel) return false;
      for (var q = 1; q < 5; q++) if ((res.counts[q] || 0) < (minCounts[q] || 0)) return false;
      return true;
    }
    function score(res) { return res.maxLevel * 1000 + res.counts[4] * 100 + res.counts[3] * 10 + res.counts[2]; }
    var timeLimit = opts.timeLimit || 15000;
    var rand = rng(opts.seed == null ? (Math.random() * 4294967296) >>> 0 : opts.seed);
    var n = w * h, nb = MSs.neighbors(w, h);
    var t0 = Date.now(), attempts = 0;
    var best = null; // best solvable board that misses minLevel, as fallback

    while (Date.now() - t0 < timeLimit) {
      attempts++;
      // Choose a start away from the edges when possible.
      var sx = w > 4 ? 1 + Math.floor(rand() * (w - 2)) : Math.floor(rand() * w);
      var sy = h > 4 ? 1 + Math.floor(rand() * (h - 2)) : Math.floor(rand() * h);
      var start = sy * w + sx;
      var protect = new Uint8Array(n);
      protect[start] = 1;
      nb[start].forEach(function (c) { protect[c] = 1; });
      var free = [];
      for (var i = 0; i < n; i++) if (!protect[i]) free.push(i);
      if (free.length < count) return null;
      shuffleInto(free, rand);
      var mines = new Uint8Array(n);
      for (i = 0; i < count; i++) mines[free[i]] = 1;

      var maxMut = Math.max(30, Math.floor(count * 0.8));
      for (var mut = 0; mut <= maxMut; mut++) {
        if (Date.now() - t0 > timeLimit) break;
        var res = MSs.simulate(w, h, mines, start, maxLevel, count);
        if (res.solved) {
          if (meets(res)) {
            return { mines: mines, start: start, level: res.maxLevel, counts: res.counts, attempts: attempts };
          }
          if (!best || score(res) > best.score) best = { mines: mines.slice(), start: start, level: res.maxLevel, counts: res.counts, attempts: attempts, score: score(res) };
          break;
        }
        // Stuck: move a mine on the stuck frontier into the untouched interior.
        var st = res.state, frontierMines = [], interior = [];
        for (i = 0; i < n; i++) {
          if (st[i] !== MSs.UNKNOWN) continue;
          var touches = false, l = nb[i];
          for (var k = 0; k < l.length; k++) if (st[l[k]] >= 0) { touches = true; break; }
          if (touches) { if (mines[i]) frontierMines.push(i); }
          else if (!mines[i] && !protect[i]) interior.push(i);
        }
        if (!frontierMines.length || !interior.length) break;
        var from = frontierMines[Math.floor(rand() * frontierMines.length)];
        var to = interior[Math.floor(rand() * interior.length)];
        mines[from] = 0; mines[to] = 1;
      }
    }
    if (best) { best.fallback = true; return best; }
    return null;
  }

  MS.rng = rng;
  MS.generateStandard = standard;
  MS.generateNoGuess = noGuess;
})(typeof self !== 'undefined' ? self : this);
