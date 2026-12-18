(function () {
  'use strict';
  var MS = window.MS;
  function $(id) { return document.getElementById(id); }

  /* ================= configuration ================= */

  var DIFFS = {
    easy:   { label: 'Easy',   w: 9,  h: 9,  m: 10,  ng: { maxLevel: 1, minLevel: 1 } },
    medium: { label: 'Medium', w: 16, h: 16, m: 40,  ng: { maxLevel: 2, minLevel: 2, minCounts: [0, 0, 2, 0, 0] } },
    hard:   { label: 'Hard',   w: 30, h: 16, m: 99,  ng: { maxLevel: 3, minLevel: 3, minCounts: [0, 0, 4, 2, 0] } },
    evil:   { label: 'Evil',   w: 30, h: 20, m: 130, ng: { maxLevel: 4, minLevel: 4, minCounts: [0, 0, 4, 2, 1] } }
  };
  var DIFF_ORDER = ['easy', 'medium', 'hard', 'evil', 'custom'];
  var MODE_LABEL = { standard: 'Standard', ng: 'No guess' };

  var DEFAULT_SETTINGS = {
    theme: 'warm', style: 'classic', flag: 'longpress', longPress: 250, cellSize: 0,
    noFlag: false, mode: 'standard', diff: 'easy',
    custom: { w: 20, h: 20, m: 60, logic: 3 }
  };

  function load(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* full or blocked */ } }

  var settings = Object.assign({}, DEFAULT_SETTINGS, load('ms.settings', {}));
  settings.custom = Object.assign({}, DEFAULT_SETTINGS.custom, settings.custom || {});
  // Warm became the default theme: switch everyone to it once; after that their choice sticks.
  if (!settings.warmDefault) { settings.theme = 'warm'; settings.warmDefault = true; saveSettings(); }
  function saveSettings() { save('ms.settings', settings); }

  /* ================= elements ================= */

  var root = document.documentElement;
  var boardEl = $('board'), viewport = $('viewport'), boardWrap = $('boardWrap');
  var mineCounterEl = $('mineCounter'), timerEl = $('timer'), faceBtn = $('faceBtn');
  var overlay = $('overlay'), overlayText = $('overlayText');
  var toggleBtn = $('toggleBtn'), hintBtn = $('hintBtn');
  var cellEls = [];

  /* ================= game state ================= */

  // cell status: 0 hidden, 1 revealed, 2 flagged
  var game = null;
  var toggleFlag = false; // toggle button state when flagging = 'toggle'
  var hintState = null;   // {safe:Set, mines:Set, reasons:Set, wrong:Set, start:Set}
  var tickTimer = null;

  function config(mode, diff) {
    if (diff === 'custom') {
      var c = settings.custom;
      // Custom no-guess boards need the same logic as the preset of that level
      // (e.g. Evil logic always has at least one expert deduction). If the board
      // is too small or dense to fit that, the hardest board found is used.
      var preset = DIFFS[['easy', 'medium', 'hard', 'evil'][c.logic - 1]].ng;
      return { w: c.w, h: c.h, m: c.m, ng: Object.assign({}, preset, { timeLimit: 12000 }) };
    }
    return DIFFS[diff];
  }

  function newGame(opts) {
    opts = opts || {};
    clearHint();
    hideResult();
    var mode = settings.mode, diff = settings.diff, cfg = config(mode, diff);
    var w = cfg.w, h = cfg.h, m = cfg.m;
    game = {
      id: Date.now() + Math.random(),
      mode: mode, diff: diff, w: w, h: h, m: m,
      mines: null, nums: null, start: -1,
      cells: new Uint8Array(w * h),
      status: 'generating',
      elapsed: 0, runningSince: 0,
      hinted: false, hints: 0, revealed: 0, flags: 0,
      exploded: -1, last: -1, nf: !!settings.noFlag, clicks: { l: 0, r: 0, d: 0 }
    };
    buildBoard();
    if (mode === 'standard') {
      var b = MS.generateStandard(w, h, m);
      setMines(b.mines, -1);
    } else {
      requestNoGuess(game, cfg);
    }
    render();
    saveGame();
  }

  function setMines(mines, start) {
    game.mines = mines instanceof Uint8Array ? mines : Uint8Array.from(mines);
    game.nums = MS.countNumbers(game.w, game.h, game.mines);
    game.start = start;
    game.status = 'ready';
    overlay.classList.add('hidden');
    render();
    centerOn(start);
  }

  // Scroll so cell i (or the middle of the board when i < 0) is in the centre of the screen.
  function centerOn(i) {
    requestAnimationFrame(function () {
      var el = i >= 0 ? cellEls[i] : null;
      if (el) {
        viewport.scrollLeft = el.offsetLeft + boardEl.offsetLeft - (viewport.clientWidth - el.offsetWidth) / 2;
        viewport.scrollTop = el.offsetTop + boardEl.offsetTop - (viewport.clientHeight - el.offsetHeight) / 2;
      } else {
        viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) / 2;
        viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight) / 2;
      }
      updateEdges();
    });
  }

  /* ---------- no-guess generation (Web Worker + one cached board per setting) ---------- */

  var worker = null, workerBusy = false, workerQueue = [], reqSeq = 0, waiting = null;
  try { worker = new Worker('js/worker.js'); } catch (e) { worker = null; }
  if (worker) {
    worker.onmessage = function (e) { onGenerated(e.data); };
    worker.onerror = function () { worker = null; };
  }

  function ngKey(cfg) { return cfg.w + 'x' + cfg.h + 'x' + cfg.m + 'L' + cfg.ng.maxLevel; }
  function ngCache() { return load('ms.ngcache', {}); }

  function requestNoGuess(g, cfg) {
    var key = ngKey(cfg), cache = ngCache();
    if (cache[key]) {
      var b = cache[key];
      delete cache[key];
      save('ms.ngcache', cache);
      setMines(b.mines.split('').map(Number), b.start);
      prefetch(cfg);
      return;
    }
    overlayText.textContent = 'Building a no-guess board…';
    overlay.classList.remove('hidden');
    waiting = { gameId: g.id, key: key, cfg: cfg };
    generate(cfg, true);
  }

  function prefetch(cfg) {
    var key = ngKey(cfg);
    if (ngCache()[key]) return;
    if (workerQueue.some(function (q) { return q.key === key; })) return;
    generate(cfg, false);
  }

  function generate(cfg, urgent) {
    var job = {
      id: ++reqSeq, key: ngKey(cfg), w: cfg.w, h: cfg.h, m: cfg.m,
      opts: Object.assign({ timeLimit: 20000 }, cfg.ng)
    };
    if (!worker) {
      // No worker support: build synchronously after letting the overlay paint.
      setTimeout(function () {
        var r = MS.generateNoGuess(job.w, job.h, job.m, job.opts);
        onGenerated({ id: job.id, key: job.key, result: r && { mines: Array.from(r.mines), start: r.start } });
      }, 30);
      return;
    }
    if (urgent) workerQueue.unshift(job); else workerQueue.push(job);
    pump();
  }

  function pump() {
    if (workerBusy || !workerQueue.length || !worker) return;
    var job = workerQueue.shift();
    workerBusy = true;
    worker.postMessage(job);
  }

  function onGenerated(msg) {
    workerBusy = false;
    var r = msg.result;
    if (waiting && waiting.key === msg.key && game && game.id === waiting.gameId && game.status === 'generating') {
      var cfg = waiting.cfg;
      waiting = null;
      if (!r) {
        overlayText.textContent = 'Could not build a no-guess board with this many mines. Try fewer mines or an easier logic level.';
        game.status = 'failed';
        overlay.querySelector('.spinner').style.display = 'none';
      } else {
        overlay.querySelector('.spinner').style.display = '';
        setMines(r.mines, r.start);
        saveGame();
        prefetch(cfg);
      }
    } else if (r) {
      var cache = ngCache();
      cache[msg.key] = { mines: r.mines.join(''), start: r.start };
      save('ms.ngcache', cache);
    }
    pump();
  }

  /* ================= board building and rendering ================= */

  function buildBoard() {
    var w = game.w, h = game.h, n = w * h;
    boardEl.style.setProperty('--cols', w);
    boardEl.style.setProperty('--rows', h);
    var frag = document.createDocumentFragment();
    cellEls = new Array(n);
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'c';
      d.dataset.i = i;
      cellEls[i] = d;
      frag.appendChild(d);
    }
    boardEl.textContent = '';
    boardEl.appendChild(frag);
    applyCellSize();
  }

  function cellClass(i) {
    var g = game, st = g.cells[i], cls = 'c';
    var over = g.status === 'won' || g.status === 'lost';
    if (st === 1) {
      cls += ' r';
      if (g.nums[i] > 0) cls += ' n' + g.nums[i];
    } else if (st === 2) {
      if (over && g.status === 'lost' && !g.mines[i]) cls += ' wf';
      else cls += ' f';
    } else if (over && g.status === 'lost' && g.mines[i]) {
      cls += ' r m';
    }
    if (i === g.exploded) cls += ' boom';
    if (hintSteps) cls += stepClass(i);
    if (hintState) {
      if (hintState.wrong.has(i)) cls += ' hw';
      else if (hintState.mines.has(i) && game.nf) cls += ' hm';
      else if (hintState.safe.has(i) || hintState.mines.has(i) || hintState.start.has(i)) cls += ' hs';
      else if (hintState.reasons.has(i)) cls += ' hr';
    }
    if (g.status === 'ready' && i === g.start && st === 0) cls += ' start';
    return cls;
  }

  function renderCell(i) {
    var el = cellEls[i];
    if (!el) return;
    var cls = cellClass(i);
    if (el.className !== cls) el.className = cls;
    var txt = game.cells[i] === 1 && game.nums[i] > 0 ? String(game.nums[i]) : '';
    if (el.textContent !== txt) el.textContent = txt;
  }

  function render() {
    if (!game) return;
    for (var i = 0; i < cellEls.length; i++) renderCell(i);
    renderPanel();
    renderBars();
  }

  function renderPanel() {
    setCounter(mineCounterEl, game.m - game.flags, 'mine');
    setCounter(timerEl, Math.floor(elapsed() / 1000), 'time');
    var face = game.status === 'won' ? 'cool' : game.status === 'lost' ? 'dead' : (pressing ? 'wow' : 'smile');
    setFace(face);
  }

  var lastCounter = {};
  function setCounter(el, value, kind) {
    var key = kind + ':' + value + ':' + root.className;
    if (lastCounter[kind] === key) return;
    lastCounter[kind] = key;
    if (root.classList.contains('classic')) {
      el.innerHTML = led(value);
    } else {
      var icon = kind === 'mine'
        ? '<svg viewBox="0 0 24 24" class="ci mine"><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/><circle cx="12" cy="12" r="6"/></svg>'
        : '<svg viewBox="0 0 24 24" class="ci"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/></svg>';
      var txt = kind === 'time' ? fmtClock(value) : String(value);
      el.innerHTML = icon + '<span>' + txt + '</span>';
    }
  }

  function fmtClock(s) {
    var m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  // Seven-segment display, three digits like the original.
  var SEG = {
    a: '1.6,1 10.4,1 8.4,3 3.6,3', b: '11,1.6 11,10.4 10,11 9,10 9,3.6',
    c: '11,11.6 11,20.4 9,18.4 9,12 10,11', d: '1.6,21 10.4,21 8.4,19 3.6,19',
    e: '1,11.6 2,11 3,12 3,18.4 1,20.4', f: '1,1.6 3,3.6 3,10 2,11 1,10.4',
    g: '2,11 3,10 9,10 10,11 9,12 3,12'
  };
  var DIGITS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  function led(v) {
    var s;
    if (v < 0) s = '-' + String(Math.min(99, -v)).padStart(2, '0');
    else s = String(Math.min(999, v)).padStart(3, '0');
    var out = '<span class="led">';
    for (var k = 0; k < 3; k++) {
      var ch = s[k], on = ch === '-' ? 'g' : DIGITS[+ch];
      out += '<svg viewBox="0 0 12 22">';
      for (var seg in SEG) out += '<polygon points="' + SEG[seg] + '" class="' + (on.indexOf(seg) >= 0 ? 'on' : 'off') + '"/>';
      out += '</svg>';
    }
    return out + '</span>';
  }

  var FACES = {
    smile: '<circle cx="9" cy="10" r="1.4"/><circle cx="15" cy="10" r="1.4"/><path class="mouth" d="M8 14.5q4 3.5 8 0"/>',
    wow: '<circle cx="9" cy="9.5" r="1.4"/><circle cx="15" cy="9.5" r="1.4"/><ellipse class="mouth" cx="12" cy="15.5" rx="2" ry="2.4"/>',
    dead: '<path class="mouth" d="M7.5 8.5l3 3M10.5 8.5l-3 3M13.5 8.5l3 3M16.5 8.5l-3 3M8.5 17q3.5-3 7 0"/>',
    cool: '<path d="M5.5 9h13l-.6 2.6a2 2 0 0 1-2 1.4h-1.6a2 2 0 0 1-2-1.5L12 10.5l-.3 1a2 2 0 0 1-2 1.5H8.1a2 2 0 0 1-2-1.4z"/><path class="mouth" d="M8.5 15q3.5 3 7 0"/>'
  };
  var lastFace = '';
  function setFace(f) {
    var key = f + root.className;
    if (key === lastFace) return;
    lastFace = key;
    faceBtn.innerHTML = '<svg viewBox="0 0 24 24" class="face-svg"><defs><linearGradient id="fg" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="#f7e04b"/><stop offset="1" stop-color="#e8923a"/></linearGradient></defs>' +
      '<circle cx="12" cy="12" r="10" class="head"/>' + FACES[f] + '</svg>';
  }

  function renderBars() {
    document.querySelectorAll('#modeSeg button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.mode === settings.mode);
    });
    document.querySelectorAll('#diffBar button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.diff === settings.diff);
    });
    toggleBtn.style.display = settings.flag === 'toggle' && !(game && game.nf) ? '' : 'none';
    toggleBtn.classList.toggle('on', toggleFlag);
    toggleBtn.innerHTML = toggleFlag
      ? '<span class="ico flag-ico"></span>'
      : '<span class="ico dig-ico"></span>';
    toggleBtn.title = toggleFlag ? 'Tapping flags' : 'Tapping opens';
    $('gameLabel').textContent = settings.diff === 'custom' ? 'Custom' : DIFFS[settings.diff].label;
    $('gameSub').textContent = MODE_LABEL[settings.mode] + (game && game.nf ? ' · No flags' : '');
    $('assistDot').style.display = game && game.hinted ? '' : 'none';
    var c = settings.custom;
    $('customDesc').textContent = c.w + ' × ' + c.h + ' · ' + c.m + ' mines';
    var bits = [];
    if (game) {
      bits.push(game.w + ' × ' + game.h + ', ' + game.m + ' mines');
      if (game.nf) bits.push('no flags');
      if (game.hinted) bits.push('assisted (' + game.hints + ' hint' + (game.hints === 1 ? '' : 's') + ')');
    }
    $('gameStatus').textContent = bits.length ? 'This game: ' + bits.join(', ') + '.' : '';
  }

  // cellSize 0 means "auto": fit the board to the screen, but never below a tappable size.
  var curCell = 32;
  function fitSize() {
    if (!game) return 40;
    var s = Math.floor(Math.min(viewport.clientWidth / game.w, viewport.clientHeight / game.h));
    // Too small to tap comfortably: use big cells and let the player drag around.
    // Fill the height if that's bigger, so only sideways dragging is needed.
    if (s < 34) s = Math.max(40, Math.min(56, Math.floor(viewport.clientHeight / game.h)));
    return Math.min(64, s);
  }
  function applyCellSize() {
    curCell = settings.cellSize || fitSize();
    boardEl.style.setProperty('--cs', curCell + 'px');
    boardEl.style.setProperty('--font', Math.round(curCell * 0.62) + 'px');
    requestAnimationFrame(updateEdges);
  }

  // Red arrows at the screen edges when more of the board lies that way.
  var edges = { L: $('edgeL'), R: $('edgeR'), U: $('edgeU'), D: $('edgeD') };
  function updateEdges() {
    var x = viewport.scrollLeft, y = viewport.scrollTop;
    var mx = viewport.scrollWidth - viewport.clientWidth, my = viewport.scrollHeight - viewport.clientHeight;
    edges.L.classList.toggle('on', x > 2);
    edges.R.classList.toggle('on', x < mx - 2);
    edges.U.classList.toggle('on', y > 2);
    edges.D.classList.toggle('on', y < my - 2);
  }
  viewport.addEventListener('scroll', updateEdges, { passive: true });
  window.addEventListener('resize', function () { if (!settings.cellSize) applyCellSize(); else updateEdges(); });

  /* ================= timer ================= */

  function elapsed() {
    if (!game) return 0;
    return game.elapsed + (game.runningSince ? Date.now() - game.runningSince : 0);
  }
  function startClock() {
    if (game.runningSince) return;
    game.runningSince = Date.now();
    if (!tickTimer) tickTimer = setInterval(function () { if (game) renderPanel(); }, 250);
  }
  function stopClock() {
    if (game && game.runningSince) {
      game.elapsed += Date.now() - game.runningSince;
      game.runningSince = 0;
    }
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
  }

  document.addEventListener('visibilitychange', function () {
    if (!game) return;
    if (document.hidden) {
      if (game.status === 'playing') { stopClock(); game.paused = true; }
      saveGame();
    } else if (game.paused && game.status === 'playing' && !homeOpen()) {
      game.paused = false;
      startClock();
    }
  });
  window.addEventListener('pagehide', function () { saveGame(); });

  /* ================= actions ================= */

  function canPlay() { return game && (game.status === 'ready' || game.status === 'playing'); }

  function begin() {
    if (game.status === 'ready') {
      game.status = 'playing';
      startClock();
    }
  }

  function reveal(i) {
    if (!canPlay()) return;
    game.clicks.l++;
    if (game.cells[i] !== 0) return;
    begin();
    game.last = i;
    if (game.mines[i]) { lose(i); return; }
    openFrom(i);
    afterMove();
  }

  // Flood-fill open; updates game.cells and revealed count.
  function openFrom(i) {
    var nb = MS.neighbors(game.w, game.h), stack = [i];
    if (game.cells[i] !== 0) return;
    game.cells[i] = 1; game.revealed++;
    renderCell(i);
    while (stack.length) {
      var c = stack.pop();
      if (game.nums[c] !== 0) continue;
      var l = nb[c];
      for (var k = 0; k < l.length; k++) {
        var t = l[k];
        if (game.cells[t] === 0) { game.cells[t] = 1; game.revealed++; renderCell(t); stack.push(t); }
      }
    }
  }

  function chord(i) {
    if (!canPlay() || game.cells[i] !== 1) return;
    game.clicks.d++;
    if (game.nums[i] === 0) return;
    var nb = MS.neighbors(game.w, game.h)[i], flags = 0, hidden = [];
    for (var k = 0; k < nb.length; k++) {
      if (game.cells[nb[k]] === 2) flags++;
      else if (game.cells[nb[k]] === 0) hidden.push(nb[k]);
    }
    if (!hidden.length) return;
    if (flags !== game.nums[i]) { flash(hidden); return; }
    game.last = i;
    var boom = -1;
    for (k = 0; k < hidden.length; k++) {
      if (game.mines[hidden[k]]) { if (boom < 0) boom = hidden[k]; }
      else openFrom(hidden[k]);
    }
    if (boom >= 0) { lose(boom); return; }
    afterMove();
  }

  function flash(cells) {
    cells.forEach(function (c) { cellEls[c].classList.add('press'); });
    setTimeout(function () { cells.forEach(function (c) { cellEls[c] && cellEls[c].classList.remove('press'); }); }, 160);
  }

  function flag(i) {
    if (!canPlay() || game.nf) return;
    game.clicks.r++;
    if (game.cells[i] === 1) return;
    if (game.cells[i] === 0) { game.cells[i] = 2; game.flags++; flagRing(i); }
    else { game.cells[i] = 0; game.flags--; }
    game.last = i;
    clearHint();
    renderCell(i);
    renderPanel();
    saveGame();
  }

  // A small ring pops out of a cell when a flag is placed on it.
  function flagRing(i) {
    var el = cellEls[i];
    if (!el) return;
    var r = document.createElement('div');
    r.className = 'flag-ring';
    r.style.left = el.offsetLeft + 'px';
    r.style.top = el.offsetTop + 'px';
    r.style.width = el.offsetWidth + 'px';
    r.style.height = el.offsetHeight + 'px';
    boardEl.appendChild(r);
    setTimeout(function () { if (r.parentNode) r.parentNode.removeChild(r); }, 500);
  }

  function afterMove() {
    clearHint();
    if (game.revealed === game.w * game.h - game.m) { win(); return; }
    renderPanel();
    saveGame();
  }

  function win() {
    stopClock();
    game.status = 'won';
    for (var i = 0; i < game.cells.length; i++) if (game.mines[i] && game.cells[i] !== 2) { game.cells[i] = 2; game.flags++; }
    var rec = recordResult(true);
    render();
    saveGame();
    var tags = [];
    var nRec = rec && rec.gs && rec.gs.rec ? Object.keys(rec.gs.rec).filter(function (k) { return rec.gs.rec[k]; }).length : 0;
    if (nRec) tags.push(nRec === 1 ? 'New record!' : nRec + ' new records!');
    if (game.nf) tags.push('No flags');
    if (game.hinted) tags.push('Assisted · ' + game.hints + ' hint' + (game.hints === 1 ? '' : 's'));
    showResult('You win!', tags.join(' · '), true, rec && rec.gs);
  }

  function lose(i) {
    stopClock();
    game.status = 'lost';
    game.exploded = i;
    var rec = recordResult(false);
    clearHint(true);
    render();
    saveGame();
    var tags = [];
    if (game.nf) tags.push('No flags');
    if (game.hinted) tags.push('Assisted');
    showResult('Boom!', tags.join(' · '), false, rec && rec.gs);
  }

  /* ---------- results ---------- */
  var resultEl = $('result');
  function showResult(title, sub, won, gs) {
    $('resultTitle').textContent = title;
    $('resultSub').textContent = sub;
    $('resultStats').innerHTML = gs ? statTiles(gs, won) : '';
    resultEl.classList.toggle('won', won);
    resultEl.classList.remove('hidden');
  }
  function hideResult() { resultEl.classList.add('hidden'); }
  $('resultNew').addEventListener('click', function () { newGame(); });
  $('resultClose').addEventListener('click', hideResult);

  /* ---------- per-game statistics (as on minesweepergame.com) ---------- */

  // 3BV: the fewest left clicks that clear the board without flags.
  // Every opening counts once, plus every number not on the edge of an opening.
  // "Solved" counts only the openings and cells the player has opened.
  function bbbv(g) {
    var n = g.w * g.h, nb = MS.neighbors(g.w, g.h), covered = new Uint8Array(n);
    var total = 0, solved = 0;
    for (var i = 0; i < n; i++) {
      if (g.mines[i] || g.nums[i] !== 0 || covered[i]) continue;
      total++;
      var stack = [i], open = false;
      covered[i] = 1;
      while (stack.length) {
        var c = stack.pop();
        if (g.cells[c] === 1) open = true;
        if (g.nums[c] !== 0) continue;
        for (var k = 0; k < nb[c].length; k++) {
          var t = nb[c][k];
          if (!covered[t]) { covered[t] = 1; stack.push(t); }
        }
      }
      if (open) solved++;
    }
    for (i = 0; i < n; i++) {
      if (g.mines[i] || covered[i]) continue;
      total++;
      if (g.cells[i] === 1) solved++;
    }
    return { total: total, solved: solved };
  }

  function gameStats(g, won) {
    var b = bbbv(g), t = elapsed() / 1000, c = g.clicks || { l: 0, r: 0, d: 0 };
    var clicks = c.l + c.r + c.d;
    var solved = won ? b.total : b.solved;
    return {
      time: t, bbbv: b.total, solved: solved,
      bbbvs: t > 0 ? solved / t : 0,
      clicks: clicks, l: c.l, r: c.r, d: c.d,
      eff: clicks ? Math.round(100 * solved / clicks) : 0,
      est: won ? t : (solved ? t * b.total / solved : 0),
      pct: Math.round(100 * g.revealed / (g.w * g.h - g.m))
    };
  }

  function statTiles(gs, won) {
    var r = gs.rec || {}, pv = gs.prev || {};
    var rows = [
      [gs.time.toFixed(2) + 's', won ? 'Time' : 'Time · ' + gs.pct + '% cleared', r.time && '↓ was ' + (pv.time / 1000).toFixed(2) + 's'],
      [won ? String(gs.bbbv) : gs.solved + ' / ' + gs.bbbv, '3BV'],
      [gs.bbbvs.toFixed(2), '3BV/s', r.bbbvs && '↑ was ' + (+pv.bbbvs).toFixed(2)],
      [gs.eff + '%', 'Efficiency', r.eff && '↑ was ' + pv.eff + '%'],
      [String(gs.clicks), 'Clicks · ' + gs.l + ' open, ' + gs.r + ' flag, ' + gs.d + ' chord'],
      [won ? (gs.time * gs.time / Math.max(1, gs.bbbv)).toFixed(1) : (gs.est ? gs.est.toFixed(1) + 's' : '—'), won ? 'RQP' : 'Estimated time']
    ];
    return rows.map(function (q) {
      return q[2]
        ? '<div class="gs gold"><i>NEW BEST</i><b>' + q[0] + '</b><em>' + q[2] + '</em><span>' + q[1] + '</span></div>'
        : '<div class="gs"><b>' + q[0] + '</b><span>' + q[1] + '</span></div>';
    }).join('');
  }

  /* ================= hints ================= */

  // Step-by-step hints: each tap on the bulb shows one number and the hidden
  // cells it covers, outlined with how many mines are in there. The last tap
  // shows the answer.
  var hintSteps = null;
  function clearSteps() {
    if (!hintSteps) return;
    hintSteps = null;
    var layer = $('hintLayer'); if (layer) layer.innerHTML = '';
    $('hintDots').classList.add('hidden');
    if (game) render();
  }
  // Each step is one idea about one number. When a smaller number's cells sit
  // inside a bigger one's ("this 1 has a mine in these two"), both go in the
  // same step: the small group is shown with its count, and the rest of the
  // big number's cells get what is left over.
  var MAIN_COL = [2, 3, 4, 2, 3], INNER_COL = [0, 1, 0, 1, 0], CNAME = ['blue', 'purple', 'orange', 'pink', 'teal'];
  function buildSteps(state, reasons, targets) {
    var nb = MS.neighbors(game.w, game.h), steps = [];
    var groups = reasons.map(function (r) {
      var cells = nb[r].filter(function (c) { return state[c] === MS.UNKNOWN; });
      var flags = nb[r].filter(function (c) { return state[c] === MS.MINE; }).length;
      return { num: r, n: state[r], cells: cells, count: state[r] - flags };
    }).filter(function (g) { return g.cells.length; });
    function inside(a, b) { return a.cells.length < b.cells.length && a.cells.every(function (c) { return b.cells.indexOf(c) >= 0; }); }
    var used = new Set();
    groups.sort(function (a, b) { return b.cells.length - a.cells.length; });
    var big = groups.filter(function (g) { return !groups.some(function (o) { return inside(g, o); }); });
    big.sort(function (a, b) { return a.cells.length - b.cells.length; });
    big.forEach(function (g) {
      var inner = null;
      groups.forEach(function (o) { if (inside(o, g) && (!inner || o.cells.length > inner.cells.length)) inner = o; });
      var j = steps.length;
      var step = inner
        ? { num: g.num, n: g.n, cells: g.cells.filter(function (c) { return inner.cells.indexOf(c) < 0; }), count: g.count - inner.count,
            inner: { num: inner.num, n: inner.n, cells: inner.cells, count: inner.count, col: INNER_COL[j % 5] } }
        : { num: g.num, n: g.n, cells: g.cells, count: g.count };
      step.col = MAIN_COL[j % 5];
      steps.push(step);
    });
    var clash = findClash(steps, targets);
    if (clash) steps.push(clash);
    return steps;
  }
  // The step that makes the answer click: two groups share some cells, the
  // smaller count caps how many mines fit there, so the other group can't
  // get all it needs from the shared cells.
  function findClash(steps, targets) {
    var best = null, bestScore = 0;
    function minus(a, b) { return a.filter(function (c) { return b.indexOf(c) < 0; }); }
    for (var j = 0; j < steps.length; j++) for (var l = 0; l < steps.length; l++) {
      if (j === l) continue;
      var X = steps[j], Y = steps[l];
      var O = X.cells.filter(function (c) { return Y.cells.indexOf(c) >= 0; });
      if (!O.length || O.length === X.cells.length) continue;
      var max = Math.min(O.length, Y.count), rest = minus(X.cells, O);
      if (X.count - max !== rest.length || X.count <= max) continue; // X's other cells must all be mines
      var forced = rest.concat(minus(Y.cells, O));
      var score = 1 + forced.filter(function (c) { return targets.indexOf(c) >= 0; }).length;
      if (score > bestScore) { bestScore = score; best = { clash: true, x: X, y: Y, num: X.num, cells: O, max: max, rest: rest }; }
    }
    return best;
  }
  function stepClass(i) {
    if (!hintSteps) return '';
    var k = hintSteps.i, steps = hintSteps.steps, st = steps[k];
    if (st.clash) {
      if (st.cells.indexOf(i) >= 0) return ' hx hxb gc' + st.y.col + ' gk' + st.x.col;
      if (st.x.num === i) return ' hn gc' + st.x.col;
      if (st.y.num === i) return ' hn gc' + st.y.col;
      if (st.x.cells.indexOf(i) >= 0) return ' hg gc' + st.x.col;
      if (st.y.cells.indexOf(i) >= 0) return ' hf gc' + st.y.col;
      return '';
    }
    var col = ' gc' + st.col;
    if (st.num === i) return ' hn' + col;
    if (st.inner && st.inner.num === i) return ' hn gc' + st.inner.col;
    if (st.cells.indexOf(i) >= 0) {
      // a cell shared with an earlier group: stripes in both colours
      for (var j = k - 1; j >= 0; j--) if (!steps[j].clash && steps[j].cells.indexOf(i) >= 0) return ' hx' + col + ' gk' + steps[j].col;
      return ' hg' + col;
    }
    if (st.inner && st.inner.cells.indexOf(i) >= 0) return ' hg gc' + st.inner.col;
    // earlier steps: a faint tint, no outline and no count
    for (j = k - 1; j >= 0; j--) {
      if (steps[j].clash) continue;
      if (steps[j].num === i) return ' hn hf gc' + steps[j].col;
      if (steps[j].cells.indexOf(i) >= 0) return ' hf gc' + steps[j].col;
    }
    return '';
  }
  // Only the current step is drawn in full: its hidden cells outlined as one
  // group (pieces that don't touch are joined by a dashed arc) and its mine
  // count in a pill beside the group, never on a cell.
  function drawSteps() {
    var layer = $('hintLayer'), k = hintSteps.i, gw = game.w, steps = hintSteps.steps, st = steps[k];
    layer.style.left = boardEl.offsetLeft + 'px'; layer.style.top = boardEl.offsetTop + 'px';
    var W = boardEl.offsetWidth, H = boardEl.offsetHeight, svg = '', badges = '', placed = [];
    function box(c) { var e = cellEls[c]; return e && { c: c, x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight }; }
    var avoid = [];
    for (var c = 0; c < game.w * game.h; c++) if ((game.cells[c] === 1 && game.nums[c] > 0) || game.cells[c] === 2) { var bx0 = box(c); if (bx0) avoid.push(bx0); }
    function group(cells, cls, text, ins, num) {
      var pts = cells.map(box).filter(Boolean), apex = null;
      if (!pts.length) return;
      var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      pts.forEach(function (p) {
        svg += '<rect class="' + cls + '" x="' + (p.x + ins) + '" y="' + (p.y + ins) + '" width="' + (p.w - 2 * ins) + '" height="' + (p.h - 2 * ins) + '" rx="6"/>';
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x + p.w); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y + p.h);
      });
      for (var a = 1; a < pts.length; a++) {
        var best = null, bd = Infinity;
        for (var b0 = 0; b0 < a; b0++) {
          var d = Math.max(Math.abs(pts[a].c % gw - pts[b0].c % gw), Math.abs((pts[a].c / gw | 0) - (pts[b0].c / gw | 0)));
          if (d < bd) { bd = d; best = pts[b0]; }
        }
        if (bd <= 1) continue;
        var ax = pts[a].x + pts[a].w / 2, ay = pts[a].y + 3, bx = best.x + best.w / 2, by = best.y + 3;
        var qy = Math.min(ay, by) - pts[a].h * .2;
        svg += '<path class="' + cls + '" d="M' + ax + ' ' + ay + ' Q' + ((ax + bx) / 2) + ' ' + qy + ' ' + bx + ' ' + by + '"/>';
        if (!apex) apex = [(ax + bx) / 2, (Math.min(ay, by) + qy) / 2 + (Math.max(ay, by) - Math.min(ay, by)) / 4];
      }
      // Try spots around the group and take the one that covers the fewest numbers.
      var bw = 16 + text.length * 7, bh = 22, gap = 6, cw = pts[0].w, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, spots = [];
      [0, -.5, .5, -1, 1].forEach(function (f) {
        spots.push([mx + f * cw, y0 - bh / 2 - gap], [mx + f * cw, y1 + bh / 2 + gap]);
        spots.push([x1 + bw / 2 + gap, my + f * cw], [x0 - bw / 2 - gap, my + f * cw]);
      });
      function over(p, q, pad) {
        var l = Math.max(p[0] - bw / 2, q.x + pad), r = Math.min(p[0] + bw / 2, q.x + q.w - pad);
        var t = Math.max(p[1] - bh / 2, q.y + pad), b2 = Math.min(p[1] + bh / 2, q.y + q.h - pad);
        return l < r && t < b2 ? (r - l) * (b2 - t) : 0;
      }
      function cost(p) {
        if (p[0] - bw / 2 < 0 || p[0] + bw / 2 > W || p[1] - bh / 2 < 0 || p[1] + bh / 2 > H) return 1e9;
        var sc = 0;
        pts.concat(busy).forEach(function (q) { sc += over(p, q, 2) * 50; });
        avoid.forEach(function (q) { sc += over(p, q, q.w * .22) * (q.c === num ? 100 : 20); });
        placed.forEach(function (q) { sc += over(p, q, -4) * 200; });
        return sc;
      }
      var spot = spots[0], bestCost = Infinity;
      spots.forEach(function (p, idx) { var sc = cost(p) + idx * .01; if (sc < bestCost) { bestCost = sc; spot = p; } });
      placed.push({ x: spot[0] - bw / 2, y: spot[1] - bh / 2, w: bw, h: bh });
      // If the pill had to move away from the group, a short line ties it back:
      // to the arc joining the group when there is one, else to the group's edge.
      var tx = apex ? apex[0] : Math.max(x0, Math.min(x1, spot[0])), ty = apex ? apex[1] : Math.max(y0, Math.min(y1, spot[1]));
      var ex = Math.max(spot[0] - bw / 2, Math.min(spot[0] + bw / 2, tx)), ey = Math.max(spot[1] - bh / 2, Math.min(spot[1] + bh / 2, ty));
      if (Math.hypot(tx - ex, ty - ey) > gap + 4) svg += '<line class="' + cls + '" x1="' + ex + '" y1="' + ey + '" x2="' + tx + '" y2="' + ty + '"/><circle class="' + cls + '" cx="' + tx + '" cy="' + ty + '" r="3"/>';
      badges += '<b class="hbadge ' + cls + '" style="left:' + spot[0] + 'px;top:' + spot[1] + 'px">' + text + '</b>';
    }
    function mines(n) { return n + (n === 1 ? ' mine' : ' mines'); }
    var busy = st.cells.concat(st.clash ? st.x.cells : st.inner ? st.inner.cells : []).map(box).filter(Boolean);
    var cap;
    if (st.clash) {
      // the shared cells first, so their "max" pill gets the best spot
      group(st.cells, 'gc' + st.y.col + ' solid', 'max ' + st.max, 7, st.y.num);
      group(st.x.cells, 'gc' + st.x.col, 'needs ' + st.x.count, 2, st.x.num);
      cap = 'The striped cells fit only ' + mines(st.max) + ', so the ' + CNAME[st.x.col] + ' ' + st.x.n + '\u2019s ' +
        (st.rest.length === 1 ? 'other cell must be a mine.' : 'other cells must be mines.');
    } else {
      if (st.inner) group(st.inner.cells, 'gc' + st.inner.col, mines(st.inner.count), 2, st.inner.num);
      group(st.cells, 'gc' + st.col, mines(st.count), 2, st.num);
      var who = 'the ' + CNAME[st.col] + ' ' + st.n;
      cap = st.inner
        ? 'The ' + CNAME[st.inner.col] + ' ' + st.inner.n + ' puts ' + mines(st.inner.count) + ' in the ' + CNAME[st.inner.col] + ' cells, so ' + who +
          (st.count ? ' needs ' + st.count + ' more in the ' + CNAME[st.col] + ' cells.' : '\u2019s other cells are safe.')
        : 'The ' + CNAME[st.col] + ' ' + st.n + ' has ' + mines(st.count) + ' in the ' + CNAME[st.col] + ' cells.';
    }
    layer.innerHTML = '<svg class="hint-arcs" width="' + W + '" height="' + H + '">' + svg + '</svg>' + badges;
    var dots = '';
    for (var j = 0; j <= steps.length; j++) dots += '<i class="' + (j <= k ? 'on gc' + (steps[j].clash ? steps[j].y.col : steps[j].col) : '') + '"></i>';
    $('hintDots').innerHTML = (settings.hintCaptions !== false ? '<span class="hcap">' + cap + '</span>' : '') + '<span class="hdots">' + dots + '</span>';
    $('hintDots').classList.remove('hidden');
  }
  function nextStep() {
    if (hintSteps.i < hintSteps.steps.length - 1) {
      hintSteps.i++;
      render(); drawSteps();
      scrollIntoView(hintSteps.steps[hintSteps.i].num);
      return;
    }
    var fin = hintSteps.final;
    clearSteps();
    fin();
  }

  function clearHint(noRender) {
    clearSteps();
    if (!hintState) return;
    var old = hintState;
    hintState = null;
    if (noRender || !game) return;
    [old.safe, old.mines, old.reasons, old.wrong, old.start].forEach(function (s) { s.forEach(renderCell); });
  }

  function markAssisted() {
    game.hinted = true;
    game.hints++;
    renderBars();
  }

  function showHint(h) {
    clearHint();
    hintState = {
      safe: new Set(h.safe || []), mines: new Set(h.mines || []), reasons: new Set(h.reasons || []),
      wrong: new Set(h.wrong || []), start: new Set(h.start || [])
    };
    render();
    scrollIntoView((h.safe && h.safe[0]) != null ? h.safe[0] : (h.mines && h.mines[0]) != null ? h.mines[0] : (h.wrong && h.wrong[0]) != null ? h.wrong[0] : h.start && h.start[0]);
  }

  function hint() {
    if (!game) return;
    if (hintSteps) { nextStep(); return; }
    if (game.status === 'generating') { toast('Still building the board…'); return; }
    if (game.status === 'won' || game.status === 'lost' || game.status === 'failed') { toast('Start a new game first.'); return; }
    if (game.status === 'ready' && !game.revealed) {
      if (game.start >= 0) showHint({ start: [game.start] });
      else toast('Standard mode: the first click is always a guess.');
      return;
    }
    var n = game.w * game.h, wrong = [];
    for (var i = 0; i < n; i++) if (game.cells[i] === 2 && !game.mines[i]) wrong.push(i);
    if (wrong.length) {
      markAssisted();
      var near = nearest(wrong.map(function (c) { return [c]; }))[0];
      showHint({ wrong: near });
      saveGame();
      return;
    }
    var state = new Int16Array(n);
    for (i = 0; i < n; i++) state[i] = game.cells[i] === 1 ? game.nums[i] : game.cells[i] === 2 ? MS.MINE : MS.UNKNOWN;
    var d = MS.deduce(game.w, game.h, state, game.m, 4, { budget: 300000 });
    if (!d || !d.level) {
      toast(game.mode === 'standard'
        ? 'No safe move here: you will have to guess.'
        : 'No logical move found from here.', 3500);
      return;
    }
    var best = pickDeduction(d.list);
    markAssisted();
    // The shortest, most direct explanation: fewest numbers, nearest, no flags.
    var reasons = MS.shortestReasons(game.w, game.h, state, best);
    if (reasons.length > 10) {
      var targets = best.safe.concat(best.mines), nbs = MS.neighbors(game.w, game.h), near = new Set();
      targets.forEach(function (t) { nbs[t].forEach(function (x) { near.add(x); }); });
      var filtered = reasons.filter(function (r) { return near.has(r); });
      if (filtered.length) reasons = filtered;
    }
    function finish() {
      // Flag the mines it proves, like minesweeper.online does (not in no-flag mode).
      if (!game.nf) best.mines.forEach(function (c) { if (game.cells[c] === 0) { game.cells[c] = 2; game.flags++; } });
      showHint({ safe: best.safe, mines: best.mines, reasons: reasons });
      renderPanel();
      saveGame();
    }
    // Step-by-step only for chains that need three or more numbers.
    var steps = d.level >= 2 && reasons.length >= 3 ? buildSteps(state, reasons, best.safe.concat(best.mines)) : [];
    if (steps.length < 2) { finish(); return; }
    clearHint();
    hintSteps = { steps: steps, i: 0, final: finish };
    render(); drawSteps();
    scrollIntoView(steps[0].num);
  }

  // Pick the deduction closest to the player's last move.
  function pickDeduction(list) {
    var groups = list.map(function (d) { return d.safe.concat(d.mines); });
    var bestIdx = nearest(groups)[1];
    return list[bestIdx];
  }
  function nearest(groups) {
    var w = game.w, ref = game.last >= 0 ? game.last : 0;
    var rx = ref % w, ry = Math.floor(ref / w), bi = 0, bd = Infinity;
    groups.forEach(function (g, gi) {
      g.forEach(function (c) {
        var d = Math.max(Math.abs(c % w - rx), Math.abs(Math.floor(c / w) - ry));
        if (d < bd) { bd = d; bi = gi; }
      });
    });
    return [groups[bi], bi];
  }

  function scrollIntoView(i) {
    if (i == null || i < 0 || !cellEls[i]) return;
    var el = cellEls[i];
    var vr = viewport.getBoundingClientRect(), er = el.getBoundingClientRect();
    var pad = curCell * 2;
    if (er.left < vr.left + pad) viewport.scrollLeft -= (vr.left + pad - er.left);
    else if (er.right > vr.right - pad) viewport.scrollLeft += (er.right - vr.right + pad);
    if (er.top < vr.top + pad) viewport.scrollTop -= (vr.top + pad - er.top);
    else if (er.bottom > vr.bottom - pad) viewport.scrollTop += (er.bottom - vr.bottom + pad);
  }

  /* ================= input ================= */

  var press = null, pressing = false;

  function cellAt(e) {
    var t = e.target;
    while (t && t !== boardEl && !(t.dataset && t.dataset.i != null)) t = t.parentNode;
    return t && t !== boardEl && t.dataset ? +t.dataset.i : -1;
  }

  function setPressing(v) {
    if (pressing === v) return;
    pressing = v;
    if (game) renderPanel();
  }

  function primary(i) {
    if (!game || i < 0) return;
    if (game.cells[i] === 1) { chord(i); return; }
    if (game.nf) { reveal(i); return; }
    var mode = settings.flag;
    if (mode === 'tap' || (mode === 'toggle' && toggleFlag)) flag(i);
    else reveal(i);
  }
  function secondary(i) {
    if (!game || i < 0) return;
    if (game.cells[i] === 1) { chord(i); return; }
    if (game.nf) return; // no-flag mode: holding does nothing
    var mode = settings.flag;
    if (mode === 'tap' || (mode === 'toggle' && toggleFlag)) reveal(i);
    else flag(i);
  }

  viewport.addEventListener('pointerdown', function (e) {
    if (press || pinch) { cancelPress(); return; } // second finger: pinch zoom
    var i = cellAt(e);
    press = {
      id: e.pointerId, i: i, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY,
      type: e.pointerType, handled: false, moved: false, timer: 0, button: e.button
    };
    if (e.pointerType === 'mouse') {
      try { viewport.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (e.button === 2) { secondary(i); press.handled = true; return; }
      if (e.button === 1) { e.preventDefault(); chord(i); press.handled = true; return; }
      if (e.button !== 0) { press.handled = true; return; }
    }
    if (i < 0 || !canPlay()) return;
    if (game.cells[i] !== 1) setPressing(true);
    press.timer = setTimeout(function () {
      if (!press || press.moved || press.handled) return;
      press.handled = true;
      setPressing(false);
      secondary(press.i);
    }, settings.longPress);
  });

  viewport.addEventListener('pointermove', function (e) {
    if (!press || e.pointerId !== press.id) return;
    var dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (!press.moved && dx * dx + dy * dy > 64) {
      press.moved = true;
      clearTimeout(press.timer);
      setPressing(false);
    }
    if (press.moved && press.type === 'mouse') {
      viewport.scrollLeft -= e.clientX - press.lx;
      viewport.scrollTop -= e.clientY - press.ly;
      viewport.classList.add('dragging');
    }
    press.lx = e.clientX; press.ly = e.clientY;
  });

  viewport.addEventListener('pointerup', function (e) {
    if (!press || e.pointerId !== press.id) return;
    var p = press;
    press = null;
    clearTimeout(p.timer);
    setPressing(false);
    viewport.classList.remove('dragging');
    if (p.handled || p.moved) return;
    primary(p.i);
  });

  function cancelPress() {
    if (!press) return;
    clearTimeout(press.timer);
    press = null;
    setPressing(false);
    viewport.classList.remove('dragging');
  }
  viewport.addEventListener('pointercancel', cancelPress);
  viewport.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  // iOS: stop the long-press text magnifier and callout
  boardEl.addEventListener('touchstart', function () {}, { passive: true });

  /* ---------- pinch to zoom (phones and tablets) ---------- */
  var pinch = null, pinchRaf = 0, pinchNext = null;
  function touchDist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
  function touchMid(t) { return { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 }; }
  viewport.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 2) return;
    cancelPress();
    e.preventDefault();
    var m = touchMid(e.touches), br = boardEl.getBoundingClientRect();
    pinch = { d0: touchDist(e.touches), s0: curCell, cx: (m.x - br.left) / curCell, cy: (m.y - br.top) / curCell };
  }, { passive: false });
  viewport.addEventListener('touchmove', function (e) {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    pinchNext = { d: touchDist(e.touches), m: touchMid(e.touches) };
    if (!pinchRaf) pinchRaf = requestAnimationFrame(applyPinch);
  }, { passive: false });
  function applyPinch() {
    pinchRaf = 0;
    if (!pinch || !pinchNext) return;
    var size = Math.max(16, Math.min(64, Math.round(pinch.s0 * pinchNext.d / pinch.d0)));
    if (size !== curCell) {
      settings.cellSize = size;
      applyCellSize();
    }
    // keep the cell under the fingers in place
    var br = boardEl.getBoundingClientRect();
    viewport.scrollLeft += br.left - (pinchNext.m.x - pinch.cx * curCell);
    viewport.scrollTop += br.top - (pinchNext.m.y - pinch.cy * curCell);
  }
  function endPinch(e) {
    if (!pinch || e.touches.length >= 2) return;
    pinch = null;
    saveSettings();
    syncSettingsForm();
  }
  viewport.addEventListener('touchend', endPinch);
  viewport.addEventListener('touchcancel', endPinch);
  // Safari's own page zoom gesture
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  document.addEventListener('keydown', function (e) {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (!document.querySelector('.modal:not(.hidden)')) {
      if (e.key === 'F2' || e.key === 'n') { newGame(); e.preventDefault(); }
      else if (e.key === 'h') hint();
    }
    if (e.key === 'Escape') closeModals();
  });

  faceBtn.addEventListener('click', function () { newGame(); });
  hintBtn.addEventListener('click', hint);
  toggleBtn.addEventListener('click', function () { toggleFlag = !toggleFlag; renderBars(); });

  document.querySelectorAll('#modeSeg button').forEach(function (b) {
    b.addEventListener('click', function () {
      if (settings.mode === b.dataset.mode) return;
      settings.mode = b.dataset.mode;
      saveSettings();
      newGame();
    });
  });
  document.querySelectorAll('#diffBar button').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.diff === 'custom') { closeModals(); openCustom(); return; }
      settings.diff = b.dataset.diff;
      saveSettings();
      closeModals();
      newGame();
    });
  });

  /* ================= modals ================= */

  function openModal(id) { $(id).classList.remove('hidden'); }
  function closeModals() { document.querySelectorAll('.modal').forEach(function (m) { m.classList.add('hidden'); }); }
  document.querySelectorAll('.modal').forEach(function (m) {
    m.addEventListener('click', function (e) {
      if (e.target === m || (e.target.closest && e.target.closest('[data-close]'))) m.classList.add('hidden');
    });
  });

  /* ---------- settings ---------- */
  function segBind(id, key, after) {
    document.querySelectorAll('#' + id + ' button').forEach(function (b) {
      b.addEventListener('click', function () {
        settings[key] = b.dataset.v;
        saveSettings();
        syncSettingsForm();
        if (after) after();
      });
    });
  }
  function segSync(id, val) {
    document.querySelectorAll('#' + id + ' button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === String(val)); });
  }

  var FLAG_HELP = {
    longpress: 'Tap opens a cell. Hold to place or remove a flag.',
    tap: 'Tap places or removes a flag. Hold to open a cell.',
    toggle: 'A button at the bottom left switches what a tap does. Holding does the other action.'
  };

  function syncSettingsForm() {
    segSync('themeSeg', settings.theme);
    segSync('styleSeg', settings.style);
    segSync('flagSeg', settings.flag);
    $('flagHelp').textContent = FLAG_HELP[settings.flag];
    $('longPress').value = settings.longPress;
    $('longPressOut').textContent = settings.longPress + ' ms';
    $('cellSize').value = settings.cellSize || curCell;
    $('cellSizeOut').textContent = settings.cellSize ? settings.cellSize + ' px' : 'Auto (' + curCell + ' px)';
    $('homeNoFlag').checked = !!settings.noFlag;
  }

  var mql = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function applyTheme() {
    var dark = settings.theme === 'dark' || settings.theme === 'warm' || (settings.theme === 'auto' && mql && mql.matches);
    root.className = (dark ? 'dark' : 'light') + (settings.theme === 'warm' ? ' warm' : '') + ' ' + settings.style;
    if (homeEl && !homeEl.classList.contains('hidden')) root.classList.add('at-home');
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = getComputedStyle(document.body).getPropertyValue('--page').trim() || (dark ? '#1d1e20' : '#e9ecf1');
    lastFace = ''; lastCounter = {};
    if (game) renderPanel();
  }
  if (mql && mql.addEventListener) mql.addEventListener('change', applyTheme);

  segBind('themeSeg', 'theme', applyTheme);
  segBind('styleSeg', 'style', applyTheme);
  segBind('flagSeg', 'flag', function () { toggleFlag = false; renderBars(); });
  $('longPress').addEventListener('input', function (e) {
    settings.longPress = +e.target.value; saveSettings(); syncSettingsForm();
  });
  $('cellSize').addEventListener('input', function (e) {
    settings.cellSize = +e.target.value; saveSettings(); applyCellSize(); syncSettingsForm();
  });
  $('cellAuto').addEventListener('click', function () { settings.cellSize = 0; saveSettings(); applyCellSize(); syncSettingsForm(); });
  // No flags is chosen on the start screen; it applies to the next game started there.
  $('homeNoFlag').addEventListener('change', function (e) {
    settings.noFlag = e.target.checked;
    saveSettings();
    renderHomeBests();
    syncPick();
  });
  // In game the settings sheet shows only gameplay options; the start screen shows everything.
  function openSettings(full) {
    syncSettingsForm();
    $('settingsModal').classList.toggle('ingame', !full);
    openModal('settingsModal');
  }
  $('settingsBtn').addEventListener('click', function () { openSettings(false); });

  /* ---------- help ---------- */
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function miniBoard(rows) {
    var w = rows[0].length, html = '<div class="board mini" style="--cols:' + w + ';--cs:34px;--font:21px">';
    rows.forEach(function (row) {
      for (var x = 0; x < row.length; x++) {
        var ch = row[x], cls = 'c', txt = '';
        if (ch === 's') cls += ' ans-s';
        else if (ch === 'm') cls += ' ans-m';
        else if (ch === 'p') cls += ' grp-p';
        else if (ch === 'q') cls += ' grp-q';
        else if (ch === '*') cls += ' f';
        else if (ch === '.') cls += ' r';
        else if (/[1-8]/.test(ch)) { cls += ' r n' + ch; txt = ch; }
        else if (/[A-H]/.test(ch)) { var n = ch.charCodeAt(0) - 64; cls += ' r key n' + n; txt = String(n); }
        html += '<div class="' + cls + '">' + txt + '</div>';
      }
    });
    return html + '</div>';
  }
  // Show step k of a pattern card: k lines lit; marks from step 1; answer on the last.
  function setStep(card, k) {
    var n = card.querySelectorAll('.pl li').length;
    k = Math.max(0, Math.min(n, k));
    card.dataset.step = k;
    card.classList.toggle('st-mark', k >= 1);
    card.classList.toggle('st-done', k >= n);
    card.querySelectorAll('.pl li').forEach(function (li, i) { li.classList.toggle('on', i < k); });
    card.querySelectorAll('.dots i').forEach(function (d, i) { d.classList.toggle('on', i === k); });
  }
  function wireSlides(root) {
    root.querySelectorAll('.pcard.slides').forEach(function (card) {
      var stage = card.querySelector('.pstage'), x0 = null, y0 = 0, swiped = 0;
      stage.addEventListener('touchstart', function (e) {
        if (e.touches.length !== 1) { x0 = null; return; }
        x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
      }, { passive: true });
      stage.addEventListener('touchend', function (e) {
        if (x0 === null) return;
        var t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
        if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy) * 1.2) { swiped = Date.now(); setStep(card, +card.dataset.step + (dx < 0 ? 1 : -1)); }
      });
      // Mouse: drag sideways too, so it works on a computer.
      stage.addEventListener('mousedown', function (e) { x0 = e.clientX; y0 = e.clientY; });
      stage.addEventListener('mouseup', function (e) {
        if (x0 === null) return;
        var dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
        if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy)) { swiped = Date.now(); setStep(card, +card.dataset.step + (dx < 0 ? 1 : -1)); }
      });
      // Tap the board for the next step; after the last step it starts over.
      card.querySelector('.board').addEventListener('click', function () {
        if (Date.now() - swiped < 500) return; // the click that ends a swipe
        var k = +card.dataset.step, n = card.querySelectorAll('.pl li').length;
        setStep(card, k >= n ? 0 : k + 1);
      });
      card.querySelectorAll('.dots i').forEach(function (d, i) {
        d.addEventListener('click', function (e) { e.stopPropagation(); setStep(card, i); });
      });
      setStep(card, 0);
    });
  }
  function renderHelp() {
    $('helpStats').innerHTML = '<dl class="help-list">' + MS.HELP_STATS.map(function (d) {
      return '<dt>' + esc(d[0]) + '</dt><dd>' + esc(d[1]) + '</dd>';
    }).join('') + '</dl>';
    var html = '<p class="help">Tap or swipe a board to step through it. ' +
      '<span class="sw key"></span> numbers to read, <span class="sw grp-p"></span><span class="sw grp-q"></span> cells they share, ' +
      '<span class="sw ans-s"></span> safe, <span class="sw ans-m"></span> mine.</p>';
    var group = '';
    MS.HELP_PATTERNS.forEach(function (p, idx) {
      if (p.group) { group = p.group; html += '<h3 class="pgroup">' + esc(p.group) + '</h3>'; return; }
      var lines = '<ul class="pl">' + p.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>';
      if (!p.rows) { html += '<div class="pcard"><h4>' + esc(p.name) + '</h4>' + lines.replace(/<li>/g, '<li class="on">') + '</div>'; return; }
      var dots = '';
      for (var i = 0; i <= p.lines.length; i++) dots += '<i></i>';
      html += '<div class="pcard slides"><h4>' + esc(p.name) + '</h4>' +
        '<div class="pstage">' + (p.left != null ? '<div class="pleft">' + p.left + (p.left === 1 ? ' mine' : ' mines') + ' left</div>' : '') + miniBoard(p.rows) + '<div class="dots">' + dots + '</div></div>' + lines +
        (!/^(All hidden are mines|Number already satisfied)$/.test(p.name) ? '<button class="pr-try" data-pat="' + idx + '"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>Practice this pattern</button>' : '') + '</div>';
    });
    html += '<p class="help">Hints use the same colours. Harder no-guess boards need more of the later patterns. Evil always needs at least one end-of-game step.</p>';
    $('helpPatterns').innerHTML = html;
    wireSlides($('helpPatterns'));
    $('helpPatterns').querySelectorAll('.pr-try').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var card = btn.closest('.pcard'), body = $('helpModal').querySelector('.sheet-body'), top = body.scrollTop;
        closeModals();
        MS.practice.openPattern(MS.HELP_PATTERNS[+btn.dataset.pat], function () {
          openModal('helpModal'); body.scrollTop = top;
        });
      });
    });
  }
  function helpTab(v) {
    segSync('helpSeg', v);
    $('helpStats').classList.toggle('hidden', v !== 'stats');
    $('helpPatterns').classList.toggle('hidden', v !== 'patterns');
  }
  document.querySelectorAll('#helpSeg button').forEach(function (b) {
    b.addEventListener('click', function () { helpTab(b.dataset.v); });
  });
  $('helpBtn').addEventListener('click', function () {
    renderHelp(); helpTab('stats'); closeModals(); openModal('helpModal');
  });
  $('patternsBtn').addEventListener('click', function () {
    renderHelp(); helpTab('patterns'); closeModals(); openModal('helpModal');
  });

  /* ---------- custom ---------- */
  function openCustom() {
    var c = settings.custom;
    $('cw').value = c.w; $('ch').value = c.h; $('cm').value = c.m;
    segSync('clogicSeg', c.logic);
    $('clogicRow').style.display = settings.mode === 'ng' ? '' : 'none';
    customNote();
    openModal('customModal');
  }
  document.querySelectorAll('#clogicSeg button').forEach(function (b) {
    b.addEventListener('click', function () { settings.custom.logic = +b.dataset.v; segSync('clogicSeg', b.dataset.v); });
  });
  function readCustom() {
    var w = Math.max(5, Math.min(60, Math.round(+$('cw').value || 0)));
    var h = Math.max(5, Math.min(60, Math.round(+$('ch').value || 0)));
    var maxM = settings.mode === 'ng' ? Math.floor(w * h * 0.3) : w * h - 1;
    var m = Math.max(1, Math.min(maxM, Math.round(+$('cm').value || 0)));
    return { w: w, h: h, m: m, maxM: maxM };
  }
  function customNote() {
    var c = readCustom();
    $('customNote').textContent = c.w + ' × ' + c.h + ', ' + c.m + ' mines (' + Math.round(100 * c.m / (c.w * c.h)) + '% density). Up to ' + c.maxM + ' mines' +
      (settings.mode === 'ng' ? ' in no-guess mode.' : '.');
  }
  ['cw', 'ch', 'cm'].forEach(function (id) { $(id).addEventListener('input', customNote); });
  $('customGo').addEventListener('click', function () {
    var c = readCustom();
    settings.custom.w = c.w; settings.custom.h = c.h; settings.custom.m = c.m;
    settings.diff = 'custom';
    saveSettings();
    closeModals();
    newGame();
    hideHome();
  });

  /* ================= stats ================= */

  function emptyRec() { return { played: 0, wins: 0, assisted: 0, best: null, cur: 0, bestStreak: 0, time: 0 }; }
  var stats = load('ms.stats', null) || { standard: {}, ng: {}, history: [] };
  stats.history = stats.history || [];

  function recordResult(won) {
    var g = game;
    if (g.recorded) return { gs: gameStats(g, won) };
    g.recorded = true;
    var bk = g.mode + (g.nf ? '_nf' : '');
    var bucket = stats[bk] || (stats[bk] = {});
    var rec = bucket[g.diff] || (bucket[g.diff] = emptyRec());
    var t = Math.round(elapsed());
    var gs = gameStats(g, won);
    rec.played++;
    rec.time += t;
    var newBest = false, prevBest = rec.best, prev3 = rec.best3bvs, prevEff = rec.bestEff;
    gs.rec = {};
    gs.prev = { time: prevBest, bbbvs: prev3, eff: prevEff };
    if (won) {
      rec.wins++;
      rec.cur++;
      if (rec.cur > rec.bestStreak) rec.bestStreak = rec.cur;
      if (g.hinted) rec.assisted++;
      else {
        // A stat glows gold on the result card only when it beats an earlier record.
        if (g.diff !== 'custom' && (prevBest == null || t < prevBest)) { rec.best = t; newBest = prevBest != null; gs.rec.time = newBest; }
        if (prev3 == null || gs.bbbvs > prev3) { rec.best3bvs = +gs.bbbvs.toFixed(3); gs.rec.bbbvs = prev3 != null; }
        if (prevEff == null || gs.eff > prevEff) { rec.bestEff = gs.eff; gs.rec.eff = prevEff != null; }
      }
    } else {
      rec.cur = 0;
    }
    stats.history.unshift({
      mode: g.mode, diff: g.diff, w: g.w, h: g.h, m: g.m, won: won, time: t,
      assisted: g.hinted, hints: g.hints, date: Date.now(), nf: g.nf,
      pct: gs.pct, bbbv: gs.bbbv, solved: gs.solved, bbbvs: +gs.bbbvs.toFixed(3), eff: gs.eff, clicks: gs.clicks
    });
    if (stats.history.length > 100) stats.history.length = 100;
    save('ms.stats', stats);
    return { newBest: newBest, gs: gs };
  }

  var statsMode = null, statsNF = false;
  function renderProfile() {
    if (!statsMode) statsMode = settings.mode;
    segSync('statsModeSeg', statsMode);
    segSync('statsFlagSeg', statsNF ? 'nf' : 'flags');
    $('resetView').textContent = 'Reset ' + viewName() + ' stats';
    var tot = { played: 0, wins: 0, assisted: 0, time: 0 };
    ['standard', 'ng', 'standard_nf', 'ng_nf'].forEach(function (m) {
      var b = stats[m] || {};
      Object.keys(b).forEach(function (d) {
        tot.played += b[d].played; tot.wins += b[d].wins; tot.assisted += b[d].assisted; tot.time += b[d].time;
      });
    });
    $('profileSummary').innerHTML =
      tile(tot.played, 'Games') + tile(tot.wins, 'Wins') +
      tile(tot.played ? Math.round(100 * tot.wins / tot.played) + '%' : '—', 'Win rate') +
      tile(fmtDuration(tot.time), 'Time played');

    var b = stats[statsMode + (statsNF ? '_nf' : '')] || {};
    var html = '<table class="stats"><thead><tr><th></th><th>Played</th><th>Won</th><th>Win %</th><th>Best</th><th>Streak</th></tr></thead><tbody>';
    DIFF_ORDER.forEach(function (d) {
      var r = b[d] || emptyRec();
      html += '<tr><th>' + (d === 'custom' ? 'Custom' : DIFFS[d].label) + '</th>' +
        '<td>' + r.played + '</td>' +
        '<td>' + r.wins + (r.assisted ? '<small> (' + r.assisted + ' assisted)</small>' : '') + '</td>' +
        '<td>' + (r.played ? Math.round(100 * r.wins / r.played) + '%' : '—') + '</td>' +
        '<td>' + (r.best != null ? (r.best / 1000).toFixed(2) + 's' : '—') + '</td>' +
        '<td>' + r.cur + '<small>best ' + r.bestStreak + '</small></td></tr>';
    });
    html += '</tbody></table>';
    html += '<table class="stats"><thead><tr><th></th><th>Best 3BV/s</th><th>Best efficiency</th></tr></thead><tbody>';
    DIFF_ORDER.forEach(function (d) {
      var r = b[d] || emptyRec();
      html += '<tr><th>' + (d === 'custom' ? 'Custom' : DIFFS[d].label) + '</th>' +
        '<td>' + (r.best3bvs != null ? r.best3bvs.toFixed(2) : '—') + '</td>' +
        '<td>' + (r.bestEff != null ? r.bestEff + '%' : '—') + '</td></tr>';
    });
    html += '</tbody></table><p class="help">Records count only games won without hints. Games where you used a hint are marked assisted. 3BV is the fewest clicks that clear the board; efficiency is 3BV divided by your clicks.</p>';
    $('statsTable').innerHTML = html;

    var list = stats.history.slice(0, 25);
    $('recentList').innerHTML = list.length ? list.map(function (h) {
      var label = (h.diff === 'custom' ? 'Custom ' + h.w + '×' + h.h : DIFFS[h.diff].label);
      return '<div class="recent ' + (h.won ? 'won' : 'lost') + '">' +
        '<span class="res">' + (h.won ? 'Won' : 'Lost') + '</span>' +
        '<span class="what">' + MODE_LABEL[h.mode] + ' · ' + label + (h.nf ? ' <span class="badge nf">NF</span>' : '') + (h.assisted ? ' <span class="badge">Assisted</span>' : '') + '</span>' +
        '<span class="time">' + (h.time / 1000).toFixed(1) + 's' + (h.won ? '' : ' · ' + h.pct + '%') + '</span>' +
        '<span class="date">' + new Date(h.date).toLocaleDateString() +
        (h.bbbv != null ? ' · 3BV ' + (h.won ? h.bbbv : h.solved + '/' + h.bbbv) + ' · ' + h.bbbvs.toFixed(2) + ' 3BV/s · ' + h.eff + '% eff' : '') + '</span></div>';
    }).join('') : '<p class="help">No games yet.</p>';
  }
  function tile(v, l) { return '<div class="tile"><b>' + v + '</b><span>' + l + '</span></div>'; }
  function fmtDuration(ms) {
    var s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? h + 'h ' + m + 'm' : m ? m + 'm ' + (s % 60) + 's' : s + 's';
  }
  document.querySelectorAll('#statsModeSeg button').forEach(function (b) {
    b.addEventListener('click', function () { statsMode = b.dataset.v; renderProfile(); });
  });
  document.querySelectorAll('#statsFlagSeg button').forEach(function (b) {
    b.addEventListener('click', function () { statsNF = b.dataset.v === 'nf'; renderProfile(); });
  });
  function openStats() {
    statsMode = settings.mode; statsNF = !!settings.noFlag; renderProfile(); openModal('profileModal');
  }
  function viewName() { return MODE_LABEL[statsMode] + ' · ' + (statsNF ? 'No flags' : 'Flags'); }
  var pendingReset = null;
  function askReset(text, action) {
    $('confirmText').textContent = text;
    pendingReset = action;
    openModal('confirmModal');
  }
  $('resetView').addEventListener('click', function () {
    var bk = statsMode + (statsNF ? '_nf' : ''), mode = statsMode, nf = statsNF;
    askReset('Are you sure? This resets your ' + viewName() + ' stats, records and recent games. It cannot be undone.', function () {
      stats[bk] = {};
      stats.history = stats.history.filter(function (h) { return !(h.mode === mode && !!h.nf === nf); });
    });
  });
  $('resetAll').addEventListener('click', function () {
    askReset('Are you sure? This resets every stat, record and recent game in every mode. It cannot be undone.', function () {
      stats = { standard: {}, ng: {}, history: [] };
    });
  });
  $('confirmNo').addEventListener('click', function () { pendingReset = null; $('confirmModal').classList.add('hidden'); });
  $('confirmYes').addEventListener('click', function () {
    if (pendingReset) pendingReset();
    pendingReset = null;
    save('ms.stats', stats);
    $('confirmModal').classList.add('hidden');
    renderProfile();
    toast('Stats reset');
  });

  /* ================= toast ================= */
  var toastEl = $('toast'), toastTimer = 0;
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.add('hidden'); }, ms || 2200);
  }
  toastEl.addEventListener('click', function () { toastEl.classList.add('hidden'); });

  /* ================= persistence ================= */

  function saveGame() {
    if (!game || game.status === 'generating' || game.status === 'failed') return;
    var g = game;
    save('ms.game', {
      mode: g.mode, diff: g.diff, w: g.w, h: g.h, m: g.m, start: g.start,
      mines: Array.prototype.join.call(g.mines, ''), cells: Array.prototype.join.call(g.cells, ''),
      status: g.status, elapsed: elapsed(), hinted: g.hinted, hints: g.hints, flags: g.flags,
      revealed: g.revealed, exploded: g.exploded, last: g.last, recorded: !!g.recorded,
      nf: g.nf, clicks: g.clicks
    });
  }

  function restoreGame() {
    var s = load('ms.game', null);
    if (!s || !s.mines || s.status === 'won' || s.status === 'lost') return false;
    if (s.mode !== settings.mode || s.diff !== settings.diff || !!s.nf !== !!settings.noFlag) return false;
    var n = s.w * s.h;
    if (s.mines.length !== n || s.cells.length !== n) return false;
    game = {
      id: Date.now(), mode: s.mode, diff: s.diff, w: s.w, h: s.h, m: s.m,
      mines: Uint8Array.from(s.mines.split('').map(Number)), nums: null, start: s.start,
      cells: Uint8Array.from(s.cells.split('').map(Number)), status: s.status,
      elapsed: s.elapsed || 0, runningSince: 0, hinted: s.hinted, hints: s.hints || 0,
      revealed: s.revealed, flags: s.flags, exploded: s.exploded, last: s.last, recorded: s.recorded,
      nf: !!s.nf, clicks: s.clicks || { l: 0, r: 0, d: 0 }
    };
    game.nums = MS.countNumbers(game.w, game.h, game.mines);
    buildBoard();
    if (game.status === 'playing') startClock();
    render();
    centerOn(game.last >= 0 ? game.last : game.start);
    return true;
  }

  /* ================= start screen ================= */

  var homeEl = $('home'), pickMode = 'ng', pickDiff = 'medium';
  function homeOpen() { return !homeEl.classList.contains('hidden'); }
  function showHome() {
    closeModals();
    hideResult();
    if (game && game.status === 'playing' && !game.paused) { stopClock(); game.paused = true; saveGame(); }
    var going = game && game.status === 'playing';
    $('homeContinue').classList.toggle('hidden', !going);
    if (going) {
      $('homeContSub').textContent = (game.diff === 'custom' ? 'Custom' : DIFFS[game.diff].label) + ' · ' +
        MODE_LABEL[game.mode] + (game.nf ? ' · No flags' : '') + ' · ' + fmtClock(Math.floor(elapsed() / 1000));
    }
    // The mode played last is the highlighted one.
    $('homeStd').classList.toggle('primary', settings.mode === 'standard');
    $('homeNg').classList.toggle('primary', settings.mode === 'ng');
    $('homeMain').classList.remove('hidden');
    $('homePick').classList.add('hidden');
    renderHomeBests();
    homeEl.classList.remove('hidden');
    root.classList.add('at-home');
  }
  // Personal bests shown on the start screen (for the current flags setting).
  function fmtBest(ms) {
    var t = ms / 1000;
    return t < 60 ? t.toFixed(2) + 's' : Math.floor(t / 60) + ':' + ('0' + Math.floor(t % 60)).slice(-2);
  }
  function bestsFor(mode) { return stats[mode + (settings.noFlag ? '_nf' : '')] || {}; }
  function renderHomeBests() {
    ['standard', 'ng'].forEach(function (mode) {
      var b = bestsFor(mode), top = null;
      ['evil', 'hard', 'medium', 'easy'].some(function (d) { if (b[d] && b[d].best != null) { top = d; return true; } });
      $(mode === 'ng' ? 'homeNgBest' : 'homeStdBest').innerHTML = top
        ? '<small>Best · ' + DIFFS[top].label + '</small>' + fmtBest(b[top].best) : '';
    });
  }
  function hideHome() { homeEl.classList.add('hidden'); root.classList.remove('at-home'); }
  function showPick(mode) {
    pickMode = mode;
    pickDiff = settings.diff;
    $('pickTitle').textContent = MODE_LABEL[mode].toUpperCase();
    $('pickTag').textContent = mode === 'ng' ? 'Every board can be solved with logic.' : 'Random boards. Sometimes you have to guess.';
    var c = settings.custom;
    $('homeCustomSub').textContent = c.w + ' × ' + c.h + ' · ' + c.m + ' mines' + (mode === 'ng' ? ' · ' + DIFFS[DIFF_ORDER[c.logic - 1]].label + ' logic' : '');
    syncPick();
    $('homeMain').classList.add('hidden');
    $('homePick').classList.remove('hidden');
  }
  function syncPick() {
    var bests = bestsFor(pickMode);
    document.querySelectorAll('#homeDiffs button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.diff === pickDiff);
      var r = bests[b.dataset.diff];
      b.querySelector('.best').textContent = r && r.best != null ? 'Best ' + fmtBest(r.best) : '';
    });
    $('homeCustom').style.borderColor = pickDiff === 'custom' ? 'var(--h-accent)' : '';
    $('homePlayLabel').textContent = 'Play ' + (pickDiff === 'custom' ? 'Custom' : DIFFS[pickDiff].label);
    $('homePlaySub').textContent = MODE_LABEL[pickMode] + (settings.noFlag ? ' · No flags on' : '');
  }
  $('homeContinue').addEventListener('click', function () {
    hideHome();
    if (game && game.paused && game.status === 'playing') { game.paused = false; startClock(); }
    centerOn(game.last >= 0 ? game.last : game.start);
  });
  $('homeStd').addEventListener('click', function () { showPick('standard'); });
  $('homeNg').addEventListener('click', function () { showPick('ng'); });
  $('homeBack').addEventListener('click', function () { $('homePick').classList.add('hidden'); $('homeMain').classList.remove('hidden'); });
  document.querySelectorAll('#homeDiffs button').forEach(function (b) {
    b.addEventListener('click', function () { pickDiff = b.dataset.diff; syncPick(); });
  });
  $('homeCustom').addEventListener('click', function () {
    settings.mode = pickMode; saveSettings();
    openCustom();
  });
  $('homePlay').addEventListener('click', function () {
    if (pickDiff === 'custom') { settings.mode = pickMode; saveSettings(); openCustom(); return; }
    settings.mode = pickMode; settings.diff = pickDiff; saveSettings();
    newGame();
    hideHome();
  });
  $('homeStats').addEventListener('click', openStats);
  $('homeSettings').addEventListener('click', function () { openSettings(true); });
  $('homeHelp').addEventListener('click', function () { $('helpBtn').click(); });
  $('homeBtn').addEventListener('click', showHome);
  MS.practice.init();
  $('homePractice').addEventListener('click', function () { MS.practice.open(); });

  /* ================= boot ================= */

  applyTheme();
  syncSettingsForm();
  if (!restoreGame()) newGame();
  showHome();

  // Warm the cache for the current no-guess setting so the next board is instant.
  setTimeout(function () {
    if (settings.mode === 'ng') prefetch(config('ng', settings.diff));
  }, 1500);

  /* ---------- updates ----------
   * Home-screen apps on iPhone are often resumed rather than reloaded, so they can keep
   * running an old version. Ask the server which version is current whenever the app
   * comes to the front (and every few minutes), and reload into it. A game in progress
   * is saved first and comes back after the reload. */
  var APP_VERSION = ($('appVersion').textContent || '').trim(), swReg = null, lastCheck = 0, updating = false;
  function checkForUpdate(manual) {
    if (location.protocol === 'file:' || updating) return;
    if (!manual && Date.now() - lastCheck < 20000) return;
    lastCheck = Date.now();
    if (manual) $('updateState').textContent = 'Checking…';
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
      if (!v || !v.version) { if (manual) $('updateState').textContent = 'Couldn’t check'; return; }
      if (String(v.version) === APP_VERSION) { if (manual) $('updateState').textContent = 'Up to date (' + APP_VERSION + ')'; return; }
      applyUpdate(v.version);
    }).catch(function () { if (manual) $('updateState').textContent = 'Offline'; });
  }
  function applyUpdate(v) {
    // Never loop: if a reload for this version already happened a moment ago, stop trying for now.
    var tried = load('ms.updTried', {});
    if (tried.v === String(v) && Date.now() - tried.t < 120000) { $('updateState').textContent = 'Version ' + v + ' is on its way'; return; }
    save('ms.updTried', { v: String(v), t: Date.now() });
    updating = true;
    toast('Updating to version ' + v + '…', 4000);
    saveGame();
    var done = function () { location.reload(); };
    var steps = [];
    if (swReg) steps.push(swReg.update().catch(function () {}));
    if (window.caches) steps.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }).catch(function () {}));
    Promise.all(steps).then(function () { setTimeout(done, 300); }, done);
  }
  $('updateBtn').addEventListener('click', function () { checkForUpdate(true); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) checkForUpdate(); });
  window.addEventListener('focus', function () { checkForUpdate(); });
  window.addEventListener('pageshow', function () { checkForUpdate(); });
  setInterval(function () { if (!document.hidden) checkForUpdate(); }, 5 * 60 * 1000);
  setTimeout(function () { checkForUpdate(); }, 1500);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    var hadController = !!navigator.serviceWorker.controller, reloaded = false;
    // When a new version takes over, reload once so the page matches it.
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController || reloaded) { hadController = true; return; }
      reloaded = true;
      saveGame();
      location.reload();
    });
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
        swReg = reg;
        // Look for a new version whenever the app comes back to the front.
        document.addEventListener('visibilitychange', function () { if (!document.hidden) reg.update().catch(function () {}); });
      }).catch(function () { /* offline support unavailable */ });
    });
  }

  // Expose for debugging/tests.
  window.__ms = { showHome: showHome, hideHome: hideHome, get game() { return game; }, newGame: newGame, hint: hint, settings: settings, reveal: reveal, flag: flag, chord: chord };
})();
