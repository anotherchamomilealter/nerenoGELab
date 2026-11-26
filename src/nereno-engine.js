const SHEET_NAMES = { NOTEBOOK: 'Notebook', FILES: 'Workspace_Files', CONFIG: 'Config' };
const DEFAULT_SECRETS_FILE_ID = '<YOUR_SECRETS_FILE_ID>';
const DEFAULT_QUEUE_FILE_ID = '<YOUR_QUEUE_FILE_ID>';
const DEFAULT_EXPORT_FOLDER_ID = '<YOUR_WORKSPACE_FOLDER_ID>';
const MAX_CELL_CHARS = 49000;
const MAX_OVERFLOW_CHUNKS = 3;
const SECRET_CONFIG_KEYS = ['COLAB_BEARER_TOKEN', 'GITHUB_PAT'];

const LANG_ALIASES = {
  rs: 'rust', cargo: 'rust', golang: 'go', 'c++': 'cpp', cxx: 'cpp', 'g++': 'cpp',
  gcc: 'c', c17: 'c', jdk: 'java', openjdk: 'java', sqlite: 'sql', sqlite3: 'sql',
  sh: 'bash', shell: 'bash', zsh: 'bash', jl: 'julia', rlang: 'r',
  svelte: 'sveltekit', kit: 'sveltekit', ts: 'typescript', mts: 'typescript',
  node: 'nodejs', mjs: 'nodejs', cjs: 'nodejs', js: 'javascript', v8: 'javascript',
  py: 'python', python3: 'python', md: 'markdown'
};

const KERNEL_SPECS = {
  rust: { name: 'rust', display_name: 'Rust', language: 'rust', ext: '.rs' },
  go: { name: 'go', display_name: 'Go', language: 'go', ext: '.go' },
  cpp: { name: 'cpp', display_name: 'C++20', language: 'cpp', ext: '.cpp' },
  c: { name: 'c', display_name: 'C17', language: 'c', ext: '.c' },
  java: { name: 'java', display_name: 'Java', language: 'java', ext: '.java' },
  sql: { name: 'sql', display_name: 'SQLite 3', language: 'sql', ext: '.sql' },
  bash: { name: 'bash', display_name: 'Bash', language: 'bash', ext: '.sh' },
  julia: { name: 'julia-1.10', display_name: 'Julia', language: 'julia', ext: '.jl' },
  r: { name: 'ir', display_name: 'R', language: 'R', ext: '.R' },
  sveltekit: { name: 'sveltekit', display_name: 'SvelteKit 3 / Svelte 5', language: 'typescript', ext: '.ts' },
  typescript: { name: 'tslab', display_name: 'TypeScript', language: 'typescript', ext: '.ts' },
  nodejs: { name: 'javascript', display_name: 'Node.js', language: 'javascript', ext: '.mjs' },
  javascript: { name: 'javascript', display_name: 'JavaScript (V8 / Node)', language: 'javascript', ext: '.js' },
  python: { name: 'python3', display_name: 'Python 3', language: 'python', ext: '.py' }
};

const SUPPORTED_LANGUAGES = Object.keys(KERNEL_SPECS).concat(['markdown']);
const SUPPORTED_SCOPES = ['colab', 'preamble', 'v8', 'route', 'component', 'module', 'doc'];

function normalizeLanguage(raw) {
  const key = String(raw || 'python').trim().toLowerCase();
  return LANG_ALIASES[key] || key;
}

function getWorkbook() {
  return SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);
}

function clearNotebookRows(sheet) {
  const last = sheet.getLastRow();
  if (last >= 2) {
    sheet.insertRowAfter(last);
    sheet.deleteRows(2, last - 1);
  }
}

function ensureQueuePollerInstalled() {
  const exists = ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'pollQueuedCells');
  if (!exists) ScriptApp.newTrigger('pollQueuedCells').timeBased().everyMinutes(1).create();
}

function verifyDriveOwner(file, label) {
  const owner = file.getOwner();
  const effective = Session.getEffectiveUser().getEmail();
  if (owner && effective && owner.getEmail() !== effective) {
    throw new Error('SECURITY BLOCK: ' + label + ' owner mismatch.');
  }
}

function loadSecretsFromDrive(ss, config) {
  const empty = { COLAB_BEARER_TOKEN: '', GITHUB_PAT: '' };
  const fileId = String(config.SECRETS_FILE_ID || DEFAULT_SECRETS_FILE_ID).trim();
  if (!fileId || fileId.indexOf('<YOUR_') === 0) return empty;
  try {
    const file = DriveApp.getFileById(fileId);
    verifyDriveOwner(file, 'Secrets vault');
    const parsed = JSON.parse(file.getBlob().getDataAsString('UTF-8') || '{}');
    const merged = { ...empty, ...parsed };
    const cfgSheet = ss.getSheetByName(SHEET_NAMES.CONFIG);
    if (cfgSheet) {
      const rows = cfgSheet.getDataRange().getValues();
      let migrated = false;
      for (let i = 1; i < rows.length; i++) {
        const [kRaw, vRaw] = rows.at(i);
        const key = String(kRaw || '').trim();
        const val = String(vRaw || '').trim();
        if (SECRET_CONFIG_KEYS.includes(key) && val) {
          merged[key] = val;
          cfgSheet.getRange(i + 1, 2).setValue('');
          migrated = true;
        }
      }
      if (migrated) file.setContent(JSON.stringify(merged, null, 2));
    }
    return merged;
  } catch (_) {
    return empty;
  }
}

function escapeFormulaPrefix(str) {
  const s = String(str || '');
  return ['=', '+', '-', '@'].includes(s.charAt(0)) ? "'" + s : s;
}

function truncateCell(str) {
  const s = String(str || '');
  const clipped = s.length > MAX_CELL_CHARS ? s.slice(0, MAX_CELL_CHARS) + '\n...[overflow in Col L+]' : s;
  return escapeFormulaPrefix(clipped);
}

function splitOverflowChunks(str) {
  const s = String(str || '');
  const chunks = [];
  for (let idx = 1; idx <= MAX_OVERFLOW_CHUNKS; idx++) {
    const start = idx * MAX_CELL_CHARS;
    chunks.push(start >= s.length ? '' : escapeFormulaPrefix(s.slice(start, start + MAX_CELL_CHARS)));
  }
  return chunks;
}

function writeCellOutcome(sheet, rowNumber, status, durationMs, stdout, stderr) {
  const rowValues = [status, durationMs, truncateCell(stdout), truncateCell(stderr), ...splitOverflowChunks(stdout)];
  sheet.getRange(rowNumber, 8, 1, rowValues.length).setValues([rowValues]);
}

function refreshNotebookInterface(ss, resetActiveRows) {
  const workbook = ss || getWorkbook();
  const config = parseConfig(workbook);
  loadSecretsFromDrive(workbook, config);
  [SHEET_NAMES.NOTEBOOK, SHEET_NAMES.FILES, SHEET_NAMES.CONFIG].forEach((tabName) => {
    const tab = workbook.getSheetByName(tabName);
    if (!tab) return;
    const maxCol = Math.max(tab.getLastColumn(), 3);
    tab.setFrozenRows(1);
    tab.setRowHeight(1, 32);
    tab.getRange(1, 1, 1, maxCol).setBackground('#0f172a').setFontColor('#f8fafc').setFontFamily('JetBrains Mono').setFontSize(10).setFontWeight('bold').setVerticalAlignment('middle');
    const dataRows = tab.getLastRow() - 1;
    if (dataRows > 0 && tabName !== SHEET_NAMES.NOTEBOOK) {
      tab.getRange(2, 1, dataRows, maxCol).setFontFamily('JetBrains Mono').setFontSize(9).setFontWeight('normal').setVerticalAlignment('top').setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);
    }
  });
  const sheet = workbook.getSheetByName(SHEET_NAMES.NOTEBOOK);
  sheet.setFrozenColumns(1);
  const colabLive = Boolean(config.COLAB_TUNNEL_URL);
  sheet.getRange(1, 8).setValue(colabLive ? 'Status [COLAB LIVE]' : 'Status [COLAB OFFLINE]').setFontColor(colabLive ? '#4ade80' : '#fbbf24');
  [75, 70, 95, 110, 120, 240, 500, 145, 110, 400, 360].forEach((px, idx) => sheet.setColumnWidth(idx + 1, px));
  const actualLastRow = sheet.getLastRow();
  if (actualLastRow < 2) { sheet.clearConditionalFormatRules(); SpreadsheetApp.flush(); return; }
  const count = actualLastRow - 1;
  const fullGrid = sheet.getRange(2, 1, count, 11);
  fullGrid.setFontFamily('JetBrains Mono').setFontSize(10).setFontWeight('normal').setFontColor('#0f172a').setBackground('#ffffff').setVerticalAlignment('top').setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP).setBorder(true, true, true, true, true, true, '#e2e8f0', SpreadsheetApp.BorderStyle.SOLID);
  sheet.getRange(2, 6, count, 2).setNumberFormat('@');
  sheet.getRange(2, 10, count, 2 + MAX_OVERFLOW_CHUNKS).setNumberFormat('@');
  sheet.getRange(2, 1, count, 1).setFontWeight('bold').setHorizontalAlignment('center');
  sheet.getRange(2, 2, count, 1).insertCheckboxes().setHorizontalAlignment('center');
  sheet.getRange(2, 7, count, 1).setBackground('#f8fafc');
  sheet.getRange(2, 8, count, 1).setFontWeight('bold').setHorizontalAlignment('center');
  sheet.getRange(2, 9, count, 1).setHorizontalAlignment('right');
  sheet.getRange(2, 3, count, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['code', 'markdown'], true).setAllowInvalid(true).build());
  sheet.getRange(2, 4, count, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(SUPPORTED_LANGUAGES, true).setAllowInvalid(true).build());
  sheet.getRange(2, 5, count, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(SUPPORTED_SCOPES, true).setAllowInvalid(true).build());
  const statusRange = sheet.getRange(2, 8, count, 1);
  const stderrRange = sheet.getRange(2, 11, count, 1);
  const rules = [
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('ERR').setBackground('#fecdd3').setFontColor('#991b1b').setRanges([statusRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('OK').setBackground('#dcfce7').setFontColor('#166534').setRanges([statusRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('RUNNING').setBackground('#dbeafe').setFontColor('#1e40af').setRanges([statusRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('QUEUE').setBackground('#fef3c7').setFontColor('#92400e').setRanges([statusRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('DOC').setBackground('#e2e8f0').setFontColor('#334155').setRanges([statusRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$H2="ERR"').setBackground('#ffe4e6').setFontColor('#9f1239').setRanges([stderrRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=AND($H2="OK", LEN(TRIM($K2))>0)').setBackground('#fefce8').setFontColor('#854d0e').setRanges([stderrRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$H2="ERR"').setBackground('#fff1f2').setRanges([fullGrid]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$C2="markdown"').setBackground('#f1f5f9').setFontColor('#334155').setRanges([fullGrid]).build()
  ];
  sheet.clearConditionalFormatRules();
  sheet.setConditionalFormatRules(rules);
  if (resetActiveRows) {
    const values = sheet.getDataRange().getValues();
    for (let i = 1; i < values.length; i++) {
      const cell = parseCellRow(values.at(i), i + 1);
      if (cell.kind !== 'markdown' && cell.run) writeCellOutcome(sheet, i + 1, 'QUEUE', 0, '', '');
    }
  }
  SpreadsheetApp.flush();
}

function initializeWorkspaceUI() { ensureQueuePollerInstalled(); refreshNotebookInterface(getWorkbook(), false); }

function parseConfig(ss) {
  const defaults = { COLAB_TUNNEL_URL: '', ENGINE_SCRIPT_FILE_ID: '', SECRETS_FILE_ID: DEFAULT_SECRETS_FILE_ID, QUEUE_FILE_ID: DEFAULT_QUEUE_FILE_ID, IPYNB_DRIVE_FOLDER_ID: DEFAULT_EXPORT_FOLDER_ID, IPYNB_IMPORT_FILE_ID: '', LAST_EXPORTED_IPYNB_URL: '', GITHUB_REPO: '', LAST_BATCH_ID: '', LAST_BATCH_STATUS: '' };
  const sheet = ss.getSheetByName(SHEET_NAMES.CONFIG);
  if (!sheet) return defaults;
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const [kRaw, vRaw] = rows.at(i);
    const k = String(kRaw || '').trim();
    if (k) defaults[k] = String(vRaw ?? '').trim();
  }
  return defaults;
}

function setConfigValue(ss, targetKey, newValue) {
  const sheet = ss.getSheetByName(SHEET_NAMES.CONFIG);
  if (!sheet) return;
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const [kRaw] = rows.at(i);
    if (String(kRaw || '').trim() === targetKey) { sheet.getRange(i + 1, 2).setNumberFormat('@').setValue(escapeFormulaPrefix(newValue)); return; }
  }
  sheet.appendRow([targetKey, escapeFormulaPrefix(newValue), '']);
}

function parseWorkspaceFiles(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.FILES);
  if (!sheet) return [];
  const rows = sheet.getDataRange().getValues();
  const list = [];
  for (let i = 1; i < rows.length; i++) {
    const [pathRaw, langRaw, bundleRaw, , contentRaw] = rows.at(i);
    const path = String(pathRaw || '').trim();
    const bundle = bundleRaw === true || String(bundleRaw).toUpperCase() === 'TRUE';
    if (path && bundle) list.push({ path, lang: normalizeLanguage(langRaw || ''), content: String(contentRaw || '') });
  }
  return list;
}

function parseCellRow(row, rowNumber) {
  const [idRaw, runRaw, kindRaw, langRaw, scopeRaw, stdinRaw, codeRaw, statusRaw, durRaw, stdoutRaw, stderrRaw] = row;
  const extraChunks = row.slice(11, 11 + MAX_OVERFLOW_CHUNKS).map((x) => String(x || '')).join('');
  const baseStdout = String(stdoutRaw || '');
  const marker = '\n...[overflow in Col L+]';
  const fullStdout = extraChunks ? (baseStdout.endsWith(marker) ? baseStdout.slice(0, -marker.length) : baseStdout) + extraChunks : baseStdout;
  const normLang = normalizeLanguage(langRaw || 'python');
  return { rowNumber, id: String(idRaw || 'r' + rowNumber).trim(), run: runRaw === true || String(runRaw).toUpperCase() === 'TRUE', kind: String(kindRaw || 'code').trim().toLowerCase(), lang: normLang, scope: String(scopeRaw || (normLang === 'javascript' ? 'v8' : 'colab')).trim().toLowerCase(), stdin: String(stdinRaw || ''), code: String(codeRaw || ''), status: String(statusRaw || ''), durationMs: Number(durRaw || 0), stdout: fullStdout, stderr: String(stderrRaw || '') };
}

function resolveDriveMacro(fileIdRaw, mode, config) {
  const fileId = String(fileIdRaw || '').trim();
  if (!fileId) return '';
  const secretId = String((config && config.SECRETS_FILE_ID) || DEFAULT_SECRETS_FILE_ID).trim();
  if (fileId === secretId || fileId === DEFAULT_SECRETS_FILE_ID) throw new Error('SECURITY BLOCK: Drive macro cannot read SECRETS_FILE_ID.');
  const file = DriveApp.getFileById(fileId);
  verifyDriveOwner(file, 'Drive macro target');
  const blob = file.getBlob();
  return mode === 'B64' ? Utilities.base64Encode(blob.getBytes()) : blob.getDataAsString('UTF-8');
}

function interpolateMacros(text, outputsById, config) {
  const withOut = String(text || '').replace(/\{\{OUT_([a-zA-Z0-9_-]+)\}\}/g, (_, id) => Object.prototype.hasOwnProperty.call(outputsById, id) ? outputsById[id] : '');
  return withOut.replace(/\{\{DRIVE_(B64|UTF8)_([a-zA-Z0-9_-]+)\}\}/g, (_, mode, fileId) => resolveDriveMacro(fileId, mode, config));
}

function runV8JavaScript(code, stdin, secrets) {
  const logs = [];
  const capture = (...args) => logs.push(args.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
  const sandboxConsole = { log: capture, info: capture, warn: capture, error: capture };
  const publishHelper = (folderId, repoSlug, branch, msg) => pushDriveFolderToGitHub(folderId, repoSlug, branch, msg, secrets);
  const fn = new Function('console', 'STDIN', 'NERENO_GITHUB_PUSH', code);
  const ret = fn(sandboxConsole, stdin, publishHelper);
  if (ret !== undefined) logs.push(typeof ret === 'string' ? ret : JSON.stringify(ret));
  return { status: 'OK', stdout: logs.join('\n'), stderr: '' };
}

function runColabEndpoint(cell, config, secrets, files) {
  const tunnelUrl = String(config.COLAB_TUNNEL_URL || '').trim();
  if (!tunnelUrl) return { status: 'ERR', stdout: '', stderr: 'COLAB OFFLINE: COLAB_TUNNEL_URL is empty. Open colab/nerenoGELab_Backend.ipynb in Google Colab and run Cells 1 through 3.' };
  const token = String((secrets && secrets.COLAB_BEARER_TOKEN) || '').trim();
  if (!token) return { status: 'ERR', stdout: '', stderr: 'COLAB AUTH MISSING: COLAB_BEARER_TOKEN in nereno-secrets.json is empty. Re-run Cell 3 in Google Colab.' };
  const relevantFiles = files.filter((f) => {
    if (cell.lang === 'sveltekit' || cell.lang === 'typescript') return f.lang === 'typescript' || f.path.endsWith('.ts');
    if (cell.lang === 'cpp' || cell.lang === 'c') return f.lang === 'cpp' || f.lang === 'c' || /\.(c|cc|cpp|h|hpp)$/.test(f.path);
    return f.lang === cell.lang;
  }).map((f) => ({ path: f.path, content: f.content }));
  const resp = UrlFetchApp.fetch(tunnelUrl, { method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + token }, payload: JSON.stringify({ lang: cell.lang, scope: cell.scope, code: cell.code, stdin: cell.stdin || '', files: relevantFiles }), muteHttpExceptions: true });
  const httpCode = resp.getResponseCode();
  if (httpCode === 530 || httpCode === 502 || httpCode === 404) return { status: 'ERR', stdout: '', stderr: 'COLAB TUNNEL DISCONNECTED (HTTP ' + httpCode + '): Re-run Cells 1 through 3 in colab/nerenoGELab_Backend.ipynb.' };
  if (httpCode !== 200) return { status: 'ERR', stdout: '', stderr: 'Colab HTTP ' + httpCode + ': ' + resp.getContentText() };
  const data = JSON.parse(resp.getContentText() || '{}');
  return { status: data.status === 'OK' ? 'OK' : 'ERR', stdout: String(data.stdout || ''), stderr: String(data.stderr || '') };
}

function executeCell(cell, ctx, config, secrets, files) {
  const started = Date.now();
  if (!cell.code.trim()) return { status: 'SKIP', durationMs: 0, stdout: '', stderr: 'Empty source cell.' };
  if (!Object.prototype.hasOwnProperty.call(KERNEL_SPECS, cell.lang)) return { status: 'ERR', durationMs: 0, stdout: '', stderr: 'Unsupported language: ' + cell.lang };
  let stdin = ''; let rawCode = '';
  try { stdin = interpolateMacros(cell.stdin, ctx.outputsById, config); rawCode = interpolateMacros(cell.code, ctx.outputsById, config); } catch (e) { return { status: 'ERR', durationMs: Date.now() - started, stdout: '', stderr: String(e.message || e) }; }
  const preamble = ctx.preamblesByLang[cell.lang] || '';
  const mergedCode = preamble && cell.scope !== 'preamble' ? preamble + '\n' + rawCode : rawCode;
  try {
    const res = cell.lang === 'javascript' && cell.scope === 'v8' ? runV8JavaScript(mergedCode, stdin, secrets) : runColabEndpoint({ ...cell, stdin, code: mergedCode }, config, secrets, files);
    return { status: res.status, durationMs: Date.now() - started, stdout: String(res.stdout || ''), stderr: String(res.stderr || '') };
  } catch (err) { return { status: 'ERR', durationMs: Date.now() - started, stdout: '', stderr: String((err && err.stack) || err) }; }
}

function ingestDriveQueue(ss, sheet, config) {
  const queueId = String((config && config.QUEUE_FILE_ID) || DEFAULT_QUEUE_FILE_ID).trim();
  if (!queueId || queueId.indexOf('<YOUR_') === 0) return '';
  let raw = '';
  try { const file = DriveApp.getFileById(queueId); verifyDriveOwner(file, 'Queue file'); raw = file.getBlob().getDataAsString('UTF-8').trim(); } catch (err) { setConfigValue(ss, 'LAST_BATCH_STATUS', 'ERR_QUEUE_READ: ' + String(err)); return ''; }
  if (!raw) return '';
  let job; try { job = JSON.parse(raw); } catch (err) { setConfigValue(ss, 'LAST_BATCH_STATUS', 'ERR_QUEUE_JSON: ' + String(err)); return ''; }
  const batchId = String(job.batchId || '').trim();
  if (!batchId || batchId === String(config.LAST_BATCH_ID || '').trim()) return '';
  setConfigValue(ss, 'LAST_BATCH_ID', batchId);
  setConfigValue(ss, 'LAST_BATCH_STATUS', 'INGESTING (' + batchId + ')');
  if (Array.isArray(job.workspaceFiles)) {
    const filesSheet = ss.getSheetByName(SHEET_NAMES.FILES);
    if (filesSheet) {
      if (filesSheet.getLastRow() > 1) { filesSheet.insertRowAfter(filesSheet.getLastRow()); filesSheet.deleteRows(2, filesSheet.getLastRow() - 1); }
      if (job.workspaceFiles.length > 0) {
        const fileRows = job.workspaceFiles.map((wf) => [escapeFormulaPrefix(String(wf.path || '')), escapeFormulaPrefix(normalizeLanguage(wf.language || 'typescript')), wf.bundle !== false, escapeFormulaPrefix(String(wf.description || '')), truncateCell(String(wf.content || ''))]);
        filesSheet.getRange(2, 1, fileRows.length, 5).setValues(fileRows);
      }
    }
  }
  if (job.resetNotebook) clearNotebookRows(sheet);
  const cells = Array.isArray(job.cells) ? job.cells : [];
  if (cells.length === 0) { refreshNotebookInterface(ss, false); setConfigValue(ss, 'LAST_BATCH_STATUS', 'RESET_DONE (' + batchId + ')'); SpreadsheetApp.flush(); return ''; }
  const startRow = job.resetNotebook ? 2 : Math.max(sheet.getLastRow() + 1, 2);
  sheet.getRange(startRow, 6, cells.length, 2).setNumberFormat('@');
  const rows = cells.map((c, idx) => {
    const kind = String(c.cellType || 'code').trim().toLowerCase();
    const active = c.run !== false;
    const normLang = normalizeLanguage(c.language || 'python');
    const defaultScope = normLang === 'javascript' ? 'v8' : 'colab';
    const status = String(c.status || (kind === 'markdown' ? 'DOC' : active ? 'QUEUE' : 'SKIP')).trim().toUpperCase();
    return [escapeFormulaPrefix(String(c.id || 'q' + (idx + 1))), active, kind, escapeFormulaPrefix(normLang), escapeFormulaPrefix(String(c.scope || defaultScope).trim().toLowerCase()), truncateCell(String(c.stdin || '')), truncateCell(String(c.code || '')), status, 0, '', ''];
  });
  sheet.getRange(startRow, 1, rows.length, 11).setValues(rows);
  SpreadsheetApp.flush();
  return batchId;
}

function runActiveCells() {
  ensureQueuePollerInstalled();
  const ss = getWorkbook();
  refreshNotebookInterface(ss, true);
  const sheet = ss.getSheetByName(SHEET_NAMES.NOTEBOOK);
  const config = parseConfig(ss);
  const secrets = loadSecretsFromDrive(ss, config);
  const files = parseWorkspaceFiles(ss);
  const values = sheet.getDataRange().getValues();
  const ctx = { outputsById: {}, preamblesByLang: {} };
  for (let i = 1; i < values.length; i++) {
    const rowNumber = i + 1; const cell = parseCellRow(values.at(i), rowNumber);
    if (cell.kind === 'markdown') { writeCellOutcome(sheet, rowNumber, 'DOC', 0, cell.code, ''); continue; }
    if (!cell.run) { if (cell.stdout) ctx.outputsById[cell.id] = cell.stdout; continue; }
    writeCellOutcome(sheet, rowNumber, 'RUNNING', 0, '', ''); SpreadsheetApp.flush();
    const res = executeCell(cell, ctx, config, secrets, files);
    if (res.status === 'OK') { ctx.outputsById[cell.id] = res.stdout.trim(); if (cell.scope === 'preamble') { const prev = ctx.preamblesByLang[cell.lang] || ''; ctx.preamblesByLang[cell.lang] = prev ? prev + '\n' + cell.code : cell.code; } }
    writeCellOutcome(sheet, rowNumber, res.status, res.durationMs, res.stdout, res.stderr); SpreadsheetApp.flush();
  }
}

function pollQueuedCells() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const ss = getWorkbook(); const sheet = ss.getSheetByName(SHEET_NAMES.NOTEBOOK);
    const activeBatchId = ingestDriveQueue(ss, sheet, parseConfig(ss));
    const values = sheet.getDataRange().getValues();
    let hasReset = false; let hasQueued = false;
    for (let i = 1; i < values.length; i++) {
      const row = values.at(i); const run = row.at(1) === true || String(row.at(1)).toUpperCase() === 'TRUE';
      const status = String(row.at(7) || '').trim().toUpperCase();
      if (status === 'RESET') { hasReset = true; break; }
      if (run && status === 'QUEUE') hasQueued = true;
    }
    if (hasReset) { clearNotebookRows(sheet); refreshNotebookInterface(ss, false); if (activeBatchId) setConfigValue(ss, 'LAST_BATCH_STATUS', 'RESET_DONE (' + activeBatchId + ')'); return; }
    if (!hasQueued) return;
    refreshNotebookInterface(ss, false);
    const config = parseConfig(ss); const secrets = loadSecretsFromDrive(ss, config); const files = parseWorkspaceFiles(ss);
    const ctx = { outputsById: {}, preamblesByLang: {} };
    if (activeBatchId) { setConfigValue(ss, 'LAST_BATCH_STATUS', 'RUNNING (' + activeBatchId + ')'); SpreadsheetApp.flush(); }
    let ranCount = 0; let errCount = 0;
    for (let i = 1; i < values.length; i++) {
      const cell = parseCellRow(values.at(i), i + 1);
      if (cell.kind === 'markdown') continue;
      if (cell.scope === 'preamble') { const prev = ctx.preamblesByLang[cell.lang] || ''; ctx.preamblesByLang[cell.lang] = prev ? prev + '\n' + cell.code : cell.code; }
      if (!cell.run || cell.status.toUpperCase() !== 'QUEUE') { if (cell.stdout) ctx.outputsById[cell.id] = cell.stdout.trim(); continue; }
      writeCellOutcome(sheet, i + 1, 'RUNNING', 0, '', ''); SpreadsheetApp.flush();
      const res = executeCell(cell, ctx, config, secrets, files); ranCount += 1;
      if (res.status === 'OK') ctx.outputsById[cell.id] = res.stdout.trim(); else errCount += 1;
      writeCellOutcome(sheet, i + 1, res.status, res.durationMs, res.stdout, res.stderr); SpreadsheetApp.flush();
    }
    if (ranCount > 0) { const tag = activeBatchId || 'manual'; setConfigValue(ss, 'LAST_BATCH_STATUS', errCount === 0 ? 'OK (' + tag + ': ' + ranCount + ' passed)' : 'ERR (' + tag + ': ' + errCount + ' failed)'); SpreadsheetApp.flush(); }
  } finally { lock.releaseLock(); }
}

function pushDriveFolderToGitHub(folderId, repoSlug, branchName, commitMessage, secretsOverride) {
  const ss = getWorkbook(); const config = parseConfig(ss); const secrets = secretsOverride || loadSecretsFromDrive(ss, config);
  const pat = String(secrets.GITHUB_PAT || '').trim(); if (!pat) throw new Error('GITHUB_PAT is missing in nereno-secrets.json.');
  const repo = String(repoSlug || config.GITHUB_REPO || '').trim(); if (!repo || repo.indexOf('/') === -1) throw new Error('Provide repoSlug as owner/repo.');
  const branch = String(branchName || 'main').trim();
  const ghFetch = (method, path, bodyObj) => {
    const opts = { method, headers: { Authorization: 'Bearer ' + pat, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'nerenoGELab-Publisher' }, muteHttpExceptions: true };
    if (bodyObj !== undefined) { opts.contentType = 'application/json'; opts.payload = JSON.stringify(bodyObj); }
    const r = UrlFetchApp.fetch('https://api.github.com' + path, opts);
    return { code: r.getResponseCode(), data: JSON.parse(r.getContentText() || '{}') };
  };
  if (ghFetch('get', '/repos/' + repo).code === 404) {
    const created = ghFetch('post', '/user/repos', { name: repo.split('/').at(1), private: false, auto_init: true, description: 'nerenoGELab: Zero-counterparty Colab polyglot runner' });
    if (created.code >= 300) throw new Error('GitHub create failed HTTP ' + created.code); Utilities.sleep(1500);
  }
  const collected = [];
  const walk = (folder, prefix) => {
    const fIter = folder.getFiles(); while (fIter.hasNext()) { const f = fIter.next(); collected.push({ path: prefix ? prefix + '/' + f.getName() : f.getName(), b64: Utilities.base64Encode(f.getBlob().getBytes()) }); }
    const dIter = folder.getFolders(); while (dIter.hasNext()) { const sub = dIter.next(); walk(sub, prefix ? prefix + '/' + sub.getName() : sub.getName()); }
  };
  walk(DriveApp.getFolderById(folderId), '');
  const refRes = ghFetch('get', '/repos/' + repo + '/git/ref/heads/' + branch);
  const parentSha = refRes.code === 200 && refRes.data.object ? refRes.data.object.sha : '';
  const treeItems = collected.map((entry) => { const b = ghFetch('post', '/repos/' + repo + '/git/blobs', { content: entry.b64, encoding: 'base64' }); if (b.code >= 300) throw new Error('Blob failed: ' + entry.path); return { path: entry.path, mode: '100644', type: 'blob', sha: b.data.sha }; });
  const treeRes = ghFetch('post', '/repos/' + repo + '/git/trees', parentSha ? { base_tree: parentSha, tree: treeItems } : { tree: treeItems });
  const commitRes = ghFetch('post', '/repos/' + repo + '/git/commits', { message: commitMessage || 'Update nerenoGELab', tree: treeRes.data.sha, parents: parentSha ? [parentSha] : [] });
  if (parentSha) ghFetch('patch', '/repos/' + repo + '/git/refs/heads/' + branch, { sha: commitRes.data.sha, force: false }); else ghFetch('post', '/repos/' + repo + '/git/refs', { ref: 'refs/heads/' + branch, sha: commitRes.data.sha });
  return { repo, branch, filesCommitted: collected.length, commitSha: commitRes.data.sha };
}

function importIpynbFromDrive() {
  const ss = getWorkbook(); const config = parseConfig(ss);
  if (!config.IPYNB_IMPORT_FILE_ID) throw new Error('Set IPYNB_IMPORT_FILE_ID in Config first.');
  const file = DriveApp.getFileById(config.IPYNB_IMPORT_FILE_ID); verifyDriveOwner(file, 'Imported notebook');
  const nb = JSON.parse(file.getBlob().getDataAsString('UTF-8'));
  const kernelLang = normalizeLanguage((nb.metadata && nb.metadata.kernelspec && nb.metadata.kernelspec.language) || 'python');
  const rows = (nb.cells || []).map((c, idx) => { const isMd = c.cell_type === 'markdown'; const src = Array.isArray(c.source) ? c.source.join('') : String(c.source || ''); return [escapeFormulaPrefix(c.id || 'nb' + (idx + 1)), !isMd, isMd ? 'markdown' : 'code', isMd ? 'markdown' : kernelLang, isMd ? 'doc' : 'colab', '', truncateCell(src), isMd ? 'DOC' : 'IMPORTED', 0, '', '']; });
  const sheet = ss.getSheetByName(SHEET_NAMES.NOTEBOOK); clearNotebookRows(sheet);
  if (rows.length > 0) { sheet.getRange(2, 1, rows.length, 11).setValues(rows); refreshNotebookInterface(ss, false); }
}

function exportNotebookToIpynb() {
  const ss = getWorkbook(); const sheet = ss.getSheetByName(SHEET_NAMES.NOTEBOOK); const config = parseConfig(ss);
  const values = sheet.getDataRange().getValues(); let primaryLang = 'python'; const cells = []; let execCounter = 1;
  const toLines = (s) => (!s ? [] : String(s).split('\n').map((l, idx, a) => (idx < a.length - 1 ? l + '\n' : l)));
  for (let i = 1; i < values.length; i++) {
    const cell = parseCellRow(values.at(i), i + 1);
    if (cell.kind === 'markdown') { cells.push({ id: cell.id, cell_type: 'markdown', metadata: {}, source: toLines(cell.code) }); continue; }
    if (execCounter === 1 && KERNEL_SPECS[cell.lang]) primaryLang = cell.lang;
    const outputs = []; if (cell.stdout) outputs.push({ name: 'stdout', output_type: 'stream', text: toLines(cell.stdout) }); if (cell.stderr) outputs.push({ name: 'stderr', output_type: 'stream', text: toLines(cell.stderr) });
    cells.push({ id: cell.id, cell_type: 'code', execution_count: execCounter++, metadata: { nereno_lang: cell.lang, nereno_scope: cell.scope }, outputs, source: toLines(cell.code) });
  }
  const spec = KERNEL_SPECS[primaryLang] || KERNEL_SPECS.python;
  const nbJson = JSON.stringify({ cells, metadata: { kernelspec: { display_name: spec.display_name, language: spec.language, name: spec.name }, language_info: { name: spec.language, file_extension: spec.ext } }, nbformat: 4, nbformat_minor: 5 }, null, 2);
  const folder = config.IPYNB_DRIVE_FOLDER_ID && config.IPYNB_DRIVE_FOLDER_ID.indexOf('<YOUR_') !== 0 ? DriveApp.getFolderById(config.IPYNB_DRIVE_FOLDER_ID) : DriveApp.getRootFolder();
  const created = folder.createFile(ss.getName().replace(/[^\w.-]+/g, '_') + '.ipynb', nbJson, 'application/x-ipynb+json');
  setConfigValue(ss, 'LAST_EXPORTED_IPYNB_URL', created.getUrl());
}
