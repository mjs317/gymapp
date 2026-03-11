/**
 * Gym App – Google Apps Script backend
 * Deploy as Web app: Execute as "Me", Who has access "Anyone".
 * Paste the Web app URL in the Gym App settings.
 *
 * Sheet structure: see docs/TEMPLATE_STRUCTURE.md
 * Reserved sheet names: Log, Additions, Completion (not routine tabs).
 */

var RESERVED = ['Log', 'Additions', 'Completion'];

function doGet(e) {
  var params = e.parameter || {};
  var action = params.action;
  var out = { error: 'Unknown action' };
  try {
    if (action === 'listRoutines') {
      out = listRoutines_();
    } else if (action === 'getPlan') {
      out = getPlan_(params.routine);
    } else if (action === 'getLog') {
      out = getLog_(params.routine, params.date, params.dateFrom, params.dateTo);
    } else if (action === 'getDayNotes') {
      out = getDayNotes_(params.routine, params.date);
    } else if (action === 'getLastCompleted') {
      out = getLastCompleted_(params.routine);
    }
  } catch (err) {
    out = { error: err.message || 'Server error' };
  }
  return jsonResponse_(out);
}

function doPost(e) {
  var out = { error: 'Invalid request' };
  try {
    var body = e.postData && e.postData.contents ? JSON.parse(e.postData.contents) : {};
    var action = body.action;
    if (action === 'logSet') {
      out = logSet_(body);
    } else if (action === 'logMetcon') {
      out = logMetcon_(body);
    } else if (action === 'logDayNotes') {
      out = logDayNotes_(body);
    } else if (action === 'setDayComplete') {
      out = setDayComplete_(body);
    } else if (action === 'addExercise') {
      out = addExercise_(body);
    } else {
      out = { error: 'Unknown action' };
    }
  } catch (err) {
    out = { error: err.message || 'Server error' };
  }
  return jsonResponse_(out);
}

function jsonResponse_(obj) {
  var output = ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
  return output;
}

function getSpreadsheet_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

/** GET: list routine tab names (exclude Log, Additions, Completion) */
function listRoutines_() {
  var ss = getSpreadsheet_();
  var tabs = ss.getSheets();
  var routines = [];
  for (var i = 0; i < tabs.length; i++) {
    var name = tabs[i].getName();
    if (RESERVED.indexOf(name) === -1) routines.push(name);
  }
  return { routines: routines };
}

/** GET: plan for routine = tab rows + Additions for that routine merged by Day into each Week. */
function getPlan_(routine) {
  if (!routine) return { error: 'routine required' };
  var ss = getSpreadsheet_();
  var tab = ss.getSheetByName(routine);
  if (!tab) return { error: 'Routine not found. Check that the tab name matches.' };
  var planData = tab.getDataRange().getValues();
  if (planData.length < 2) return { plan: [] };
  var headers = planData[0];
  var hasWeek = headers.indexOf('Week') >= 0;
  var hasDay = headers.indexOf('Day') >= 0;
  var hasExercise = headers.indexOf('Exercise') >= 0;
  if (!hasWeek || !hasDay || !hasExercise) {
    return { error: 'Check sheet structure: Plan tab must have columns: Week, Day, Exercise. See template guide.' };
  }
  var planRows = [];
  var weekDaySet = {};
  for (var r = 1; r < planData.length; r++) {
    var row = {};
    for (var c = 0; c < headers.length; c++) row[headers[c]] = planData[r][c];
    planRows.push(row);
    var w = row.Week != null ? row.Week : '';
    var d = row.Day != null ? row.Day : '';
    if (w !== '' && d !== '') weekDaySet[w + '-' + d] = true;
  }
  var addSheet = ss.getSheetByName('Additions');
  if (addSheet) {
    var addData = addSheet.getDataRange().getValues();
    if (addData.length >= 2) {
      var addHeaders = addData[0];
      var ri = addHeaders.indexOf('Routine');
      var di = addHeaders.indexOf('Day');
      for (var ar = 1; ar < addData.length; ar++) {
        if (addData[ar][ri] !== routine) continue;
        var dayVal = addData[ar][di];
        Object.keys(weekDaySet).forEach(function (key) {
          var parts = key.split('-');
          var w = parts[0];
          var d = parts[1];
          if (String(dayVal) !== String(d)) return;
          var arow = {};
          for (var ac = 0; ac < addHeaders.length; ac++) arow[addHeaders[ac]] = addData[ar][ac];
          arow.Week = w;
          arow.Day = dayVal;
          arow._fromAddition = true;
          planRows.push(arow);
        });
      }
    }
  }
  return { plan: planRows };
}

/** GET: log rows. If date provided, filter; else return all for routine (for history). */
function getLog_(routine, date, dateFrom, dateTo) {
  if (!routine) return { error: 'routine required' };
  var ss = getSpreadsheet_();
  var logSheet = ss.getSheetByName('Log');
  if (!logSheet) return { log: [] };
  var data = logSheet.getDataRange().getValues();
  if (data.length < 2) return { log: [] };
  var headers = data[0];
  var ri = headers.indexOf('Routine');
  var di = headers.indexOf('Date');
  var log = [];
  for (var r = 1; r < data.length; r++) {
    if (data[r][ri] !== routine) continue;
    var rowDate = data[r][di];
    if (date && rowDate !== date) continue;
    if (dateFrom && rowDate < dateFrom) continue;
    if (dateTo && rowDate > dateTo) continue;
    var row = {};
    for (var c = 0; c < headers.length; c++) row[headers[c]] = data[r][c];
    log.push(row);
  }
  return { log: log };
}

/** GET: session notes for a date (from Completion) */
function getDayNotes_(routine, date) {
  if (!routine || !date) return { notes: '' };
  var ss = getSpreadsheet_();
  var comp = ss.getSheetByName('Completion');
  if (!comp) return { notes: '' };
  var data = comp.getDataRange().getValues();
  if (data.length < 2) return { notes: '' };
  var headers = data[0];
  var ri = headers.indexOf('Routine');
  var di = headers.indexOf('Date');
  var ni = headers.indexOf('Notes');
  for (var r = data.length - 1; r >= 1; r--) {
    if (data[r][ri] === routine && data[r][di] === date) {
      return { notes: ni >= 0 ? (data[r][ni] || '') : '' };
    }
  }
  return { notes: '' };
}

/** GET: last completed (week, day) for routine. Returns { week: 0, day: 0 } when none so app shows first day. */
function getLastCompleted_(routine) {
  if (!routine) return { error: 'routine required' };
  var ss = getSpreadsheet_();
  var comp = ss.getSheetByName('Completion');
  if (!comp) return { week: 0, day: 0 };
  var data = comp.getDataRange().getValues();
  if (data.length < 2) return { week: 0, day: 0 };
  var headers = data[0];
  var ri = headers.indexOf('Routine');
  var di = headers.indexOf('Date');
  var wi = headers.indexOf('Week');
  var dyi = headers.indexOf('Day');
  var lastDate = '';
  var lastWeek = 0, lastDay = 0;
  for (var r = 1; r < data.length; r++) {
    if (data[r][ri] !== routine) continue;
    var d = data[r][di];
    if (d > lastDate) {
      lastDate = d;
      lastWeek = wi >= 0 ? (data[r][wi] || 0) : 0;
      lastDay = dyi >= 0 ? (data[r][dyi] || 0) : 0;
    }
  }
  return { week: lastWeek, day: lastDay };
}

/** POST: log or update a set */
function logSet_(body) {
  var routine = body.routine, date = body.date, week = body.week, day = body.day;
  var exercise = body.exercise, setNum = body.setNum, weight = body.weight, reps = body.reps;
  if (!routine || !exercise || setNum == null) return { error: 'routine, exercise, setNum required' };
  var ss = getSpreadsheet_();
  var logSheet = ss.getSheetByName('Log');
  if (!logSheet) {
    logSheet = ss.insertSheet('Log');
    logSheet.appendRow(['Routine', 'Week', 'Date', 'Day', 'Exercise', 'Set#', 'Weight', 'Reps', 'MetconScore', 'MetconTime', 'Notes']);
  }
  var data = logSheet.getDataRange().getValues();
  var headers = data[0];
  var ri = headers.indexOf('Routine'), wi = headers.indexOf('Week'), di = headers.indexOf('Date');
  var dyi = headers.indexOf('Day'), ei = headers.indexOf('Exercise'), si = headers.indexOf('Set#');
  var rowIdx = -1;
  for (var r = 1; r < data.length; r++) {
    if (data[r][ri] === routine && String(data[r][di]) === String(date) &&
        Number(data[r][wi]) === Number(week) && Number(data[r][dyi]) === Number(day) &&
        data[r][ei] === exercise && Number(data[r][si]) === Number(setNum)) {
      rowIdx = r + 1;
      break;
    }
  }
  var wiCol = headers.indexOf('Weight'), riCol = headers.indexOf('Reps');
  if (rowIdx > 0) {
    if (wiCol >= 0) logSheet.getRange(rowIdx, wiCol + 1).setValue(weight != null ? weight : '');
    if (riCol >= 0) logSheet.getRange(rowIdx, riCol + 1).setValue(reps != null ? reps : '');
  } else {
    logSheet.appendRow([routine, week || 1, date || '', day || 1, exercise, setNum, weight != null ? weight : '', reps != null ? reps : '', '', '', '']);
  }
  return { ok: true };
}

function getOrCreateLog_(ss) {
  var logSheet = ss.getSheetByName('Log');
  if (!logSheet) {
    logSheet = ss.insertSheet('Log');
    logSheet.appendRow(['Routine', 'Week', 'Date', 'Day', 'Exercise', 'Set#', 'Weight', 'Reps', 'MetconScore', 'MetconTime', 'Notes']);
  }
  return logSheet;
}

/** POST: log metcon result (upsert by routine, date, week, day, exercise, Set#=1) */
function logMetcon_(body) {
  var routine = body.routine, date = body.date, week = body.week, day = body.day;
  var exercise = body.exercise, score = body.score, time = body.time, notes = body.notes;
  if (!routine || !exercise) return { error: 'routine and exercise required' };
  var ss = getSpreadsheet_();
  var logSheet = getOrCreateLog_(ss);
  var data = logSheet.getDataRange().getValues();
  if (data.length < 2) {
    logSheet.appendRow([routine, week || 1, date || '', day || 1, exercise, 1, '', '', score || '', time || '', notes || '']);
    return { ok: true };
  }
  var headers = data[0];
  var ri = headers.indexOf('Routine'), wi = headers.indexOf('Week'), di = headers.indexOf('Date'), dayi = headers.indexOf('Day'), ei = headers.indexOf('Exercise'), si = headers.indexOf('Set#');
  var scorei = headers.indexOf('MetconScore'), timei = headers.indexOf('MetconTime'), notesi = headers.indexOf('Notes');
  for (var r = 1; r < data.length; r++) {
    if (data[r][ri] === routine && String(data[r][di]) === String(date) && Number(data[r][wi]) === Number(week) && Number(data[r][dayi]) === Number(day) && data[r][ei] === exercise && Number(data[r][si]) === 1) {
      if (scorei >= 0) logSheet.getRange(r + 1, scorei + 1).setValue(score != null ? score : '');
      if (timei >= 0) logSheet.getRange(r + 1, timei + 1).setValue(time != null ? time : '');
      if (notesi >= 0) logSheet.getRange(r + 1, notesi + 1).setValue(notes != null ? notes : '');
      return { ok: true };
    }
  }
  logSheet.appendRow([routine, week || 1, date || '', day || 1, exercise, 1, '', '', score || '', time || '', notes || '']);
  return { ok: true };
}

/** POST: save day notes (optional; notes also saved with setDayComplete) */
function logDayNotes_(body) {
  var routine = body.routine, date = body.date, notes = body.notes;
  if (!routine || !date) return { error: 'routine and date required' };
  var comp = getOrCreateCompletion_(getSpreadsheet_());
  var data = comp.getDataRange().getValues();
  var headers = data[0];
  var ri = headers.indexOf('Routine'), di = headers.indexOf('Date'), ni = headers.indexOf('Notes');
  for (var r = 1; r < data.length; r++) {
    if (data[r][ri] === routine && String(data[r][di]) === String(date)) {
      if (ni >= 0) comp.getRange(r + 1, ni + 1).setValue(notes != null ? notes : '');
      return { ok: true };
    }
  }
  comp.appendRow([routine, '', '', date, notes != null ? notes : '']);
  return { ok: true };
}

/** POST: mark day complete and save session notes */
function setDayComplete_(body) {
  var routine = body.routine, week = body.week, day = body.day, date = body.date, notes = body.notes;
  if (!routine || week == null || day == null || !date) return { error: 'routine, week, day, date required' };
  var ss = getSpreadsheet_();
  var comp = getOrCreateCompletion_(ss);
  var data = comp.getDataRange().getValues();
  var headers = data[0];
  var ri = headers.indexOf('Routine'), wi = headers.indexOf('Week'), dyi = headers.indexOf('Day'), di = headers.indexOf('Date'), ni = headers.indexOf('Notes');
  for (var r = 1; r < data.length; r++) {
    if (data[r][ri] === routine && Number(data[r][wi]) === Number(week) && Number(data[r][dyi]) === Number(day) && String(data[r][di]) === String(date)) {
      if (ni >= 0) comp.getRange(r + 1, ni + 1).setValue(notes != null ? notes : '');
      return { ok: true };
    }
  }
  comp.appendRow([routine, week, day, date, notes != null ? notes : '']);
  return { ok: true };
}

function getOrCreateCompletion_(ss) {
  var comp = ss.getSheetByName('Completion');
  if (!comp) {
    comp = ss.insertSheet('Completion');
    comp.appendRow(['Routine', 'Week', 'Day', 'Date', 'Notes']);
  }
  return comp;
}

/** POST: add ad-hoc exercise to Additions (Day only) */
function addExercise_(body) {
  var routine = body.routine, day = body.day, exercise = body.exercise, type = body.type || 'strength';
  var targetSets = body.targetSets, targetReps = body.targetReps, targetWeight = body.targetWeight, notes = body.notes;
  var metconType = body.metconType, metconCap = body.metconCap, metconMovements = body.metconMovements;
  if (!routine || day == null || !exercise) return { error: 'routine, day, exercise required' };
  var ss = getSpreadsheet_();
  var addSheet = ss.getSheetByName('Additions');
  if (!addSheet) {
    addSheet = ss.insertSheet('Additions');
    addSheet.appendRow(['Routine', 'Day', 'Exercise', 'Type', 'Target Sets', 'Target Reps', 'Target Weight', 'Notes', 'Metcon Type', 'Metcon Cap', 'Metcon Movements']);
  }
  addSheet.appendRow([
    routine, day, exercise, type || 'strength',
    targetSets != null ? targetSets : '', targetReps != null ? targetReps : '',
    targetWeight != null ? targetWeight : '', notes != null ? notes : '',
    metconType || '', metconCap || '', metconMovements || ''
  ]);
  return { ok: true };
}
