(function () {
  'use strict';

  var Core = window.CadenceCore;
  var STORE_KEY = 'cadencelock.profile.v1';
  var HISTORY_KEY = 'cadencelock.history.v1';
  var ENROLL_RUNS = 3;
  var MIN_PASSPHRASE_LEN = 4;
  var HISTORY_MAX = 5;
  var MAX_BAR_MS = 800; // gaps longer than this are drawn at full height

  var $ = function (id) { return document.getElementById(id); };

  // ---------- storage ----------
  function isNumberArray(v) { return Array.isArray(v) && v.every(function (n) { return typeof n === 'number' && isFinite(n); }); }

  // Stored data is untrusted (old schema, manual edits): reject anything with the wrong shape.
  var VALIDATORS = {
    'cadencelock.profile.v1': function (p) {
      return p && typeof p.text === 'string' && isNumberArray(p.gaps) && p.gaps.length > 0;
    },
    'cadencelock.history.v1': function (list) {
      return Array.isArray(list) && list.every(function (a) {
        return a && typeof a.similarity === 'number' && isFinite(a.similarity) && typeof a.mode === 'string';
      });
    }
  };

  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var value = JSON.parse(raw);
      var ok = VALIDATORS[key];
      return !ok || ok(value) ? value : fallback;
    } catch (err) {
      return fallback;
    }
  }
  /** Returns true only if the value was really written. */
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (err) { return false; }
  }
  function removeKey(key) {
    try { localStorage.removeItem(key); } catch (err) { /* ignore */ }
  }

  // ---------- keystroke tracker ----------
  // Invariant: tracker.times.length === input.value.length whenever timing data is read.
  // The input is append-only: caret moves, selection and word-delete are blocked. A keydown only
  // records a *candidate* time; the timestamp is committed in the `input` event, when the text
  // really grew. Keys that insert nothing (Alt+F, dead keys) therefore never leave a phantom time,
  // and `readGaps` re-syncs the array to the text length before anything is scored or saved.
  var BLOCKED_NAV = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, Home: 1, End: 1, Delete: 1, PageUp: 1, PageDown: 1, Insert: 1 };
  var BLOCKED_CTRL_KEYS = { v: 1, x: 1, c: 1, a: 1, z: 1, y: 1 }; // clipboard / select-all / undo; zoom (+ - 0) and reload stay usable

  function attachTracker(input, hooks) {
    var times = [];
    var candidate = null; // performance.now() of the latest printable keydown, not yet committed

    function syncLength() {
      var len = input.value.length;
      if (times.length > len) times.length = len;
      while (times.length < len) times.push(candidate !== null ? candidate : performance.now());
    }

    function readGaps() {
      syncLength();
      return Core.getIntervals(times);
    }

    function snapCaretToEnd() {
      var n = input.value.length;
      input.setSelectionRange(n, n);
    }

    function changed() {
      hooks.onChange(input.value, readGaps());
    }

    input.addEventListener('keydown', function (e) {
      // 1. Held-down keys never produce timing data. (Tab may still repeat so focus can move on.)
      if (e.repeat) { if (e.key !== 'Tab') e.preventDefault(); return; }
      if (e.isComposing) return; // IME composition: leave it to the input handler

      if (e.key === 'Enter') {
        e.preventDefault();
        hooks.onSubmit(input.value, readGaps());
        return;
      }

      // 2. Backspace: remove one character AND its timestamp together.
      if (e.key === 'Backspace') {
        e.preventDefault();
        if (e.ctrlKey || e.metaKey || e.altKey) return; // word delete would desync, so refuse it
        if (input.value.length > 0) {
          input.value = input.value.slice(0, -1);
          times.pop();
          changed();
        }
        return;
      }

      // 3. Block caret moves and the clipboard/undo shortcuts. AltGr reports ctrl+alt, so allow that.
      var chord = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (BLOCKED_NAV[e.key] || (chord && BLOCKED_CTRL_KEYS[e.key.toLowerCase()])) { e.preventDefault(); return; }
      if (chord) return; // other Ctrl/Cmd chords (zoom, reload, find) are the browser's, and never type text

      // 4. A printable character (Shift+letter included: Shift alone is key "Shift", length > 1, ignored).
      //    Only remember the time. The `input` event commits it if text was really inserted.
      if (e.key.length === 1) candidate = performance.now();
    });

    // Commit timestamps for text that really appeared. Also the safety net for IME and autofill.
    input.addEventListener('input', function (e) {
      // Only plain typing and deletion are accepted: anything else (paste suggestions, drops,
      // replacement text from a mobile keyboard) is undone so it cannot add text with fake timing.
      var type = e.inputType || '';
      if (type && type !== 'insertText' && type !== 'insertCompositionText' && type.indexOf('delete') !== 0) {
        input.value = input.value.slice(0, times.length);
      }
      syncLength();
      candidate = null;
      changed();
    });

    ['paste', 'cut', 'copy', 'drop', 'dragover', 'contextmenu'].forEach(function (type) {
      input.addEventListener(type, function (e) { e.preventDefault(); });
    });
    ['pointerup', 'focus', 'select'].forEach(function (type) {
      input.addEventListener(type, function () { requestAnimationFrame(snapCaretToEnd); });
    });

    return {
      reset: function () { times = []; input.value = ''; changed(); },
      focus: function () { input.focus(); }
    };
  }

  // ---------- enrollment ----------
  var enrollStatus = $('enroll-status');
  var progressDots = document.querySelectorAll('.progress i');
  var enroll = { text: null, runs: [] };

  function setEnrollStatus(msg, cls) {
    enrollStatus.textContent = msg;
    enrollStatus.className = cls || '';
  }

  function renderEnrollProgress() {
    progressDots.forEach(function (dot, i) { dot.classList.toggle('on', i < enroll.runs.length); });
  }

  function resetEnroll() {
    enroll = { text: null, runs: [] };
    renderEnrollProgress();
    setEnrollStatus('Run 1 of ' + ENROLL_RUNS + '. Type your passphrase and press Enter.');
    enrollTracker.reset();
  }

  function onEnrollSubmit(text, gaps) {
    if (text.length < MIN_PASSPHRASE_LEN) {
      setEnrollStatus('Passphrase must be at least ' + MIN_PASSPHRASE_LEN + ' characters.', 'error');
      enrollTracker.reset();
      return;
    }
    if (enroll.text !== null && text !== enroll.text) {
      setEnrollStatus('That did not match your first passphrase. Try run ' + (enroll.runs.length + 1) + ' again.', 'error');
      enrollTracker.reset();
      return;
    }
    enroll.text = text;
    enroll.runs.push(gaps);
    renderEnrollProgress();
    enrollTracker.reset();

    if (enroll.runs.length < ENROLL_RUNS) {
      setEnrollStatus('Run ' + (enroll.runs.length + 1) + ' of ' + ENROLL_RUNS + '. Type the same passphrase again.');
      return;
    }

    var avg = Core.averageProfiles(enroll.runs);
    if (!avg) {
      setEnrollStatus('Those runs had different lengths, so they could not be averaged. Start again from run 1.', 'error');
      resetEnroll();
      return;
    }
    if (!save(STORE_KEY, { text: enroll.text, gaps: avg, runs: ENROLL_RUNS })) {
      setEnrollStatus('Could not save the profile: browser storage is full or blocked. Allow site data and start again.', 'error');
      resetEnroll();
      return;
    }
    setEnrollStatus('Profile saved. Switch to the Unlock tab to try it.', 'done');
    enroll = { text: null, runs: [] };
    profile = load(STORE_KEY, null);
    renderCadence([], '');
  }

  var enrollTracker = attachTracker($('enroll-input'), {
    onChange: function () {},
    onSubmit: onEnrollSubmit
  });
  $('enroll-reset').addEventListener('click', function () { resetEnroll(); enrollTracker.focus(); });
  $('enroll-form').addEventListener('submit', function (e) { e.preventDefault(); });

  // ---------- verification ----------
  var profile = load(STORE_KEY, null);
  var attempts = load(HISTORY_KEY, []);
  var tolerance = $('tolerance');
  var normalizedBox = $('mode-normalized');
  var resultEl = $('verify-result');
  var cadenceEl = $('cadence');
  var verifyInput = $('verify-input');

  function currentOpts() { return { normalized: normalizedBox.checked }; }

  function renderCadence(actualGaps, textTyped) {
    cadenceEl.textContent = '';
    if (!profile) {
      var none = document.createElement('p');
      none.className = 'empty';
      none.textContent = 'No profile yet. Enroll first.';
      cadenceEl.appendChild(none);
      return;
    }
    var shown = normalizedBox.checked && actualGaps.length === profile.gaps.length
      ? Core.normalize(actualGaps, profile.gaps)
      : actualGaps;

    profile.gaps.forEach(function (expected, i) {
      var beat = document.createElement('div');
      beat.className = 'beat';

      var bars = document.createElement('div');
      bars.className = 'bars';
      var exp = document.createElement('span');
      exp.className = 'bar exp';
      exp.style.setProperty('--e', Math.min(100, (expected / MAX_BAR_MS) * 100) + '%');
      bars.appendChild(exp);

      if (i < shown.length) {
        var score = Core.gapScore(expected, shown[i]);
        beat.classList.add(score > 0.75 ? 'close' : score > 0.4 ? 'off' : 'far');
        var act = document.createElement('span');
        act.className = 'bar act';
        act.style.setProperty('--a', Math.min(100, (shown[i] / MAX_BAR_MS) * 100) + '%');
        bars.appendChild(act);
        beat.title = 'gap ' + (i + 1) + ': expected ' + Math.round(expected) + ' ms, actual ' + Math.round(shown[i]) + ' ms';
      } else {
        beat.title = 'gap ' + (i + 1) + ': expected ' + Math.round(expected) + ' ms';
      }

      var ch = document.createElement('span');
      ch.className = 'ch';
      // Characters come from what was TYPED, never from the stored passphrase, so the lock screen leaks nothing.
      ch.textContent = $('show-text').checked && textTyped && textTyped.charAt(i + 1) ? textTyped.charAt(i + 1) : '•';
      beat.appendChild(bars);
      beat.appendChild(ch);
      cadenceEl.appendChild(beat);
    });
    cadenceEl.setAttribute('aria-label', 'Expected versus actual timing for ' + profile.gaps.length + ' key gaps');
  }

  function renderHistory() {
    var list = $('history');
    list.textContent = '';
    if (!attempts.length) {
      var li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'No attempts yet.';
      list.appendChild(li);
      return;
    }
    attempts.forEach(function (a) {
      var li = document.createElement('li');
      li.className = a.granted ? 'ok' : 'no';
      var left = document.createElement('span');
      left.textContent = (a.granted ? 'UNLOCKED' : 'DENIED') + (a.textOk ? '' : ' (wrong text)');
      var right = document.createElement('span');
      right.textContent = a.similarity.toFixed(1) + '% · ' + a.mode;
      li.appendChild(left);
      li.appendChild(right);
      list.appendChild(li);
    });
  }

  function updateToleranceLabels() {
    var t = Number(tolerance.value);
    $('tolerance-out').textContent = t + '%';
    $('required-out').textContent = (100 - t) + '%';
  }

  function setResult(cls, headline, detail) {
    resultEl.className = 'result ' + cls;
    resultEl.textContent = headline;
    if (detail) {
      var small = document.createElement('small');
      small.textContent = detail;
      resultEl.appendChild(small);
    }
  }

  function onVerifyChange(_text, gaps) {
    renderCadence(gaps, _text);
  }

  function onVerifySubmit(text, gaps) {
    if (!profile) {
      setResult('denied', 'No profile saved.', 'Enroll your rhythm first.');
      return;
    }
    var sim = Core.similarity(profile.gaps, gaps, currentOpts());
    var verdict = Core.decide(text, profile.text, sim, Number(tolerance.value));
    var shownSim = verdict.textOk ? sim : 0;

    if (verdict.granted) {
      setResult('granted', 'ACCESS GRANTED · ' + sim.toFixed(1) + '% match', 'Needed ' + verdict.required + '%.');
    } else if (!verdict.textOk) {
      setResult('denied', 'ACCESS DENIED · wrong passphrase', 'The characters did not match. Rhythm is only checked for the right text.');
    } else {
      setResult('denied', 'ACCESS DENIED · ' + sim.toFixed(1) + '% match', 'Needed ' + verdict.required + '%.');
    }

    attempts = [{
      granted: verdict.granted,
      textOk: verdict.textOk,
      similarity: shownSim,
      mode: normalizedBox.checked ? 'normalized' : 'strict ms'
    }].concat(attempts).slice(0, HISTORY_MAX);
    save(HISTORY_KEY, attempts);
    renderHistory();
    renderCadence(gaps, text);
    verifyTracker.reset();
    // reset() clears the bars, so draw the finished attempt again
    renderCadence(gaps, text);
  }

  var verifyTracker = attachTracker(verifyInput, { onChange: onVerifyChange, onSubmit: onVerifySubmit });
  $('verify-form').addEventListener('submit', function (e) { e.preventDefault(); });

  tolerance.addEventListener('input', updateToleranceLabels);
  normalizedBox.addEventListener('change', function () { renderCadence([], ''); });
  $('show-text').addEventListener('change', function () {
    verifyInput.type = this.checked ? 'text' : 'password';
    renderCadence([], '');
  });
  $('clear-profile').addEventListener('click', function () {
    removeKey(STORE_KEY);
    removeKey(HISTORY_KEY);
    profile = null;
    attempts = [];
    setResult('idle', 'Profile deleted. Enroll again to continue.');
    renderHistory();
    renderCadence([], '');
  });

  // ---------- tabs ----------
  var tabs = { enroll: $('tab-enroll'), verify: $('tab-verify') };
  var panels = { enroll: $('panel-enroll'), verify: $('panel-verify') };

  function showTab(name) {
    Object.keys(tabs).forEach(function (key) {
      var on = key === name;
      tabs[key].setAttribute('aria-selected', String(on));
      tabs[key].tabIndex = on ? 0 : -1;
      panels[key].hidden = !on;
    });
    if (name === 'verify') {
      profile = load(STORE_KEY, null);
      renderCadence([], '');
      if (!profile) setResult('idle', 'No profile yet. Enroll first.');
      verifyTracker.focus();
    } else {
      enrollTracker.focus();
    }
  }

  Object.keys(tabs).forEach(function (key) {
    tabs[key].addEventListener('click', function () { showTab(key); });
    tabs[key].addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        var next = key === 'enroll' ? 'verify' : 'enroll';
        showTab(next);
        tabs[next].focus();
      }
    });
  });

  // ---------- init ----------
  updateToleranceLabels();
  renderHistory();
  renderCadence([], '');
  showTab(profile ? 'verify' : 'enroll');
})();
