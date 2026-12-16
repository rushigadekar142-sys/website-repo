/**
 * ANOOPAM STOCK — Google Sheets API
 * Wix-compatible collection contract used by the existing Vercel app.
 *
 * Script Properties:
 *   SPREADSHEET_ID = target spreadsheet ID
 *   API_SECRET     = same secret as Vercel INVENTORY_API_SECRET
 *
 * One sheet per collection; columns: _id | record_json | updated_at
 */

const COLLECTIONS = [
  "Products",
  "Categories",
  "Suppliers",
  "StockBatches",
  "StockMovements",
  "StockImportAudit",
  "AuditLogs"
];
const HEADERS = ["_id", "record_json", "updated_at"];
const MAX_BULK_RECORDS = 500;

function getSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  const ss = id
    ? SpreadsheetApp.openById(id)
    : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Spreadsheet not configured. Set SPREADSHEET_ID in Script Properties.");
  return ss;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function safeEqual_(a, b) {
  a = String(a || "");
  b = String(b || "");
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function verifyToken_(token) {
  const expected = PropertiesService.getScriptProperties().getProperty("API_SECRET");
  if (!expected || !safeEqual_(token, expected)) throw new Error("Unauthorized.");
}

function validateCollection_(name) {
  const collection = String(name || "");
  if (!COLLECTIONS.includes(collection)) throw new Error("Invalid collection: " + collection);
  return collection;
}

function getSheet_(name) {
  const collection = validateCollection_(name);
  const ss = getSpreadsheet_();
  const sheetName = "DB_" + collection;
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) sheet = ss.insertSheet(sheetName);

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  } else {
    const actual = sheet.getRange(1, 1, 1, HEADERS.length).getDisplayValues()[0];
    if (actual.join("|") !== HEADERS.join("|")) {
      throw new Error("Unexpected headers in sheet " + sheetName + ". Expected _id | record_json | updated_at.");
    }
  }
  return sheet;
}

function readRecords_(collection) {
  const sheet = getSheet_(collection);
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const rows = sheet.getRange(2, 1, last - 1, 3).getValues();
  return rows.filter(row => row[0] && row[1]).map((row, index) => {
    let record;
    try {
      record = JSON.parse(String(row[1]));
    } catch (err) {
      throw new Error("Invalid JSON in " + collection + " row " + (index + 2));
    }
    record._id = String(row[0]);
    return record;
  });
}

function findRow_(sheet, id) {
  const last = sheet.getLastRow();
  if (last < 2) return -1;
  const ids = sheet.getRange(2, 1, last - 1, 1).getDisplayValues();
  for (let i = 0; i < ids.length; i++) {
    if (ids[i][0] === String(id)) return i + 2;
  }
  return -1;
}

function writeRecord_(sheet, row, source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    throw new Error("Record must be an object.");
  }
  const record = Object.assign({}, source);
  record._id = String(record._id || Utilities.getUuid());
  const now = new Date().toISOString();
  let previous = null;
  if (row <= sheet.getLastRow()) { try { previous = JSON.parse(String(sheet.getRange(row, 2).getValue() || "null")); } catch (_) {} }
  record.createdAt = record.createdAt || previous?.createdAt || now;
  record.updatedAt = now;
  const updatedAt = now;
  sheet.getRange(row, 1, 1, 3).setValues([[
    record._id,
    JSON.stringify(record),
    updatedAt
  ]]);
  return record;
}

function list_(data) {
  return readRecords_(data.collection);
}

function create_(data) {
  const sheet = getSheet_(data.collection);
  const record = Object.assign({}, data.record || {});
  record._id = String(record._id || Utilities.getUuid());
  if (findRow_(sheet, record._id) !== -1) throw new Error("Record ID already exists: " + record._id);
  return writeRecord_(sheet, sheet.getLastRow() + 1, record);
}

function update_(data) {
  const sheet = getSheet_(data.collection);
  const record = Object.assign({}, data.record || {});
  const id = String(record._id || "");
  if (!id) throw new Error("Record _id is required.");
  const row = findRow_(sheet, id);
  if (row < 0) throw new Error("Record not found: " + id);
  record._id = id;
  return writeRecord_(sheet, row, record);
}

function delete_(data) {
  const sheet = getSheet_(data.collection);
  const id = String(data.id || "");
  if (!id) throw new Error("Record ID is required.");
  const row = findRow_(sheet, id);
  if (row < 0) throw new Error("Record not found: " + id);
  sheet.deleteRow(row);
  return { deleted: true, id: id };
}

function bulkSave_(data) {
  const records = Array.isArray(data.records) ? data.records : [];
  if (records.length > MAX_BULK_RECORDS) {
    throw new Error("Maximum " + MAX_BULK_RECORDS + " records per bulk save.");
  }

  const sheet = getSheet_(data.collection);
  const last = sheet.getLastRow();
  const existingIds = last < 2
    ? []
    : sheet.getRange(2, 1, last - 1, 1).getDisplayValues().map(row => row[0]);
  const rowById = new Map(existingIds.map((id, i) => [id, i + 2]));
  let inserted = 0;
  let updated = 0;

  records.forEach(source => {
    const record = Object.assign({}, source || {});
    record._id = String(record._id || Utilities.getUuid());
    const existingRow = rowById.get(record._id);
    if (existingRow) {
      writeRecord_(sheet, existingRow, record);
      updated++;
    } else {
      const newRow = sheet.getLastRow() + 1;
      writeRecord_(sheet, newRow, record);
      rowById.set(record._id, newRow);
      inserted++;
    }
  });

  SpreadsheetApp.flush();
  return { inserted: inserted, updated: updated, errors: [] };
}

function dispatch_(body) {
  verifyToken_(body.token);
  const data = body.data || {};
  switch (body.action) {
    case "health":
      return {
        status: "online",
        spreadsheet: getSpreadsheet_().getName(),
        collections: COLLECTIONS
      };
    case "collection.list": return list_(data);
    case "collection.create": return create_(data);
    case "collection.update": return update_(data);
    case "collection.delete": return delete_(data);
    case "collection.bulkSave": return bulkSave_(data);
    default: throw new Error("Unknown action: " + String(body.action || ""));
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
    const body = JSON.parse(raw);
    const isWrite = [
      "collection.create",
      "collection.update",
      "collection.delete",
      "collection.bulkSave"
    ].includes(body.action);

    if (isWrite) lock.waitLock(30000);
    const result = dispatch_(body);
    return json_({ success: true, data: result });
  } catch (err) {
    return json_({ success: false, error: err && err.message ? err.message : String(err) });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function doGet() {
  return json_({
    success: true,
    data: { status: "online", message: "Anoopam Stock Sheets API" }
  });
}

/** Run once in the Apps Script editor. This creates missing tabs and preserves existing rows. */
function initializeDatabase() {
  const ss = getSpreadsheet_();
  COLLECTIONS.forEach(name => getSheet_(name));
  return "Created/verified: " + COLLECTIONS.map(name => "DB_" + name).join(", ") + " in " + ss.getName();
}
