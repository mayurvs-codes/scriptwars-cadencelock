/* CadenceLock core: pure functions, no DOM. Loaded in the browser and in Node tests. */
(function (root) {
  'use strict';

  /** Gaps shorter than this are compared against this value, so tiny gaps do not blow up the score. */
  var MIN_BASE_MS = 50;

  /** Inter-key flight times from raw timestamps. */
  function getIntervals(timestamps) {
    var deltas = [];
    for (var i = 1; i < timestamps.length; i++) {
      deltas.push(timestamps[i] - timestamps[i - 1]);
    }
    return deltas;
  }

  /** Element-wise mean of several equal-length gap arrays. Returns null if lengths differ. */
  function averageProfiles(runs) {
    if (!runs.length) return null;
    var len = runs[0].length;
    for (var r = 0; r < runs.length; r++) {
      if (runs[r].length !== len) return null;
    }
    var avg = [];
    for (var i = 0; i < len; i++) {
      var sum = 0;
      for (var j = 0; j < runs.length; j++) sum += runs[j][i];
      avg.push(sum / runs.length);
    }
    return avg;
  }

  /**
   * Score for one gap, 0..1. Independent of the tolerance slider.
   * expected 200, actual 300 -> 1 - 100/200 = 0.5
   */
  function gapScore(expected, actual) {
    var base = Math.max(expected, MIN_BASE_MS);
    return Math.max(0, 1 - Math.abs(actual - expected) / base);
  }

  /** Normalized mode: rescale the attempt so its total duration equals the profile's. */
  function normalize(actual, expected) {
    var sumA = actual.reduce(function (a, b) { return a + b; }, 0);
    var sumE = expected.reduce(function (a, b) { return a + b; }, 0);
    if (sumA <= 0) return actual.slice();
    var k = sumE / sumA;
    return actual.map(function (v) { return v * k; });
  }

  /** Mean gap score as a 0..100 percentage. Different gap counts score 0. */
  function similarity(expected, actual, opts) {
    if (!expected.length || expected.length !== actual.length) return 0;
    var a = opts && opts.normalized ? normalize(actual, expected) : actual;
    var total = 0;
    for (var i = 0; i < expected.length; i++) total += gapScore(expected[i], a[i]);
    return (total / expected.length) * 100;
  }

  /**
   * Unlock decision. tolerance is 0..100 (percent). Required similarity = 100 - tolerance,
   * so dragging the slider right makes the check more forgiving.
   */
  function decide(typedText, profileText, sim, tolerance) {
    var required = 100 - tolerance;
    var textOk = typedText === profileText;
    return { granted: textOk && sim >= required, textOk: textOk, required: required };
  }

  var api = {
    MIN_BASE_MS: MIN_BASE_MS,
    getIntervals: getIntervals,
    averageProfiles: averageProfiles,
    gapScore: gapScore,
    normalize: normalize,
    similarity: similarity,
    decide: decide
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CadenceCore = api;
})(typeof self !== 'undefined' ? self : this);
