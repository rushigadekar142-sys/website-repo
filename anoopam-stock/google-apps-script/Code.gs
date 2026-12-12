/**
 * ANOOPAM STOCK — Google Sheets data API
 *
 * Bind this Apps Script project to the target Google Spreadsheet
 * (open the spreadsheet, then Extensions > Apps Script).
 *
 * Script Properties:
 *   API_SECRET = same long random secret as Vercel INVENTORY_API_SECRET
 *
 * Optional:
 *   SPREADSHEET_ID = spreadsheet ID (otherwise uses active bound spreadsheet)
 *
 * Each collection is a sheet with columns: _id | record_json | updated_at
 * This keeps the existing Wix collection record shape intact during migration.
 */

const COLLECTIONS = [
  "Products",
  "Categories",
  "Suppliers",
  "StockBatches",
  "StockMovements",
  "StockImportAudit"
];

const HEADERS = ["_id", "record_json", "updated_at"];

function getSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  const ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("No spreadsheet found. Bind this script to a Google Spreadsheet or set SPREADSHEET_ID.");
  return ss;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function verifyToken_(token) {
  const expected = PropertiesService.getScriptProperties().getProperty("API_SECRET");
  if (!expected || !token || token !== expected) throw new Error("Unauthorized.");
}

function getSheet_(collection) {
  if (!COLLECTIONS.includes(collection)) throw new Error("Invalid collection: " + collection);
  const ss = getSpreadsheet_();
  let sheet = ss.getSheetByName(collection);
  if (!sheet) {
    sheet = ss.insertSheet(collection);
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readRecords_(collection) {
  const sheet = getSheet_(collection);
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const values = sheet.getRange(2, 1, last - 1, 2).getValues();
  return values.filter(row => row[0] && row[1]).map(row => {
    const record = JSON.parse(String(row[1]));
    record._id = record._id || String(row[0]);
    return record;
  });
}

function writeRecord_(sheet, row, record) {
  const now = new Date().toISOString();
  sheet.getRange(row, 1, 1, 3).setValues([[
    String(record._id),
    JSON.stringify(record),
    now
  ]]);
}

function list_(data) {
  return readRecords_(data.collection);
}

function create_(data) {
  const sheet = getSheet_(data.collection);
  const record = Object.assign({}, data.record || {});
  record._id = record._id || Utilities.getUuid();
  const records = readRecords_(data.collection);
  if (records.some(item => item._id === record._id)) throw new Error("Record ID already exists.");
  writeRecord_(sheet, sheet.getLastRow() + 1, record);
  return record;
}

function update_(data) {
  const sheet = getSheet_(data.collection);
  const id = String(data.record && data.record._id || "");
  if (!id) throw new Error("Record _id is required.");
  const last = sheet.getLastRow();
  if (last < 2) throw new Error("Record not found.");
  const ids = sheet.getRange(2, 1, last - 1, 1).getValues().flat().map(String);
  const index = ids.indexOf(id);
  if (index < 0) throw new Error("Record not found: " + id);
  const record = Object.assign({}, data.record);
  writeRecord_(sheet, index + 2, record);
  return record;
}

function delete_(data) {
  const sheet = getSheet_(data.collection);
  const id = String(data.id || "");
  if (!id) throw new Error("Record ID is required.");
  const last = sheet.getLastRow();
  if (last < 2) throw new Error("Record not found.");
  const ids = sheet.getRange(2, 1, last - 1, 1).getValues().flat().map(String);
  const index = ids.indexOf(id);
  if (index < 0) throw new Error("Record not found: " + id);
  sheet.deleteRow(index + 2);
  return { deleted: true, id };
}

function bulkSave_(data) {
  const sheet = getSheet_(data.collection);
  const records = Array.isArray(data.records) ? data.records : [];
  if (records.length > 500) throw new Error("Maximum 500 records per bulk save.");
  const last = sheet.getLastRow();
  const ids = last < 2 ? [] : sheet.getRange(2, 1, last - 1, 1).getValues().flat().map(String);
  const rowById = new Map(ids.map((id, i) => [id, i + 2]));
  let inserted = 0;
  let updated = 0;

  records.forEach(source => {
    const record = Object.assign({}, source || {});
    record._id = record._id || Utilities.getUuid();
    const row = rowById.get(String(record._id));
    if (row) {
      writeRecord_(sheet, row, record);
      updated++;
    } else {
      writeRecord_(sheet, sheet.getLastRow() + 1, record);
      rowById.set(String(record._id), sheet.getLastRow());
      inserted++;
    }
  });
  return { inserted, updated, errors: [] };
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse(e && e.postData && e.postData.contents || "{}");
    verifyToken_(body.token);
    lock.waitLock(20000);

    const data = body.data || {};
    let result;
    switch (body.action) {
      case "health":
        result = { status: "online", spreadsheet: getSpreadsheet_().getName(), collections: COLLECTIONS };
        break;
      case "collection.list": result = list_(data); break;
      case "collection.create": result = create_(data); break;
      case "collection.update": result = update_(data); break;
      case "collection.delete": result = delete_(data); break;
      case "collection.bulkSave": result = bulkSave_(data); break;
      default: throw new Error("Unknown action.");
    }
    return json_({ success: true, data: result });
  } catch (error) {
    return json_({ success: false, error: error.message || String(error) });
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

/** Run once from the Apps Script editor to create the six collection tabs. */
function initializeDatabase() {
  const ss = getSpreadsheet_();
  COLLECTIONS.forEach(name => {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
      sheet.setFrozenRows(1);
    }
  });
  return "Created/verified: " + COLLECTIONS.join(", ");
}
