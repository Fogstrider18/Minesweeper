/*
 * Help page content: what each stat means, and common patterns.
 *
 * Pattern boards use one character per cell:
 *   #  hidden cell          s  hidden, safe (the answer, shown green)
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

  MS.HELP_PATTERNS = [
    { group: 'Basics' },
    { name: 'All hidden are mines',
      text: 'A number touching exactly that many hidden cells: every one of them is a mine.',
      rows: ['mm.', 'mC.', '...'] },
    { name: 'Number already satisfied',
      text: 'A number that already touches that many flags: its other hidden cells are safe. Tap the number to chord them open.',
      rows: ['*s.', 'sA.', '...'] },
    { name: '1-1',
      text: 'Start at a wall. The first 1\u2019s mine is in cells the second 1 also touches, so the second 1\u2019s extra cell is safe.',
      rows: ['##s#', 'AA1.', '....'] },
    { name: '1-1+',
      text: 'The same idea when the second 1 touches more than one extra cell: all of its extra cells are safe.',
      rows: ['.##s', '.AAs', '...s'] },
    { name: '1-2',
      text: 'The 2 touches one cell more than the 1. The shared cells hold at most one mine, so the 2\u2019s extra cell is a mine.',
      rows: ['##m#', 'AB21', '....'] },
    { name: '1-2+',
      text: 'A number that is bigger by the count of its extra cells: all of those extra cells are mines. Here a 4 next to a 1 has three extra cells.',
      rows: ['.##m', '.ADm', '...m'] },
    { name: '1-2C',
      text: 'The 1 is not in line with the 2, but it still touches two of the 2\u2019s cells, so those two hold at most one mine. The 2\u2019s last cell is a mine, which means the shared pair has exactly one and the 1\u2019s other cells are safe.',
      rows: ['s##m', 'sAB.', 's...'] },
    { name: '1-2C+',
      text: 'The same with a 4: the two shared cells give at most one mine, so the 4\u2019s other three cells are all mines and the 1\u2019s other cells are safe.',
      rows: ['s##m', 'sADm', 's..m'] },
    { name: '1-2-1',
      text: 'Along a flat edge: mines sit under both 1s and the cell under the 2 is safe.',
      rows: ['smsms', '1ABA1', '.....'] },
    { name: '1-2-2-1',
      text: 'Along a flat edge: mines sit under both 2s and the cells under the 1s are safe.',
      rows: ['ssmmss', '.ABBA.', '......'] },

    { group: 'Reduction' },
    { name: 'Subtract flags',
      text: 'Take away the flags a number already touches, then read it as the smaller number. A 2 next to one flag acts like a 1.',
      rows: ['*##s#', '2BA11', '.....'] },
    { name: '1-1 reduced',
      text: 'The 2 touches a flag, so it is really a 1. That makes a 1-1 with its neighbour.',
      rows: ['.##s', '*BA.', '....'] },
    { name: '1-2 reduced',
      text: 'Each number touches one flag, so the 2 acts as a 1 and the 3 acts as a 2. That is a 1-2: the 3\u2019s extra cell is a mine.',
      rows: ['.##m', '*BC*', '....'] },
    { name: '1-2-1 reduced',
      text: 'All three numbers touch the flag below, so 2-3-2 reads as 1-2-1: mines under the outer numbers, safe under the middle.',
      rows: ['smsms', '.BCB.', '..*..'] },

    { group: 'Holes' },
    { name: 'Hole',
      text: 'Two hidden cells boxed in by opened ones. The 1 below sees only those two, so one of them is a mine. The 1 above sees them too, so its mine is there and its other cells are safe.',
      rows: ['sss.', '.A..', '.##.', '.A..'] },

    { group: 'Triangles' },
    { name: 'Triangle 1',
      text: 'The lower 1 sees only the two cells on the left, which the upper 1 also sees. So the upper 1\u2019s mine is there and its other cells are safe.',
      rows: ['sss', '#A.', '#A.'] },
    { name: 'Triangle 2',
      text: 'The 2 sees three cells on the left. The 1 sees two of them and allows at most one mine there, so the bottom cell is a mine and the top row is safe.',
      rows: ['sss', '#A.', '#B.', 'm..'] },
    { name: 'Triangle 3',
      text: 'The 2 and 3 share three cells, which can hold at most two mines because they touch the 2. So the 3\u2019s last cell is a mine, the shared cells hold two, the 2 is full and its other cells are safe.',
      rows: ['s##m', 'sBC.', 's#..'] },
    { name: 'Triangle 4',
      text: 'The same with a 4: the shared cells give at most two mines, so the 4\u2019s two other cells are both mines, and the 2\u2019s other cells are safe.',
      rows: ['s##m', 'sBDm', 's#..'] },

    { group: 'Harder' },
    { name: '1-3-1 corner',
      text: 'The 3 sees the corner plus two cells on each side. The 1s allow at most one mine per side, so the corner is a mine and the 1s\u2019 far cells are safe.',
      rows: ['m##s', '#CA.', '#A..', 's...'] },
    { name: '2-2-2 corner',
      text: 'Each outer 2 sees two cells next to the corner 2 plus one more. Those two can\u2019t both be empty or the outer 2 would need two mines in one cell, so each pair has a mine. That fills the corner 2: the corner cell is safe and the far ends are mines.',
      rows: ['s##m', '#BB.', '#B..', 'm...'] },
    { name: '1>2<1',
      text: 'The 2 sees two cells on its left and two on its right. Each side touches a 1, so holds at most one mine; the 2 needs both, so each side has exactly one. Both 1s are then full and their outer cells are safe.',
      rows: ['s#.#s', 'A.B.A', 's#.#s'] },
    { name: 'Dependency chain',
      text: 'A long edge where no single pair settles anything. Work in from both ends, each step limiting the next, until a number in the middle is forced.',
      rows: null },

    { group: 'End of game' },
    { name: 'Mine count',
      text: 'Use the mines-left counter. If the edge you can see needs exactly as many mines as are left, every other hidden cell is safe.',
      rows: null },
    { name: 'Combinations',
      text: 'Count the ways the last mines can sit. If some cell is safe in every way that matches the counter, open it.',
      rows: null }
  ];

  // Parse a pattern into solver state, for tests and rendering.
  MS.parsePattern = function (rows) {
    var h = rows.length, w = rows[0].length, cells = [];
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) cells.push(rows[y][x]);
    return { w: w, h: h, cells: cells };
  };
})(typeof self !== 'undefined' ? self : this);
