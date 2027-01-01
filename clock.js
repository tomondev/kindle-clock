/* Kindle Paperwhite 2nd Gen (6th Gen, 2013) Digital Clock
 * Written in strict ES3/ES5 for legacy WebKit (534.x) compatibility.
 */
(function () {
  'use strict';

  // Segment bitmask order: [a, b, c, d, e, f, g]
  //   aaa
  //  f   b
  //   ggg
  //  e   c
  //   ddd
  var DIGIT_SEGMENTS = {
    '0': [1, 1, 1, 1, 1, 1, 0],
    '1': [0, 1, 1, 0, 0, 0, 0],
    '2': [1, 1, 0, 1, 1, 0, 1],
    '3': [1, 1, 1, 1, 0, 0, 1],
    '4': [0, 1, 1, 0, 0, 1, 1],
    '5': [1, 0, 1, 1, 0, 1, 1],
    '6': [1, 0, 1, 1, 1, 1, 1],
    '7': [1, 1, 1, 0, 0, 0, 0],
    '8': [1, 1, 1, 1, 1, 1, 1],
    '9': [1, 1, 1, 1, 0, 1, 1]
  };

  var SEG_IS_HORIZ = [true, false, false, true, false, false, true];
  var REFRESH_OPTIONS = [0, 5, 15, 30, 60]; // minutes; 0 = off

  var STORAGE_PREFIX = 'kindle_clock_v1_';

  // Runtime state
  var state = {
    tzMinutes: null,       // null = browser local time; integer = offset from UTC in minutes
    rotation: 0,           // 0, 90, 180, 270
    refreshMinutes: 15     // periodic anti-ghosting flash interval (0 = off)
  };

  // DOM references
  var stageEl = document.getElementById('stage');
  var clockEl = document.getElementById('clock');
  var controlsEl = document.getElementById('controls');
  var flashEl = document.getElementById('flash-overlay');
  var tzDisplayEl = document.getElementById('tz-display');
  var btnTzMinus = document.getElementById('btn-tz-minus');
  var btnTzPlus = document.getElementById('btn-tz-plus');
  var btnTzAuto = document.getElementById('btn-tz-auto');
  var btnRotate = document.getElementById('btn-rotate');
  var btnRefreshMode = document.getElementById('btn-refresh-mode');
  var btnClean = document.getElementById('btn-clean');
  var btnClose = document.getElementById('btn-close');

  // Cached digit elements and previous rendered states to minimize E-Ink repaints
  var digitEls = [];     // [4] container divs (HHMM)
  var segEls = [];       // [4][7] segment divs
  var tipEls = [];       // [4][7][2] triangle tip spans
  var segVisible = [];   // [4][7] boolean
  var colonEl = null;    // colon container
  var colonDotEls = [];  // [2] colon dot divs

  var lastTimeStr = '';
  var lastCleanSlot = -1;
  var hideControlsTimer = null;
  var tickTimer = null;
  var resizeTimer = null;

  // --- Safe storage helpers ---
  function loadPref(key) {
    try {
      return window.localStorage ? window.localStorage.getItem(STORAGE_PREFIX + key) : null;
    } catch (e) {
      return null;
    }
  }

  function savePref(key, val) {
    try {
      if (window.localStorage) {
        if (val === null) {
          window.localStorage.removeItem(STORAGE_PREFIX + key);
        } else {
          window.localStorage.setItem(STORAGE_PREFIX + key, String(val));
        }
      }
    } catch (e) {
      // Ignore storage errors (private mode / restricted WebKit)
    }
  }

  // --- Query string parser (ES3-safe) ---
  function getQueryParams() {
    var params = {};
    var search = window.location.search;
    if (!search || search.length <= 1) {
      return params;
    }
    var pairs = search.substring(1).split('&');
    var i, idx, k, v;
    for (i = 0; i < pairs.length; i++) {
      idx = pairs[i].indexOf('=');
      if (idx === -1) {
        k = decodeURIComponent(pairs[i]);
        v = '';
      } else {
        k = decodeURIComponent(pairs[i].substring(0, idx));
        v = decodeURIComponent(pairs[i].substring(idx + 1));
      }
      params[k.toLowerCase()] = v;
    }
    return params;
  }

  // Parse timezone strings like "+8", "-7", "+5.5", "-03:30", "UTC+9", "auto"
  function parseTzParam(raw) {
    if (!raw) {
      return undefined;
    }
    var s = raw.replace(/^\s+|\s+$/g, '').toUpperCase();
    if (s === 'AUTO' || s === 'LOCAL') {
      return null;
    }
    if (s.indexOf('UTC') === 0) {
      s = s.substring(3).replace(/^\s+|\s+$/g, '');
    } else if (s.indexOf('GMT') === 0) {
      s = s.substring(3).replace(/^\s+|\s+$/g, '');
    }
    // Support +/-HH:MM
    var colonIdx = s.indexOf(':');
    if (colonIdx !== -1) {
      var sign = 1;
      if (s.charAt(0) === '-') {
        sign = -1;
        s = s.substring(1);
        colonIdx -= 1;
      } else if (s.charAt(0) === '+') {
        s = s.substring(1);
        colonIdx -= 1;
      }
      var hh = parseInt(s.substring(0, colonIdx), 10);
      var mm = parseInt(s.substring(colonIdx + 1), 10);
      if (!isNaN(hh) && !isNaN(mm)) {
        return clampTz(sign * (hh * 60 + mm));
      }
      return undefined;
    }
    // Support decimal hours like -7, +5.5, 8
    var hours = parseFloat(s);
    if (!isNaN(hours)) {
      return clampTz(Math.round(hours * 60));
    }
    return undefined;
  }

  function clampTz(mins) {
    if (mins < -720) {
      return -720;
    }
    if (mins > 840) {
      return 840;
    }
    return mins;
  }

  function formatTzLabel(mins) {
    if (mins === null) {
      return 'AUTO';
    }
    var sign = mins < 0 ? '-' : '+';
    var abs = Math.abs(mins);
    var h = Math.floor(abs / 60);
    var m = abs % 60;
    return 'UTC' + sign + pad2(h) + ':' + pad2(m);
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function initState() {
    var savedTz = loadPref('tz');
    if (savedTz !== null && savedTz !== '') {
      var parsedSavedTz = parseInt(savedTz, 10);
      if (!isNaN(parsedSavedTz)) {
        state.tzMinutes = clampTz(parsedSavedTz);
      }
    }

    var savedRot = loadPref('rot');
    if (savedRot !== null) {
      var r = parseInt(savedRot, 10);
      if (r === 0 || r === 90 || r === 180 || r === 270) {
        state.rotation = r;
      }
    }

    var savedRef = loadPref('ref');
    if (savedRef !== null) {
      var rf = parseInt(savedRef, 10);
      if (!isNaN(rf) && rf >= 0 && rf <= 120) {
        state.refreshMinutes = rf;
      }
    }

    // URL query parameters override stored preferences
    var q = getQueryParams();
    if (typeof q.tz !== 'undefined') {
      var parsedQ = parseTzParam(q.tz);
      if (typeof parsedQ !== 'undefined') {
        state.tzMinutes = parsedQ;
      }
    }
    if (typeof q.rotate !== 'undefined') {
      var rq = parseInt(q.rotate, 10);
      if (rq === 0 || rq === 90 || rq === 180 || rq === 270) {
        state.rotation = rq;
      }
    }
    if (typeof q.refresh !== 'undefined') {
      var rfq = parseInt(q.refresh, 10);
      if (!isNaN(rfq) && rfq >= 0 && rfq <= 120) {
        state.refreshMinutes = rfq;
      }
    }
  }

  // --- Build DOM for 4 seven-segment digits (HH:MM) and 1 colon ---
  function buildClockDom() {
    var d, s, digitDiv, segDiv, tipA, tipB, dot0, dot1;

    for (d = 0; d < 4; d++) {
      digitDiv = document.createElement('div');
      digitDiv.className = 'digit';
      clockEl.appendChild(digitDiv);
      digitEls.push(digitDiv);
      segEls.push([]);
      tipEls.push([]);
      segVisible.push([false, false, false, false, false, false, false]);

      for (s = 0; s < 7; s++) {
        segDiv = document.createElement('div');
        segDiv.className = 'seg';
        segDiv.style.visibility = 'hidden';

        tipA = document.createElement('span');
        tipA.className = 'seg-tip';
        tipB = document.createElement('span');
        tipB.className = 'seg-tip';

        segDiv.appendChild(tipA);
        segDiv.appendChild(tipB);
        digitDiv.appendChild(segDiv);

        segEls[d].push(segDiv);
        tipEls[d].push([tipA, tipB]);
      }
    }

    colonEl = document.createElement('div');
    colonEl.className = 'colon';

    dot0 = document.createElement('div');
    dot0.className = 'colon-dot';
    dot1 = document.createElement('div');
    dot1.className = 'colon-dot';

    colonEl.appendChild(dot0);
    colonEl.appendChild(dot1);
    clockEl.appendChild(colonEl);

    colonDotEls = [dot0, dot1];
  }

  // --- Compute exact integer geometry for current viewport & rotation ---
  function getViewportSize() {
    var w = window.innerWidth || document.documentElement.clientWidth || document.body.clientWidth || 758;
    var h = window.innerHeight || document.documentElement.clientHeight || document.body.clientHeight || 900;
    return { w: w, h: h };
  }

  function layoutClock() {
    var vp = getViewportSize();
    var rotated = (state.rotation === 90 || state.rotation === 270);
    var effW = rotated ? vp.h : vp.w;
    var effH = rotated ? vp.w : vp.h;

    var maxClockW = Math.floor(effW * 0.90);
    var maxClockH = Math.floor(effH * 0.76);

    // Total clock width in units of digit height H:
    // 4 * 0.54 (digits) + 2 * 0.11 (pair gaps) + 1 * 0.24 (colon) = 2.62 * H
    var rawH = Math.min(Math.floor(maxClockW / 2.62), maxClockH);
    if (rawH < 48) {
      rawH = 48;
    }

    // Force even height so midY = H / 2 is an exact integer
    var H = rawH - (rawH % 2);
    var midY = H / 2;

    // Force even thickness T so halfT = T / 2 is an exact integer (zero subpixel seams)
    var rawT = Math.round(H * 0.115);
    if (rawT < 6) {
      rawT = 6;
    }
    var T = rawT - (rawT % 2);
    var hT = T / 2;

    var G = Math.max(1, Math.round(T * 0.11));
    var W = Math.round(H * 0.54);
    var pairGap = Math.max(4, Math.round(H * 0.11));
    var colonW = Math.max(T + 6, Math.round(H * 0.24));

    // Ensure inner segment lengths stay positive even in very small windows
    var hLen = W - 2 * T - 2 * G;
    var vLen = midY - T - hT - 2 * G;
    if (hLen < 4) {
      W = 2 * T + 2 * G + 4;
      hLen = 4;
    }
    if (vLen < 4) {
      vLen = 4;
    }

    // Position the 4 digits and 1 colon horizontally (HH:MM)
    var x = 0;
    var digitX = [];
    var colonX;

    // HH
    digitX[0] = x; x += W + pairGap;
    digitX[1] = x; x += W;
    // :
    colonX = x; x += colonW;
    // MM
    digitX[2] = x; x += W + pairGap;
    digitX[3] = x; x += W;

    var totalW = x;

    // Segment geometry relative to each digit box
    var segCoords = [
      // a (top horiz)
      { l: T + G, t: 0, w: hLen, h: T },
      // b (top-right vert)
      { l: W - T, t: T + G, w: T, h: vLen },
      // c (bottom-right vert)
      { l: W - T, t: midY + hT + G, w: T, h: vLen },
      // d (bottom horiz)
      { l: T + G, t: H - T, w: hLen, h: T },
      // e (bottom-left vert)
      { l: 0, t: midY + hT + G, w: T, h: vLen },
      // f (top-left vert)
      { l: 0, t: T + G, w: T, h: vLen },
      // g (mid horiz)
      { l: T + G, t: midY - hT, w: hLen, h: T }
    ];

    var d, s, sc, segEl, tips, t0, t1;
    for (d = 0; d < 4; d++) {
      digitEls[d].style.left = digitX[d] + 'px';
      digitEls[d].style.width = W + 'px';
      digitEls[d].style.height = H + 'px';

      for (s = 0; s < 7; s++) {
        sc = segCoords[s];
        segEl = segEls[d][s];
        segEl.style.left = sc.l + 'px';
        segEl.style.top = sc.t + 'px';
        segEl.style.width = sc.w + 'px';
        segEl.style.height = sc.h + 'px';

        tips = tipEls[d][s];
        t0 = tips[0];
        t1 = tips[1];

        if (SEG_IS_HORIZ[s]) {
          // Left bevel triangle
          t0.style.top = '0px';
          t0.style.bottom = 'auto';
          t0.style.left = (-hT) + 'px';
          t0.style.right = 'auto';
          t0.style.borderWidth = hT + 'px ' + hT + 'px ' + hT + 'px 0';
          t0.style.borderColor = 'transparent #ffffff transparent transparent';

          // Right bevel triangle
          t1.style.top = '0px';
          t1.style.bottom = 'auto';
          t1.style.left = 'auto';
          t1.style.right = (-hT) + 'px';
          t1.style.borderWidth = hT + 'px 0 ' + hT + 'px ' + hT + 'px';
          t1.style.borderColor = 'transparent transparent transparent #ffffff';
        } else {
          // Top bevel triangle
          t0.style.left = '0px';
          t0.style.right = 'auto';
          t0.style.top = (-hT) + 'px';
          t0.style.bottom = 'auto';
          t0.style.borderWidth = '0 ' + hT + 'px ' + hT + 'px ' + hT + 'px';
          t0.style.borderColor = 'transparent transparent #ffffff transparent';

          // Bottom bevel triangle
          t1.style.left = '0px';
          t1.style.right = 'auto';
          t1.style.top = 'auto';
          t1.style.bottom = (-hT) + 'px';
          t1.style.borderWidth = hT + 'px ' + hT + 'px 0 ' + hT + 'px';
          t1.style.borderColor = '#ffffff transparent transparent transparent';
        }
      }
    }

    // Colon
    var dotSize = T;
    var dotLeft = Math.floor((colonW - dotSize) / 2);
    var dotTop0 = Math.round(H * 0.30 - dotSize / 2);
    var dotTop1 = Math.round(H * 0.70 - dotSize / 2);

    colonEl.style.left = colonX + 'px';
    colonEl.style.width = colonW + 'px';
    colonEl.style.height = H + 'px';

    colonDotEls[0].style.left = dotLeft + 'px';
    colonDotEls[0].style.top = dotTop0 + 'px';
    colonDotEls[0].style.width = dotSize + 'px';
    colonDotEls[0].style.height = dotSize + 'px';

    colonDotEls[1].style.left = dotLeft + 'px';
    colonDotEls[1].style.top = dotTop1 + 'px';
    colonDotEls[1].style.width = dotSize + 'px';
    colonDotEls[1].style.height = dotSize + 'px';

    // Center the clock container in the viewport and apply rotation
    clockEl.style.width = totalW + 'px';
    clockEl.style.height = H + 'px';
    clockEl.style.left = Math.floor((vp.w - totalW) / 2) + 'px';
    clockEl.style.top = Math.floor((vp.h - H) / 2) + 'px';

    var tf = state.rotation === 0 ? 'none' : 'rotate(' + state.rotation + 'deg)';
    clockEl.style.webkitTransform = tf;
    clockEl.style.transform = tf;
  }

  // --- Clock time calculation and differential DOM update ---
  function getCurrentTimeParts() {
    var now = new Date();
    var h, m, s, totalMins;

    if (state.tzMinutes === null) {
      h = now.getHours();
      m = now.getMinutes();
      s = now.getSeconds();
    } else {
      var shifted = new Date(now.getTime() + state.tzMinutes * 60000);
      h = shifted.getUTCHours();
      m = shifted.getUTCMinutes();
      s = shifted.getUTCSeconds();
    }

    totalMins = h * 60 + m;
    return {
      str: pad2(h) + pad2(m),
      ms: now.getMilliseconds(),
      totalMins: totalMins,
      sec: s
    };
  }

  function renderTime(timeStr) {
    if (timeStr === lastTimeStr) {
      return;
    }

    var d, s, ch, pattern, shouldShow;
    for (d = 0; d < 4; d++) {
      ch = timeStr.charAt(d);
      if (lastTimeStr.length === 4 && lastTimeStr.charAt(d) === ch) {
        continue;
      }
      pattern = DIGIT_SEGMENTS[ch];
      if (!pattern) {
        continue;
      }
      for (s = 0; s < 7; s++) {
        shouldShow = pattern[s] === 1;
        if (segVisible[d][s] !== shouldShow) {
          segEls[d][s].style.visibility = shouldShow ? 'visible' : 'hidden';
          segVisible[d][s] = shouldShow;
        }
      }
    }

    lastTimeStr = timeStr;
  }

  function triggerAntiGhostFlash() {
    flashEl.style.display = 'block';
    setTimeout(function () {
      flashEl.style.display = 'none';
    }, 250);
  }

  function tick() {
    if (tickTimer !== null) {
      clearTimeout(tickTimer);
      tickTimer = null;
    }

    var t = getCurrentTimeParts();
    renderTime(t.str);

    // Periodic anti-ghosting full-screen white flash on interval boundary
    if (state.refreshMinutes > 0 && (t.totalMins % state.refreshMinutes === 0)) {
      var slot = Math.floor(t.totalMins / state.refreshMinutes);
      if (lastCleanSlot !== -1 && slot !== lastCleanSlot) {
        triggerAntiGhostFlash();
      }
      lastCleanSlot = slot;
    } else if (lastCleanSlot === -1 && state.refreshMinutes > 0) {
      lastCleanSlot = Math.floor(t.totalMins / state.refreshMinutes);
    }

    // Drift-corrected scheduling just past the next minute boundary
    var msIntoMinute = t.sec * 1000 + t.ms;
    var delay = (60000 - msIntoMinute) + 50;
    tickTimer = setTimeout(tick, delay);
  }

  // --- Controls UI ---
  function updateControlsLabels() {
    tzDisplayEl.innerHTML = formatTzLabel(state.tzMinutes);
    btnRotate.innerHTML = 'Rotate: ' + state.rotation + '&deg;';
    btnRefreshMode.innerHTML = 'Anti-Ghost: ' + (state.refreshMinutes === 0 ? 'Off' : state.refreshMinutes + 'm');
  }

  function resetHideControlsTimer() {
    if (hideControlsTimer !== null) {
      clearTimeout(hideControlsTimer);
      hideControlsTimer = null;
    }
    hideControlsTimer = setTimeout(hideControls, 15000);
  }

  function showControls() {
    updateControlsLabels();
    controlsEl.style.display = 'block';
    resetHideControlsTimer();
  }

  function hideControls() {
    controlsEl.style.display = 'none';
    if (hideControlsTimer !== null) {
      clearTimeout(hideControlsTimer);
      hideControlsTimer = null;
    }
  }

  function toggleControls() {
    if (controlsEl.style.display === 'none') {
      showControls();
    } else {
      hideControls();
    }
  }

  function adjustTz(deltaMinutes) {
    if (state.tzMinutes === null) {
      // Start from browser's current reported offset so stepping feels natural
      var browserOffset = -(new Date()).getTimezoneOffset();
      state.tzMinutes = clampTz(browserOffset + deltaMinutes);
    } else {
      state.tzMinutes = clampTz(state.tzMinutes + deltaMinutes);
    }
    savePref('tz', state.tzMinutes);
    updateControlsLabels();
    lastCleanSlot = -1;
    tick();
    resetHideControlsTimer();
  }

  function bindEvents() {
    stageEl.onclick = function () {
      toggleControls();
    };

    btnTzMinus.onclick = function (e) {
      if (e && e.stopPropagation) { e.stopPropagation(); }
      adjustTz(-30);
    };

    btnTzPlus.onclick = function (e) {
      if (e && e.stopPropagation) { e.stopPropagation(); }
      adjustTz(30);
    };

    btnTzAuto.onclick = function (e) {
      if (e && e.stopPropagation) { e.stopPropagation(); }
      state.tzMinutes = null;
      savePref('tz', null);
      updateControlsLabels();
      lastCleanSlot = -1;
      tick();
      resetHideControlsTimer();
    };

    btnRotate.onclick = function (e) {
      if (e && e.stopPropagation) { e.stopPropagation(); }
      state.rotation = (state.rotation + 90) % 360;
      savePref('rot', state.rotation);
      updateControlsLabels();
      layoutClock();
      resetHideControlsTimer();
    };

    btnRefreshMode.onclick = function (e) {
      if (e && e.stopPropagation) { e.stopPropagation(); }
      var idx = -1;
      var i;
      for (i = 0; i < REFRESH_OPTIONS.length; i++) {
        if (REFRESH_OPTIONS[i] === state.refreshMinutes) {
          idx = i;
          break;
        }
      }
      state.refreshMinutes = REFRESH_OPTIONS[(idx + 1) % REFRESH_OPTIONS.length];
      savePref('ref', state.refreshMinutes);
      lastCleanSlot = -1;
      updateControlsLabels();
      resetHideControlsTimer();
    };

    btnClean.onclick = function (e) {
      if (e && e.stopPropagation) { e.stopPropagation(); }
      hideControls();
      triggerAntiGhostFlash();
    };

    btnClose.onclick = function (e) {
      if (e && e.stopPropagation) { e.stopPropagation(); }
      hideControls();
    };

    var onResize = function () {
      if (resizeTimer !== null) {
        clearTimeout(resizeTimer);
      }
      resizeTimer = setTimeout(layoutClock, 100);
    };

    if (window.addEventListener) {
      window.addEventListener('resize', onResize, false);
      window.addEventListener('orientationchange', onResize, false);
    } else {
      window.onresize = onResize;
    }
  }

  // --- Boot ---
  initState();
  buildClockDom();
  layoutClock();
  bindEvents();
  tick();
})();
