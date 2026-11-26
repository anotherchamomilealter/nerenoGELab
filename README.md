# nerenoGELab

`nerenoGELab` turns your own Google Sheet, Google Drive, Google Apps Script, and Google Colaboratory VM into an asynchronous 14-language code execution bus for locked-down AI assistants.

## Zero counterparty architecture

`nerenoGELab` ships with **zero third-party public compiler endpoints**. The maintainer operates no servers, collects no telemetry, and routes no code outside your account. Every line of code executes either inside your own Apps Script V8 isolate (`javascript` `v8` mode) or inside your own Google Colaboratory VM behind an ephemeral Cloudflare TLS tunnel protected by a per-session 256-bit Bearer token.

## Native developer suite (14 runtimes)

| Language | Shorthand aliases | Runtime inside your account |
|---|---|---|
| `rust` | `rs`, `cargo` | Cached `cargo` workspace (`serde`, `serde_json`, `#[test]`) on Colab |
| `go` | `golang` | Go 1.23 (`go run .`) on Colab |
| `cpp` | `c++`, `cxx`, `g++` | `g++ -std=c++20 -O2 -pthread` on Colab |
| `c` | `gcc`, `c17` | `gcc -std=c17 -O2 -pthread -lm` on Colab |
| `java` | `jdk`, `openjdk` | OpenJDK (`java Main.java`) on Colab |
| `sql` | `sqlite`, `sqlite3` | In-memory Python `sqlite3` multi-statement JSON runner on Colab |
| `bash` | `sh`, `shell`, `zsh` | `/bin/bash -euo pipefail` on Colab |
| `julia` | `jl` | Julia `1.10+` (`--compile=min -O0`) on Colab |
| `r` | `rlang` | `Rscript` on Colab |
| `sveltekit` | `svelte`, `kit` | Svelte `5.59.1+` runes compiler and SvelteKit 3 route runner on Colab |
| `typescript` | `ts`, `mts` | `tsx` + `@types/node` + `#lib/*` modules on Colab |
| `nodejs` | `node`, `mjs`, `cjs` | Node.js ESM and CJS on Colab |
| `javascript` | `js`, `v8` | In-process Apps Script V8 (`<5 ms`, works offline without Colab) |
| `python` | `py`, `python3` | Colab Python 3 scientific stack |

## Quick setup

1. Open `https://script.new`, paste `src/bootstrap.gs`, select `bootstrapNerenoGELab`, and click **Run** to create your `nerenoGELab_Workspace` folder, 3-tab `nerenoGELab` sheet, queue JSON, and secret vault.
2. Substitute your generated Drive IDs into `src/nereno-engine.js` (upload to your `engineFileId`), `src/Code.gs` (save in Apps Script and run `initializeWorkspaceUI` once), `colab/nerenoGELab_Backend.ipynb`, and `skill/SKILL.md` (then zip `skill/` or update `dist/nereno-ge-lab.zip` for your AI assistant Skills menu).
3. Open `colab/nerenoGELab_Backend.ipynb` in Google Colaboratory and run Cells 1 through 3 whenever you want live polyglot compilation.

## Disclaimer and license

Provided "AS IS" under the MIT License without warranty of any kind. Users are solely responsible for their own Google Workspace, Google Colaboratory, and Cloudflare tunnel usage and quotas.