/*
 * Help page content: what each stat means, and common patterns.
 *
 * Pattern boards use one character per cell:
 *   #  hidden cell          s  hidden, safe (the answer, shown green)
 *   p, q  hidden cells to look at (shown purple / orange)
 *   m  hidden, a mine (the answer, shown green with a flag)
 *   *  a flag already placed
 *   .  opened, nothing to show
 *   1-8  opened number      A-H  opened number to look at (1-8, shown blue)
 */
(function (root) {
  'use strict';
  var MS = root.MS || (root.MS = {});

  MS.HELP_STATS = [
    ['Time', 'Seconds from your first click to the last safe cell opened.'],
    ['3BV', 'The fewest clicks that could clear the board without flags: one per opening (a patch of blank cells) plus one per number not touching an opening. Bigger means more work. After a loss it shows solved / total.'],
    ['3BV/s', '3BV divided by your time: how fast you clear the board, fairly compared across boards. Higher is better.'],
    ['Efficiency', '3BV divided by all your clicks (opens, flags and chords). 100% means no wasted clicks; chording well can push it above 100%.'],
    ['Clicks', 'Every action you made, split into opens, flags and chords.'],
    ['RQP', 'Time divided by 3BV/s. Lower is better; it rewards being both fast and efficient.'],
    ['Estimated time', 'After a loss: how long the whole board would have taken at the speed you were going.'],
    ['Win rate', 'Games won divided by games finished in that mode and difficulty.'],
    ['Streak', 'Wins in a row. "Best" is your longest streak.'],
    ['NEW BEST', 'A gold stat on the results card beat your previous record for that mode, difficulty and flag setting.'],
    ['Assisted', 'You used a hint. The win still counts, but it can\u2019t set records.'],
    ['No flags', 'Played without flags. These games keep their own stats and records.']
  ];

  // Each pattern is a short slide show. Step 0 is the bare board; each
  // swipe lights the next line. From step 1 the blue numbers and the
  // purple (p) and orange (q) cells are marked; the last step shows the
  // answer (s safe, m mine).
  MS.HELP_PATTERNS = [
    { group: 'Basics' },
    { name: 'All hidden are mines', rows: ['mm.', 'mC.', '...'],
      lines: ['This 3 touches exactly three hidden cells.',
              'So all three are mines.'] },
    { name: 'Number already satisfied', rows: ['*s.', 'sA.', '...'],
      lines: ['This 1 already touches a flag.',
              'So its other hidden cells are safe. Tap the 1 to chord them open.'] },
    { name: '1-1', rows: ['pps#', 'AA1.', '....'],
      lines: ['The 1 by the wall only touches the two purple cells, so one of them is a mine.',
              'The next 1 touches those same two cells, so that is its mine.',
              'Its third cell is safe.'] },
    { name: '1-1+', rows: ['.pps', '.AAs', '...s'],
      lines: ['The first 1 only touches the two purple cells, so one of them is a mine.',
              'The second 1 touches them too, and that is its only mine.',
              'All its other cells are safe.'] },
    { name: '1-2', rows: ['ppm#', 'AB21', '....'],
      lines: ['The 1 only touches the two purple cells, so they hold one mine.',
              'The 2 touches the same two plus one more.',
              'Its second mine must be in that extra cell.'] },
    { name: '1-2+', rows: ['.ppm', '.ADm', '...m'],
      lines: ['The 1 says the purple cells hold one mine.',
              'The 4 touches them plus three more cells, and needs three more mines.',
              'So all three extra cells are mines.'] },
    { name: '1-2C', rows: ['sppm', 'sAB.', 's...'],
      lines: ['The purple cells touch the 1, so they hold at most one mine.',
              'The 2 needs two mines, so its third cell is a mine.',
              'That uses up the 1, so its other cells are safe.'] },
    { name: '1-2C+', rows: ['sppm', 'sADm', 's..m'],
      lines: ['The purple cells touch the 1, so they hold at most one mine.',
              'The 4 needs four, so its three other cells are all mines.',
              'That uses up the 1, so its other cells are safe.'] },
    { name: '1-2-1', rows: ['smsms', '1ABA1', '.....'],
      lines: ['Read it as a 1-2 from the left and from the right.',
              'Each 1-2 puts a mine past the 2, so both outer cells of the 2 are mines.',
              'The 2 is full, so the cell between them is safe, and so are the cells beyond.'] },
    { name: '1-2-2-1', rows: ['ssmmss', '.ABBA.', '......'],
      lines: ['Read a 1-2 from the left and another from the right.',
              'Each puts a mine above the far 2.',
              'Both 2s and both 1s are then full, so every other cell is safe.'] },

    { group: 'Reduction' },
    { name: '1-1R', rows: ['.pps', '*BA.', '....'],
      lines: ['The 2 already touches a flag, so it only needs one more mine. Treat it as a 1.',
              'Now it is a 1-1: the purple cells hold the mine for both numbers.',
              'The second number\u2019s third cell is safe.'] },
    { name: '1-2R', rows: ['.ppm', '*BC*', '....'],
      lines: ['Each number touches one flag, so the 2 acts as a 1 and the 3 acts as a 2.',
              'Now it is a 1-2: the purple cells hold one mine.',
              'The 3\u2019s extra cell is a mine.'] },
    { name: '1-2-1R', rows: ['smsms', '.BCB.', '..*..'],
      lines: ['All three numbers touch the flag below them.',
              'Take one off each: 2-3-2 becomes 1-2-1.',
              'Solve it like a 1-2-1: mines at the ends, safe in the middle.'] },

    { group: 'Holes' },
    { name: 'Hole', rows: ['sss.', '.A..', '.pp.', '.A..'],
      lines: ['The bottom 1 only touches the two purple cells, so one is a mine.',
              'The top 1 touches them too, so that is its mine.',
              'All the top 1\u2019s other cells are safe.'] },

    { group: 'Triangles' },
    { name: 'T1', rows: ['sss', 'pA.', 'pA.'],
      lines: ['The lower 1 only touches the two purple cells, so one is a mine.',
              'The upper 1 touches them too, so that is its mine.',
              'Its cells along the top are safe.'] },
    { name: 'T2', rows: ['sss', 'pA.', 'pB.', 'm..'],
      lines: ['The purple cells touch the 1, so they hold at most one mine.',
              'The 2 needs two, so the cell below them is a mine.',
              'The 1 is now full, so the top row is safe.'] },
    { name: 'T3', rows: ['sppm', 'sBC.', 'sp..'],
      lines: ['The three purple cells touch the 2, so they hold at most two mines.',
              'The 3 needs three, so its last cell is a mine.',
              'The purple cells hold two, the 2 is full, and its other cells are safe.'] },
    { name: 'T4', rows: ['sppm', 'sBDm', 'sp..'],
      lines: ['The three purple cells touch the 2, so they hold at most two mines.',
              'The 4 needs four, so its two other cells are mines.',
              'The 2 is full, so its other cells are safe.'] },

    { group: 'Harder' },
    { name: '1-3-1 corner', rows: ['mpps', 'qCA.', 'qA..', 's...'],
      lines: ['The purple and orange pairs each touch a 1, so each holds at most one mine.',
              'The 3 needs three mines, and the pairs give it two at most.',
              'So the corner is a mine, each pair has one, and the 1s\u2019 far cells are safe.'] },
    { name: '2-2-2 corner', rows: ['sppm', 'qBB.', 'qB..', 'm...'],
      lines: ['Each outer 2 touches a pair plus one more cell. If its pair were empty it would need two mines in one cell.',
              'So the purple and orange pairs each hold a mine.',
              'The corner 2 is full: its corner cell is safe, and the outer 2s\u2019 far cells are mines.'] },
    { name: '1>2<1', rows: ['sp.qs', 'A.B.A', 'sp.qs'],
      lines: ['The purple and orange cells each touch a 1, so each side holds at most one mine.',
              'The 2 needs two, so each side has exactly one.',
              'Both 1s are full, so their outer cells are safe.'] },
    { name: 'Dependency chain', rows: null,
      lines: ['A long edge where no single pair settles anything.',
              'Work in from both ends, each step limiting the next, until a number in the middle is forced.'] },

    { group: 'End of game' },
    { name: 'Mine count', rows: null,
      lines: ['Use the mines-left counter.',
              'If the edges you can see need exactly as many mines as are left, every other hidden cell is safe.'] },
    { name: 'Combinations', rows: null,
      lines: ['Try a cell as a mine and count what the rest of the edge would then need.',
              'If that needs more mines than are left, the cell is safe.'] }
  ];

  // Parse a pattern into solver state, for tests and rendering.
  MS.parsePattern = function (rows) {
    var h = rows.length, w = rows[0].length, cells = [];
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) cells.push(rows[y][x]);
    return { w: w, h: h, cells: cells };
  };
})(typeof self !== 'undefined' ? self : this);
