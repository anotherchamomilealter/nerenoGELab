# nerenoGELab Architecture

`nerenoGELab` decouples state, cron orchestration, secret storage, and compilation across five user-owned Google Drive artifacts so AI sessions can execute and verify code through either Google Sheets or Google Drive connectors alone.

## Platform constraints solved

1. **REST writes never fire `onEdit`:** Google Sheets API writes bypass UI triggers. `src/Code.gs` runs a 1-minute `ScriptApp` time-based trigger (`pollQueuedCells`) that exits in ~200 ms when idle (~5 min/day of Apps Script 90 min/day free quota).
2. **Apps Script blocks Drive file overwrites:** Drive API cannot overwrite `application/vnd.google-apps.script`. `src/Code.gs` pins required OAuth scopes in its static AST and hot-loads `src/nereno-engine.js` from Drive via `new Function` after verifying owner email equality.
3. **Drive-only AI sessions:** When only Google Drive tools are active, the assistant writes JSON batches to `nereno-queue.json` and reads results from the `nerenoGELab` spreadsheet (`Notebook` and `Config`).
4. **Spreadsheet formula injection immunity:** Text columns use `@` formatting and escape leading `=`, `+`, `-`, and `@` characters, spilling `stdout` across columns `J` and `L:N` up to `196,000` characters per row.
5. **Zero third-party compiler exposure:** Non-`v8` cells route strictly to the user Colab tunnel (`COLAB_TUNNEL_URL`) authenticated with `hmac.compare_digest` against `COLAB_BEARER_TOKEN` stored in `nereno-secrets.json`. When Colab is closed, non-`v8` cells fail closed in `0 ms`.