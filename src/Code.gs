const SPREADSHEET_ID = '<YOUR_SPREADSHEET_ID>';
const FALLBACK_ENGINE_FILE_ID = '<YOUR_ENGINE_FILE_ID>';

function pinOAuthScopes_() {
  SpreadsheetApp.openById('');
  DriveApp.getFileById('');
  DriveApp.getFolderById('');
  DriveApp.createFile('', '');
  UrlFetchApp.fetch('');
  ScriptApp.getProjectTriggers();
  ScriptApp.newTrigger('').timeBased().everyMinutes(1).create();
  Session.getEffectiveUser().getEmail();
  LockService.getScriptLock();
  Utilities.newBlob('');
}

function resolveEngineFileId(ss) {
  const sheet = ss.getSheetByName('Config');
  if (!sheet) return FALLBACK_ENGINE_FILE_ID;
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const [k, v] = rows.at(i);
    if (String(k || '').trim() === 'ENGINE_SCRIPT_FILE_ID' && String(v || '').trim()) return String(v).trim();
  }
  return FALLBACK_ENGINE_FILE_ID;
}

function loadNerenoEngine() {
  const ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);
  const engineId = resolveEngineFileId(ss);
  const file = DriveApp.getFileById(engineId);
  const owner = file.getOwner();
  const effective = Session.getEffectiveUser().getEmail();
  if (owner && effective && owner.getEmail() !== effective) throw new Error('Refusing to load engine script owned by another user.');
  const src = file.getBlob().getDataAsString('UTF-8');
  const tail = '\nreturn { runActiveCells, pollQueuedCells, initializeWorkspaceUI, importIpynbFromDrive, exportNotebookToIpynb };';
  const factory = new Function('SPREADSHEET_ID', src + tail);
  return factory(SPREADSHEET_ID);
}

function runActiveCells() { return loadNerenoEngine().runActiveCells(); }
function pollQueuedCells() { return loadNerenoEngine().pollQueuedCells(); }
function initializeWorkspaceUI() { return loadNerenoEngine().initializeWorkspaceUI(); }
function importIpynbFromDrive() { return loadNerenoEngine().importIpynbFromDrive(); }
function exportNotebookToIpynb() { return loadNerenoEngine().exportNotebookToIpynb(); }
