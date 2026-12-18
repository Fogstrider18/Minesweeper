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
      text: 'The middle 3 touches a flag, so it acts as a 2. The row then reads 2-2-2, which plays out like a 1-2-1.',
      rows: ['smsms', '.BCB.', '..*..'] },

    { group: 'Holes' },
    { name: 'Hole',
      text: 'A hidden cell in a gap of opened cells. The 1 below sees only the hole, so it is a mine. That fills the 1s beside it, so the cells above are safe.',
      rows: ['sssss', '.AmA.', '.1A1.'] },

    { group: 'Triangles' },
    { name: 'Triangle 1',
      text: 'The lower 1 sees only the two cells on the left, which the upper 1 also sees. So the upper 1\u2019s mine is there and its other cells are safe.',
      rows: ['sss', '#A.', '#A.'] },
    { name: 'Triangle 2',
      text: 'The 2 sees three cells on the left. The 1 sees two of them and allows at most one mine there, so the bottom cell is a mine and the top row is safe.',
      rows: ['sss', '#A.', '#B.', 'm..'] },
    { name: 'Triangle 3',
      text: 'The 3 sees exactly three hidden cells, so all are mines. That fills the 2, so the cells above it are safe.',
      rows: ['sss#', 'mB..', 'mC..', 'm...'] },

    { group: 'Harder' },
    { name: '1-3-1 corner',
      text: 'The 3 sees the corner plus two cells on each side. The 1s allow at most one mine per side, so the corner is a mine and the 1s\u2019 far cells are safe.',
      rows: ['m##s', '#CA.', '#A..', 's...'] },
    { name: '2-2-2 corner',
      text: 'The end 2s each see only two cells, so those are mines. That fills the middle 2s and the corner 2, so the rest is safe.',
      rows: ['ssmm', 'sBBB', 'mB..', 'mB..'] },
    { name: '1>2<1',
      text: 'The 2 sees only two hidden cells, so both are mines. Each 1 then has its mine, so all their other cells are safe.',
      rows: ['sssss', 'sA.As', 'smBms'] },
    { name: 'Chains',
      text: 'When no pair of numbers is enough, follow a chain: if this cell were a mine, that number breaks further along. Only one layout fits them all.',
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
