# BMN — PRE-REMEDIATION BASELINE

**Purpose:** Immutable record of repository state captured *before* any remediation
action, per Phase 0 / Gate A of the BMN Comprehensive Recovery mandate.

**Captured:** 2026-12-14 (Asia/Jakarta), pre-remediation.
**Working directory:** `/home/kir/Documents/BMN/projek BMN/BMN`
**Status of all findings below:** VERIFIED unless explicitly marked otherwise.
**No secrets are recorded in this document.**

---

## 1. Repository Identity

| Property | Value | Verification |
|---|---|---|
| Git root | `/home/kir/Documents/BMN/projek BMN/BMN` | `git rev-parse --show-toplevel` |
| Current branch | `admin` | `git branch --show-current` |
| HEAD | `d08b30d4857fa766f432ea7359868a6d8335b7f3` | `git rev-parse HEAD` |
| Merge in progress | **YES** | `.git/MERGE_HEAD` exists |
| MERGE_HEAD | `183426832ff4debfc3898e60e4f3913e3e586feb` | `cat .git/MERGE_HEAD` |
| ORIG_HEAD | `d08b30d4857fa766f432ea7359868a6d8335b7f3` | `cat .git/ORIG_HEAD` |
| Merge base (HEAD, MERGE_HEAD) | `b6d8f43757e5021d2f56670c694d795f25332b4a` | `git merge-base` |
| Divergence | **ahead 2, behind 51** vs `origin/admin` | `git status -sb` |
| Toolchain | Node `v24.18.1`, npm `11.16.0` | `node -v`, `npm -v` |

### 1.1 Remotes — two distinct repositories

| Remote | URL | Role |
|---|---|---|
| `origin` | `https://github.com/MRafli127/BMN.git` | **Canonical.** `admin` tracks `origin/admin`. |
| `fork` | `https://github.com/rakhaftn/BMN.git` | Personal fork. Local commits were pushed here. |

`origin` and `fork` are **not interchangeable**. The `fork/admin` ref decoration seen on
HEAD is coincidental: `fork/admin` and `origin/admin` point at different commits
(`d08b30d` vs `1834268`).

### 1.2 All local branches

| Branch | Commit | Tracking | Relation |
|---|---|---|---|
| `admin` | `d08b30d` | `origin/admin` | ahead 2 / behind 51 |
| `backup/local-fix-4poin` | `72c50df` | — | pre-pull safety branch, preserved |
| `main` | `e6a485a` | `origin/main` | ahead 37 / behind 293 |
| `neon` | `3bb96d9` | `origin/neon` | ahead 64 / behind 64 |
| `raka` | `fa1f596` | `origin/raka` | behind 1 |

### 1.3 Local-only commits (not in `origin/admin`) — MUST SURVIVE

| Commit | Subject | Files |
|---|---|---|
| `d08b30d` | fix: force zod v4 for @hookform/resolvers via override to resolve workspace hoisting conflict | `package-lock.json`, `package.json` |
| `8f9c4b4` | fix: regenerate lockfile to sync zod v4 and @hookform/resolvers v5 | `package-lock.json` |

Reflog provenance (`git reflog show admin --date=iso`) confirms the full local chain:
`d7e9093` (2026-08-07) → `b6d8f43` (2026-08-09, revert of `d7e9093`) →
`8f9c4b4` (2026-08-10 09:48) → `d08b30d` (2026-08-10 12:17).

---

## 2. Merge State

**The attempted `git pull --no-rebase origin admin` did NOT complete.** VERIFIED.

- `.git/MERGE_HEAD` present → merge in progress.
- `.git/MERGE_MSG`: `Merge branch 'admin' of MRafli127/BMN into admin` / `# Conflicts: package-lock.json`.
- No merge commit exists on `admin`; `git reflog show admin` contains **no** merge entry.
- `git status` reports *"You have unmerged paths."*
- `git ls-files -u` returns **one** conflicted path with all three stages present.

### 2.1 Conflict inventory

| Path | Stage 1 (base) | Stage 2 (ours) | Stage 3 (theirs) |
|---|---|---|---|
| `package-lock.json` | `12a318c2` | `09a328bb` | `23f14bd2` |

Conflict markers in the working tree: `<<<<<<<` line 7729, `=======` line 7730,
`>>>>>>>` line 7841. Working-tree file is **8229 lines** and **NOT valid JSON**
(`JSON.parse` → `SyntaxError: Expected double-quoted property name in JSON at position 192720`).

**Single conflict only.** All other incoming changes were auto-merged into the index.

---

## 3. Working Tree Inventory (300 `git status --short` lines)

| Class | Count | Notes |
|---|---|---|
| Staged modifications | 270 | Result of the partial merge |
| Staged deletions | 15 | All deletions performed by `origin/admin` (verified absent in `origin/admin`, present in merge base) |
| Staged additions | 13 | New frontend components/pages from `origin/admin` |
| Unmerged paths | 1 | `package-lock.json` |
| Untracked (untracked-files=all) | 10 | User documents — see §3.2 |

### 3.1 Staged deletions (all confirmed to originate from `origin/admin`)

| Path | Note |
|---|---|
| `backend/prisma/migrations/20260729000000_add_unique_nomor_surat_tahun_surat/migration.sql` | **DB constraint migration** |
| `backend/prisma/migrations/20260805143022_baseline_satker_auditlog_notifikasi_prioritas/migration.sql` | **DB baseline migration** |
| `backend/scripts/renumber-duplicates.js` | Nomor surat repair tooling |
| `backend/scripts/test-konkurensi-nomor-surat.js` | Nomor surat concurrency test tooling |
| `backend/verify-nomor-surat.js` | Nomor surat verification tooling |
| `backend/docs/recovery/nomor-surat-bug-investigation.md` | User investigation document (tracked) |
| `backend/docs/recovery/pre-fix-nomor-surat-backup-20260805_152443.json` | User data backup (tracked) |
| `backend/run-q.ps1`, `backend/verify-queries.ps1` | PowerShell helpers |
| `authstore_diff_v2.txt`, `authstore_diff_v3.txt`, `csrf_diff.txt`, `diff_output.txt`, `import-data_diff.txt`, `keranjang_fix_diff.txt` | Scratch diff artifacts |

All remain recoverable from git history (merge base `b6d8f43` and earlier).

### 3.2 Untracked files — MUST SURVIVE (10 files)

```
backend/docs/recovery/2026-08-06-baseline/README.md
backend/docs/recovery/2026-08-06-baseline/false-positives.md
backend/docs/recovery/2026-08-06-baseline/migrate-diff-output.md
backend/docs/recovery/2026-08-06-baseline/migrate-status-output.md
backend/docs/recovery/2026-08-06-baseline/rls-audit-summary.md
backend/docs/recovery/2026-08-06-baseline/timeline.md
backend/docs/recovery/barang-remove-scope-check-investigation.md
backend/docs/recovery/nomor-surat-reservasi-audit.md
docs/audit/BMN_LOGIN_CONNECTION_CORS_AUDIT.md
docs/audit/BMN_POST_PULL_REPOSITORY_AND_RECOVERY_AUDIT.md
```

### 3.3 Pre-existing stash — MUST NOT be disturbed

`refs/stash` = `6f7c6301` (2026-07-06). Five stash entries exist (`stash@{0}`..`stash@{4}`),
touching `frontend/src/app/(auth)/login/page.tsx`,
`frontend/src/components/shared/PeringatanKondisiDialog.tsx`, `frontend/src/middleware.ts`.
**`git stash` is not to be used as a backup strategy** — the stash is preserved, not consumed.

---

## 4. Backup — Location and Verification

**Backup destination (OUTSIDE the Git repository):**

```
/home/kir/Documents/BMN/BMN_pre_remediation_backup_20261214_174040/
├── repository.bundle   (5.7 MB)
└── worktree.tar.gz     (35 MB)
```

| Check | Result |
|---|---|
| `git bundle verify` | "The bundle records a complete history." — **VERIFIED** |
| Bundle heads | `admin`, `backup/local-fix-4poin`, `main`, `neon`, `raka`, `refs/remotes/origin/*`, `refs/remotes/fork/*`, `refs/stash`, `HEAD` — all present |
| Worktree archive | contains `.git`-excluded tree incl. `package-lock.json` (with conflict markers preserved — verified 2 markers), `frontend/package-lock.json`, `backend/package-lock.json`, all 10 untracked documents |
| Destination outside repo | VERIFIED (`~/Documents/BMN/` vs repo at `~/Documents/BMN/projek BMN/BMN`) |

**Restore procedure:**
```bash
cd /tmp && git clone /home/kir/Documents/BMN/BMN_pre_remediation_backup_20261214_174040/repository.bundle restore-repo
tar -xzf /home/kir/Documents/BMN/BMN_pre_remediation_backup_20261214_174040/worktree.tar.gz -C restore-repo
```

---

## 5. Conflict Analysis — Dependency Tree

### 5.1 Manifest state per side

| Property | Merge base `b6d8f43` | Ours (HEAD `d08b30d`) | Theirs (`origin/admin`) |
|---|---|---|---|
| Root `package.json` `overrides` | absent | **`{"@hookform/resolvers":{"zod":"^4.4.3"}}`** | absent |
| `frontend` `@hookform/resolvers` | `^5.1.0` | `^5.1.0` | **`^5.5.7`** |
| `frontend` `zod` | `^4.4.3` | `^4.4.3` | `^4.4.3` |
| `backend` `zod` | `^3.23.8` | `^3.23.8` | `^3.23.8` |
| Root lockfile `@hookform/resolvers` placement | `frontend/node_modules/` (nested) | `frontend/node_modules/` (nested) | `node_modules/` (root, hoisted) |
| Resolved resolvers version | — | `5.7.1` | `5.5.7` |
| Root lockfile `zod` | `3.25.76` | `3.25.76` | `3.25.76` |

The `overrides` block is the **entire** semantic difference between the two root manifests.
`origin/admin`'s bump to `^5.5.7` came from commit `8ee6e24` (2026-07-27).

### 5.2 Empirical reconstruction (disposable directory, repo untouched)

Two probes were run in `/tmp` (never inside the repository), each seeded with the
**merged** manifests (root = ours-with-overrides, frontend = theirs, backend = theirs):

| Probe | Seed lockfile | Result |
|---|---|---|
| `bmn-lockprobe` | none (fresh resolve) | `frontend/node_modules/@hookform/resolvers@5.9.2`, `frontend/node_modules/zod@4.6.7`, `node_modules/zod@3.25.76` — **valid but silently upgrades zod 4.4.3→4.6.7** |
| `bmn-lockprobe2` | ours (`HEAD:package-lock.json`) | `frontend/node_modules/@hookform/resolvers@5.7.1`, `frontend/node_modules/zod@4.4.3`, `node_modules/zod@3.25.76` — **converges with ours, no upgrades** |

**Finding:** with the `overrides` block present, npm nests `@hookform/resolvers` under
`frontend/node_modules/`, where it resolves `zod@4.4.3` (the version the frontend
actually uses). Without it, npm hoists resolvers to the root, where it would resolve
`zod@3.25.76` (the backend's zod v3). The local commit `d08b30d` therefore encodes a
real, non-cosmetic intent.

Probe2 output is **valid JSON**, contains **0 `extraneous` entries** (ours has 4,
theirs has 0), and its only semantic delta versus ours is the recorded range
`^5.1.0` → `^5.5.7`. Probe2 is the recommended final lockfile.

### 5.3 Why neither side alone is correct

- **Ours alone** keeps `frontend` pinned at `^5.1.0`, discarding `origin/admin`'s
  `8ee6e24` upgrade, and leaves 4 `extraneous` entries.
- **Theirs alone** drops the `overrides` block, discarding local commit `d08b30d`, and
  hoists resolvers next to `zod@3.25.76`.

---

## 6. Line Endings

- No `.gitattributes`, no `.editorconfig` in the repository.
- `core.autocrlf` and `core.eol` are both unset.
- Merge base `b6d8f43` stored **23 migration files and many source files with CRLF**;
  `origin/admin` rewrote them to LF (commit `5b82441`, 2026-08-18).

**Critical consequence — VERIFIED:** Prisma stores `sha256` of the **raw bytes** of each
migration file in `_prisma_migrations.checksum`. Byte-level comparison of all 27
migrations:

| Class | Count |
|---|---|
| Byte-identical base → theirs | 2 |
| **CRLF → LF only (checksum-breaking)** | **23** |
| Semantically changed | 0 |

Because the production database recorded checksums while the files were CRLF
(the 2026-08-06 baseline log reports "27 migrations found, Database schema is up to date!"
at a date when the repo still held CRLF), the post-merge tree will make
`prisma migrate deploy` fail with a "migration file was modified after it was applied"
error for 23 of 27 migrations. No Vercel build script runs `prisma migrate deploy`
(`backend` `postinstall` runs only `prisma generate`), so this is **not** the cause of the
current outage, but it is a **hard blocker for any CI/DR/fresh-provisioning migration run**.

The two migrations that must be restored (`..._baseline_satker_auditlog_notifikasi_prioritas`
and `..._add_unique_nomor_surat_tahun_surat`) are **LF** in the merge base, so
restoring them verbatim preserves their checksums.

---

## 7. Regressions Introduced by the Incoming History (with provenance)

| # | Regression | Provenance | State in merge base | State in `origin/admin` |
|---|---|---|---|---|
| R-01 | `barangScopeMiddleware` + TOCTOU guard removed from `DELETE /api/barang/:id` | `d7e9093` (local, 2026-08-07) added it; `b6d8f43` (local, 2026-08-09) **reverted it** | absent | absent |
| R-02 | `pg_advisory_xact_lock` removed from `nomorSurat.service.js` | `0e3275b` (bulk "sync to raflis", 2026-08-15) | present | absent |
| R-03 | `@@unique([nomorSurat, tahunSurat])` removed from `schema.prisma` | `0e3275b` | present | absent |
| R-04 | Migration `20260729000000_add_unique_nomor_surat_tahun_surat` deleted | `5b82441` (merge, 2026-08-18) | present | absent |
| R-05 | Migration `20260805143022_baseline_satker_auditlog_notifikasi_prioritas` deleted | `5b82441` | present | absent |
| R-06 | Nomor surat repair/verification tooling deleted | `5b82441` | present | absent |
| R-07 | 23 migration files converted CRLF → LF (checksum break) | `5b82441` | CRLF | LF |

`0e3275b` is a 212-file, 43 361-insertion bulk overwrite of `backend/src` and
`frontend/src` with the `raflis` branch content — it is the mechanism by which R-02
and R-03 re-appeared.

**Note on R-01:** the removal is **not** caused by the incoming branch. It was
reverted locally in `b6d8f43` two days before the pull, and `b6d8f43` is the merge base.
`origin/admin` never contained the fix. The revert commit message contains only the
standard `git revert` boilerplate — **no rationale is recorded anywhere**. The user's own
investigation document `backend/docs/recovery/barang-remove-scope-check-investigation.md`
(2026-08-06) predates the fix and lists *"Opsi C: Tambah scope-check satker di route"*
as a proposed remediation, with no objection recorded.

---

## 8. Runtime Baseline (VERIFIED against the merged working tree)

| Item | State |
|---|---|
| `backend/vercel.json` `builds`/`routes` target | `src/server.js` (identical in merge base, HEAD, `origin/admin`, worktree) |
| `backend/src/server.js` | No `module.exports`; `app.listen` L18; `process.exit(1)` L48; `registerAllJobs()` L16; `setInterval` keep-alive L28; `mulai()` executed at import L52 |
| `backend/src/app.js` | L73 `module.exports = app` — the only valid serverless handler candidate |
| `backend/src/config/env.js` | L72 `fs.writeFileSync(envFilePath, ...)` inside `ensureJwtSecrets()`; L80 invoked at module load; **no `isProduction` guard** |
| `backend/src/config/database.js` | PrismaClient created at module load; `globalThis` singleton only when `NODE_ENV !== 'production'` |
| `backend/src/jobs/index.js` | `registerAllJobs()` referenced **only** from `backend/src/server.js:16` |
| Scheduled jobs | `notifikasiPensiun.job.js` (`0 0 * * *`), `backup.job.js` (`0 0 * * *`) — both `node-cron`, in-process |
| External scheduler | `backend/scripts/scheduler.js` exists (`node scripts/scheduler.js start`) but currently covers **backup only**, not pension notification |
| `backend/package.json` | `postinstall: prisma generate`; no `test` script |
| `frontend/vercel.json` | no `rewrites` → no API proxy; frontend calls `https://bmn-pi.vercel.app/api` directly |

### 8.1 Production availability (single read-only probe pass, 2026-12-14)

| Request | Result |
|---|---|
| `OPTIONS https://bmn-pi.vercel.app/api/auth/login` (Origin `https://bmn-s8g6.vercel.app`) | **HTTP 500**, `x-vercel-error: FUNCTION_INVOCATION_FAILED`, `content-type: text/plain`, **no `Access-Control-Allow-Origin`** |
| `GET https://bmn-pi.vercel.app/` | **HTTP 500**, same error |
| `GET https://bmn-pi.vercel.app/api` | **HTTP 500**, same error |
| `GET https://bmn-pi.vercel.app/api/auth/me` | **HTTP 500**, same error |
| `GET https://bmn-s8g6.vercel.app/` (frontend) | **HTTP 200**, `x-vercel-cache: HIT`, region `sin1` |

The outage is total (every path/method), consistent with the backend failing before
Express middleware executes.

---

## 9. Environment Variable Requirements (names only — no values)

| Variable | Required | Code usage | Expected env | Verification |
|---|---|---|---|---|
| `DATABASE_URL` | yes | `config/database.js`, `prisma` | backend | **UNKNOWN** (no authorized access) |
| `JWT_ACCESS_SECRET` | yes | `config/env.js` `ensureJwtSecrets()` | backend | **UNKNOWN** |
| `JWT_REFRESH_SECRET` | yes | `config/env.js` `ensureJwtSecrets()` | backend | **UNKNOWN** |
| `CLIENT_URL` | yes | `config/env.js` → CORS `origin` | backend | **UNKNOWN** |
| `NODE_ENV` | yes | cookie `secure`, `sameSite`, Prisma singleton | backend | **UNKNOWN** |
| `PORT` | dev only | `server.js` `app.listen` | backend | — |
| `APP_URL` | prod | email links | backend | **UNKNOWN** |

`backend/.env.example` **omits `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`** — an
operator provisioning from it lands directly on the `env.js:72` filesystem-write path.

---

## 10. Testing Baseline

- No test files, no test scripts, no runner configuration anywhere in the repository.
- `playwright@^1.61.1` is a root devDependency with **no configuration and no test files**.
- Consequence: **no automated regression protection exists** for any remediation.

---

## 11. Known Risks

| ID | Risk | Severity |
|---|---|---|
| K-01 | Root `package-lock.json` is invalid JSON → any root-level `npm install`/`npm ci` fails immediately | HIGH |
| K-02 | 23 migration checksums broken → `prisma migrate deploy` fails on production | HIGH |
| K-03 | `origin/admin` never contained the per-satker delete guard → merging does not restore it | HIGH |
| K-04 | Production env vars unknown → the `env.js:72` write path cannot be ruled out or ruled in | HIGH |
| K-05 | `registerAllJobs()` is reachable only from `server.js` → a naive entry-point fix silently disables both cron jobs | HIGH |
| K-06 | Deletion of `pre-fix-nomor-surat-backup-20260805_152443.json` + repair scripts removes the historical repair toolchain from the active tree | MEDIUM |
| K-07 | No test suite → any remediation ships unverified unless one is built | MEDIUM |
| K-08 | In-memory rate limiting is per-instance on Vercel (no `store` configured) | MEDIUM |
| K-09 | 5 stash entries and the `backup/local-fix-4poin` branch are the only remaining holders of some pre-pull work | MEDIUM |

---

## 12. Preservation Attestation

During Phase 0 the following were performed (read-only or additive-outside-repo only):

- `git rev-parse`, `git status`, `git log`, `git reflog`, `git ls-files -u`,
  `git diff --cached`, `git cat-file`, `git bundle`, `git show`, `git stash list`,
  `git stash show --name-status` (read-only), `git config --get`.
- `git bundle create` → **outside** the repository.
- `tar -czf` of the working tree → **outside** the repository.
- `npm install --package-lock-only` → executed **only** in `/tmp/bmn-lockprobe*`,
  never in the repository.
- 5 read-only HTTP probes against production.

**NOT performed:** `git reset --hard`, `git clean -fd`, `git checkout -- .`,
`git restore .`, `git stash` (push/pop/apply/drop), `git merge --continue`,
`git commit`, `git push`, `git fetch`, `git pull`, `git rebase`, `npm install` /
`npm update` / `npm ci` inside the repository, `prisma` commands, any database
connection, any Vercel account access, any deployment.

**Repository state at the time of writing this document:** unchanged from the state
captured in §1–§3, plus the addition of this file under `docs/recovery/`.
