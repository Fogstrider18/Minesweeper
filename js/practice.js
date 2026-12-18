/*
 * Pattern practice: short drills on small random boards.
 *
 * Every puzzle is a snapshot of a real game, played by the solver up to a
 * point where the next move needs the chosen kind of reasoning:
 *   basics    one number on its own (solver level 1)
 *   patterns  two numbers together: 1-1, 1-2, reduction (level 2)
 *   advanced  three or more numbers: triangles, holes, chains (level 3)
 *   mixed     several rounds in a row, at least two of them level 2 or 3;
 *             opening the cells of one round gives the numbers for the next
 * A tap is right only if the cell is proven safe by the numbers on screen
 * (checked over every arrangement of mines that fits them), so a lucky
 * guess never counts.
 */
(function (root) {
  'use strict';
  var MS = root.MS || (root.MS = {});
  var UNKNOWN = -1, MINE = -2;
  var W = 8, H = 8, M = 12;

  var CATS = {
    patterns: { label: 'Patterns', sub: '1-1, 1-2, 1-2-1 and reduction.', level: 2 },
    advanced: { label: 'Advanced', sub: 'Triangles, holes and chains.', level: 3 },
    mixed: { label: 'Multi-step', sub: 'Mixed patterns. Each step unlocks the next.', level: 0, steps: 3 }
  };
  var ORDER = ['patterns', 'advanced', 'mixed'];

  /* ---------------- logic ---------------- */
  // Cells the numbers prove safe / mines right now (every consistent arrangement agrees).
  function proven(state) {
    var cons = MS.buildConstraints(W, H, state);
    if (!cons || !cons.length) return { safe: [], mines: [] };
    // Solve each separate group of numbers on its own: smaller searches, never cut short.
    var parent = cons.map(function (_, i) { return i; }), owner = new Map();
    function find(i) { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; }
    cons.forEach(function (k, i) { k.cells.forEach(function (c) { if (owner.has(c)) parent[find(i)] = find(owner.get(c)); else owner.set(c, i); }); });
    var groups = new Map();
    cons.forEach(function (k, i) { var r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(k); });
    var safe = [], mines = [];
    groups.forEach(function (g) {
      var vars = new Set(); g.forEach(function (k) { k.cells.forEach(function (c) { vars.add(c); }); });
      var r = MS.csp(Array.from(vars), g, { budget: 2000000 });
      if (r && !r.aborted) { safe = safe.concat(r.safe); mines = mines.concat(r.mines); }
    });
    return { safe: safe, mines: mines };
  }
  function lowest(state) { var d = MS.deduce(W, H, state, M, 3); return d && d.level ? d : null; }
  function union(list, key) {
    var s = new Set(); list.forEach(function (d) { d[key].forEach(function (c) { s.add(c); }); }); return Array.from(s);
  }
  function apply(state, nums, safe, mines) {
    mines.forEach(function (c) { state[c] = MINE; });
    safe.forEach(function (c) { if (state[c] === UNKNOWN) MS.reveal(W, H, nums, state, c); });
  }
  function hiddenLeft(state) { var n = 0; for (var i = 0; i < state.length; i++) if (state[i] === UNKNOWN) n++; return n; }

  function makeBoard() {
    var n = W * H, start = (2 + (Math.random() * (H - 4) | 0)) * W + 2 + (Math.random() * (W - 4) | 0);
    var nb = MS.neighbors(W, H), ban = new Set([start].concat(nb[start]));
    var mines = new Uint8Array(n), placed = 0;
    while (placed < M) { var c = Math.random() * n | 0; if (!mines[c] && !ban.has(c)) { mines[c] = 1; placed++; } }
    var nums = MS.countNumbers(W, H, mines), state = new Int16Array(n).fill(UNKNOWN);
    MS.reveal(W, H, nums, state, start);
    return { mines: mines, nums: nums, state: state };
  }

  // A puzzle: {state, nums, mines, rounds:[{level, safe:[...], mines:[...]}]}
  // Does any deduction here lean on a number that already touches a flag?
  // Then you have to subtract the flag before the pattern shows.
  function needsReduction(state, d) {
    var nb = MS.neighbors(W, H);
    return d.list.some(function (ded) {
      return MS.minimizeReasons(W, H, state, ded).some(function (c) {
        return nb[c].some(function (j) { return state[j] === MINE; });
      });
    });
  }
  function generate(cat, hard) {
    var spec = CATS[cat], want = hard ? (spec.steps ? 4 : 2) : (spec.steps || 1);
    var t0 = Date.now();
    for (var tries = 0; tries < 2000 && Date.now() - t0 < 2500; tries++) {
      var b = makeBoard(), state = b.state, snaps = [];
      for (var guard = 0; guard < 60; guard++) {
        var d = lowest(state);
        if (!d) break;
        snaps.push({ state: Int16Array.from(state), level: d.level, d: d });
        var lim = d.level >= 3 ? 1 : d.list.length;
        var part = d.list.slice(0, lim);
        apply(state, b.nums, union(part, 'safe'), union(part, 'mines'));
      }
      var picks = [];
      for (var k = 0; k < snaps.length; k++) {
        var s = snaps[k].state;
        if (hiddenLeft(s) < 12) continue;
        var lv = snaps[k].level;
        if (spec.level ? lv !== spec.level : lv < 2) continue;
        if (hard && !needsReduction(s, snaps[k].d)) continue;
        picks.push(k);
      }
      if (!picks.length) continue;
      var at = picks[Math.random() * picks.length | 0];
      var puzzle = { cat: cat, hard: !!hard, nums: b.nums, mines: b.mines, state: Int16Array.from(snaps[at].state), rounds: [] };
      var st = Int16Array.from(puzzle.state), nHard = 0;
      for (var r = 0, guard2 = 0; r < want && guard2 < 20; guard2++) {
        var dd = lowest(st);
        if (!dd) break;
        var safe = union(dd.list, 'safe'), mn = union(dd.list, 'mines');
        if (!safe.length) { apply(st, b.nums, [], mn); if (hiddenLeft(st) < 4) break; continue; }
        if (dd.level >= 2) nHard++;
        puzzle.rounds.push({ level: dd.level, safe: safe, mines: mn, list: dd.list });
        apply(st, b.nums, safe, mn);
        r++;
      }
      if (puzzle.rounds.length < want) continue;
      if (!spec.level && nHard < (hard ? 3 : 2)) continue;
      if (hard && spec.level && nHard < want) continue;
      return puzzle;
    }
    return null;
  }

  // End of game: the mines-left counter is part of the logic (solver level 4).
  function generateEndgame(pat) {
    var t0 = Date.now();
    for (var tries = 0; tries < 3000 && Date.now() - t0 < 2500; tries++) {
      var b = makeBoard(), state = b.state;
      for (var guard = 0; guard < 80; guard++) {
        var d = MS.deduce(W, H, state, M, 4);
        if (!d || !d.level) break;
        if (d.level === 4) {
          var safe = union(d.list, 'safe').filter(function (c) { return state[c] === UNKNOWN; }), mn = union(d.list, 'mines');
          if (!safe.length) break;
          return { cat: 'pattern', name: pat.name, endgame: true, nums: b.nums, mines: b.mines, state: Int16Array.from(state),
            rounds: [{ level: 4, safe: safe, mines: mn, list: d.list }] };
        }
        var part = d.list.slice(0, d.level >= 3 ? 1 : d.list.length);
        apply(state, b.nums, union(part, 'safe'), union(part, 'mines'));
      }
    }
    return null;
  }

  /* ---------------- one named pattern ---------------- */
  // All 8 turns and mirror images of a help-card board.
  function variants(rows) {
    var g = rows.map(function (r) { return r.split(''); }), out = [], seen = {};
    function rot(a) { var h = a.length, w = a[0].length, b = []; for (var x = 0; x < w; x++) { b.push([]); for (var y = h - 1; y >= 0; y--) b[x].push(a[y][x]); } return b; }
    function flip(a) { return a.map(function (r) { return r.slice().reverse(); }); }
    var a = g;
    for (var k = 0; k < 4; k++) {
      [a, flip(a)].forEach(function (v) { var key = v.map(function (r) { return r.join(''); }).join('/'); if (!seen[key]) { seen[key] = 1; out.push(v); } });
      a = rot(a);
    }
    return out;
  }
  // Where does the pattern sit on this board, if anywhere? Sound by construction:
  // its key numbers must have every neighbour inside the pattern or already open.
  function findPattern(state, vs) {
    var nb = MS.neighbors(W, H), hits = [];
    vs.forEach(function (v) {
      var ph = v.length, pw = v[0].length;
      for (var oy = 0; oy + ph <= H; oy++) for (var ox = 0; ox + pw <= W; ox++) {
        var ok = true, safe = [], mines = [], keys = [], loose = [];
        for (var y = 0; y < ph && ok; y++) for (var x = 0; x < pw && ok; x++) {
          var ch = v[y][x], i = (oy + y) * W + ox + x, st = state[i];
          if ('#pqsm'.indexOf(ch) >= 0) { if (st !== UNKNOWN) ok = false; if (ch === 's') safe.push(i); if (ch === 'm') mines.push(i); }
          else if (ch === '*') { if (st !== MINE) ok = false; }
          else if (ch === '.' || /[1-8]/.test(ch)) { if (st < 0) loose.push(i); }
          else { if (st !== ch.charCodeAt(0) - 64) ok = false; keys.push(i); }
        }
        if (!ok) continue;
        // blank cells may be anything unless a key number touches them; then they must be open
        ok = loose.every(function (i) { return !keys.some(function (k) { return nb[k].indexOf(i) >= 0; }); });
        if (!ok) continue;
        // a pattern drawn against the board edge must sit against the edge here too
        ok = keys.every(function (k) {
          var ky = (k / W) | 0, kx = k % W, ty = ky - oy, tx = kx - ox;
          for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
            var yy = ty + dy, xx = tx + dx;
            if (yy >= 0 && xx >= 0 && yy < ph && xx < pw) continue;
            var by = ky + dy, bx = kx + dx;
            if (by < 0 || bx < 0 || by >= H || bx >= W) continue;
            if (state[by * W + bx] < 0) return false;
          }
          return true;
        });
        if (ok && (safe.length || mines.length)) hits.push({ safe: safe, mines: mines, keys: keys });
      }
    });
    return hits;
  }
  function generatePattern(pat, hard) {
    if (pat.left != null) return generateEndgame(pat);
    var vs = variants(pat.rows);
    if (hard) return buildAround(pat, vs, true) || buildAround(pat, vs, 'chain');
    var t0 = Date.now();
    for (var tries = 0; tries < 20000 && Date.now() - t0 < 300; tries++) {
      var b = makeBoard(), state = b.state;
      for (var guard = 0; guard < 60; guard++) {
        var hits = hiddenLeft(state) >= 10 ? findPattern(state, vs) : [];
        if (hits.length) {
          var h = hits[Math.random() * hits.length | 0];
          if (h.safe.some(function (c) { return b.mines[c]; }) || h.mines.some(function (c) { return !b.mines[c]; })) throw new Error('pattern match unsound');
          return { cat: 'pattern', name: pat.name, nums: b.nums, mines: b.mines, state: Int16Array.from(state),
            rounds: [{ level: 0, safe: h.safe, mines: h.mines, flagMines: !h.safe.length, list: [{ safe: h.safe, mines: h.mines, reasons: h.keys, fixed: true }] }] };
        }
        var d = lowest(state);
        if (!d) break;
        var part = d.list.slice(0, d.level >= 3 ? 1 : d.list.length);
        apply(state, b.nums, union(part, 'safe'), union(part, 'mines'));
      }
    }
    return buildAround(pat, vs);
  }

  // Rare patterns: lay the pattern down first, then fill the rest of a real
  // board around it so every number on screen is true.
  function buildAround(pat, vs, hard) {
    var nb = MS.neighbors(W, H), n = W * H;
    var t0 = Date.now();
    for (var tries = 0; tries < 20000 && Date.now() - t0 < 1500; tries++) {
      var v = vs[Math.random() * vs.length | 0], ph = v.length, pw = v[0].length;
      if (ph > H || pw > W) continue;
      var oy = Math.random() * (H - ph + 1) | 0, ox = Math.random() * (W - pw + 1) | 0;
      var mines = new Uint8Array(n), fixed = new Int8Array(n).fill(-1), open = [], keys = [], safe = [], mset = [], free = [];
      for (var y = 0; y < ph; y++) for (var x = 0; x < pw; x++) {
        var ch = v[y][x], i = (oy + y) * W + ox + x;
        if (ch === 'm' || ch === '*') { fixed[i] = 1; if (ch === 'm') mset.push(i); }
        else if (ch === 's') { fixed[i] = 0; safe.push(i); }
        else if ('#pq'.indexOf(ch) >= 0) free.push(i);
        else { fixed[i] = 0; open.push(i); if (/[A-H]/.test(ch)) keys.push([i, ch.charCodeAt(0) - 64]); }
      }
      // neighbours of key numbers outside the pattern: safe and open (or off the board)
      keys.forEach(function (k) { nb[k[0]].forEach(function (j) { if (fixed[j] === -1 && free.indexOf(j) < 0) { fixed[j] = 0; open.push(j); } }); });
      // random mines for the hidden pattern cells until the key numbers come out right
      var okKeys = false;
      for (var a = 0; a < 200 && !okKeys; a++) {
        free.forEach(function (i) { mines[i] = Math.random() < .4 ? 1 : 0; });
        for (var q = 0; q < n; q++) if (fixed[q] >= 0) mines[q] = fixed[q];
        okKeys = keys.every(function (k) { var c = 0; nb[k[0]].forEach(function (j) { c += mines[j]; }); return c === k[1]; });
      }
      if (!okKeys) continue;
      // Hard: put a flag or two next to the key numbers, so the pattern only
      // shows once you subtract them.
      var flagged = [];
      if (hard === true) {
        var cand = open.filter(function (i) {
          var y0 = (i / W | 0) - oy, x0 = i % W - ox, inT = y0 >= 0 && x0 >= 0 && y0 < ph && x0 < pw;
          if (inT && v[y0][x0] !== '.') return false;
          return keys.some(function (k) { return nb[k[0]].indexOf(i) >= 0; });
        });
        if (!cand.length) continue;
        cand.sort(function () { return Math.random() - .5; });
        flagged = cand.slice(0, 1 + (Math.random() < .5 ? 1 : 0));
        flagged.forEach(function (i) { mines[i] = 1; fixed[i] = 1; open.splice(open.indexOf(i), 1); });
      }
      var placed = 0; for (q = 0; q < n; q++) placed += mines[q];
      var rest = []; for (q = 0; q < n; q++) if (fixed[q] === -1 && free.indexOf(q) < 0) rest.push(q);
      while (placed < M && rest.length) { var r = rest.splice(Math.random() * rest.length | 0, 1)[0]; mines[r] = 1; placed++; }
      if (placed !== M) continue;
      var nums = MS.countNumbers(W, H, mines), state = new Int16Array(n).fill(UNKNOWN);
      var protect = new Set(safe.concat(mset, free));
      open.forEach(function (i) { state[i] = nums[i]; });
      for (q = 0; q < n; q++) if (fixed[q] === 1 && mset.indexOf(q) < 0) state[q] = MINE;
      flagged.forEach(function (i) { state[i] = MINE; });
      // open up the board around it the way a game would, without giving the answer away
      var bad = false, zeros = open.filter(function (i) { return nums[i] === 0; });
      var extra = rest.filter(function (i) { return !mines[i] && nums[i] === 0; });
      zeros.forEach(function (z) {
        var t = Int16Array.from(state); MS.reveal(W, H, nums, t, z);
        if (Array.from(protect).some(function (c) { return t[c] >= 0; })) bad = true; else state = t;
      });
      // a few more openings elsewhere so it looks like a game in progress
      extra.sort(function () { return Math.random() - .5; });
      for (var e = 0, got = 0; e < extra.length && got < 3; e++) {
        if (state[extra[e]] >= 0) continue;
        var t2 = Int16Array.from(state); MS.reveal(W, H, nums, t2, extra[e]);
        if (!Array.from(protect).some(function (c) { return t2[c] >= 0; })) { state = t2; got++; }
      }
      if (bad || hiddenLeft(state) < 10) continue;
      var pr = proven(state);
      if (!safe.every(function (c) { return pr.safe.indexOf(c) >= 0; }) || !mset.every(function (c) { return pr.mines.indexOf(c) >= 0; })) continue;
      var rounds = [{ level: 0, safe: safe, mines: mset, flagMines: !safe.length, list: [{ safe: safe, mines: mset, reasons: keys.map(function (k) { return k[0]; }), fixed: true }] }];
      if (hard) {
        // ...and chain it: what the pattern opens must lead to another deduction
        var st2 = Int16Array.from(state); apply(st2, nums, safe, mset);
        var d2 = lowest(st2);
        if (!d2 || d2.level < 2) continue;
        var s2 = union(d2.list, 'safe').filter(function (c) { return st2[c] === UNKNOWN; });
        if (!s2.length) continue;
        rounds.push({ level: d2.level, safe: s2, mines: union(d2.list, 'mines'), list: d2.list });
      }
      return { cat: 'pattern', name: pat.name, hard: !!hard, nums: nums, mines: mines, state: state, rounds: rounds };
    }
    return null;
  }

  /* ---------------- stats ---------------- */
  var KEY = 'ms.practice';
  function loadStats() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function saveStats(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }

  /* ---------------- UI ---------------- */
  var $ = function (id) { return document.getElementById(id); };
  var el, cur = null, timerId = 0, run = null;

  function fmt(ms) { return (ms / 1000).toFixed(1) + 's'; }
  function statLine(r) {
    if (!r || !r.n) return '';
    return '<small>' + Math.round(100 * r.ok / r.n) + '% right</small>' + fmt(r.t / Math.max(1, r.ok));
  }

  function renderMenu() {
    var s = loadStats(), sfx = s.hard ? ':hard' : '';
    ORDER.forEach(function (k) {
      $('prCat-' + k).querySelector('.home-best').innerHTML = statLine(s[k + sfx]);
    });
    var rb = s['runBest' + sfx];
    $('prRunBest').textContent = rb ? 'Best ' + rb : '60 seconds, mixed';
    $('prHard').checked = !!s.hard;
    showView('prMenu');
  }
  function showView(id) {
    ['prMenu', 'prPlay', 'prDone'].forEach(function (v) { $(v).classList.toggle('hidden', v !== id); });
  }

  function open() { el.classList.remove('hidden'); renderMenu(); }
  function close() {
    stopTimer(); el.classList.add('hidden'); run = null;
    var f = onExit; onExit = null; if (f) f();
  }

  var patNow = null;
  function startPuzzle(cat) {
    var hard = isHard();
    var p = cat === 'pattern' ? generatePattern(patNow, hard) : (generate(cat, hard) || generate(cat, false));
    if (!p) { close(); return; }
    cur = { p: p, cat: cat, t0: Date.now(), round: 0, found: new Set(), wrong: -1, done: false, flags: new Set() };
    $('prTitle').textContent = (run ? 'Timed run' : cat === 'pattern' ? p.name : CATS[cat].label) + (p.hard ? ' · Hard' : '');
    $('prTask').textContent = taskText();
    $('prFeedback').className = 'pr-feedback hidden';
    $('prFoot').classList.remove('hidden');
    $('prQuit').textContent = cat === 'pattern' ? '‹ Help' : '‹ Drills';
    renderSteps();
    renderBoard();
    renderFoot();
    showView('prPlay');
    startTimer();
  }
  var onExit = null;
  function openPattern(pat, exit) { patNow = pat; onExit = exit || null; run = null; el.classList.remove('hidden'); startPuzzle('pattern'); }

  function isHard() { return !!loadStats().hard; }
  function minesLeft() { var n = M; cur.p.state.forEach(function (v) { if (v === MINE) n--; }); return n; }
  function taskText() {
    var p = cur.p;
    if (p.endgame) { var l = minesLeft(); return l + (l === 1 ? ' mine' : ' mines') + ' left. Tap every cell the numbers and the count prove safe.'; }
    if (cur.cat !== 'pattern' || p.hard) return 'Tap every cell the numbers prove safe.';
    return p.rounds[0].flagMines ? 'Find the ' + p.name + ' and hold to flag its mines.' : 'Find the ' + p.name + ' and tap the cells it proves safe.';
  }
  function renderFoot() {
    var r = loadStats()[statKey()] || {}, items;
    if (run) items = [[run.score, 'Solved'], [run.miss, 'Misses'], [CATS[cur.cat].label, 'This one']];
    else items = [[r.streak || 0, 'Streak'], [r.n ? Math.round(100 * r.ok / r.n) + '%' : '–', 'Right'], [r.ok ? fmt(r.t / r.ok) : '–', 'Average']];
    $('prFoot').innerHTML = items.map(function (x) { return '<div><b>' + x[0] + '</b><span>' + x[1] + '</span></div>'; }).join('');
  }
  function renderSteps() {
    var n = cur.p.rounds.length, html = '';
    if (n > 1) {
      for (var i = 0; i < n; i++) html += '<i class="' + (i < cur.round ? 'done' : i === cur.round ? 'on' : '') + '"></i>';
      html = '<span>Step ' + Math.min(n, cur.round + 1) + ' of ' + n + '</span><b>' + html + '</b>';
    }
    $('prSteps').innerHTML = html;
  }

  function renderBoard(marks) {
    marks = marks || {};
    var st = cur.p.state, html = '';
    for (var i = 0; i < W * H; i++) {
      var s = st[i], cls = 'c', txt = '';
      if (s >= 0) { cls += ' r'; if (s > 0) { cls += ' n' + s; txt = s; } }
      else if (s === MINE || cur.flags.has(i)) cls += ' f';
      if (marks[i]) cls += ' ' + marks[i];
      html += '<div class="' + cls + '" data-i="' + i + '">' + txt + '</div>';
    }
    $('prBoard').innerHTML = html;
  }

  function startTimer() {
    stopTimer();
    timerId = setInterval(tick, 100); tick();
  }
  function stopTimer() { clearInterval(timerId); timerId = 0; }
  function tick() {
    if (run) {
      var left = Math.max(0, run.end - Date.now());
      $('prClock').textContent = (left / 1000).toFixed(1);
      if (!left) endRun();
    } else if (cur && !cur.done) $('prClock').textContent = fmt(Date.now() - cur.t0);
  }

  function roundCells(r) { return cur.p.rounds[r] ? cur.p.rounds[r].safe : []; }

  function tap(i) {
    if (!cur || cur.done) return;
    var st = cur.p.state;
    if (st[i] !== UNKNOWN || cur.flags.has(i)) return;
    var pr = proven(st), ok = pr.safe.indexOf(i) >= 0;
    if (!ok && cur.p.endgame) {
      var d4 = MS.deduce(W, H, st, M, 4);
      ok = !!(d4 && d4.level === 4 && union(d4.list, 'safe').indexOf(i) >= 0);
      if (!ok) ok = cur.p.rounds[cur.round] && cur.p.rounds[cur.round].safe.indexOf(i) >= 0;
    }
    if (ok) {
      MS.reveal(W, H, cur.p.nums, st, i);
      cur.found.add(i);
      advance();
      renderBoard(flash([i], 'ok'));
      if (cur.p.endgame) $('prTask').textContent = taskText();
    } else miss(i);
  }
  function flag(i) {
    if (!cur || cur.done) return;
    var st = cur.p.state;
    if (st[i] !== UNKNOWN) return;
    if (cur.flags.has(i)) cur.flags.delete(i); else cur.flags.add(i);
    renderBoard();
    advance();
  }
  function flash(list, cls) { var m = {}; list.forEach(function (c) { m[c] = cls; }); return m; }

  // Move on when every cell of the current round is open.
  function advance() {
    var st = cur.p.state;
    while (cur.round < cur.p.rounds.length) {
      var R = cur.p.rounds[cur.round];
      if (R.safe.some(function (c) { return st[c] === UNKNOWN; })) break;
      if (R.flagMines && R.mines.some(function (c) { return !cur.flags.has(c); })) break;
      R.mines.forEach(function (c) { st[c] = MINE; });
      cur.round++;
    }
    renderSteps();
    if (cur.round >= cur.p.rounds.length) solved();
  }

  function statKey() { return (cur.cat === 'pattern' ? 'pat:' + cur.p.name : run ? 'run' : cur.cat) + (cur.p.hard ? ':hard' : ''); }
  function record(ok, ms) {
    var s = loadStats(), key = statKey(), r = s[key] || (s[key] = { n: 0, ok: 0, t: 0 });
    r.n++; if (ok) { r.ok++; r.t += ms; r.streak = (r.streak || 0) + 1; } else r.streak = 0;
    saveStats(s);
    if (run) { if (ok) run.score++; else run.miss++; }
  }

  function solved() {
    cur.done = true;
    var ms = Date.now() - cur.t0;
    if (!run) $('prClock').textContent = fmt(ms);
    record(true, ms);
    renderFoot();
    if (!run) stopTimer();
    var n = cur.p.rounds.length;
    showFeedback('good', 'Solved in ' + fmt(ms), n > 1 ? n + ' steps, no guesses.' : 'All safe cells found.');
    if (run) setTimeout(function () { if (run) startPuzzle(randomCat()); }, 650);
  }

  function miss(i) {
    cur.done = true;
    record(false, 0);
    renderFoot();
    if (!run) stopTimer();
    // Show what the numbers did prove: the safe cells and the numbers that prove them.
    var R = cur.p.rounds[cur.round], marks = {}, st = cur.p.state;
    var ded = R.list.filter(function (d) { return d.safe.some(function (c) { return st[c] === UNKNOWN; }); })[0] || R.list[0];
    var reasons = ded.fixed ? ded.reasons : MS.minimizeReasons(W, H, st, ded);
    reasons.forEach(function (c) { marks[c] = 'hr'; });
    ded.safe.forEach(function (c) { if (st[c] === UNKNOWN) marks[c] = 'hs'; });
    if (ded.fixed) ded.mines.forEach(function (c) { if (st[c] === UNKNOWN && !cur.flags.has(c)) marks[c] = 'hm'; });
    marks[i] = cur.p.mines[i] ? 'hm pr-x' : 'hw pr-x';
    renderBoard(marks);
    var why = cur.p.mines[i] ? 'That cell was a mine.' : 'That cell was safe, but nothing on the board proved it.';
    showFeedback('bad', 'Not proven', why + (ded.fixed ? ' Here is the ' + cur.p.name + ': the highlighted numbers prove the green cells safe' + (ded.mines.length ? ' and the red cells mines.' : '.')
      : ' The highlighted numbers prove the green cells safe (' + MS.LEVEL_NAMES[R.level].toLowerCase() + ' logic).'));
    if (run) setTimeout(function () { if (run) startPuzzle(randomCat()); }, 1600);
  }

  function showFeedback(kind, title, text) {
    var f = $('prFeedback');
    f.className = 'pr-feedback ' + kind;
    $('prFoot').classList.add('hidden');
    f.querySelector('b').textContent = title;
    f.querySelector('span').textContent = text;
    $('prNext').classList.toggle('hidden', !!run);
  }

  function randomCat() { return Math.random() < .55 ? 'patterns' : 'advanced'; }
  function startRun() {
    run = { end: Date.now() + 60000, score: 0, miss: 0 };
    startPuzzle(randomCat());
  }
  function endRun() {
    stopTimer();
    var s = loadStats(), rk = 'runBest' + (s.hard ? ':hard' : ''), best = s[rk] || 0, r = run;
    run = null;
    if (r.score > best) { s[rk] = r.score; saveStats(s); }
    $('prScore').textContent = r.score;
    $('prScoreSub').textContent = r.score > best ? 'New best!' : 'Best ' + best;
    $('prScoreSub').classList.toggle('gold', r.score > best);
    $('prAcc').textContent = r.score + r.miss ? Math.round(100 * r.score / (r.score + r.miss)) + '%' : '–';
    $('prMiss').textContent = r.miss;
    $('prAvg').textContent = r.score ? fmt(60000 / r.score) : '–';
    showView('prDone');
  }

  function wireBoard() {
    var board = $('prBoard'), timer = 0, held = false;
    function cellOf(e) { var t = e.target.closest('.c'); return t ? +t.dataset.i : -1; }
    board.addEventListener('pointerdown', function (e) {
      var i = cellOf(e); if (i < 0) return;
      held = false;
      timer = setTimeout(function () { held = true; flag(i); if (navigator.vibrate) navigator.vibrate(15); }, 350);
    });
    board.addEventListener('pointerup', function (e) {
      clearTimeout(timer);
      var i = cellOf(e); if (i < 0 || held) return;
      tap(i);
    });
    board.addEventListener('pointerleave', function () { clearTimeout(timer); });
    board.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function init() {
    el = $('practice');
    if (!el) return;
    ORDER.forEach(function (k) { $('prCat-' + k).addEventListener('click', function () { run = null; startPuzzle(k); }); });
    // opened from the start screen: no help page to return to
    $('homePractice') && $('homePractice').addEventListener('click', function () { onExit = null; });
    $('prRun').addEventListener('click', startRun);
    $('prHard').addEventListener('change', function (e) { var s = loadStats(); s.hard = e.target.checked; saveStats(s); renderMenu(); });
    $('prBack').addEventListener('click', close);
    $('prQuit').addEventListener('click', function () { stopTimer(); run = null; if (cur && cur.cat === 'pattern') close(); else renderMenu(); });
    $('prNext').addEventListener('click', function () { startPuzzle(cur.cat); });
    $('prAgain').addEventListener('click', startRun);
    $('prDoneBack').addEventListener('click', renderMenu);
    wireBoard();
  }

  MS.practice = { open: open, openPattern: openPattern, generatePattern: generatePattern, close: close, init: init, generate: generate, proven: proven, _cur: function () { return cur; }, _run: function () { return run; }, _endRun: function () { if (run) { run.end = Date.now(); } } };
})(typeof self !== 'undefined' ? self : this);
