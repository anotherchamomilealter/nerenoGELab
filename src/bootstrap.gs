function bootstrapNerenoGELab() {
  const folder = DriveApp.getRootFolder().createFolder('nerenoGELab_Workspace');
  const ss = SpreadsheetApp.create('nerenoGELab');
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  const nbTab = ss.getSheets().at(0);
  nbTab.setName('Notebook');
  nbTab.appendRow(['Cell ID', 'Run (TRUE/FALSE)', 'Cell Type', 'Language', 'Scope / Mode', 'Stdin / Route Input', 'Source Code', 'Status [COLAB OFFLINE]', 'Duration (ms)', 'Stdout / Result', 'Stderr / Compiler Diagnostics']);
  const filesTab = ss.insertSheet('Workspace_Files');
  filesTab.appendRow(['File Path', 'Language', 'Bundle? (TRUE/FALSE)', 'Description', 'File Content']);
  const cfgTab = ss.insertSheet('Config');
  cfgTab.appendRow(['Setting Key', 'Value', 'Description / Notes']);
  const secretsFile = folder.createFile('nereno-secrets.json', JSON.stringify({ COLAB_BEARER_TOKEN: '', GITHUB_PAT: '' }, null, 2), 'application/json');
  const queueFile = folder.createFile('nereno-queue.json', JSON.stringify({ batchId: 'init-0', resetNotebook: false, cells: [] }, null, 2), 'text/plain');
  const engineFile = folder.createFile('nereno-engine.js', '// Paste src/nereno-engine.js after replacing <YOUR_..._ID> placeholders.\n', 'text/javascript');
  const cfgRows = [
    ['COLAB_TUNNEL_URL', '', 'Populated automatically by colab/nerenoGELab_Backend.ipynb'],
    ['ENGINE_SCRIPT_FILE_ID', engineFile.getId(), 'Hot-loaded nereno-engine.js Drive file ID'],
    ['SECRETS_FILE_ID', secretsFile.getId(), 'Owner-locked Drive JSON vault for COLAB_BEARER_TOKEN and GITHUB_PAT'],
    ['QUEUE_FILE_ID', queueFile.getId(), 'JSON batch queue for Drive-only AI sessions'],
    ['IPYNB_DRIVE_FOLDER_ID', folder.getId(), 'Destination folder for exported .ipynb notebooks'],
    ['IPYNB_IMPORT_FILE_ID', '', 'Source Drive file ID for importIpynbFromDrive'],
    ['LAST_EXPORTED_IPYNB_URL', '', 'Populated by exportNotebookToIpynb'],
    ['GITHUB_REPO', '', 'Optional owner/repo target for NERENO_GITHUB_PUSH']
  ];
  cfgTab.getRange(2, 1, cfgRows.length, 3).setValues(cfgRows);
  const ids = { workspaceFolderId: folder.getId(), spreadsheetId: ss.getId(), spreadsheetUrl: ss.getUrl(), engineFileId: engineFile.getId(), queueFileId: queueFile.getId(), secretsFileId: secretsFile.getId() };
  console.log(JSON.stringify(ids, null, 2));
  return ids;
}
