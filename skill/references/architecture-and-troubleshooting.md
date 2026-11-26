# Queue schema, overflow layout, and troubleshooting

## Drive queue payload (`nereno-queue.json`)

```json
{
  "batchId": "job-20261126-01",
  "resetNotebook": true,
  "workspaceFiles": [
    { "path": "lib/math.ts", "language": "typescript", "bundle": true, "description": "Helper", "content": "export const sq = (n: number) => n * n;" }
  ],
  "cells": [
    { "id": "c1", "run": true, "cellType": "code", "language": "rust", "scope": "colab", "stdin": "", "code": "fn main() { println!("ready"); }" }
  ]
}
```

- Every submission must use a new `batchId`. Poll `Config` in `nerenoGELab` for `LAST_BATCH_ID` and `LAST_BATCH_STATUS`.
- To wipe `Notebook` clean without running code, submit a fresh `batchId` with `"resetNotebook": true` and `"cells": []`, or set a row `Status` to `RESET`.

## Workbook column layout (`Notebook!A:N`)

`[cellId, run, cellType, language, scope, stdin, sourceCode, status, durationMs, stdout, stderr, stdoutOverflow1, stdoutOverflow2, stdoutOverflow3]`

- Each cell captures up to `196,000` characters of `stdout` across columns `J` and `L:N` with automatic formula-prefix escaping.

## Tunnel troubleshooting and GitHub publishing

- `COLAB OFFLINE` or `COLAB TUNNEL DISCONNECTED (HTTP 530/502/404)`: The user Colab VM slept or closed. Ask the user to re-run Cells 1 through 3 in `nerenoGELab_Backend.ipynb`.
- To publish a Drive folder to GitHub without a local shell, store `"GITHUB_PAT"` inside `nereno-secrets.json` and run a `javascript` (`v8`) cell calling `return NERENO_GITHUB_PUSH("<DRIVE_FOLDER_ID>", "owner/repo", "main", "Commit message");`.