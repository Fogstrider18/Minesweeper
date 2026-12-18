/* Builds no-guess boards off the main thread. */
importScripts('solver.js', 'generator.js');

self.onmessage = function (e) {
  var d = e.data;
  var res = null, error = null;
  try {
    res = self.MS.generateNoGuess(d.w, d.h, d.m, d.opts);
  } catch (err) {
    error = String(err && err.message || err);
  }
  self.postMessage({
    id: d.id,
    key: d.key,
    error: error,
    result: res && { mines: Array.from(res.mines), start: res.start, level: res.level, counts: res.counts }
  });
};
