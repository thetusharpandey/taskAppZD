/**
 * Task Timeline API — Google Apps Script backend
 * Spreadsheet tabs are created automatically on first request.
 * Task identity is the immutable UTC Unix timestamp (milliseconds).
 */
const SHEET_NAMES = {
  tasks: 'Tasks',
  connections: 'Connections',
  checklists: 'Checklist'
};
const HEADERS = {
  Tasks: ['timestamp', 'description', 'status', 'last_modified', 'dependent'],
  Connections: ['source_timestamp', 'target_timestamp'],
  Checklist: ['task_timestamp', 'item_id', 'item_order', 'item_text', 'is_checked']
};

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'bootstrap';
    if (action === 'ping') return json_({ success: true, message: 'Task Timeline API ready' });
    if (action !== 'bootstrap') return json_({ success: false, error: 'Unknown GET action.' });
    const ss = spreadsheet_();
    ensureSchema_(ss);
    return json_({ success: true, data: readWorkspace_(ss) });
  } catch (err) {
    return json_({ success: false, error: message_(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!body.action) throw new Error('Missing action.');
    lock.waitLock(15000);
    const ss = spreadsheet_();
    ensureSchema_(ss);
    const result = handleAction_(ss, body.action, body.data || {});
    SpreadsheetApp.flush();
    return json_({ success: true, data: result });
  } catch (err) {
    return json_({ success: false, error: message_(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function spreadsheet_() {
  // Recommended: bind this script to the target Google Spreadsheet.
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Bind this Apps Script project to your task spreadsheet before deploying.');
  return ss;
}

function ensureSchema_(ss) {
  Object.keys(HEADERS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const expected = HEADERS[name];
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, expected.length).setValues([expected]);
      sh.setFrozenRows(1);
    } else {
      const actual = sh.getRange(1, 1, 1, expected.length).getValues()[0].map(String);
      if (expected.some((h, i) => actual[i] !== h)) {
        throw new Error('Unexpected headers in ' + name + '. Expected: ' + expected.join(', '));
      }
    }
  });
}

function readWorkspace_(ss) {
  const tasks = rowsAsObjects_(ss.getSheetByName(SHEET_NAMES.tasks), HEADERS.Tasks)
    .filter(r => r.timestamp !== '' && r.timestamp !== null)
    .map(r => ({ timestamp: Number(r.timestamp), description: String(r.description || ''), status: String(r.status || 'pending'), last_modified: Number(r.last_modified || r.timestamp), dependent: String(r.dependent || '').trim().toLowerCase() }));
  const connections = rowsAsObjects_(ss.getSheetByName(SHEET_NAMES.connections), HEADERS.Connections)
    .filter(r => r.source_timestamp !== '' && r.target_timestamp !== '')
    .map(r => ({ source_timestamp: Number(r.source_timestamp), target_timestamp: Number(r.target_timestamp) }));
  const checklists = rowsAsObjects_(ss.getSheetByName(SHEET_NAMES.checklists), HEADERS.Checklist)
    .filter(r => r.task_timestamp !== '' && r.item_id !== '')
    .map(r => ({ task_timestamp: Number(r.task_timestamp), item_id: String(r.item_id), item_order: Number(r.item_order || 0), item_text: String(r.item_text || ''), is_checked: r.is_checked === true || String(r.is_checked).toUpperCase() === 'TRUE' }));
  return { tasks, connections, checklists };
}

function handleAction_(ss, action, d) {
  const tasks = ss.getSheetByName(SHEET_NAMES.tasks);
  const links = ss.getSheetByName(SHEET_NAMES.connections);
  const checks = ss.getSheetByName(SHEET_NAMES.checklists);

  switch (action) {
    case 'create_task': {
      const description = requiredText_(d.description, 'Task description');
      const dependent = requiredDependent_(d.dependent);
      // Timestamp is generated only by the server and remains the task's primary key.
      let timestamp = Date.now();
      while (findTaskRow_(tasks, timestamp) !== -1) timestamp++;
      tasks.appendRow([timestamp, description, 'pending', timestamp, dependent]);
      return { timestamp, status: 'pending', dependent };
    }
    case 'update_task': {
      const row = requireTaskRow_(tasks, d.timestamp);
      const description = requiredText_(d.description, 'Task description');
      const dependent = requiredDependent_(d.dependent);
      tasks.getRange(row, 2).setValue(description);
      tasks.getRange(row, 4).setValue(Date.now());
      tasks.getRange(row, 5).setValue(dependent);
      return { timestamp: Number(d.timestamp), description, dependent };
    }
    case 'update_status': {
      const row = requireTaskRow_(tasks, d.timestamp);
      const status = String(d.status || '');
      if (status !== 'pending' && status !== 'closed') throw new Error('Status must be pending or closed.');
      if (status === 'closed' && hasUncheckedItems_(checks, d.timestamp)) throw new Error('Complete every checklist item before closing this task.');
      tasks.getRange(row, 3).setValue(status);
      tasks.getRange(row, 4).setValue(Date.now());
      return { timestamp: Number(d.timestamp), status };
    }
    case 'add_checklist_item': {
      const taskRow = requireTaskRow_(tasks, d.timestamp);
      if (String(tasks.getRange(taskRow, 3).getValue()) === 'closed') throw new Error('Reopen this task before adding an unchecked checklist item.');
      const text = requiredText_(d.item_text, 'Checklist item');
      const existing = rowsAsObjects_(checks, HEADERS.Checklist).filter(r => Number(r.task_timestamp) === Number(d.timestamp));
      const order = existing.reduce((m, r) => Math.max(m, Number(r.item_order) || 0), 0) + 1;
      const item_id = Utilities.getUuid();
      checks.appendRow([Number(d.timestamp), item_id, order, text, false]);
      touchTask_(tasks, taskRow);
      return { task_timestamp: Number(d.timestamp), item_id, item_order: order, item_text: text, is_checked: false };
    }
    case 'update_checklist_item': {
      const taskRow = requireTaskRow_(tasks, d.timestamp);
      const itemRow = findChecklistRow_(checks, d.timestamp, d.item_id);
      if (itemRow === -1) throw new Error('Checklist item not found.');
      const currentStatus = String(tasks.getRange(taskRow, 3).getValue());
      const is_checked = Boolean(d.is_checked);
      if (currentStatus === 'closed' && !is_checked) throw new Error('Reopen this task before unchecking an item.');
      const text = d.item_text === undefined ? String(checks.getRange(itemRow, 4).getValue()) : requiredText_(d.item_text, 'Checklist item');
      checks.getRange(itemRow, 4, 1, 2).setValues([[text, is_checked]]);
      touchTask_(tasks, taskRow);
      return { task_timestamp: Number(d.timestamp), item_id: String(d.item_id), item_text: text, is_checked };
    }
    case 'delete_checklist_item': {
      const taskRow = requireTaskRow_(tasks, d.timestamp);
      const itemRow = findChecklistRow_(checks, d.timestamp, d.item_id);
      if (itemRow === -1) throw new Error('Checklist item not found.');
      checks.deleteRow(itemRow);
      touchTask_(tasks, taskRow);
      return { deleted: true, item_id: String(d.item_id) };
    }
    case 'create_connection': {
      const source = Number(d.source_timestamp), target = Number(d.target_timestamp);
      if (!Number.isFinite(source) || !Number.isFinite(target) || source >= target) throw new Error('Connections must point from an older task to a newer task.');
      requireTaskRow_(tasks, source); requireTaskRow_(tasks, target);
      if (findConnectionRow_(links, source, target) !== -1) throw new Error('This connection already exists.');
      links.appendRow([source, target]);
      return { source_timestamp: source, target_timestamp: target };
    }
    case 'delete_connection': {
      const source = Number(d.source_timestamp), target = Number(d.target_timestamp);
      const row = findConnectionRow_(links, source, target);
      if (row === -1) throw new Error('Connection not found.');
      links.deleteRow(row);
      return { deleted: true, source_timestamp: source, target_timestamp: target };
    }
    default:
      throw new Error('Unknown POST action: ' + action);
  }
}

function rowsAsObjects_(sheet, headers) {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const values = sheet.getRange(2, 1, last - 1, headers.length).getValues();
  return values.map(row => headers.reduce((obj, key, i) => (obj[key] = row[i], obj), {}));
}
function findTaskRow_(sheet, timestamp) {
  const last = sheet.getLastRow(); if (last < 2) return -1;
  const values = sheet.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) if (Number(values[i][0]) === Number(timestamp)) return i + 2;
  return -1;
}
function requireTaskRow_(sheet, timestamp) {
  const n = Number(timestamp); if (!Number.isFinite(n)) throw new Error('A valid task timestamp is required.');
  const row = findTaskRow_(sheet, n); if (row === -1) throw new Error('Task not found: ' + timestamp);
  return row;
}
function findChecklistRow_(sheet, timestamp, itemId) {
  const last = sheet.getLastRow(); if (last < 2) return -1;
  const values = sheet.getRange(2, 1, last - 1, 2).getValues();
  for (let i = 0; i < values.length; i++) if (Number(values[i][0]) === Number(timestamp) && String(values[i][1]) === String(itemId)) return i + 2;
  return -1;
}
function findConnectionRow_(sheet, source, target) {
  const last = sheet.getLastRow(); if (last < 2) return -1;
  const values = sheet.getRange(2, 1, last - 1, 2).getValues();
  for (let i = 0; i < values.length; i++) if (Number(values[i][0]) === Number(source) && Number(values[i][1]) === Number(target)) return i + 2;
  return -1;
}
function hasUncheckedItems_(sheet, timestamp) {
  return rowsAsObjects_(sheet, HEADERS.Checklist).some(r => Number(r.task_timestamp) === Number(timestamp) && !(r.is_checked === true || String(r.is_checked).toUpperCase() === 'TRUE'));
}
function touchTask_(sheet, row) { sheet.getRange(row, 4).setValue(Date.now()); }
function requiredText_(value, label) {
  const text = String(value == null ? '' : value).trim();
  if (!text) throw new Error(label + ' cannot be empty.');
  if (text.length > 12000) throw new Error(label + ' is too long.');
  return text;
}
function requiredDependent_(value) {
  const dependent = String(value == null ? '' : value).trim().toLowerCase();
  if (!dependent) throw new Error('Select a dependent.');
  if (dependent.length > 40 || !/^[a-z0-9]+$/.test(dependent)) {
    throw new Error('Dependent must contain letters or numbers only, with no spaces.');
  }
  return dependent;
}
function message_(err) { return err && err.message ? err.message : String(err); }
function json_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
