/**
 * Gym App – Personal Lifting Plan
 * Reads plan from Google Sheet via Apps Script; logs to sheet.
 */
(function () {
  'use strict';

  const LS_SCRIPT_URL = 'gym_script_url';
  const LS_STATE = 'gym_state'; // { routine, week, day, logDate, workoutTimer }
  const LS_CACHE_PLAN = 'gym_cache_plan_';
  const LS_CACHE_LOG = 'gym_cache_log_';
  const LS_CACHE_HISTORY = 'gym_cache_history_';
  const LS_CACHE_NOTES = 'gym_cache_notes_';
  const LS_CACHE_ROUTINES = 'gym_cache_routines';
  const LS_CACHE_LAST_COMPLETED = 'gym_cache_last_completed_';
  const LS_HIDDEN_ADDITIONS = 'gym_hidden_additions';
  const RESERVED = ['Log', 'Additions', 'Completion'];

  let state = {
    routine: null,
    week: 1,
    day: 1,
    logDate: null, // YYYY-MM-DD, default today
    plan: [],
    log: [],
    logHistory: [],
    lastCompleted: { week: 0, day: 0 },
    routines: [],
    sessionNotes: '',
    hiddenAdditions: {}, // key: "routine|date|week|day|exercise" -> true
    expandedEx: -1,
    saving: {},
    restVisible: false,
    workoutRunning: false,
    dataLoaded: false,
    error: null,
    usedCache: false
  };

  let timers = {
    workout: { running: false, startedAt: 0, pausedElapsed: 0 },
    rest: { running: false, startedAt: 0, pausedElapsed: 0, target: 120, exercise: '' }
  };

  let writeQueue = [];
  let lastTick = 0;

  // --- Helpers ---
  function today() {
    return new Date().toISOString().split('T')[0];
  }
  function getApiUrl() {
    return (typeof localStorage !== 'undefined' && localStorage.getItem(LS_SCRIPT_URL)) || '';
  }
  function getLogDate() {
    return state.logDate || today();
  }
  function persistState() {
    try {
      localStorage.setItem(LS_STATE, JSON.stringify({
        routine: state.routine,
        week: state.week,
        day: state.day,
        logDate: state.logDate,
        workoutTimer: timers.workout.running ? { startedAt: timers.workout.startedAt, pausedElapsed: timers.workout.pausedElapsed } : null
      }));
      localStorage.setItem(LS_HIDDEN_ADDITIONS, JSON.stringify(state.hiddenAdditions));
    } catch (e) {}
  }
  function restoreState() {
    try {
      const s = JSON.parse(localStorage.getItem(LS_STATE) || '{}');
      if (s.routine) state.routine = s.routine;
      if (s.week != null) state.week = s.week;
      if (s.day != null) state.day = s.day;
      if (s.logDate) state.logDate = s.logDate;
      if (s.workoutTimer) {
        timers.workout.startedAt = s.workoutTimer.startedAt || 0;
        timers.workout.pausedElapsed = s.workoutTimer.pausedElapsed || 0;
        timers.workout.running = true;
        state.workoutRunning = true;
      }
      const hid = localStorage.getItem(LS_HIDDEN_ADDITIONS);
      if (hid) try { state.hiddenAdditions = JSON.parse(hid) || {}; } catch (e) {}
    } catch (e) {}
  }
  function hiddenKey(routine, date, week, day, exercise) {
    return [routine, date, week, day, exercise].join('|');
  }
  function isHidden(exerciseName, isAddition) {
    if (!isAddition) return false;
    const k = hiddenKey(state.routine, getLogDate(), state.week, state.day, exerciseName);
    return state.hiddenAdditions[k];
  }
  function setHidden(exerciseName, hide) {
    const k = hiddenKey(state.routine, getLogDate(), state.week, state.day, exerciseName);
    if (hide) state.hiddenAdditions[k] = true;
    else delete state.hiddenAdditions[k];
    persistState();
  }

  // --- API ---
  async function apiGet(params) {
    const base = getApiUrl();
    if (!base) throw new Error('No script URL');
    const q = new URLSearchParams(params).toString();
    const url = base + (base.indexOf('?') >= 0 ? '&' : '?') + q;
    const res = await fetch(url, { method: 'GET' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    return data;
  }
  async function apiPost(body) {
    const base = getApiUrl();
    if (!base) throw new Error('No script URL');
    try {
      const res = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json().catch(() => ({}));
      if (data && data.error) throw new Error(data.error);
      document.getElementById('offlineBadge').style.display = 'none';
      flushQueue();
      return true;
    } catch (e) {
      writeQueue.push(body);
      document.getElementById('offlineBadge').style.display = 'block';
      return false;
    }
  }
  async function flushQueue() {
    while (writeQueue.length) {
      const b = writeQueue.shift();
      try {
        await fetch(getApiUrl(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
      } catch (e) {
        writeQueue.unshift(b);
        break;
      }
    }
    if (!writeQueue.length) document.getElementById('offlineBadge').style.display = 'none';
  }
  setInterval(flushQueue, 15000);
  window.addEventListener('online', function () { flushQueue(); });

  // --- UI init ---
  function showEmptyState() {
    document.getElementById('emptyState').style.display = 'block';
    document.getElementById('appShell').style.display = 'none';
  }
  function showApp() {
    document.getElementById('emptyState').style.display = 'none';
    document.getElementById('appShell').style.display = 'block';
  }
  function toast(msg, type) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast show' + (type === 'undo' ? ' undo' : '');
    clearTimeout(t._to);
    t._to = setTimeout(function () { t.className = 'toast'; }, 2500);
  }

  // --- Settings ---
  function openSettings() {
    document.getElementById('settingsPanel').style.display = 'block';
    document.getElementById('scriptUrlInput').value = getApiUrl();
  }
  function closeSettings() {
    document.getElementById('settingsPanel').style.display = 'none';
  }
  function saveSettings() {
    const input = document.getElementById('scriptUrlInput');
    const url = (input && input.value || '').trim();
    if (!url) { toast('Enter your Apps Script Web App URL'); return; }
    localStorage.setItem(LS_SCRIPT_URL, url);
    toast('Saved');
    closeSettings();
    state.routine = null;
    state.dataLoaded = false;
    loadRoutinesAndData();
  }
  function clearCache() {
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('gym_cache') === 0) keys.push(k);
      }
      keys.forEach(function (k) { localStorage.removeItem(k); });
      state.plan = [];
      state.log = [];
      state.logHistory = [];
      state.usedCache = false;
      state.dataLoaded = false;
      if (state.routine) loadPlanAndLog().then(function () { render(); });
      else render();
      toast('Cache cleared');
    } catch (e) { toast('Could not clear cache'); }
  }
  document.getElementById('emptyStateSettingsBtn').addEventListener('click', openSettings);
  document.getElementById('settingsBtn').addEventListener('click', openSettings);
  document.getElementById('settingsSaveBtn').addEventListener('click', saveSettings);
  document.getElementById('settingsCloseBtn').addEventListener('click', closeSettings);
  document.getElementById('settingsClearCacheBtn').addEventListener('click', clearCache);

  // --- Data load ---
  async function loadRoutinesAndData() {
    if (!getApiUrl()) {
      showEmptyState();
      return;
    }
    showApp();
    restoreState();
    const content = document.getElementById('content');
    content.innerHTML = '<div class="skel"><div class="skel-bar" style="width:65%"></div><div class="skel-bar short"></div></div><div class="skel"><div class="skel-bar" style="width:50%"></div><div class="skel-bar short"></div></div>';
    state.error = null;
    state.usedCache = false;
    try {
      const [routRes, lastRes] = await Promise.all([
        apiGet({ action: 'listRoutines' }),
        state.routine ? apiGet({ action: 'getLastCompleted', routine: state.routine }) : Promise.resolve({ week: 0, day: 0 })
      ]);
      state.routines = (routRes.routines || []).filter(function (r) { return RESERVED.indexOf(r) === -1; });
      try { localStorage.setItem(LS_CACHE_ROUTINES, JSON.stringify(state.routines)); } catch (e) {}
      state.lastCompleted = lastRes.week != null ? { week: lastRes.week, day: lastRes.day } : { week: 0, day: 0 };
      try { localStorage.setItem(LS_CACHE_LAST_COMPLETED + state.routine, JSON.stringify(state.lastCompleted)); } catch (e) {}
      const routineSelect = document.getElementById('routineSelect');
      routineSelect.innerHTML = state.routines.map(function (r) {
        return '<option value="' + r + '"' + (r === state.routine ? ' selected' : '') + '>' + r + '</option>';
      }).join('');
      if (!state.routine && state.routines.length) state.routine = state.routines[0];
      state.routine = state.routine || (state.routines[0] || null);
      if (state.routine) {
        await loadPlanAndLog();
        goToNextDayIfWanted();
      }
      state.dataLoaded = true;
      render();
    } catch (e) {
      try {
        var cachedRout = localStorage.getItem(LS_CACHE_ROUTINES);
        if (cachedRout) state.routines = JSON.parse(cachedRout);
        if (state.routine && state.routines.indexOf(state.routine) === -1 && state.routines.length) state.routine = state.routines[0];
        var cachedLast = state.routine && localStorage.getItem(LS_CACHE_LAST_COMPLETED + state.routine);
        if (cachedLast) try { state.lastCompleted = JSON.parse(cachedLast); } catch (e2) {}
        if (state.routine) {
          await loadPlanAndLog();
          goToNextDayIfWanted();
        }
        var routineSelect = document.getElementById('routineSelect');
        if (routineSelect && state.routines.length) {
          routineSelect.innerHTML = state.routines.map(function (r) {
            return '<option value="' + r + '"' + (r === state.routine ? ' selected' : '') + '>' + r + '</option>';
          }).join('');
        }
      } catch (e2) {}
      state.error = e.message || 'Could not reach sheet';
      state.usedCache = true;
      state.dataLoaded = true;
      render();
    }
  }
  function goToNextDayIfWanted() {
    var plan = state.plan || [];
    var pairs = [];
    var seen = {};
    plan.forEach(function (row) {
      var w = row.Week != null ? Number(row.Week) : 1;
      var d = row.Day != null ? Number(row.Day) : 1;
      var key = w + '-' + d;
      if (!seen[key]) {
        seen[key] = true;
        pairs.push({ week: w, day: d });
      }
    });
    pairs.sort(function (a, b) {
      if (a.week !== b.week) return a.week - b.week;
      return a.day - b.day;
    });
    var lastW = state.lastCompleted.week;
    var lastD = state.lastCompleted.day;
    for (var i = 0; i < pairs.length; i++) {
      if (pairs[i].week > lastW || (pairs[i].week === lastW && pairs[i].day > lastD)) {
        state.week = pairs[i].week;
        state.day = pairs[i].day;
        return;
      }
    }
    if (pairs.length) {
      state.week = pairs[0].week;
      state.day = pairs[0].day;
    }
  }
  async function loadPlanAndLog() {
    if (!state.routine) return;
    const date = getLogDate();
    const r = state.routine;
    var planRes, logRes, historyRes, notesRes;

    try {
      planRes = await apiGet({ action: 'getPlan', routine: r });
      state.plan = planRes.plan || [];
      try { localStorage.setItem(LS_CACHE_PLAN + r, JSON.stringify(state.plan)); } catch (e) {}
    } catch (e) {
      state.usedCache = true;
      try {
        var cached = localStorage.getItem(LS_CACHE_PLAN + r);
        if (cached) state.plan = JSON.parse(cached);
        else state.plan = [];
      } catch (e2) { state.plan = []; }
    }

    try {
      logRes = await apiGet({ action: 'getLog', routine: r, date: date });
      state.log = logRes.log || [];
      try { localStorage.setItem(LS_CACHE_LOG + r + '_' + date, JSON.stringify(state.log)); } catch (e) {}
    } catch (e) {
      state.usedCache = true;
      try {
        var cachedLog = localStorage.getItem(LS_CACHE_LOG + r + '_' + date);
        state.log = cachedLog ? JSON.parse(cachedLog) : [];
      } catch (e2) { state.log = []; }
    }

    try {
      historyRes = await apiGet({ action: 'getLog', routine: r });
      state.logHistory = (historyRes.log || []).filter(function (row) { return row.Date; });
      try { localStorage.setItem(LS_CACHE_HISTORY + r, JSON.stringify(state.logHistory)); } catch (e) {}
    } catch (e) {
      state.usedCache = true;
      try {
        var cachedHist = localStorage.getItem(LS_CACHE_HISTORY + r);
        state.logHistory = cachedHist ? JSON.parse(cachedHist) : [];
      } catch (e2) { state.logHistory = []; }
    }

    try {
      notesRes = await apiGet({ action: 'getDayNotes', routine: r, date: date });
      state.sessionNotes = (notesRes.notes != null) ? notesRes.notes : '';
      try { localStorage.setItem(LS_CACHE_NOTES + r + '_' + date, JSON.stringify(state.sessionNotes)); } catch (e) {}
    } catch (e) {
      state.usedCache = true;
      try {
        var cachedNotes = localStorage.getItem(LS_CACHE_NOTES + r + '_' + date);
        state.sessionNotes = (cachedNotes != null && cachedNotes !== '') ? JSON.parse(cachedNotes) : '';
      } catch (e2) {}
    }
  }

  // --- Plan structure: group by (Week, Day) then by Exercise (sets) ---
  function getPlanRowsForDay() {
    var list = [];
    (state.plan || []).forEach(function (row) {
      var w = row.Week != null ? Number(row.Week) : 1;
      var d = row.Day != null ? Number(row.Day) : 1;
      if (w === state.week && d === state.day) list.push(row);
    });
    return list;
  }
  function groupExercises(rows) {
    var byEx = {};
    rows.forEach(function (row) {
      var name = row.Exercise || row.exercise || '';
      if (!name) return;
      if (!byEx[name]) byEx[name] = [];
      byEx[name].push(row);
    });
    var result = [];
    Object.keys(byEx).forEach(function (name) {
      result.push({ name: name, sets: byEx[name] });
    });
    return result;
  }
  function isAddition(exerciseName) {
    var rows = getPlanRowsForDay();
    for (var i = 0; i < rows.length; i++) {
      if ((rows[i].Exercise || rows[i].exercise) === exerciseName && rows[i]._fromAddition) return true;
    }
    return false;
  }
  function getLogForExercise(exerciseName) {
    var date = getLogDate();
    return (state.log || []).filter(function (r) {
      return r.Exercise === exerciseName && String(r.Date) === String(date) && Number(r.Week) === state.week && Number(r.Day) === state.day;
    }).sort(function (a, b) { return (Number(a['Set#']) || 0) - (Number(b['Set#']) || 0); });
  }
  function getLastPerformance(exerciseName) {
    var dates = {};
    (state.logHistory || []).forEach(function (r) {
      if (r.Exercise !== exerciseName) return;
      var hasData = r.Weight || r.Reps || r.MetconScore || r.MetconTime;
      if (!hasData) return;
      var d = r.Date;
      if (!dates[d]) dates[d] = [];
      dates[d].push(r);
    });
    var sortedDates = Object.keys(dates).sort().reverse();
    for (var i = 0; i < sortedDates.length; i++) {
      var d = sortedDates[i];
      if (d === getLogDate()) continue;
      var sets = dates[d].sort(function (a, b) { return (Number(a['Set#']) || 0) - (Number(b['Set#']) || 0); });
      var parts = sets.map(function (s) {
        if (s.MetconScore || s.MetconTime) return (s.MetconScore || '') + (s.MetconTime ? ' @ ' + s.MetconTime : '');
        return (s.Weight || '') + '×' + (s.Reps || '');
      }).filter(Boolean);
      if (parts.length) return parts.join(', ');
    }
    return null;
  }

  // --- Rest timer ---
  function getRestSec(row, week) {
    var restCol = row['Rest (sec)'] != null ? Number(row['Rest (sec)']) : null;
    if (restCol > 0) return restCol;
    var ex = (row.Exercise || '').toLowerCase();
    var reps = parseInt(row['Target Reps'], 10) || 0;
    if (reps <= 3 && (ex.indexOf('squat') >= 0 || ex.indexOf('deadlift') >= 0 || ex.indexOf('bench') >= 0)) return 180;
    if (reps <= 5) return 120;
    if (reps <= 8) return 90;
    return 60;
  }
  function fmtRest(s) {
    var m = Math.floor(s / 60);
    var sc = s % 60;
    if (m > 0 && sc > 0) return m + ':' + String(sc).padStart(2, '0');
    if (m > 0) return m + 'm';
    return s + 's';
  }
  function playRestBeep() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = 880;
      osc.type = 'sine';
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.2);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.2);
    } catch (e) {}
  }
  function getElapsed(t) {
    if (!t.running) return t.pausedElapsed;
    return t.pausedElapsed + (Date.now() - t.startedAt);
  }
  function startTimer(name) {
    timers[name].startedAt = Date.now();
    timers[name].running = true;
  }
  function pauseTimer(name) {
    var t = timers[name];
    if (t.running) {
      t.pausedElapsed += (Date.now() - t.startedAt);
      t.running = false;
    }
  }
  function resetTimer(name) {
    timers[name] = {
      running: false,
      startedAt: 0,
      pausedElapsed: 0,
      target: timers[name].target || 120,
      exercise: timers[name].exercise || ''
    };
  }
  function renderRestDisplay(remaining) {
    var el = document.getElementById('restTimer');
    if (!el) return;
    el.style.display = 'flex';
    var ov = remaining <= 0;
    var a = Math.abs(remaining);
    var m = Math.floor(a / 60);
    var s = a % 60;
    el.className = 'rest-timer ' + (ov ? 'over' : 'normal');
    var presets = [60, 90, 120, 180, 240];
    el.innerHTML = '<div><div class="rest-label">' + (ov ? 'OVER BY' : 'REST') + '</div><div class="rest-time">' + (ov ? '+' : '') + m + ':' + String(s).padStart(2, '0') + '</div>' + (timers.rest.exercise ? '<div class="rest-exercise">' + timers.rest.exercise + '</div>' : '') + '</div><div class="rest-controls">' + presets.map(function (p) {
      return '<button type="button" class="rest-preset' + (timers.rest.target === p ? ' active-preset' : '') + '" data-sec="' + p + '">' + (p >= 120 ? (p / 60) + 'm' : p + 's') + '</button>';
    }).join('') + '<button type="button" class="rest-toggle ' + (timers.rest.running ? 'pause' : 'play') + '">' + (timers.rest.running ? '⏸' : '▶') + '</button><button type="button" class="rest-close">✕</button></div>';
    el.querySelectorAll('.rest-preset').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sec = parseInt(btn.getAttribute('data-sec'), 10);
        timers.rest.target = sec;
        timers.rest.pausedElapsed = 0;
        timers.rest._belled = false;
        startTimer('rest');
      });
    });
    el.querySelector('.rest-toggle').addEventListener('click', function () {
      if (timers.rest.running) pauseTimer('rest'); else startTimer('rest');
    });
    el.querySelector('.rest-close').addEventListener('click', function () {
      state.restVisible = false;
      pauseTimer('rest');
      resetTimer('rest');
      timers.rest.target = 120;
      el.style.display = 'none';
    });
  }
  function updateAllTimerDisplays() {
    if (timers.workout.running) {
      var el = Math.floor(getElapsed(timers.workout) / 1000);
      var btn = document.getElementById('workoutTimer');
      if (btn) {
        var m = Math.floor(el / 60);
        var s = el % 60;
        btn.textContent = m + ':' + String(s).padStart(2, '0');
        btn.className = 'ctrl-btn running';
      }
    } else {
      var btn = document.getElementById('workoutTimer');
      if (btn && !timers.rest.running) btn.className = 'ctrl-btn';
    }
    if (timers.rest.running || timers.rest.pausedElapsed > 0) {
      var elapsed = Math.floor(getElapsed(timers.rest) / 1000);
      var remaining = timers.rest.target - elapsed;
      if (remaining <= 0 && remaining > -1 && timers.rest.running && !timers.rest._belled) {
        try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
        playRestBeep();
        timers.rest._belled = true;
      }
      if (state.restVisible) renderRestDisplay(remaining);
    }
  }
  function timerLoop(now) {
    if (now - lastTick >= 250) {
      lastTick = now;
      updateAllTimerDisplays();
    }
    requestAnimationFrame(timerLoop);
  }
  requestAnimationFrame(timerLoop);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') updateAllTimerDisplays();
  });

  // --- Navigation ---
  function getWeeksAndDays() {
    var plan = state.plan || [];
    var weeks = [];
    var dayByWeek = {};
    plan.forEach(function (row) {
      var w = row.Week != null ? Number(row.Week) : 1;
      var d = row.Day != null ? Number(row.Day) : 1;
      if (weeks.indexOf(w) === -1) weeks.push(w);
      if (!dayByWeek[w]) dayByWeek[w] = [];
      if (dayByWeek[w].indexOf(d) === -1) dayByWeek[w].push(d);
    });
    weeks.sort(function (a, b) { return a - b; });
    Object.keys(dayByWeek).forEach(function (w) { dayByWeek[w].sort(function (a, b) { return a - b; }); });
    return { weeks: weeks, dayByWeek: dayByWeek };
  }
  function buildNav() {
    var nav = document.getElementById('navGrid');
    if (!nav) return;
    var wd = getWeeksAndDays();
    nav.innerHTML = '';
    wd.weeks.forEach(function (w) {
      var weekDiv = document.createElement('div');
      weekDiv.className = 'nav-week';
      var wBtn = document.createElement('button');
      wBtn.type = 'button';
      wBtn.className = 'nav-week-btn' + (state.week === w ? ' active' : '');
      wBtn.textContent = 'W' + w;
      wBtn.addEventListener('click', function () {
        state.week = w;
        state.day = (wd.dayByWeek[w] || [1])[0] || 1;
        state.expandedEx = -1;
        persistState();
        loadPlanAndLog().then(render);
      });
      weekDiv.appendChild(wBtn);
      var daysDiv = document.createElement('div');
      daysDiv.className = 'nav-days';
      (wd.dayByWeek[w] || [1]).forEach(function (d) {
        var dBtn = document.createElement('button');
        dBtn.type = 'button';
        dBtn.className = 'nav-day-btn' + (state.week === w && state.day === d ? ' active' : '');
        dBtn.textContent = 'D' + d;
        dBtn.addEventListener('click', function () {
          state.week = w;
          state.day = d;
          state.expandedEx = -1;
          persistState();
          loadPlanAndLog().then(render);
        });
        daysDiv.appendChild(dBtn);
      });
      weekDiv.appendChild(daysDiv);
      nav.appendChild(weekDiv);
    });
  }

  // --- Header & progress ---
  function updateHeader() {
    var weekLabel = document.getElementById('weekLabel');
    var dayTitle = document.getElementById('dayTitle');
    if (!weekLabel || !dayTitle) return;
    weekLabel.textContent = 'WEEK ' + state.week + ' — DAY ' + state.day;
    var rows = getPlanRowsForDay();
    var title = (rows[0] && (rows[0]['Day Title'] || rows[0]['Day title'])) || '';
    dayTitle.textContent = title || ('Day ' + state.day);
  }
  function updateProgress() {
    var rows = getPlanRowsForDay();
    var exercises = groupExercises(rows);
    var total = 0;
    var done = 0;
    var date = getLogDate();
    exercises.forEach(function (ex) {
      if (isHidden(ex.name, isAddition(ex.name))) return;
      var sets = ex.sets;
      total += sets.length;
      sets.forEach(function (_, si) {
        var logRow = (state.log || []).find(function (l) {
          return l.Exercise === ex.name && Number(l['Set#']) === si + 1 && String(l.Date) === date && Number(l.Week) === state.week && Number(l.Day) === state.day;
        });
        if (logRow && (logRow.Weight || logRow.Reps || logRow.MetconScore || logRow.MetconTime)) done++;
      });
    });
    var pct = total ? Math.round(done / total * 100) : 0;
    var setCount = document.getElementById('setCount');
    var setPct = document.getElementById('setPct');
    var progressFill = document.getElementById('progressFill');
    if (setCount) setCount.textContent = done + '/' + total + ' sets';
    if (setPct) setPct.textContent = pct + '%';
    if (progressFill) {
      progressFill.style.width = pct + '%';
      progressFill.className = 'progress-fill ' + (pct === 100 ? 'done' : 'active');
    }
  }

  // --- Render ---
  function render() {
    var content = document.getElementById('content');
    if (!content) return;

    if (!getApiUrl()) {
      showEmptyState();
      return;
    }
    showApp();

    if (state.error) {
      content.innerHTML = '<div class="error-msg">' + state.error + '<br><a href="docs/TEMPLATE_STRUCTURE.md" target="_blank">Check your sheet structure</a></div>' + (state.usedCache ? '<div class="cache-indicator">Showing cached data. Reconnect to sync.</div>' : '');
      return;
    }

    if (!state.dataLoaded || !state.routine) {
      content.innerHTML = '<div class="loading">Loading…</div>';
      return;
    }

    updateHeader();
    buildNav();
    updateProgress();

    var datePicker = document.getElementById('datePicker');
    if (datePicker) {
      datePicker.value = getLogDate();
      if (!datePicker._bound) {
        datePicker._bound = true;
        datePicker.addEventListener('change', function () {
          state.logDate = datePicker.value || today();
          persistState();
          loadPlanAndLog().then(render);
        });
      }
    }

    var routineSelect = document.getElementById('routineSelect');
    if (routineSelect && state.routines.length) {
      routineSelect.value = state.routine;
      if (!routineSelect._bound) {
        routineSelect._bound = true;
        routineSelect.addEventListener('change', function () {
          state.routine = routineSelect.value;
          state.dataLoaded = false;
          persistState();
          loadRoutinesAndData();
        });
      }
    }

    var rows = getPlanRowsForDay();
    var exercises = groupExercises(rows);
    var filtered = exercises.filter(function (ex) {
      return !isHidden(ex.name, isAddition(ex.name));
    });

    content.innerHTML = '';

    if (state.usedCache) {
      var cacheBar = document.createElement('div');
      cacheBar.className = 'cache-indicator';
      cacheBar.textContent = 'Using cached data — reconnect to sync';
      content.appendChild(cacheBar);
    }

    filtered.forEach(function (ex, exIdx) {
      var logSets = getLogForExercise(ex.name);
      var setRows = ex.sets;
      var firstRow = setRows[0] || {};
      var isMetcon = (firstRow.Type || '').toLowerCase() === 'metcon' || (firstRow.Type || '').toLowerCase() === 'circuit';
      var completed = 0;
      setRows.forEach(function (_, si) {
        var l = logSets.find(function (r) { return Number(r['Set#']) === si + 1; });
        if (l && (l.Weight || l.Reps || l.MetconScore || l.MetconTime)) completed++;
      });
      var allDone = isMetcon ? (logSets.length && (logSets[0].MetconScore || logSets[0].MetconTime)) : (completed === setRows.length && setRows.length > 0);
      var expanded = state.expandedEx === exIdx;
      var prevPerf = getLastPerformance(ex.name);
      var addition = isAddition(ex.name);

      var card = document.createElement('div');
      card.className = 'exercise-card' + (expanded ? ' expanded' : '') + (isMetcon ? ' metcon-card' : '');
      var header = document.createElement('div');
      header.className = 'exercise-header';
      header.addEventListener('click', function () {
        state.expandedEx = expanded ? -1 : exIdx;
        render();
      });
      var targetSets = firstRow['Target Sets'] != null ? firstRow['Target Sets'] : setRows.length;
      var targetReps = firstRow['Target Reps'] != null ? firstRow['Target Reps'] : '—';
      var notes = (firstRow.Notes || '').substring(0, 50);
      header.innerHTML = '<div><div class="ex-name ' + (allDone ? 'done' : '') + '">' + (allDone ? '✓ ' : '') + ex.name + '</div><div class="ex-sub">' + targetSets + '×' + targetReps + (notes ? ' — ' + notes : '') + '</div>' + (prevPerf ? '<div class="ex-prev">Last: ' + prevPerf + '</div>' : '') + '</div><div class="ex-count" style="color:' + (allDone ? 'var(--green-light)' : completed > 0 ? 'var(--accent)' : 'var(--dim)') + '">' + (isMetcon ? (logSets.length && (logSets[0].MetconScore || logSets[0].MetconTime) ? '1/1' : '0/1') : completed + '/' + setRows.length) + '</div>';
      if (addition) {
        var removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'exercise-remove';
        removeBtn.textContent = 'Hide';
        removeBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          setHidden(ex.name, true);
          render();
        });
        header.appendChild(removeBtn);
      }
      card.appendChild(header);

      if (isMetcon) {
        var mt = (firstRow['Metcon Type'] || '').toLowerCase() || '—';
        var cap = firstRow['Metcon Cap'] || '—';
        var mov = firstRow['Metcon Movements'] || '—';
        var metconLog = logSets[0];
        var lastScore = metconLog && (metconLog.MetconScore || metconLog.MetconTime) ? (metconLog.MetconScore || '') + (metconLog.MetconTime ? ' @ ' + metconLog.MetconTime : '') : '';
        var area = document.createElement('div');
        area.className = 'metcon-area';
        area.innerHTML = '<div class="metcon-meta"><span class="metcon-type">' + (mt !== '—' ? mt : '') + '</span> <span class="metcon-cap">' + cap + '</span></div><div class="metcon-movements">' + (mov !== '—' ? mov : '') + '</div>' + (lastScore ? '<div class="metcon-last">Last: ' + lastScore + '</div>' : '') + '<div class="metcon-log-row"><input type="text" class="metcon-input" id="metconScore_' + exIdx + '" placeholder="Score / Rounds"></input><input type="text" class="metcon-input" id="metconTime_' + exIdx + '" placeholder="Time (e.g. 8:30)"></input><button type="button" class="metcon-log-btn" data-ex="' + exIdx + '">Log result</button></div>';
        var logMetconBtn = area.querySelector('.metcon-log-btn');
        logMetconBtn.addEventListener('click', function () {
          var scoreEl = document.getElementById('metconScore_' + exIdx);
          var timeEl = document.getElementById('metconTime_' + exIdx);
          logMetconResult(ex.name, scoreEl ? scoreEl.value.trim() : '', timeEl ? timeEl.value.trim() : '');
        });
        card.appendChild(area);
      } else if (expanded) {
        var area = document.createElement('div');
        area.className = 'sets-area';
        area.innerHTML = '<div class="set-headers"><div style="width:28px">SET</div><div style="width:64px;text-align:center">TARGET</div><div style="width:60px;text-align:center">LBS</div><div style="width:50px;text-align:center">REPS</div><div style="width:36px;text-align:center">REST</div><div style="width:44px"></div></div>';
        setRows.forEach(function (setRow, si) {
          var logRow = logSets.find(function (r) { return Number(r['Set#']) === si + 1; });
          var isSaved = !!(logRow && (logRow.Weight || logRow.Reps));
          var firstEmpty = setRows.findIndex(function (_, i) {
            var l = logSets.find(function (r) { return Number(r['Set#']) === i + 1; });
            return !(l && (l.Weight || l.Reps));
          });
          var isActive = si === firstEmpty;
          var tw = setRow['Target Weight'] != null ? setRow['Target Weight'] : '—';
          var tr = setRow['Target Reps'] != null ? setRow['Target Reps'] : '—';
          var restSec = getRestSec(setRow, state.week);
          var wVal = isSaved ? (logRow.Weight != null ? logRow.Weight : '') : (tw !== '—' && tw !== '' ? setRow['Target Weight'] : '');
          var trNum = tr !== '—' && tr !== '' && !isNaN(Number(tr)) ? setRow['Target Reps'] : '';
          var rVal = isSaved ? (logRow.Reps != null ? logRow.Reps : '') : trNum;
          var placeW = !isSaved && (tw === '—' || tw === '') ? 'lbs' : (isSaved ? '' : tw);
          var placeR = !isSaved && (tr === '—' || tr === '') ? 'reps' : (isSaved ? '' : tr);
          var rowEl = document.createElement('div');
          rowEl.className = 'set-row' + (isSaved ? ' saved' : isActive ? ' active' : '');
          rowEl.innerHTML = '<div class="set-num" style="color:' + (isSaved ? 'var(--green-light)' : isActive ? 'var(--accent)' : 'var(--dim)') + '">' + (si + 1) + '</div><div class="set-target">' + tw + '×' + tr + '</div><input type="number" class="set-input ' + (isSaved ? 'saved' : '') + (isSaved ? '' : ' template-placeholder') + '" id="w_' + exIdx + '_' + si + '" value="' + wVal + '" placeholder="' + placeW + '" inputmode="numeric"><input type="number" class="set-input reps ' + (isSaved ? 'saved' : '') + (isSaved ? '' : ' template-placeholder') + '" id="r_' + exIdx + '_' + si + '" value="' + rVal + '" placeholder="' + placeR + '" inputmode="numeric"><div class="set-rest-badge">' + fmtRest(restSec) + '</div><button type="button" class="set-log-btn ' + (isSaved ? 'saved' : '') + '" data-ex="' + exIdx + '" data-set="' + si + '" data-saved="' + (isSaved ? '1' : '0') + '">' + (isSaved ? '✓' : '→') + '</button>';
          var logBtn = rowEl.querySelector('.set-log-btn');
          logBtn.addEventListener('click', function () {
            toggleSet(Number(logBtn.getAttribute('data-ex')), Number(logBtn.getAttribute('data-set')), logBtn.getAttribute('data-saved') === '1');
          });
          area.appendChild(rowEl);
        });
        card.appendChild(area);
      }
      content.appendChild(card);
    });

    // Add workout button
    var addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'add-workout-btn';
    addBtn.textContent = '+ Add workout';
    addBtn.addEventListener('click', openAddExerciseModal);
    content.appendChild(addBtn);

    // Session notes (saved on Mark day complete)
    var notesCard = document.createElement('div');
    notesCard.className = 'day-notes-card';
    notesCard.innerHTML = '<div class="day-notes-label">SESSION NOTES</div><textarea class="day-notes-textarea" id="sessionNotesText" placeholder="How did the session go? (Saved when you mark day complete)">' + (state.sessionNotes || '').replace(/</g, '&lt;') + '</textarea>';
    content.appendChild(notesCard);

    // Mark day complete
    var completeBtn = document.createElement('button');
    completeBtn.type = 'button';
    completeBtn.className = 'mark-complete-btn';
    completeBtn.textContent = 'Mark day complete';
    completeBtn.addEventListener('click', markDayComplete);
    content.appendChild(completeBtn);

    // Past sessions
    var dates = [];
    (state.logHistory || []).forEach(function (r) {
      if (r.Date && dates.indexOf(r.Date) === -1) dates.push(r.Date);
    });
    dates.sort().reverse();
    if (dates.length) {
      var pastDiv = document.createElement('div');
      pastDiv.className = 'past-sessions';
      pastDiv.innerHTML = '<div class="past-sessions-title">PAST SESSIONS</div>';
      dates.slice(0, 20).forEach(function (d) {
        var a = document.createElement('button');
        a.type = 'button';
        a.className = 'past-session-item';
        a.textContent = d;
        a.addEventListener('click', function () {
          state.logDate = d;
          document.getElementById('datePicker').value = d;
          persistState();
          loadPlanAndLog().then(render);
        });
        pastDiv.appendChild(a);
      });
      content.appendChild(pastDiv);
    }
    updateAllTimerDisplays();
  }

  async function toggleSet(exIdx, setIdx, currentlySaved) {
    var rows = getPlanRowsForDay();
    var exercises = groupExercises(rows).filter(function (ex) { return !isHidden(ex.name, isAddition(ex.name)); });
    var ex = exercises[exIdx];
    if (!ex) return;
    var setRow = ex.sets[setIdx];
    if (!setRow) return;
    var key = exIdx + '_' + setIdx;
    if (state.saving[key]) return;
    state.saving[key] = true;
    var logSets = getLogForExercise(ex.name);
    var logRow = logSets.find(function (r) { return Number(r['Set#']) === setIdx + 1; });
    var date = getLogDate();
    if (currentlySaved) {
      await apiPost({
        action: 'logSet',
        routine: state.routine,
        date: date,
        week: state.week,
        day: state.day,
        exercise: ex.name,
        setNum: setIdx + 1,
        weight: '',
        reps: ''
      });
      toast('Set cleared', 'undo');
    } else {
      var wInput = document.getElementById('w_' + exIdx + '_' + setIdx);
      var rInput = document.getElementById('r_' + exIdx + '_' + setIdx);
      var w = wInput ? wInput.value : '';
      var r = rInput ? rInput.value : '';
      if (!w && !r) { state.saving[key] = false; return; }
      await apiPost({
        action: 'logSet',
        routine: state.routine,
        date: date,
        week: state.week,
        day: state.day,
        exercise: ex.name,
        setNum: setIdx + 1,
        weight: Number(w) || 0,
        reps: Number(r) || 0
      });
      toast('Set logged ✓');
      var restSec = getRestSec(setRow, state.week);
      timers.rest.target = restSec;
      timers.rest.exercise = ex.name;
      timers.rest.pausedElapsed = 0;
      timers.rest._belled = false;
      startTimer('rest');
      state.restVisible = true;
    }
    state.saving[key] = false;
    await loadPlanAndLog();
    render();
  }

  async function logMetconResult(exerciseName, score, time) {
    if (!score && !time) { toast('Enter score or time'); return; }
    var ok = await apiPost({
      action: 'logMetcon',
      routine: state.routine,
      date: getLogDate(),
      week: state.week,
      day: state.day,
      exercise: exerciseName,
      score: score || '',
      time: time || ''
    });
    if (ok) {
      toast('Metcon logged ✓');
      loadPlanAndLog().then(render);
    } else {
      toast('Saved when back online');
      loadPlanAndLog().then(render);
    }
  }

  async function markDayComplete() {
    var notesEl = document.getElementById('sessionNotesText');
    var notes = notesEl ? notesEl.value : state.sessionNotes;
    await apiPost({
      action: 'setDayComplete',
      routine: state.routine,
      week: state.week,
      day: state.day,
      date: getLogDate(),
      notes: notes || ''
    });
    state.sessionNotes = notes || '';
    toast('Day marked complete ✓');
    var lastRes = await apiGet({ action: 'getLastCompleted', routine: state.routine });
    state.lastCompleted = { week: lastRes.week, day: lastRes.day };
    persistState();
    render();
  }

  function openAddExerciseModal() {
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'addExerciseModal';
    overlay.innerHTML = '<div class="modal-inner"><div class="modal-title">Add exercise</div><div class="modal-row"><label>Exercise name</label><input type="text" id="addExName" placeholder="e.g. Face Pulls"></div><div class="modal-row"><label>Type</label><select id="addExType"><option value="strength">Strength</option><option value="metcon">Metcon</option><option value="circuit">Circuit</option></select></div><div class="modal-row"><label>Sets</label><input type="number" id="addExSets" value="3" min="1"></div><div class="modal-row"><label>Reps</label><input type="text" id="addExReps" value="12" placeholder="e.g. 12 or MAX"></div><div class="modal-row"><label>Weight (lbs)</label><input type="number" id="addExWeight" placeholder="Optional"></div><div class="modal-actions"><button type="button" class="primary" id="addExSubmit">Add</button><button type="button" class="secondary" id="addExCancel">Cancel</button></div></div>';
    document.body.appendChild(overlay);
    overlay.querySelector('#addExCancel').addEventListener('click', function () {
      overlay.remove();
    });
    overlay.querySelector('#addExSubmit').addEventListener('click', async function () {
      var name = document.getElementById('addExName').value.trim();
      if (!name) { toast('Enter exercise name'); return; }
      var type = document.getElementById('addExType').value;
      var sets = document.getElementById('addExSets').value;
      var reps = document.getElementById('addExReps').value;
      var weight = document.getElementById('addExWeight').value;
      await apiPost({
        action: 'addExercise',
        routine: state.routine,
        day: state.day,
        exercise: name,
        type: type,
        targetSets: sets ? Number(sets) : 3,
        targetReps: reps || '12',
        targetWeight: weight ? Number(weight) : undefined
      });
      overlay.remove();
      toast('Exercise added ✓');
      await loadPlanAndLog();
      render();
    });
  }

  // Workout timer
  document.getElementById('workoutTimer').addEventListener('click', function () {
    var btn = this;
    if (state.workoutRunning) {
      state.workoutRunning = false;
      pauseTimer('workout');
      btn.className = 'ctrl-btn';
      btn.textContent = 'START';
    } else {
      state.workoutRunning = true;
      timers.workout.startedAt = Date.now();
      timers.workout.pausedElapsed = 0;
      startTimer('workout');
      btn.className = 'ctrl-btn running';
      btn.textContent = '0:00';
    }
    persistState();
  });

  // Pull to refresh
  var pullStart = 0, pulling = false;
  document.addEventListener('touchstart', function (e) {
    if (window.scrollY === 0) pullStart = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (pullStart > 0) {
      var d = e.touches[0].clientY - pullStart;
      if (d > 60 && !pulling) {
        pulling = true;
        var pi = document.getElementById('pullIndicator');
        if (pi) { pi.textContent = '↓ Release to refresh'; pi.style.height = '30px'; }
      }
    }
  }, { passive: true });
  document.addEventListener('touchend', function () {
    if (pulling) {
      pulling = false;
      pullStart = 0;
      var pi = document.getElementById('pullIndicator');
      if (pi) { pi.textContent = 'Refreshing…'; pi.style.height = '30px'; }
      loadRoutinesAndData().then(function () {
        if (pi) { pi.textContent = ''; pi.style.height = '0'; }
      });
    } else {
      pullStart = 0;
    }
  }, { passive: true });

  // Init
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  loadRoutinesAndData();
})();
