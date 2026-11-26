---
name: nereno-ge-lab
description: Execute and verify Rust, Go, C++, C, Java, SQL, Bash, Julia, R, SvelteKit 3, Svelte 5, TypeScript, Node.js, JavaScript, Python, and .ipynb code through nerenoGELab over Google Drive, Google Sheets, and Google Colab.
---

# nerenoGELab execution contract

## Bound Google Drive artifacts

- Workbook `nerenoGELab`: `<YOUR_SPREADSHEET_ID>` (`application/vnd.google-apps.spreadsheet`)
- Batch queue `nereno-queue.json`: `<YOUR_QUEUE_FILE_ID>` (`text/plain` JSON queue for Drive-only sessions)
- Engine `nereno-engine.js`: `<YOUR_ENGINE_FILE_ID>` (`text/javascript`, hot-loaded every minute by Apps Script)
- Secrets vault `nereno-secrets.json`: `<YOUR_SECRETS_FILE_ID>` (owner-locked token JSON)
- Colab backend `nerenoGELab_Backend.ipynb`: `<YOUR_COLAB_NOTEBOOK_ID>`

## Core execution workflow

1. Read `Config` in `nerenoGELab` (`<YOUR_SPREADSHEET_ID>`) via Drive `read_file_content` or Sheets `get_values` to confirm `COLAB_TUNNEL_URL` is populated before queueing non-`v8` cells.
2. If `COLAB_TUNNEL_URL` is empty and the task needs any runtime other than in-process `javascript` (`v8`), ask the user to open `nerenoGELab_Backend.ipynb` in Google Colaboratory and run Cells 1 through 3.
3. Choose your write transport from the active session connectors:
   - **Drive-only session:** Write a JSON batch with a new `batchId` to `nereno-queue.json` (`<YOUR_QUEUE_FILE_ID>`) via `update_file_content`, wait ~60 seconds, and read `nerenoGELab` (`<YOUR_SPREADSHEET_ID>`) via `read_file_content`.
   - **Sheets-connected session:** Append rows to `Notebook!A:K` with `Run = TRUE` and `Status = "QUEUE"`, wait ~60 seconds, and read `Notebook!H:N` via `get_values`.
4. Never call `read_file_content` on `.js`, `.json`, `.txt`, `.rs`, `.ts`, or `.ipynb` Drive files. Inspect source or binary Drive files through a `javascript` (`v8`) cell using `{{DRIVE_UTF8_<fileId>}}` or `{{DRIVE_B64_<fileId>}}`.
5. Never write bearer tokens or GitHub PATs into spreadsheet cells. All secrets belong exclusively in `nereno-secrets.json` (`<YOUR_SECRETS_FILE_ID>`).

## Detailed references

- Language matrix, aliases, SvelteKit 3 route JSON format, and Drive macros: read `references/languages-and-macros.md`.
- Queue schema, overflow columns, tunnel recovery, and GitHub publishing: read `references/architecture-and-troubleshooting.md`.