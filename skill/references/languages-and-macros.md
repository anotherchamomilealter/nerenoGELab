# Languages, scopes, and server-side macros

## Native runtimes

| `language` | Shorthand aliases | Default `scope` | Execution target |
|---|---|---|---|
| `javascript` | `js`, `v8` | `v8` | Apps Script V8 in-process (`STDIN` global, `<5 ms`, works when Colab is offline) |
| `nodejs` | `node`, `mjs`, `cjs` | `colab` | Colab Node.js ESM and CJS with `Workspace_Files` |
| `typescript` | `ts`, `mts` | `colab` | Colab `tsx` with `@types/node` and `#lib/<path>.ts` imports |
| `sveltekit` | `svelte`, `kit` | `route`, `component`, `module` | Colab Svelte `5.59.1+` runes compiler and SvelteKit 3 request runner |
| `rust` | `rs`, `cargo` | `colab` | Colab cached `cargo` workspace (`serde`, `serde_json`, `#[test]` support) |
| `go` | `golang` | `colab` | Colab Go 1.23 (`go run .`) |
| `cpp` | `c++`, `cxx`, `g++` | `colab` | Colab `g++ -std=c++20 -O2 -pthread` with multi-file `.cpp` support |
| `c` | `gcc`, `c17` | `colab` | Colab `gcc -std=c17 -O2 -pthread -lm` with multi-file `.c` support |
| `java` | `jdk`, `openjdk` | `colab` | Colab OpenJDK single-source runner (`java Main.java`) |
| `sql` | `sqlite`, `sqlite3` | `colab` | Colab Python `sqlite3` in-memory multi-statement JSON output runner |
| `bash` | `sh`, `shell`, `zsh` | `colab` | Colab `/bin/bash -euo pipefail` |
| `julia` | `jl` | `colab` | Colab Julia `1.10+` (`--compile=min -O0`) |
| `r` | `rlang` | `colab` | Colab `Rscript` |
| `python` | `py`, `python3` | `colab` | Colab Python 3 scientific environment |

## SvelteKit 3 route cells

Set `language` to `sveltekit`, `scope` to `route`, shared modules in `Workspace_Files` imported via `#lib/<name>.ts`, and pass the test HTTP request in `stdin` (column `F`):

```json
{"method":"POST","url":"http://localhost/api/items","body":{"count":3},"params":{}}
```

## Server-side macros

Place macros in `stdin` (column `F`) or `code` (column `G`) so Apps Script resolves them in memory without spending LLM context tokens:
- `{{DRIVE_UTF8_<fileId>}}`: Injects UTF-8 text of a Drive file owned by the active user.
- `{{DRIVE_B64_<fileId>}}`: Injects Base64-encoded bytes of a binary or source Drive file.
- `{{OUT_<cellId>}}`: Injects trimmed `stdout` from an earlier cell `<cellId>`.
- Setting `scope` to `preamble` prepends that cell source to subsequent cells of the same language.