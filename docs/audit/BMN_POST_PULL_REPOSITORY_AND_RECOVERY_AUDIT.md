# BMN — POST-PULL REPOSITORY AUDIT & BACKEND RECOVERY READINESS

**Report path:** `docs/audit/BMN_POST_PULL_REPOSITORY_AND_RECOVERY_AUDIT.md`
**Audit type:** READ-ONLY forensic audit (no source, config, env, schema, dependency, deployment, or Git-history modification)
**Audit date:** 2026-12-14
**Repository root:** `/home/kir/Documents/BMN/projek BMN/BMN`
**Branch:** `admin`
**HEAD at audit time:** `d08b30d`
**Supersedes:** nothing. Complements `docs/audit/BMN_LOGIN_CONNECTION_CORS_AUDIT.md` (previous audit, retained unmodified).

---

## 1. Executive Summary

The Git synchronization **did not complete**. The repository is currently sitting in an **unresolved merge state** with one conflicted file, and the working tree contains an **uncommitted, half-staged merge result**. The user's belief that "the pull succeeded" is incorrect.

Five outcomes of this audit, in order of importance:

**1. The repository is mid-merge and must be resolved before anything else is done (NEW-01, HIGH).**
`.git/MERGE_HEAD` exists and contains `1834268` (the tip of `origin/admin`). `git status` reports *"You have unmerged paths"* and *"Your branch and 'origin/admin' have diverged, and have 2 and 51 different commits each"*. The single conflicted path is the **root `package-lock.json`**, which contains literal conflict markers at line 7729 and is therefore **not valid JSON**. Any `npm install` at the workspace root will fail immediately. No merge commit was created; `git reflog show admin` has no merge entry.

**2. The production backend outage is UNCHANGED — the root cause was not fixed by the synchronization (F-01 revalidated, HIGH).**
`backend/vercel.json` still points the `@vercel/node` build and the catch-all route at `src/server.js` — in **all four** inspected versions: the merge base, local `HEAD`, `origin/admin`, and the current worktree. `src/server.js` still exports no request handler and still performs import-time side effects (`app.listen`, `process.exit(1)`, cron registration). Live re-verification today confirms the outage is **still active**: `OPTIONS /api/auth/login`, `OPTIONS /`, `OPTIONS /api`, `GET /api/auth/login`, `GET /`, `GET /api` all return **HTTP 500 with `x-vercel-error: FUNCTION_INVOCATION_FAILED`**. The CORS message is still a symptom, not the cause.

**3. The synchronization introduced two new, serious regressions that did not exist in the local branch (NEW-02, NEW-03, HIGH).**
The 51 commits arriving from `origin/admin` **delete the only Prisma migration that creates the `satker`, `audit_logs`, and `notifikasi` tables** while `schema.prisma` still declares those models, and **remove the `pg_advisory_xact_lock` anti-race guard plus the `nomorSurat`/`tahunSurat` unique constraint** from the nomor-surat allocator. These are data-integrity and environment-provisioning regressions, independent of the CORS/login incident.

**4. The previous local work was partially undone by the merge (NEW-04, HIGH).**
Before the pull, `frontend/package-lock.json` was deliberately deleted by the user (an unstaged deletion). The merge **restored the file**. The stale lockfile — whose own manifest block declares `@hookform/resolvers: "^3.9.1"` while `frontend/package.json` requires `^5.5.7` — is back in the tree. All other untracked recovery documents are intact.

**5. The CORS and authentication layers remain sound and are NOT the cause (F-04 revalidated, HIGH).**
`cors()` is registered once, correctly ordered, non-wildcard in intent, and would emit a correct preflight response *if the app ever ran*. The login route contract, JWT issuance, CSRF double-submit, rate limiting, and cookie policy are all intact and unaffected by the merge. No security control must be weakened to restore availability.

**Final classification: `FAIL — REPOSITORY INTEGRITY ISSUE`** (see §21). The repository is in a non-mergeable, non-installable, partially-resolved state, and the backend architecture defect is also still present. Remediation must begin with resolving the merge, not with deploying.

---

## 2. Repository Identity

| Item | Observed value | Status |
|---|---|---|
| Repository root | `/home/kir/Documents/BMN/projek BMN/BMN` (`git rev-parse --show-toplevel`) | VERIFIED |
| Working directory used | same as root (`pwd`) | VERIFIED |
| Current branch | `admin` | VERIFIED |
| HEAD | `d08b30d` — "fix: force zod v4 for @hookform/resolvers via override to resolve workspace hoisting conflict" | VERIFIED |
| HEAD author date | 2026-08-10 12:17:13 +0700 | VERIFIED |
| `origin` remote | `https://github.com/MRafli127/BMN.git` (fetch + push) | VERIFIED |
| `fork` remote | `https://github.com/rakhaftn/BMN.git` (fetch + push) | VERIFIED |
| Upstream of `admin` | `origin/admin` (`branch.admin.remote=origin`, `branch.admin.merge=refs/heads/admin`) | VERIFIED |
| `origin/admin` exists | yes — tip `1834268` "hapus folder" | VERIFIED |
| `fork/admin` exists | yes — tip `d08b30d` (identical to local HEAD) | VERIFIED |
| Canonical remote | `origin` = `MRafli127/BMN` (project remote; branch tracks it; PR metadata `MRafli127#BMN#9`). `fork` = `rakhaftn/BMN` is the **personal** remote — reflog shows the two local commits were pushed there on 2026-08-10. | VERIFIED |
| Working tree | **DIRTY** — unmerged paths present, 297 staged paths, 1 conflict | VERIFIED |
| Merge state | **IN PROGRESS** — `.git/MERGE_HEAD` = `1834268`; `.git/MERGE_MSG` = "Merge branch 'admin' of https://github.com/MRafli127/BMN into admin" | VERIFIED |
| Merge commit | **NONE** — not committed; `git reflog show admin` has no merge entry | VERIFIED |
| Previous local commits | `8f9c4b4`, `d08b30d` — both survive as HEAD ancestry | VERIFIED |
| `docs/audit/BMN_LOGIN_CONNECTION_CORS_AUDIT.md` | present, 40 524 bytes, unmodified | VERIFIED |
| Untracked recovery docs | `backend/docs/recovery/` — 8 files, intact | VERIFIED |

### 2.1 Provenance from reflog

```
admin@{2026-08-10 12:17:13}  commit: d08b30d  fix: force zod v4 ... via override
admin@{2026-08-10 09:48:55}  commit: 8f9c4b4  fix: regenerate lockfile to sync zod v4 ...
admin@{2026-08-09 15:33:42}  commit: b6d8f43  revert: Revert "fix(barang): per-satker scope-check ..."
admin@{2026-08-07 17:28:36}  commit: d7e9093  fix(barang): per-satker scope-check + TOCTOU defense ...
```
```
refs/remotes/fork/admin@{2026-08-10 12:18:37}  update by push   -> d08b30d
refs/remotes/origin/admin@{2026-12-14 16:58:09}  pull --no-rebase origin admin: fast-forward -> 1834268
```

The `fork/admin` label seen in the user's terminal output is **not** evidence that the pull targeted the fork. The pull targeted `origin` (`MRafli127/BMN`); the `fork/admin` decoration on `d08b30d` exists only because the user's own two commits had previously been pushed to the personal fork.

---

## 3. Git Synchronization Analysis

### 3.1 Divergence

```
git rev-list --left-right --count origin/admin...fork/admin   ->  51    2
git merge-base HEAD origin/admin                               ->  b6d8f43
git rev-list --count b6d8f43..origin/admin                    ->  51
git status -sb                                                ->  ## admin...origin/admin [ahead 2, behind 51]
```

- **Local-only commits (2):** `8f9c4b4`, `d08b30d` — both lockfile/zod work, both survive in `HEAD`.
- **Remote-only commits (51):** `b6d8f43..1834268`, dated 2026-08-10 → 2026-12-14. These are UI/layout/export work (e.g. `0cdec87 redesign lagin dan switch role`, `2b3ed32 layout: update sidebar...`, `8ee6e24 fix: upgrade @hookform/resolvers to v5.5.7 for Zod v4 compatibility`).
- **Merge base:** `b6d8f43` — "Revert 'fix(barang): per-satker scope-check + TOCTOU defense pada delete'". The remote history therefore **descends from the revert**, i.e. the remote never received the reverted fix either.

### 3.2 Did the pull succeed? — **NO**

`git pull --no-rebase origin admin` performed a fast-forward of the *remote-tracking ref* and then began a **merge that stopped on conflict**. The evidence:

| Indicator | Value |
|---|---|
| `.git/MERGE_HEAD` | exists, `183426832ff4debfc3898e60e4f3913e3e586feb` |
| `.git/MERGE_MSG` | "Merge branch 'admin' of https://github.com/MRafli127/BMN into admin" + "# Conflicts: package-lock.json" |
| `.git/sequencer` | absent (a plain merge, not a rebase) |
| `git status` | "You have unmerged paths." / "use 'git merge --abort' to abort the merge" |
| `git ls-files -u package-lock.json` | 3 stages present: base `12a318c`, ours `09a328b`, theirs `23f14bd` |
| Worktree `package-lock.json` | contains `<<<<<<< HEAD` (line 7729), `=======` (7730), `>>>>>>> 1834268...` (7841) |
| `git log --oneline` | HEAD still `d08b30d` — **no merge commit exists** |

**Consequence:** the working tree is *not* a faithful checkout of either side. It is a partially-merged hybrid that has never been committed, has never been built, and has never been deployed.

### 3.3 What the staged diff actually contains

`git status` lists **298** staged paths (297 modified/deleted/added plus the conflicted `package-lock.json`). This number is misleading. Line-ending normalization accounts for the bulk:

```
git diff --cached --stat                                        ->  297 files, +55 888 / -52 174
git diff --cached --ignore-all-space --ignore-blank-lines --stat ->  103 files, +7 143 / -3 430
```

Blob-level confirmation on the runtime-critical files (CR stripped on both sides):

| File | HEAD → worktree |
|---|---|
| `backend/src/app.js` | same content (CRLF→LF only) |
| `backend/src/server.js` | same content (CRLF→LF only) |
| `backend/src/config/env.js` | same content (CRLF→LF only) |
| `backend/src/middleware/csrf.middleware.js` | same content (CRLF→LF only) |
| `backend/src/middleware/rateLimit.middleware.js` | same content (CRLF→LF only) |
| `backend/src/jobs/index.js` | same content (CRLF→LF only) |
| `backend/src/config/database.js` | same content (CRLF→LF only) |
| `frontend/src/lib/api.ts` | same content (CRLF→LF only) |
| `frontend/src/services/auth.service.ts` | same content (CRLF→LF only) |
| `frontend/vercel.json` | same content (CRLF→LF only) |
| `backend/package.json` | same content (CRLF→LF only) |
| `backend/src/middleware/auth.middleware.js` | **real content change** |
| `backend/src/routes/auth.routes.js` | **real content change** |
| `backend/src/services/auth.service.js` | **real content change** |
| `backend/src/controllers/auth.controller.js` | **real content change** |
| `frontend/package.json` | **real content change** |

Local `HEAD` stores files with **CRLF** line endings; `origin/admin` stores them with **LF**. The merge rewrote 194 files from CRLF to LF. This is not a code change, but it is a large, real, staged working-tree mutation that would dominate any future diff and would obscure genuine changes in review.

### 3.4 The real semantic delta (103 files) — backend only

```
git diff --cached --ignore-all-space --ignore-blank-lines --numstat -- backend/
  8     0    backend/.env.example
  0   639    backend/docs/recovery/nomor-surat-bug-investigation.md              (deleted)
  0   608    backend/docs/recovery/pre-fix-nomor-surat-backup-...json             (deleted)
  0    13    backend/prisma/migrations/20260729000000_add_unique_nomor_surat_tahun_surat/  (deleted)
  0    79    backend/prisma/migrations/20260805143022_baseline_satker_auditlog_notifikasi_prioritas/ (deleted)
  2     1    backend/prisma/schema.prisma
 26     1    backend/prisma/seed.js
  3    27    backend/scripts/import-data.js
  1    25    backend/scripts/restore.js
  0   294    backend/scripts/renumber-duplicates.js                                (deleted)
  0   231    backend/scripts/test-konkurensi-nomor-surat.js                       (deleted)
  1     1    backend/src/controllers/auth.controller.js
 27     5    backend/src/controllers/barang.controller.js
  3     0    backend/src/controllers/export.controller.js
 50     0    backend/src/controllers/peminjaman.controller.js
 90     1    backend/src/controllers/userManagement.controller.js
  5     1    backend/src/middleware/auth.middleware.js
  5     6    backend/src/routes/auth.routes.js
  8     1    backend/src/routes/peminjaman.routes.js
204    19    backend/src/services/auditLog.service.js
 17     1    backend/src/services/auth.service.js
 47     2    backend/src/services/barang.service.js
 64     2    backend/src/services/export.service.js
  1    27    backend/src/services/nomorSurat.service.js
308    63    backend/src/services/peminjaman.service.js
 12     1    backend/src/services/userManagement.service.js
 14     1    backend/src/validators/peminjaman.validator.js
```

**Notably absent from the semantic diff (i.e. unchanged by the remote):** `backend/vercel.json`, `backend/src/app.js`, `backend/src/server.js`, `backend/src/config/env.js`, `backend/src/config/database.js`, `backend/src/middleware/csrf.middleware.js`, `backend/src/middleware/rateLimit.middleware.js`, `backend/src/middleware/error.middleware.js`, `backend/src/jobs/index.js`, `backend/src/routes/index.js`, `frontend/src/lib/api.ts`, `frontend/src/services/auth.service.ts`, `frontend/vercel.json`. **The deployment entry-point defect was not touched by the remote.**

---

## 4. Working Tree Integrity

### 4.1 Pre-pull vs. post-pull local state

| Item | Before pull (user-reported) | After pull (observed) | Status |
|---|---|---|---|
| Branch | `admin` | `admin` | PRESERVED |
| Local commits | 2 ahead of `origin/admin` | 2 ahead, 51 behind | PRESERVED (commits intact) |
| `frontend/package-lock.json` | **deleted (unstaged)** | **present, staged as modified** | **LOST — user intent undone (NEW-04)** |
| `backend/docs/recovery/2026-08-06-baseline/` | untracked | untracked, 7 files intact | PRESERVED |
| `backend/docs/recovery/barang-remove-scope-check-investigation.md` | untracked | untracked, intact | PRESERVED |
| `backend/docs/recovery/nomor-surat-reservasi-audit.md` | untracked | untracked, intact | PRESERVED |
| `docs/` (previous audit report) | untracked | untracked, intact | PRESERVED |
| `backend/docs/recovery/nomor-surat-bug-investigation.md` | untracked | **tracked in HEAD, staged as deleted by the merge** | CHANGED (deletion staged, file present on disk) |

### 4.2 Files that disappeared from tracking

The merge staged deletions for files that the remote removed. Two of these are **database migrations whose removal has functional consequences** (§14.2, NEW-02/NEW-03), and two are **recovery investigation documents** whose staged deletion would discard prior forensic work if the merge is committed without review:

- `backend/prisma/migrations/20260729000000_add_unique_nomor_surat_tahun_surat/migration.sql`
- `backend/prisma/migrations/20260805143022_baseline_satker_auditlog_notifikasi_prioritas/migration.sql`
- `backend/docs/recovery/nomor-surat-bug-investigation.md` (639 lines)
- `backend/docs/recovery/pre-fix-nomor-surat-backup-20260805_152443.json` (608 lines)

### 4.3 Repository preservation statement

This audit executed **only read-only commands**: `pwd`, `git rev-parse`, `git status`, `git branch -vv`, `git remote -v`, `git log`, `git show`, `git diff`, `git ls-files`, `git ls-tree`, `git ls-files -u`, `git cat-file`, `git merge-base`, `git rev-list`, `git reflog`, `git config --get-regexp`, `git hash-object`, `cat`, `sed`, `grep`, `find`, `ls`, `node -e` (JSON parsing only), and `curl` (read-only HTTP). **No commit, no merge, no abort, no checkout, no restore, no stash, no reset, no clean, no npm install/update, no prisma command, no deployment, no Vercel access, and no file modification outside the creation of this report.**

---

## 5. Post-Pull Change Analysis

### 5.1 Ancestry

```
                 b6d8f43 (merge base, "Revert fix(barang)...")
                /        \
   8f9c4b4 (ours)        1834268 (theirs, origin/admin)
   d08b30d (HEAD)         + 51 commits, b6d8f43..1834268
```

Both sides survived the merge — **no local commit was lost**. `git merge-base --is-ancestor` confirms `16c0ed9`, `e205c79`, `d7e9093` and `b6d8f43` are all ancestors of both `HEAD` and `origin/admin`.

### 5.2 Did the remote change authentication or deployment code?

**Partially — authentication only, and in ways that do not affect the login contract.**

| File | Change | Assessment |
|---|---|---|
| `backend/src/routes/auth.routes.js` | `/heartbeat` moved to `setImmediate` detached DB write (lines 48–54) | **Benign.** Same auth requirements (`authMiddleware` only), same response shape `{success, serverTime}`. Removes a DB-pool blocking point. |
| `backend/src/middleware/auth.middleware.js` | `updateLastActivity` moved into `setImmediate(...)` (lines ~108–112) | **Benign / mildly positive.** Previously it was already fire-and-forget (`.catch(() => {})`); `setImmediate` additionally guarantees it does not run before the response is flushed. |
| `backend/src/services/auth.service.js` | `gantiPassword(userId, roles, {…})` — SUPER_ADMIN may not change own password; `updateLastActivity` throttled to 5 min via in-memory `Map` | **Behaviour change, intentional.** Controller updated in lockstep (`auth.controller.js:97` now passes `req.user.roles`) — the two changes are consistent, so no signature mismatch. The throttle reduces DB write pressure. |
| `backend/src/controllers/auth.controller.js` | passes `req.user.roles` into `gantiPassword` | Consistent with the service change. |
| `backend/vercel.json` | **unchanged** | Defect persists. |
| `backend/src/app.js`, `server.js`, `config/env.js`, `csrf.middleware.js`, `rateLimit.middleware.js`, `error.middleware.js`, `jobs/index.js` | **unchanged** | — |
| `frontend/src/lib/api.ts`, `frontend/src/services/auth.service.ts` | **unchanged** | Frontend login contract intact. |

**Login route contract — unchanged.** `backend/src/routes/auth.routes.js:34`:
```js
router.post('/login', loginLimiter, validate(loginSchema), authController.login);
```
Byte-identical before and after the merge.

### 5.3 What the remote changed in the frontend

103 files, overwhelmingly presentational: new components (`HapusBarangDialog`, `PencarianBarangAdmin`, `ResetPasswordDialog`, `SuperAdminSkeleton`, `HapusMassalPeminjamanDialog`, `PencarianPeminjam`), layout rewrites (`globals.css` +113, `super-admin/pengguna/page.tsx` +1078, `admin/dashboard/kategori/[kategori]/page.tsx` +325), and a login-page redesign (`frontend/src/app/(auth)/login/page.tsx` +284).

The frontend login page was substantially rewritten. Its network contract is unchanged: `frontend/src/services/auth.service.ts:18` still issues `api.post('/auth/login', data)` against the axios instance in `frontend/src/lib/api.ts`.

---

## 6. Dependency and Lockfile Integrity

### 6.1 Layout

npm workspaces are configured at the repository root (`package.json:6-9`): `workspaces: ["backend", "frontend"]`. **Three** lockfiles are tracked:

| Lockfile | Tracked | Valid JSON | Notes |
|---|---|---|---|
| `package-lock.json` (root) | yes | **NO — conflict markers at line 7729** | The only workspace-authoritative lockfile |
| `frontend/package-lock.json` | yes | yes | **Stale** (see §6.3) |
| `backend/package-lock.json` | yes | yes | Consistent with `backend/package.json` |

```
$ node -e 'require("./package-lock.json")'
SyntaxError: /home/kir/Documents/BMN/projek BMN/BMN/package-lock.json: Expected double-quoted property name in JSON at position 192720 (line 7729 column 1)
```

**The root lockfile cannot be parsed.** `npm install` / `npm ci` at the root will fail immediately. The two per-workspace lockfiles are *not* used by npm workspaces and are inert under `npm install`; they are historical artifacts.

### 6.2 The conflict

```
git ls-files -u package-lock.json
100644 12a318c2d52331b20d95b5d4cd6cbf9e8b4c7420 1   package-lock.json   (base)
100644 09a328bbcea6a95086b211bd1283fe2a8a08bc6e 2   package-lock.json   (ours = HEAD)
100644 23f14bd2e1ab9d01d7b16f5ce5382bf45be83597 3   package-lock.json   (theirs = origin/admin)
```

Resolving each stage for the two packages in dispute:

| Stage | Source | `@hookform/resolvers` | `zod` (root) | `zod` (frontend) |
|---|---|---|---|---|
| 1 — base (`b6d8f43`) | — | `node_modules/@hookform/resolvers` **5.4.0** (hoisted) | 3.25.76 | `frontend/node_modules/zod` 4.4.3 |
| 2 — ours (`d08b30d`) | local commits `8f9c4b4`+`d08b30d` | **`frontend/node_modules/@hookform/resolvers` 5.7.1** (nested under frontend) | 3.25.76 | 4.4.3 |
| 3 — theirs (`1834268`) | `origin/admin` | `node_modules/@hookform/resolvers` **5.5.7** (hoisted to root) | 3.25.76 | 4.4.3 |

The conflict region (lines 7729–7841 of the worktree file) is exactly the hoisted `node_modules/@hookform/resolvers` block: ours has nothing there (it is nested under `frontend/`), theirs adds the hoisted block.

**Root cause of the divergence:** `origin/admin` removed the `overrides` block from the root `package.json` (5 lines) that local commit `d08b30d` had added:

```jsonc
// package.json (HEAD — retained by the merge)
"overrides": {
  "@hookform/resolvers": {
    "zod": "^4.4.3"
  }
},
```
`origin/admin` has no `overrides` block (`git diff HEAD origin/admin -- package.json` shows exactly this 5-line removal).

### 6.3 Manifest ↔ lockfile inconsistencies (pre-existing, not introduced by the merge)

| Manifest requirement | Root lockfile | `frontend/package-lock.json` | `backend/package-lock.json` | Installed on disk |
|---|---|---|---|---|
| `frontend/package.json:13` `@hookform/resolvers: ^5.5.7` | 5.5.7 (theirs) / 5.7.1 (ours) | **3.10.0** ❌ | — | `frontend/node_modules` → **5.7.1** ✅ |
| `frontend/package.json:32` `zod: ^4.4.3` | 4.4.3 | **3.25.76** ❌ | 3.25.76 ✅ | `frontend/node_modules` → **4.4.3** ✅ |
| `backend/package.json:48` `zod: ^3.23.8` | 3.25.76 ✅ | — | 3.25.76 ✅ | root `node_modules` → 3.25.76 ✅ |

`frontend/package-lock.json` is **stale in both `HEAD` and `origin/admin`** — it is not a merge artifact. Its own root manifest block declares `"@hookform/resolvers": "^3.9.1"` (line 11) and resolves `zod 3.25.76`, contradicting `frontend/package.json` (`^5.5.7` / `^4.4.3`). This is exactly what the pre-pull deletion of that file was intended to remove — and the merge undid it (NEW-04).

The **installed** `node_modules` tree matches **our** (stage-2) layout, not `origin/admin`'s: root `node_modules/zod` = 3.25.76 and `node_modules/@hookform/resolvers` = **absent**; `frontend/node_modules/zod` = 4.4.3 and `frontend/node_modules/@hookform/resolvers` = 5.7.1. The installed tree therefore corresponds to local `HEAD`, not to the merged state.

### 6.4 Zod / `@hookform/resolvers` compatibility assessment

- The **backend** uses `zod ^3.23.8` (`backend/package.json:48`) with `express-validator`/`zod` validators — a **v3** API surface.
- The **frontend** uses `zod ^4.4.3` (`frontend/package.json:32`) with `@hookform/resolvers ^5.5.7` — `@hookform/resolvers` v5 requires the **Zod v4** standard-schema API.
- These two majors cannot share one hoisted `zod` package. The two viable resolutions are exactly the two lockfile stages: **nest** `@hookform/resolvers` under `frontend/` (ours, 5.7.1) or **hoist it and force `zod@4`** via `overrides` (theirs, but with the `overrides` block removed upstream). Because the merge kept the root `overrides` block while taking neither lockfile side cleanly, the resolution must be made deliberately — **not** by picking "ours" blindly, since `origin/admin`'s `frontend/package.json` now requires `^5.5.7` (satisfied by 5.7.1) while `overrides` forces `zod@^4.4.3` into the resolvers subtree.

**No `npm install`, `npm update`, `npm ci`, or lockfile regeneration was executed during this audit.** All dependency findings above are static analysis of the three lockfiles, the manifests, and the on-disk `node_modules`.

---

## 7. Vercel Entry-Point Audit

### 7.1 The configuration — unchanged in every ref

`backend/vercel.json` (worktree, lines 1–17):

```json
{
  "version": 2,
  "builds": [ { "src": "src/server.js", "use": "@vercel/node" } ],
  "routes": [ { "src": "/(.*)", "dest": "src/server.js" } ],
  "installCommand": "npm install",
  "devCommand": "npm run dev",
  "regions": ["sin1"]
}
```

| Ref | `builds[0].src` | `routes[0].dest` |
|---|---|---|
| merge base `b6d8f43` | `src/server.js` | `src/server.js` |
| local `HEAD` `d08b30d` | `src/server.js` | `src/server.js` |
| `origin/admin` `1834268` | `src/server.js` | `src/server.js` |
| current worktree | `src/server.js` | `src/server.js` |

**F-01 is confirmed and was NOT remediated by the synchronization.** The remote history does not contain the fix.

### 7.2 Regression history — revalidated

```
git log --all --oneline --follow -- backend/vercel.json
5b82441 merge
703bb92 fix(restore): strip nomorSurat/tahunSurat saat restore Peminjama
e205c79 chore: add Vercel deployment configs for frontend and backend
cc44de5 fix: vercel entry point ke app.js bukan server.js
16c0ed9 fix: vercel entry point ke app.js bukan server.js
b12961e 3
9d6c939 3
```

- `16c0ed9` (2026-06-14) "fix: vercel entry point ke app.js bukan server.js" — introduced the correct entry.
- `e205c79` (2026-07-07) "chore: add Vercel deployment configs for frontend and backend" — **reverted it**, restoring `src/server.js`. `e205c79` is an ancestor of both `HEAD` and `origin/admin`.
- `703bb92` (2026-08-05) and `5b82441` "merge" re-touched the file but did **not** change the entry point (`src/server.js` in all four refs, §7.1).

**Conclusion:** the entry-point regression is **present in the canonical remote `origin/admin`**, so any future deploy of `origin/admin` reproduces the outage. It is not a local-only defect.

### 7.3 The configured entry point is invalid for `@vercel/node`

`backend/src/server.js` (52 lines, complete):

| Line(s) | Content | Serverless compatibility |
|---|---|---|
| 5 | `const app = require('./app');` | Loads the valid Express app — but never exports it. |
| 9 | `const { registerAllJobs } = require('./jobs');` | Pulls the cron registry into the function bundle. |
| 13 | `await cekKoneksiDatabase();` | **Blocking DB connect at import time.** `cekKoneksiDatabase` (`backend/src/config/database.js:42-50`) re-throws on failure. |
| 16 | `registerAllJobs();` | Registers `node-cron` schedules **inside a request-scoped function**. |
| 18 | `const server = app.listen(env.port, () => {…})` | **Starts an HTTP listener inside a serverless invocation.** The platform already owns the socket; the function never returns a response. |
| 28–31 | `const keepAlive = setInterval(() => prisma.$queryRaw\`SELECT 1\`, 4*60*1000)` | **Long-lived timer.** Vercel freezes or reclaims the instance; a timer can never keep a function alive. |
| 34–45 | SIGINT/SIGTERM handlers → `process.exit(0)` | Process-exit semantics that do not apply to a serverless lifecycle. |
| 46–49 | `catch { logger.error(...); process.exit(1); }` | **`process.exit(1)` on any startup error** → the invocation is killed with no response. |
| 52 | `mulai();` | **Executed at module import.** |
| — | **`module.exports` — ABSENT** | ❌ **No request handler is exported.** `@vercel/node` requires a default export that is a request handler. |

**Answers to the Phase-3 questions:**

1. *Is the current serverless entry point valid?* — **No.** It exports no handler.
2. *Does the configured entry point export a compatible handler?* — **No.** `module.exports` is absent from `backend/src/server.js`.
3. *Does the serverless entry point execute `app.listen()`?* — **Yes**, line 18, inside `mulai()` invoked at line 52.
4. *Does application startup trigger filesystem writes?* — **Conditionally yes** — see §8. `backend/src/config/env.js:72` performs `fs.writeFileSync` whenever the JWT secrets are not both present in the environment.
5. *Does initialization require a persistent process?* — **Yes.** `app.listen` + `setInterval` keep-alive + `node-cron` schedules all assume a long-lived process.
6. *Are any modules initialized in an incompatible order?* — **Yes.** `backend/src/config/env.js:80` runs `ensureJwtSecrets()` at **module load**, i.e. before any request can be served and before the framework can handle a failure; an exception there is uncaught and aborts the invocation.
7. *Is the previous regression still present?* — **Yes**, in the worktree, in `HEAD`, and in `origin/admin`.

### 7.4 The correct entry point exists and is valid

`backend/src/app.js` (73 lines):

| Line(s) | Content |
|---|---|
| 18 | `const app = express();` |
| 22 | `app.set('etag', false);` |
| 26–30 | `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })` |
| 34 | `compression()` |
| **37–42** | **`cors({ origin: env.clientUrl, credentials: true })`** |
| 45–47 | `express.json()`, `express.urlencoded()`, `cookieParser()` |
| 50–52 | `morgan('dev')` (development only) |
| 55 | `express.static(path.resolve(__dirname, '../uploads'))` |
| 59 | `app.use('/api', etagMiddleware)` — before auth, GET-only short-circuit |
| 62 | `app.use('/api', apiRoutes)` |
| 65–67 | `GET /` → JSON health payload |
| 70–71 | `notFoundHandler`, `errorHandler` |
| **73** | **`module.exports = app;`** ✅ |

There is **no** `backend/api/index.js`, so Vercel's zero-config `/api` convention is unavailable as a fallback; the explicit `builds`/`routes` in `backend/vercel.json` is the only routing mechanism in play.

`backend/package.json` compounds the confusion: `"main": "src/server.js"` (line 5) and `"start": "node src/server.js"` (line 9) — correct for a long-running Node server, wrong for a serverless entry. The `dev` script (`nodemon src/server.js`) is legitimate and must keep working, so `server.js` cannot simply be deleted.

---

## 8. JWT Initialization Audit

### 8.1 `ensureJwtSecrets()` — the write path

`backend/src/config/env.js`:

| Line(s) | Behaviour |
|---|---|
| 12 | `dotenv.config({ path: path.resolve(__dirname, '../../.env') })` — loads `backend/.env` if present. On Vercel that file is **not in the repository** (`.gitignore` excludes it), so this is a no-op there and `process.env` comes from the platform. |
| 14 | `const isProduction = process.env.NODE_ENV === 'production'` |
| 15 | `const envFilePath = path.resolve(__dirname, '../../.env')` → `backend/.env` |
| 38–39 | `hasAccessSecret` / `hasRefreshSecret` — a secret counts as present only if set **and** not equal to the dev placeholder strings. |
| **42–44** | **Early return when both secrets are present.** No filesystem access in this case. |
| 47–48 | `crypto.randomBytes(32).toString('hex')` — **non-deterministic** secret generation. |
| 52–54 | `fs.existsSync` / `fs.readFileSync` on `backend/.env` |
| 57–66 | `updateOrAdd()` — regex line replacement |
| **72** | **`fs.writeFileSync(envFilePath, envContent + '\n', 'utf8')`** ← filesystem write |
| 75 | `dotenv.config({ path: envFilePath, override: true })` |
| **80** | **`ensureJwtSecrets();` — invoked at module load**, i.e. on *every* serverless invocation, not once per process. |
| 83–89 | `validateSecret()` — warns only if a secret is shorter than 32 chars; **does not fail** |
| 156–166 | `reset-secrets` CLI branch — `process.argv.includes('reset-secrets')`; inert in production invocations. |

### 8.2 Findings

- **The write is unconditional in the failure branch.** If either `JWT_ACCESS_SECRET` or `JWT_REFRESH_SECRET` is missing from the platform environment, `fs.writeFileSync` targets `backend/.env` inside the function bundle. On Vercel the deployment filesystem is read-only, so this raises `EROFS` — or `ENOENT` if the `backend/` directory layout differs in the built bundle. The exception propagates out of module load → the invocation aborts → `FUNCTION_INVOCATION_FAILED`. **This is an independent second failure path that produces the exact same observable symptom as the entry-point defect.** It cannot be ruled out without access to the function logs.
- **Callers:** exactly one — the module-level call at `env.js:80`. `ensureJwtSecrets` is not exported and is not called from `app.js`, `server.js`, or any route.
- **Production vs. development:** identical code path. The only difference is that the write *succeeds* on a developer machine. **There is no `isProduction` guard anywhere in `ensureJwtSecrets`.**
- **Determinism:** secret generation is random per invocation. Two consecutive cold starts with no configured secret produce **different** secrets — so any token issued by one instance is unverifiable by another. This is a latent multi-instance correctness bug even where the write happens to succeed.
- **Secret values are never exposed** in this report. Only variable *names* and code behaviour are documented.

### 8.3 Environment-variable documentation gap

`backend/.env.example` does **not** list `JWT_ACCESS_SECRET` or `JWT_REFRESH_SECRET` (verified by key-name scan: the file declares `ADMIN_*`, `APP_URL`, `BLOB_READ_WRITE_TOKEN`, `CLIENT_URL`, `DATABASE_URL`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`, `MAX_FILE_SIZE_MB`, `NODE_ENV`, `PORT`, `SUPER_ADMIN_*` — no `JWT_*_SECRET`). A developer or an operator provisioning a Vercel project from the example file will therefore never set the two variables that the code depends on, and will hit the filesystem-write path in production. This is a **contributing factor** to the outage class, not the primary cause.

---

## 9. Cron and Serverless Lifecycle Audit

### 9.1 Inventory

| Job | File | Schedule mechanism | Registered from |
|---|---|---|---|
| Notifikasi pensiun | `backend/src/jobs/notifikasiPensiun.job.js:286-300` | `node-cron` (`cron.schedule(JADWAL_CRON, jalankanNotifikasiPensiun, …)`, line 290) | `registerAllJobs()` |
| Backup | `backend/src/jobs/backup.job.js:18-…` | `node-cron` (`cron.schedule(CRON_EXPRESSION, …)`, line 22) | `registerAllJobs()` |
| Registry | `backend/src/jobs/index.js:15-39` | `registerAllJobs()` → iterates `[notifikasiPensiunJob, backupJob]` | **`backend/src/server.js:16` only** |

`node-cron ^4.6.0` (`backend/package.json:43`).

### 9.2 Findings

- **Registration is coupled to the self-starting server.** `registerAllJobs()` is invoked from `backend/src/server.js:16` and from nowhere else. Consequences branch on the entry point:
  - *Entry stays `server.js`* (current state): every cold start of the function re-registers the schedules. Because the function also calls `app.listen()` and then `process.exit(1)` on failure, the lifecycle is undefined. If any invocation ever survives long enough, `node-cron` would schedule work inside a request-scoped, freezable instance. **Duplicate execution is possible** when the platform keeps several instances alive, and **guaranteed non-execution** once the instance is frozen — a serverless function that is never invoked runs nothing.
  - *Entry becomes `app.js`* (recommended): `registerAllJobs()` is never called, so **the two scheduled jobs silently stop running**. This is a **business-behaviour regression that must be handled explicitly** as part of the P0 fix — the backend must not be "fixed" into a state where pension notifications and backups quietly cease.
- **Both jobs assume a persistent process.** `node-cron` schedules are in-process timers; there is no leader election, no distributed lock, and no idempotency guard visible in `register()`.
- **Backup writes to the filesystem.** `backend/src/jobs/backup.job.js` writes backups; on Vercel the only writable location is `/tmp`, which is **ephemeral and per-instance** — a backup written there is neither durable nor retrievable. The backup job's effectiveness under a serverless runtime is therefore **questionable even if it were scheduled correctly**.
- **No keep-alive dependency is required by the jobs themselves**, but the `server.js` keep-alive interval (`server.js:28-31`) exists solely to hold a Neon compute open — an objective that a serverless platform manages (or does not) on its own.

### 9.3 Recommended architecture (design only — **not implemented**)

Preserve the business behaviour of both scheduled tasks while removing the process-lifetime dependency:

- **Preferred:** Vercel Cron Jobs (`crons` array in `backend/vercel.json`) pointing at dedicated, idempotent HTTP endpoints, e.g. `GET /api/internal/cron/notifikasi-pensiun` and `GET /api/internal/cron/backup`. Each endpoint must be idempotent and protected by a shared secret header so it cannot be triggered externally. This requires a Hobby/Pro plan check on the Vercel project.
- **Alternative:** an external scheduler (cron on an existing infrastructure, or a managed scheduler) calling the same protected endpoints.
- **Fallback:** a dedicated long-running worker service — highest operational cost, only justified if the backup job must write to durable storage that Vercel's filesystem cannot provide.
- **In every option:** the `node-cron` registration in `backend/src/jobs/index.js` must be decoupled from `server.js` so that the local/development long-running mode keeps working exactly as today.

---

## 10. Authentication Security Audit

### 10.1 The login contract (must be preserved verbatim)

| Layer | File:line | Contract |
|---|---|---|
| Route | `backend/src/routes/auth.routes.js:34` | `router.post('/login', loginLimiter, validate(loginSchema), authController.login)` |
| Rate limit | `backend/src/middleware/rateLimit.middleware.js:26-45` | 10 failed attempts / 15 min, key = `IP-email` (`ipKeyGenerator` + lowercased email); `skipSuccessfulRequests: true`; skipped entirely outside production (line 22) |
| Validation | `backend/src/validators/auth.validator.js` | Zod `loginSchema` |
| Controller | `backend/src/controllers/auth.controller.js:30-55` | Sets `refreshToken` (httpOnly), `sipp_token` (httpOnly:false, for the Next.js middleware), `sipp_role` (httpOnly:false), and the CSRF cookie; responds `{success, message, data:{…, csrfToken}}` |
| Cookie policy | `backend/src/config/env.js:117-122` | production → `secure: true`, `sameSite: 'none'`, `httpOnly: true`, 7-day maxAge |
| CSRF | `backend/src/middleware/csrf.middleware.js:59-74, 78-105` | Double-submit cookie `csrf_token` + header `x-csrf-token`; constant-time compare (lines 25–39); **safe methods `GET`/`HEAD`/`OPTIONS` skip the check** (lines 80–83) |
| Token issuance | `backend/src/services/auth.service.js` | JWT access token (`Bearer`, mirrored to `sipp_token` cookie + localStorage) and refresh token (httpOnly cookie) |
| Session invalidation | `backend/src/services/auth.service.js` (`invalidateUserSessions`, `blacklistToken`) | Used by logout, password change, and `POST /api/auth/invalidate-session` (beacon on tab close) |
| Inactivity timeout | `backend/src/middleware/auth.middleware.js` | Roles loaded live from DB so promote/demote takes effect immediately; `updateLastActivity` on each protected request |

### 10.2 Would changing the entry point affect any of this? — **No.**

Every control above is reachable from `backend/src/app.js`'s import graph (`routes/index.js` → `auth.routes.js` → middleware/controllers/services). `app.js` mounts `apiRoutes` at line 62 and exports the app at line 73. `server.js` adds **only** the bootstrap concerns (DB check, cron registration, listener, keep-alive, signal handlers) — **no** middleware, route, cookie, token, or storage behaviour.

Consequently, repointing `backend/vercel.json` from `src/server.js` to `src/app.js`:

| Concern | Effect |
|---|---|
| Authentication initialisation | unchanged — `app.js` already requires `./config/env` and `./routes` |
| Session persistence | unchanged — refresh token is a stateless JWT in a cookie; session invalidation is DB-backed (`tokenVersion`) |
| Token validation | unchanged — `authMiddleware` is unchanged by the merge except for the `setImmediate` detach (§5.2) |
| Rate-limiter storage | unchanged — in-memory `MemoryStore`, already the case today |
| CSRF protection | unchanged — `csrf.middleware.js` is byte-identical to `HEAD` |
| Cookie behaviour | unchanged — `env.js` is byte-identical to `HEAD` |
| Database connection lifecycle | **changes**: `cekKoneksiDatabase()` is no longer called at startup. Prisma's lazy-connect is used instead. This is *better* for serverless (no import-time DB round-trip), but it removes the fail-fast DB check — an unreachable database will now surface as a 500 on first query rather than at boot. |
| Request context | unchanged |
| Error handling | unchanged — `errorHandler` at `app.js:71` |

### 10.3 Serverless-incompatibility notes (distinct from confirmed defects)

These are **architecture observations**, not proven vulnerabilities:

1. **In-memory rate limiting across instances.** `express-rate-limit ^8.5.2` uses the default `MemoryStore` (no `store` option is configured anywhere in `rateLimit.middleware.js`). On Vercel, each warm instance has its **own** counter and its own 15-minute window. The effective limit is therefore *N × 10* where N is the number of concurrent warm instances, and the window restarts whenever an instance is recycled. **Impact:** brute-force protection is weaker than the configured 10/15 min in a horizontally-scaled deployment. This is a genuine serverless incompatibility — but it is **not** a regression introduced by the merge and not the cause of the login failure. A shared store (e.g. a Redis/KV-backed store) would be required to restore the intended guarantee.
2. **In-memory activity throttle.** `auth.service.js` `updateLastActivity` uses a module-level `Map` (`lastActivityUpdate`, 5-minute throttle). Per-instance, so the throttle is best-effort. Low severity — it only reduces DB writes.
3. **`trust proxy` not configured.** `app.js` never calls `app.set('trust proxy', …)`. On Vercel, `req.ip` may be the proxy address rather than the client address unless the platform sets it. Because `ipKeyGenerator(req)` is used for every rate-limit key, a mis-resolved `req.ip` would collapse all users onto one key. **Not verified** in this audit (requires production request logs) — recorded as an observation, not a confirmed defect.
4. **`express-rate-limit` v8 + `keyGenerator`** — v8 requires an IPv6-safe key generator; the code correctly uses `ipKeyGenerator` (lines 7, 43, 63, 87, 108, 127, 147). ✅ No defect.

### 10.4 Confirmed security defects in the authentication path

**None.** No credential weakening, no missing validation, no algorithm-confusion risk, and no cookie downgrade was found. The CSRF double-submit implementation, the constant-time comparison, the `SameSite=None; Secure` production policy, and the `httpOnly`/`httpOnly:false` split (refresh token server-only; access token readable by the Next.js server middleware) are all correctly implemented.

### 10.5 The `origin/admin` authentication changes are safe

- `gantiPassword(userId, roles, body)` — controller `auth.controller.js:97` and service `auth.service.js:297-302` were updated **together**; no signature mismatch exists.
- SUPER_ADMIN is now blocked from changing their own password (403). This is a **hardening** change, not a weakening.
- `setImmediate` detachment of `updateLastActivity` reduces connection-pool contention and does not affect response semantics.

---

## 11. CORS Audit

### 11.1 The current configuration

```js
// backend/src/app.js:36-42
// CORS — izinkan frontend mengirim cookie (refresh token)
app.use(
  cors({
    origin: env.clientUrl,
    credentials: true,
  })
);
```
```js
// backend/src/config/env.js:95
clientUrl: process.env.CLIENT_URL || 'http://localhost:3000',
```

| Property | Observed | Assessment |
|---|---|---|
| Occurrences of CORS middleware | exactly **one** (`app.js:37`) | ✅ No duplicate/conflicting implementation |
| Allowed origin | the **literal string** `env.clientUrl` | ⚠️ See §11.3 |
| Origin validation | **none** — `cors` with a string `origin` emits that literal as `Access-Control-Allow-Origin` for **every** incoming `Origin`, without comparing it | ⚠️ See §11.3 |
| Allowed methods | `cors` default → `GET,HEAD,PUT,PATCH,POST,DELETE` | adequate for the app's verbs |
| Allowed headers | `cors` default → reflects `Access-Control-Request-Headers` | ✅ `content-type`, `authorization`, `x-csrf-token` are all accepted |
| Credentials | `credentials: true` → `Access-Control-Allow-Credentials: true` | ✅ required for the refresh-token cookie |
| Wildcard | **No literal `*` is used** | ✅ |
| OPTIONS handling | handled by `cors` (204 + `Allow-Methods`/`Allow-Headers`) | ✅ |
| Middleware order | helmet (26) → compression (34) → **cors (37)** → body parsers (45–47) → static (55) → etag (59) → `/api` (62) → 404 (70) → error handler (71) | ✅ CORS is **before** the routes and **before** the error handler, so error responses also carry CORS headers |
| `csrf.middleware.js` vs OPTIONS | skips `GET`/`HEAD`/`OPTIONS` (lines 80–83) | ✅ cannot interfere with preflight |
| `etag.middleware.js` vs OPTIONS | GET-only short-circuit | ✅ cannot interfere with preflight |
| Error-response CORS headers | `cors` is registered **before** `errorHandler` (71) | ✅ errors still carry ACAO/ACAC |

### 11.2 The frontend contract

```ts
// frontend/src/lib/api.ts:25-29
export const api = axios.create({
  baseURL: BASE_URL,          // line 11: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
  withCredentials: true,      // line 27
  headers: { Accept: 'application/json' },
});
```
Request interceptor (`api.ts:42-57`) adds `Authorization: Bearer …` and, for non-safe methods, `x-csrf-token` from the `csrf_token` cookie. Because the request carries non-simple headers and `withCredentials: true`, the browser **must** issue a CORS preflight before the `POST` — which is precisely the request that fails.

The **deployed** frontend was verified to target the correct backend:
```
GET https://bmn-s8g6.vercel.app/login
  -> chunk /_next/static/chunks/app/(auth)/login/page-10391d63fbf6119e.js
     contains: https://bmn-pi.vercel.app
                https://bmn-pi.vercel.app/api
```
`frontend/vercel.json` contains **no `rewrites`** → there is no same-origin API proxy; the browser talks to `bmn-pi.vercel.app` directly and cross-origin. **The frontend is correctly configured and is not the source of the failure.**

### 11.3 CORS assessment

**The CORS layer is not the cause of the reported symptom, but it does contain a latent weakness.**

- *Not the cause:* the `cors` package, when given a **string** origin, emits `Access-Control-Allow-Origin: <that string>` for every request regardless of the `Origin` header, and never rejects a request. A mis-set `CLIENT_URL` therefore produces the browser message *"The 'Access-Control-Allow-Origin' header has a value 'X' that is not equal to the supplied origin"* — **not** *"No 'Access-Control-Allow-Origin' header is present on the requested resource"*. The reported message, combined with the live `x-vercel-error: FUNCTION_INVOCATION_FAILED` on **every** path and method (§13), proves the request never reached the CORS middleware.
- *Latent weakness (SEC-01):* because the origin is an unvalidated literal with `credentials: true`, **any** origin can make credentialed cross-origin requests to the API and read the responses, provided `CLIENT_URL` is correctly set to the real frontend. The API is then effectively open to credentialed cross-origin access from attacker-controlled origins. This is a real security weakness — but it is **not** the outage, and it must **not** be "fixed" by widening anything. The correct remediation is a narrowing one: an explicit allowlist that rejects unknown origins.
- The recommended replacement shape (design only, **not implemented**) is a function-valued `origin` that returns the request origin **only if it is in an explicit allowlist**, and `undefined` otherwise, with `credentials: true` retained and `*` never used. The allowlist must contain `https://bmn-s8g6.vercel.app` plus any preview/staging origins the team intends to support.

---

## 12. Database and Environment Requirements

### 12.1 Environment variables actually referenced by the backend

Discovered by static scan of `process.env.*` across `backend/src`, `backend/prisma/seed.js` and `backend/scripts` — **not** an assumption:

| Variable | Used by | Required | Production impact |
|---|---|---|---|
| `NODE_ENV` | `env.js:14,92`; `database.js:19,22`; `app.js:50` | **Yes** | `production` enables `secure`/`SameSite=None` cookies (`env.js:118-119`), enables the rate limiters (`rateLimit.middleware.js:22`), suppresses `morgan` |
| `CLIENT_URL` | `env.js:95` → `app.js:39` | **Yes** | The CORS `Access-Control-Allow-Origin` literal. A wrong value yields a mismatched-origin browser error, not a missing header |
| `APP_URL` | `env.js:96` | Recommended | Used for links in notifications/emails |
| `DATABASE_URL` | `env.js:98`; Prisma (`database.js:16-20`) | **Yes** | Without it, Prisma has no datasource; queries fail at runtime. `env.js:169-171` only **warns** — it does not fail fast |
| `DIRECT_URL` | present in the local `backend/.env` | Optional | Direct (non-pooled) connection for migrations |
| `JWT_ACCESS_SECRET` | `env.js:101`; `auth.service.js` | **Yes** | If absent → `ensureJwtSecrets()` attempts a filesystem write (`env.js:72`) → `EROFS`/`ENOENT` → invocation abort → `FUNCTION_INVOCATION_FAILED` |
| `JWT_REFRESH_SECRET` | `env.js:102`; `auth.service.js` | **Yes** | Same as above |
| `JWT_ACCESS_EXPIRES_IN` | `env.js:103` | No (default `60m`) | Access-token lifetime |
| `JWT_REFRESH_EXPIRES_IN` | `env.js:104` | No (default `7d`) | Refresh-token lifetime |
| `PORT` | `env.js:94` | No | Only used by `server.js:18` — irrelevant once `app.js` is the entry |
| `MAX_FILE_SIZE_MB` | `env.js:108` | No (default 5) | Multer upload ceiling |
| `MAX_PEMINJAMAN_AKTIF` | `env.js:112` | No (default 3) | Concurrent-loan cap |
| `MAX_HARI_PINJAM` | `env.js:113` | No (default 365) | Loan-duration cap |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | `env.js:142-149` | Only if `EMAIL_ENABLED=true` | Email delivery |
| `EMAIL_ENABLED` | `env.js:142` | No (default `false`) | Master switch for SMTP |
| `EMAIL_NOTIFY_ADMIN` | `env.js:151` | No | Admin notification address |
| `ADMIN_NAMA`, `ADMIN_NIP`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | `env.js:124-129` | Only for seeding | Admin bootstrap credentials |
| `SUPER_ADMIN_NAMA`, `SUPER_ADMIN_NIP`, `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` | `prisma/seed.js` | Only for seeding | Super-admin bootstrap credentials |
| `PETUGAS_BMN_NAMA`, `PETUGAS_BMN_NIP`, `PETUGAS_BMN_UNIT_KERJA`, `PETUGAS_BMN_BAGIAN` | `env.js:133-138` | Recommended | Printed on the physical handover letter |
| `BLOB_READ_WRITE_TOKEN` | `backend/.env.example` only | Not referenced in `backend/src` | No runtime effect found |
| `VERCEL` | referenced in `backend/src` | Platform-injected | Vercel runtime detection |

### 12.2 Production values

**All production values are UNKNOWN.** No Vercel project settings were accessed (not authorised), no deployment logs were read, and no production `.env` was inspected. `backend/.env` exists locally (git-ignored) and contains localhost-oriented defaults; **local values are not evidence about production**. The `CLIENT_URL` value in production is specifically **UNKNOWN** and remains a documented verification item.

### 12.3 Database client lifecycle

`backend/src/config/database.js`:
- Lines 16–20 — `new PrismaClient({ log: … })` created at module load. Prisma connects **lazily** on first query, so module load does not open a socket.
- Lines 22–24 — the instance is cached on `globalThis` **only when `NODE_ENV !== 'production'`**. In production, a new `PrismaClient` is constructed per module instance. On Vercel the module is cached per warm instance, so this is one client per warm instance — acceptable, but it means **no reuse guarantee across instances**.
- Lines 27–39 — `beforeExit` / `SIGINT` / `SIGTERM` handlers call `prisma.$disconnect()`. Under serverless these are largely inert.
- Lines 42–50 — `cekKoneksiDatabase()` calls `prisma.$connect()` and **re-throws** on failure. It is called only from `server.js:13`, inside the `try` whose `catch` calls `process.exit(1)` (line 48).

**Consequence for the outage:** with `src/server.js` as the entry, the very first thing that happens is a *blocking* DB connect at import time; any DB unreachability, driver error, or connection-pool exhaustion terminates the invocation via `process.exit(1)` before a response can be produced. With `src/app.js` as the entry, that eager connect disappears entirely.

**Connection pooling:** `database.js:6-8` documents that Supabase Pooler has `pool_size: 15` and that `DATABASE_URL` should carry `connection_limit=3`. Whether production actually carries that parameter is **UNKNOWN**.

---

## 13. Production HTTP Diagnostics

Executed 2026-12-14 against the live deployments. All requests were read-only: `OPTIONS` and `GET` only. **No credentialed login attempt and no repeated login attempt was made.**

### 13.1 Backend — `https://bmn-pi.vercel.app`

| # | Method | Path | Status | Key headers | CORS headers |
|---|---|---|---|---|---|
| 1 | OPTIONS | `/api/auth/login` | **500** | `x-vercel-error: FUNCTION_INVOCATION_FAILED`, `x-vercel-id: sin1::7256s-…`, `content-type: text/plain`, `content-length: 96` | **none** |
| 2 | OPTIONS | `/` | **500** | `x-vercel-error: FUNCTION_INVOCATION_FAILED`, `sin1::9s6fj-…` | **none** |
| 3 | OPTIONS | `/api` | **500** | `x-vercel-error: FUNCTION_INVOCATION_FAILED`, `sin1::n2qct-…` | **none** |
| 4 | GET | `/api/auth/login` | **500** | `x-vercel-error: FUNCTION_INVOCATION_FAILED`, `sin1::wtbtm-…` | **none** |
| 5 | GET | `/` | **500** | `x-vercel-error: FUNCTION_INVOCATION_FAILED`, `sin1::lpkgc-…` | **none** |
| 6 | GET | `/api` | **500** | `x-vercel-error: FUNCTION_INVOCATION_FAILED`, `sin1::gcfrq-…` | **none** |

Request headers sent: `Origin: https://bmn-s8g6.vercel.app`, `Access-Control-Request-Method: POST`, `Access-Control-Request-Headers: content-type`.

**Observations:**
- The failure is **uniform across all paths and all methods**, including `GET /` which does not touch the database. This rules out a route-specific, DB-specific, or auth-specific cause and is consistent with a failure in the **function bootstrap**.
- `content-type: text/plain; charset=utf-8` and `content-length: 96` indicate a **platform-generated** error page, not an application JSON response. The Express application never produced a response.
- **No `Access-Control-Allow-Origin` header on any response** — exactly the condition the browser reports as *"No 'Access-Control-Allow-Origin' header is present on the requested resource"*. The reported browser symptom is fully explained by this.
- `x-vercel-id` prefixes `sin1::` — the function is deployed to `sin1`, matching `"regions": ["sin1"]` in `backend/vercel.json`. The function **is** being invoked; it is failing during invocation.
- `x-vercel-cache: MISS` — the responses are not cached artefacts; the function is genuinely being executed and failing.

### 13.2 Frontend — `https://bmn-s8g6.vercel.app`

| Method | Path | Status | Notes |
|---|---|---|---|
| GET | `/` | **200** | `x-vercel-cache: HIT`, `x-matched-path: /`, `content-type: text/html` |
| GET | `/login` | **200** | 22 357 bytes; chunk list extracted; contains `https://bmn-pi.vercel.app/api` |

The frontend is **healthy and correctly configured**; it targets the production backend and has no proxy. The outage is entirely backend-side.

### 13.3 Incident status

**The production backend outage is ACTIVE and UNCHANGED.** It was reported before the synchronization and remains observable now. The synchronization changed nothing in production — no deployment was triggered by this audit, and the merge has not been committed, so nothing in `origin/admin` could have reached Vercel.

---

## 14. Business Logic Regression Audit

### 14.1 The `barang` delete scope-check pair

```
d7e9093  2026-08-07  fix(barang): per-satker scope-check + TOCTOU defense pada delete
b6d8f43  2026-08-09  Revert "fix(barang): per-satker scope-check + TOCTOU defense pada delete"
```

**Why it was reverted — not documented in Git.** The revert commit message contains no explanation ("This reverts commit d7e9093…"). The only supporting analysis is the untracked working document `backend/docs/recovery/barang-remove-scope-check-investigation.md` (2026-08-06), which predates the fix and documents a review of `barang.service.js remove()`. **The reason for the revert is therefore NOT ESTABLISHED from the repository** — it must be obtained from the author or from issue/commit discussion. This is an explicit gap, not an inference.

**What the fix added** (from `git show d7e9093`):
- `backend/src/middleware/role.middleware.js` — a new read-only `barangScopeMiddleware()` (+40 lines) checking the barang's `kodeSatker` against the admin's `satkerAkses`, with `SUPER_ADMIN` bypass.
- `backend/src/routes/barang.routes.js` — `barangScopeMiddleware()` inserted on `DELETE /:id`, after `roleMiddleware('ADMIN')` (+3/−1).
- `backend/src/services/barang.service.js` — `remove()` wrapped the delete in `prisma.$transaction` with an in-transaction TOCTOU re-check of the satker scope (+66/−25).

**What the revert removed** (`git show b6d8f43`): all three of the above, −40 / +3 / −25.

**Current state — verified in the current worktree:**

```
$ grep -n "barangScopeMiddleware" backend/src/middleware/role.middleware.js
(no match)
```
`backend/src/services/barang.service.js` `remove()` contains **no** satker-scope check: it fetches the barang, checks for an active loan, deletes `detail_peminjaman` rows, deletes the barang, and writes an audit log. The only satker-aware middleware present is the generic `satkerMiddleware(kodeSatker)` (`role.middleware.js:39-…`), which is a different mechanism (it validates a satker path parameter against `req.user.satkerAkses`, lines 55-56).

**Assessment (CONFIRMED, HIGH):** with the scope check absent, an `ADMIN` whose `satkerAkses` does not include a barang's `kodeSatker` can delete that barang through `DELETE /api/barang/:id`. This is a **horizontal privilege escalation / missing object-level authorization** defect. It is a **business-logic defect, entirely independent of the deployment defect**, and it was **not** introduced by the synchronization — it predates it.

**`b6d8f43` is the merge base**, i.e. the revert is an ancestor of `origin/admin` as well. **The remote does not restore the fix.** The synchronized state therefore preserves this defect.

**Do not restore `d7e9093` automatically.** The stated motivation for the fix is sound, but the reason for the revert is unknown and the local branch is in a conflicted state; restoring it requires the owner's decision, and the revert may have been motivated by a legitimate functional problem (e.g. legitimate cross-satker deletion by an admin whose `satkerAkses` is empty — note `role.middleware.js:56` only enforces the check when `satkerAkses.length > 0`).

**Documentation agreement:** `backend/docs/recovery/barang-remove-scope-check-investigation.md` describes the *pre-fix* state and does not mention the revert, so it does **not** agree with the current implementation.

### 14.2 Database-migration regressions introduced by `origin/admin` (NEW-02, NEW-03)

These are **newly introduced by the synchronized history** and are the most consequential findings of this audit after the merge state itself.

**NEW-02 — the only migration that creates three live tables was deleted.**

Deleted by `origin/admin`:
`backend/prisma/migrations/20260805143022_baseline_satker_auditlog_notifikasi_prioritas/migration.sql` (79 lines), which contains:
```sql
CREATE TYPE "PrioritasNotifikasi" AS ENUM ('TINGGI', 'SEDANG', 'RENDAH');
CREATE TABLE "satker" (…);
CREATE TABLE "audit_logs" (…);
CREATE TABLE "notifikasi" (…);
CREATE UNIQUE INDEX "satker_kode_key" …;  -- + 7 further indexes
ALTER TABLE "notifikasi" ADD CONSTRAINT "notifikasi_userId_fkey" …;
```

Verification that no other migration covers them:
```
$ grep -rn 'CREATE TABLE "satker"\|CREATE TABLE "audit_logs"\|CREATE TABLE "notifikasi"' backend/prisma/migrations/
NONE (after removal)

$ grep -n 'CREATE TABLE' backend/prisma/migrations/20260613112132_init/migration.sql
17: CREATE TABLE "users"
33: CREATE TABLE "barang"
51: CREATE TABLE "peminjaman"
73: CREATE TABLE "detail_peminjaman"
```
`backend/prisma/schema.prisma` **still declares** `model Satker` (line 12), `model AuditLog` (line 154) and `model Notifikasi` (line 176).

**Impact:** the migration chain no longer provisions tables that the schema and the application require. On the **existing** production database the tables are already present (the migration was applied before it was deleted), so the live site is not immediately broken by this. But **`prisma migrate deploy` against a fresh database** — a new Vercel preview deployment, a CI environment, a new developer machine, or a disaster-recovery rebuild — **will not create `satker`, `audit_logs`, or `notifikasi`**, and every query against them will fail with *P2021: table does not exist*. `prisma migrate dev` will additionally report **drift** between the migration history and `schema.prisma`. **This is a latent environment-provisioning failure that will surface the next time a clean environment is built.**

**NEW-03 — the nomor-surat duplicate protections were removed at three levels.**

`git diff HEAD --ignore-all-space -- backend/prisma/schema.prisma`:
```diff
-  @@unique([nomorSurat, tahunSurat], name: "nomorSuratTahunSurat", map: "peminjaman_nomor_surat_tahun_surat_unique")
   @@index([userId])
   @@index([status])
   @@index([kodePeminjaman])
+  @@index([userId, status])
+  @@index([status, updatedAt])
```
and `git diff HEAD --ignore-all-space -- backend/src/services/nomorSurat.service.js` removes the entire advisory-lock block:
```diff
-  await db.$executeRaw`
-    SELECT pg_advisory_xact_lock(
-      hashtext(${jenis})::int,
-      ${tahun}::int
-    )
-  `;
```
plus the migration `backend/prisma/migrations/20260729000000_add_unique_nomor_surat_tahun_surat/migration.sql` (the `CREATE UNIQUE INDEX … WHERE "nomorSurat" IS NOT NULL AND "tahunSurat" IS NOT NULL` partial index) was deleted.

**Assessment (CONFIRMED removal, MEDIUM on residual risk):** three defence layers were removed — the DB partial unique index (schema + migration), the `pg_advisory_xact_lock` serialization, and the associated documentation of the `P2002` retry. What **remains** is the atomic counter allocation:
```sql
INSERT INTO "nomor_surat_counter" ("id","jenis","tahun","urutan") VALUES (gen_random_uuid(), …, 1)
ON CONFLICT ("jenis","tahun") DO UPDATE SET "urutan" = "nomor_surat_counter"."urutan" + 1
RETURNING "urutan";
```
This upsert **is** atomic at the row level and therefore still yields distinct sequence values under concurrency, so counter allocation itself remains sound. The residual risk is that the *belt-and-braces* protection against a duplicate `nomorSurat`/`tahunSurat` combination (which the application-level uniqueness relied on) is gone from the schema and the code. On the live database the unique index most likely still exists (the migration was applied before deletion), so production behaviour may be unchanged — but the schema, the code, and the migration history no longer agree. **Do not restore automatically**; this requires the owner's decision together with a deliberate database-drift assessment.

### 14.3 Other semantic changes from `origin/admin` (informational)

| Area | Change | Note |
|---|---|---|
| `backend/src/services/peminjaman.service.js` | +308 / −63 | Largest backend service change — loan logic |
| `backend/src/services/auditLog.service.js` | +204 / −19 | Audit-log enrichment (fits the "log aktivitas" remote commits) |
| `backend/src/controllers/userManagement.controller.js` | +90 / −1 | Super-admin user management |
| `backend/src/services/export.service.js` | +64 / −2 | Excel export rework |
| `backend/src/services/barang.service.js` | +47 / −2 | Item management |
| `backend/src/controllers/peminjaman.controller.js` | +50 / 0 | New endpoints |
| `backend/src/controllers/barang.controller.js` | +27 / −5 | Item endpoints |
| `backend/prisma/seed.js` | +26 / −1 | Seed data |
| `backend/.env.example` | +8 | New documented variables |
| `backend/scripts/renumber-duplicates.js`, `test-konkurensi-nomor-surat.js` | **deleted** | **The concurrency test for nomor surat was deleted together with the protection it tested** — the test coverage gap and the removal are coincident |
| `backend/docs/recovery/nomor-surat-bug-investigation.md` (+639 lines), `pre-fix-nomor-surat-backup-*.json` (+608) | **deleted** (staged) | Prior forensic documentation; the sibling files `nomor-surat-reservasi-audit.md` and the `2026-08-06-baseline/` directory remain untracked and intact |

---

## 15. Testing Baseline

### 15.1 Discovery

```
$ find . -path ./node_modules -prune -o -path '*/node_modules' -prune -o \
    \( -name '*.test.*' -o -name '*.spec.*' -o -name 'playwright.config*' \
       -o -name 'jest.config*' -o -name 'vitest.config*' \) -print
(no results)

$ ls -d e2e tests test __tests__ backend/tests frontend/tests
(all: No such file or directory)

$ grep -n '"test' package.json backend/package.json frontend/package.json
(no results)
```

**There is no automated test suite in this repository.** No unit, integration, end-to-end, authentication, CORS, or security tests exist. `playwright ^1.61.1` is declared as a root `devDependency` (`package.json:39`) but has **no configuration file and no test files** — it is an unused dependency.

`backend/package.json` defines no `test` script; `frontend/package.json` defines no `test` script; the root `package.json` defines no `test` script. The only quality scripts anywhere are `lint` and `build` (`frontend/package.json:8-9`).

### 15.2 Execution status

| Candidate | Status | Reason |
|---|---|---|
| Backend unit tests | **NOT EXECUTED — none exist** | No test files present |
| Frontend unit tests | **NOT EXECUTED — none exist** | No test files present |
| Integration / E2E tests | **NOT EXECUTED — none exist** | No test files present |
| Authentication tests | **NOT EXECUTED — none exist** | — |
| CORS / preflight tests | **NOT EXECUTED — none exist** | — |
| Security tests | **NOT EXECUTED — none exist** | — |
| `npm run lint` (frontend) | **NOT EXECUTED** | Not required by the audit scope; would also require the `node_modules` tree to be complete and consistent, which it currently is not (§6.3) |
| `npm run build` (frontend) | **NOT EXECUTED** | Same reason; also would require the resolved lockfile |
| `prisma validate` / `prisma migrate status` | **NOT EXECUTED** | Would require a resolved lockfile and a database connection; `prisma migrate` is state-changing and prohibited |

**No test result is claimed anywhere in this report.** The absence of a test suite is itself a finding: it means **no regression protection exists** for the P0–P3 remediations, and the verification steps in §17 must be executed manually.

---

## 16. Consolidated Root Cause Analysis

### A. Confirmed findings (directly supported by current repository + live production evidence)

| ID | Finding | Confidence |
|---|---|---|
| **C-01** | The repository is in an **unresolved merge state**: `.git/MERGE_HEAD` = `1834268`, one conflicted path (root `package-lock.json`), no merge commit, HEAD still `d08b30d`. | **HIGH** |
| **C-02** | The root `package-lock.json` contains **conflict markers** (lines 7729/7730/7841) and is **not parseable JSON** — `npm install`/`npm ci` at the workspace root fails. | **HIGH** |
| **C-03** | The branches have **diverged**: local `admin` is 2 ahead / 51 behind `origin/admin`; merge base `b6d8f43`. Both sides' commits survive. | **HIGH** |
| **C-04** | `backend/vercel.json` routes the `@vercel/node` build **and** the catch-all route to `src/server.js` — in the worktree, in `HEAD`, in `origin/admin`, and in the merge base. | **HIGH** |
| **C-05** | `backend/src/server.js` **exports no request handler** and executes `app.listen()` (line 18), `process.exit(1)` (line 48), cron registration (line 16) and a keep-alive interval (line 28) at import time (line 52). | **HIGH** |
| **C-06** | The production backend returns **HTTP 500 `x-vercel-error: FUNCTION_INVOCATION_FAILED`** for every path and method tested today (`OPTIONS`/`GET` on `/api/auth/login`, `/`, `/api`), with a platform-generated `text/plain` body and **no CORS headers**. | **HIGH** |
| **C-07** | The CORS middleware is registered exactly once, correctly ordered, non-wildcard, and would answer a preflight correctly — **it is not the cause**. The browser's "no ACAO header" message is explained by C-06. | **HIGH** |
| **C-08** | The frontend is healthy (HTTP 200) and the deployed bundle correctly targets `https://bmn-pi.vercel.app/api`. There is no API proxy. The frontend is not at fault. | **HIGH** |
| **C-09** | `ensureJwtSecrets()` (`backend/src/config/env.js:33-80`) runs at **module load** and calls `fs.writeFileSync` (`env.js:72`) whenever either JWT secret is absent from the environment, with **no `isProduction` guard**. On a read-only serverless filesystem this aborts the invocation with the *same* observable symptom as C-05. | **HIGH** (code) / **MEDIUM** (production reachability — see §20) |
| **C-10** | `registerAllJobs()` is called **only** from `backend/src/server.js:16`; both jobs use in-process `node-cron` schedules. Repointing the entry to `app.js` without relocating the scheduler would **silently stop** pension notifications and backups. | **HIGH** |
| **C-11** | `origin/admin` **deleted** the only migration creating `satker`, `audit_logs` and `notifikasi`, while `schema.prisma` still declares `model Satker` / `model AuditLog` / `model Notifikasi`. A fresh `prisma migrate deploy` will not create those tables. | **HIGH** |
| **C-12** | `origin/admin` **removed** the `pg_advisory_xact_lock` guard from `backend/src/services/nomorSurat.service.js`, **removed** the `@@unique([nomorSurat, tahunSurat])` constraint from `schema.prisma`, and **deleted** the corresponding migration — while the atomic counter upsert remains. | **HIGH** (removal) / **MEDIUM** (residual runtime risk) |
| **C-13** | The `barangScopeMiddleware` per-satker authorization check and the in-transaction TOCTOU re-check are **absent** (reverted by `b6d8f43`); `barang.service.js remove()` performs no satker-scope check. `b6d8f43` is the merge base, so `origin/admin` does not restore it either. | **HIGH** |
| **C-14** | The merge **restored** `frontend/package-lock.json`, undoing the user's pre-pull deletion. That lockfile is stale in both `HEAD` and `origin/admin`: its own manifest block declares `@hookform/resolvers: "^3.9.1"` and resolves `zod 3.25.76`, contradicting `frontend/package.json` (`^5.5.7` / `^4.4.3`). | **HIGH** |
| **C-15** | 194 files differ between the staged merge result and `HEAD` **only** by CRLF→LF normalization (`--ignore-all-space` yields an empty diff); 103 files differ semantically. | **HIGH** |
| **C-16** | The repository contains **no automated tests** of any kind (no test files, no test scripts, no test-runner configuration). | **HIGH** |
| **C-17** | The login route contract (`auth.routes.js:34`), the CSRF double-submit implementation, the cookie policy (`env.js:117-122`), the rate limiters and the frontend API client are **unchanged** by the merge and are **not** implicated in the outage. | **HIGH** |

### B. Historical findings (from the previous audit / Git history, not re-observed as current state)

| ID | Finding | Confidence |
|---|---|---|
| **H-01** | The entry-point regression was introduced by `e205c79` (2026-07-07) reverting the fix `16c0ed9` (2026-06-14). Both commits are ancestors of `HEAD` **and** of `origin/admin`. | **HIGH** |
| **H-02** | The previous audit's local CORS reproduction established that a string-valued `cors` origin always emits its literal ACAO, so a wrong `CLIENT_URL` would produce a *different* browser message than the one reported. | **HIGH** (re-derived from the `cors` semantics and confirmed by C-06/C-07) |
| **H-03** | The `cors` package semantics remain exactly as previously described (string origin ⇒ literal ACAO for every request). | **HIGH** |

### C. New findings (discovered in this post-pull audit)

| ID | Finding | Confidence |
|---|---|---|
| **NEW-01** | The synchronization **did not complete** — it stopped at a conflicted merge. The user-visible symptom (`git log` showing a plausible history) masked a broken, uncommitted, half-staged tree. | **HIGH** |
| **NEW-02** | **Migration-provisioning regression** introduced by `origin/admin` (see C-11). | **HIGH** |
| **NEW-03** | **Nomor-surat concurrency/integrity regression** introduced by `origin/admin` (see C-12). | **HIGH** |
| **NEW-04** | The user's pre-pull deletion of `frontend/package-lock.json` was **undone** by the merge (see C-14). | **HIGH** |
| **NEW-05** | **194 files were silently rewritten CRLF→LF** by the merge, staging a large non-semantic diff that will obscure review of the 103 real changes. | **HIGH** |
| **NEW-06** | **Missing object-level authorization** on `DELETE /api/barang/:id` — an `ADMIN` may delete a barang belonging to a satker outside their `satkerAkses` (see C-13). Distinct from, and not caused by, the deployment defect. | **HIGH** |
| **NEW-07** | `backend/.env.example` omits `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`, the two variables the auto-generation path depends on — an operator provisioning from the example file lands directly on the filesystem-write path (C-09). | **HIGH** |
| **NEW-08** | **In-memory rate limiting is per-instance** on Vercel, so the effective login limit is multiplied by the number of warm instances. An architectural incompatibility, not a regression, and not the cause of the outage. | **HIGH** (code) / **MEDIUM** (exploitability) |
| **NEW-09** | The **reason for the `barang` revert is not documented anywhere in the repository**. It must be obtained from the author before any restoration is considered. | **HIGH** |
| **NEW-10** | The 51 remote commits include a substantial frontend redesign (`super-admin/pengguna/page.tsx` +1078, `globals.css` +113, a rewritten login page +284) that has **never been built, tested, or reviewed** in this repository — there is no test suite and the merge is unresolved. | **HIGH** |

### D. Unverified assumptions (require additional access or evidence)

| ID | Assumption | How to verify |
|---|---|---|
| **U-01** | The production Vercel project for `bmn-pi` points at the `admin` branch of one of the two remotes, and at a specific commit. | Vercel dashboard → Project → Git settings / Deployments. **Not accessed — not authorised.** |
| **U-02** | Production `CLIENT_URL` equals `https://bmn-s8g6.vercel.app`. | Vercel project environment variables (names/values not read by this audit). |
| **U-03** | Production `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are both set (which would make C-09 inert in production). | Vercel environment variables + function logs. |
| **U-04** | Production `DATABASE_URL` is present, correctly formed, and carries the documented `connection_limit=3` for the Supabase pooler. | Vercel environment variables. |
| **U-05** | The *precise* thrown error in the failing invocation (missing default export vs. `EROFS` on `env.js:72` vs. `process.exit(1)` on `server.js:48`) — the two mechanisms produce identical external symptoms. | Vercel function logs for `bmn-pi`. |
| **U-06** | Whether the live production database still carries the `peminjaman_nomor_surat_tahun_surat_unique` index and the `satker`/`audit_logs`/`notifikasi` tables. | `prisma migrate status` against production (**state-changing tool — NOT EXECUTED**) or a read-only catalogue query by the owner. |
| **U-07** | Whether `req.ip` resolves correctly behind the Vercel proxy (`trust proxy` is never set). | Production request logs. |
| **U-08** | Which of the two remotes the Vercel backend project tracks. | Vercel dashboard. |

### E. Contradictions

| # | Contradiction | Resolution |
|---|---|---|
| **X-01** | The user's terminal output showed a plausible, continuous commit list, implying a successful pull. Git state shows an **unresolved, uncommitted merge**. | The history displayed was `HEAD` + the staged merge result's reflog artefacts; the merge was never committed. **Git state wins.** |
| **X-02** | The user's belief that the pull synchronised the branch. | **Refuted.** The branches diverged: 2 local vs 51 remote commits, with `b6d8f43` as the merge base. The remote history has *not* been integrated into a commit. |
| **X-03** | `backend/docs/recovery/nomor-surat-bug-investigation.md` was previously untracked; it is now **tracked and staged for deletion**. | `origin/admin` removed it from tracking. The file is still on disk. The merge staged its deletion. |
| **X-04** | `backend/docs/recovery/barang-remove-scope-check-investigation.md` describes the pre-fix `remove()` and presents the missing scope check as a defect, yet the fix was applied and then reverted two days later. | The document predates the fix and was never updated after the revert. **The document and the current implementation disagree.** |
| **X-05** | The previous audit reported "the deleted lockfile remains deleted"; post-pull it is present. | The merge **restored** it (NEW-04). The previous observation was accurate for the pre-pull state only. |
| **X-06** | `origin/admin`'s `frontend/package.json` requires `@hookform/resolvers ^5.5.7` while its own `frontend/package-lock.json` resolves `3.10.0`. | Pre-existing staleness in **both** sides; not a merge artifact (C-14). |
| **X-07** | `backend/prisma/schema.prisma` declares `model Satker`, `model AuditLog`, `model Notifikasi` while no migration in the tree creates those tables. | `origin/admin` deleted the creating migration (NEW-02). Schema and migration history now disagree. |
| **X-08** | The commit message of `2f23247` claims "pertahankan retry P2002", but no `P2002` handling exists in the current `nomorSurat.service.js` — the comment block was removed with the advisory lock. | The retry was documentation-level, not code-level, at that point; `origin/admin` removed the documentation. Not a functional regression by itself. |

---

## 17. Remediation Roadmap

**No remediation was implemented during this audit.** Every item below is a *design* requiring owner approval. Sequencing matters: **R-01 gates everything else**, because no build, install, or deployment is possible while the merge is unresolved.

| ID | Issue | Proposed change | Files | Priority | Risk | Verification |
|---|---|---|---|---|---|---|
| **R-01** | Unresolved merge; root lockfile is invalid JSON | Resolve the `package-lock.json` conflict **deliberately** (see §17.1), then commit the merge with an explicit message that records the merge-base and the two sides. Decide explicitly whether to keep the CRLF normalisation (see R-02) or restore CRLF. | `package-lock.json` (root), `.git/MERGE_HEAD` | **P0** | Medium — an incorrect resolution silently changes the resolved dependency tree | `node -e 'require("./package-lock.json")'` succeeds; `npm ls --workspaces` resolves; `git status` clean; `git log --graph --oneline -5` shows the merge commit with both parents |
| **R-02** | 194 files silently rewritten CRLF→LF | Add a `.gitattributes` (`* text=auto eol=lf`) and/or a one-time renormalisation commit **separately from the merge**, so the semantic diff is reviewable on its own | `.gitattributes` (new), 194 files | **P1** | Low technically; high review-cost if mixed into the merge | `git diff --ignore-all-space --stat` between merge parents shows only the 103 semantic files |
| **R-03** | Vercel entry point is invalid (`src/server.js`) | Repoint the `@vercel/node` build **and** the catch-all route at `src/app.js`, which exports the Express app (`app.js:73`). Keep `src/server.js` for local `npm run dev` / `npm start`. | `backend/vercel.json` | **P0** | Low — `app.js` is already the production-intended configuration and contains the full middleware chain | `OPTIONS /api/auth/login` returns 204 with `Access-Control-Allow-Origin: https://bmn-s8g6.vercel.app` and `Access-Control-Allow-Credentials: true`; `GET /` returns the app's JSON payload |
| **R-04** | JWT secrets are auto-generated with a filesystem write at module load | Make `ensureJwtSecrets()` a **no-op in production**: if `isProduction`, require both secrets to be present and fail with a clear, non-crashing configuration error; never write to the filesystem in production. Keep the generation path for local development only. | `backend/src/config/env.js` (lines 33–80) | **P0** | Low — the production path is currently unreachable in a working deployment, so the change only removes a failure mode | Function logs show no `EROFS`/`ENOENT`; `env.js` unit-checked manually for `NODE_ENV=production` |
| **R-05** | Production env vars unverified | Set and verify in the Vercel project: `NODE_ENV=production`, `CLIENT_URL=https://bmn-s8g6.vercel.app`, `APP_URL=https://bmn-pi.vercel.app`, `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (plus the optional `DIRECT_URL`, `SMTP_*`, `EMAIL_*`). Document them in `backend/.env.example`. | Vercel project settings (**owner action**); `backend/.env.example` | **P0** | Low | Pre-flight check that all six required names are present; `GET /` and `OPTIONS` succeed |
| **R-06** | Cron jobs are coupled to the self-starting server | Relocate both scheduled tasks to an idempotent, secret-protected HTTP endpoint invoked by **Vercel Cron** (`crons` in `backend/vercel.json`) or an external scheduler. Decouple `registerAllJobs()` from `server.js` so local long-running mode still schedules them. | `backend/vercel.json`; `backend/src/jobs/index.js`; `backend/src/jobs/*.job.js`; new `backend/src/routes/internal.cron.routes.js`; `backend/src/server.js` | **P1** | **Medium** — the backup job writes files; on Vercel only `/tmp` is writable and it is ephemeral. The backup objective may require a different storage target. | Trigger the endpoint manually once (no credentials, idempotent) and confirm a single execution; confirm no duplicate execution across two warm instances |
| **R-07** | CORS allows any origin with credentials | Replace the string `origin` with an explicit **allowlist** function that returns the request origin only when it is in the list. Never use `*`. Keep `credentials: true`. Allowlist: `https://bmn-s8g6.vercel.app` + explicitly approved preview origins. | `backend/src/app.js` (lines 36–42); `backend/src/config/env.js` (line 95 — add `CLIENT_URLS`) | **P1** | Low, but a misconfigured allowlist breaks the frontend — test both an allowed and a disallowed origin | Preflight from the allowed origin returns the matching ACAO; preflight from `https://evil.example` returns **no** ACAO; the login page still works end-to-end |
| **R-08** | In-memory rate limiting is per-instance | Replace the default `MemoryStore` with a shared store (Vercel KV / Redis) for `loginLimiter` and `apiLimiter`. | `backend/src/middleware/rateLimit.middleware.js` | **P2** | Medium — a shared store adds a network dependency to every request and a new failure mode | Two warm instances share counters: 11 rapid failed logins across both yield exactly one 429 |
| **R-09** | Missing object-level authorization on barang delete | Decide, with the owner, whether to re-apply `d7e9093` (per-satker scope check + in-transaction TOCTOU re-check) or to implement an equivalent that also satisfies the unknown reason for the revert (NEW-09). Add a test. | `backend/src/middleware/role.middleware.js`; `backend/src/routes/barang.routes.js`; `backend/src/services/barang.service.js` | **P1** | Medium — a naive restoration could break legitimate cross-satker workflows | A `DELETE` by an admin without access to the barang's satker returns 403 and performs no delete; an admin with access succeeds |
| **R-10** | Migration history no longer provisions `satker` / `audit_logs` / `notifikasi` | Restore `backend/prisma/migrations/20260805143022_baseline_satker_auditlog_notifikasi_prioritas/migration.sql` (or an equivalent forward migration) so a clean environment builds the schema `schema.prisma` declares. Reconcile with `prisma migrate status` against production before applying anything. | `backend/prisma/migrations/**`; `backend/prisma/schema.prisma` | **P1** | **High** — applying migrations to production could conflict with existing objects. Requires a read-only drift assessment first | `prisma migrate deploy` against a **scratch** database creates all tables in `schema.prisma`; `prisma migrate status` against production reports no drift |
| **R-11** | Nomor-surat duplicate protections removed | Decide whether to restore the `pg_advisory_xact_lock` guard and the `@@unique([nomorSurat, tahunSurat])` constraint (+ its migration), or to rely on the remaining atomic upsert. Restore the deleted concurrency test alongside. | `backend/src/services/nomorSurat.service.js`; `backend/prisma/schema.prisma`; `backend/prisma/migrations/**`; `backend/scripts/test-konkurensi-nomor-surat.js` | **P2** | Medium–high — the constraint may already exist in production; a duplicate `CREATE UNIQUE INDEX` would fail | A concurrency test with N parallel allocations yields N distinct `nomorSurat` values; `prisma migrate status` reports no drift |
| **R-12** | Stale `frontend/package-lock.json` | Either delete it (matching the user's original intent) so the root workspace lockfile is the single source of truth, or regenerate it to match `frontend/package.json`. **Do not leave both in a contradictory state.** | `frontend/package-lock.json` | **P3** | Low | `npm ls --workspaces` reports no invalid/extraneous packages; `npm run build --workspace=frontend` succeeds |
| **R-13** | Lockfile conflict resolution must be chosen deliberately | Given `frontend` needs `zod@4` + `@hookform/resolvers@5` while `backend` needs `zod@3`, resolve by **nesting** `@hookform/resolvers` under `frontend/` (the layout already on disk) and retaining the root `overrides` block for `@hookform/resolvers → zod@^4.4.3`. Re-verify against `origin/admin`'s `frontend/package.json` requirement `^5.5.7`. | `package-lock.json` (root); `package.json` | **P1** | Medium | `npm ls zod @hookform/resolvers --workspaces` shows `zod@3.x` for the backend and `zod@4.x` + `resolvers@5.x` under the frontend; both workspaces build |
| **R-14** | No automated tests | Add a minimal test baseline: (a) a CORS/preflight test, (b) an auth-flow test (login → CSRF → protected route → logout), (c) a barang scope-authorization test, (d) a migration/schema-consistency check (`prisma migrate diff` against a scratch DB). Choose a runner and wire a `test` script at the root. | new test files; `package.json`; `backend/package.json` | **P2** | Low | `npm test` executes and passes locally |
| **R-15** | Deployment hygiene | Add a CI smoke test that boots the built serverless function and asserts a 204 preflight with a correct ACAO, plus a check that `backend/vercel.json`'s `builds[].src` file exports a default handler. | CI workflow (new) | **P2** | Low | The workflow blocks a merge that would reintroduce the `src/server.js` entry |
| **R-16** | Documentation drift | Update `backend/docs/recovery/barang-remove-scope-check-investigation.md` to state the current (reverted) implementation and the reason for the revert once known; restore or archive the deleted nomor-surat investigation documents rather than letting the merge silently delete them. | `backend/docs/recovery/**` | **P3** | Low | Documents match the implementation in the merge commit |

### 17.1 Recommended resolution order

1. **R-01 / R-02** — get the repository into a committable state. Decide the `package-lock.json` resolution *before* committing; do not use `git checkout --ours/--theirs` reflexively, because neither stage is correct in isolation (§6.2) and the two sides disagree about where `@hookform/resolvers` lives.
2. **R-03 / R-04 / R-05** — restore backend availability (P0). These three are jointly sufficient; doing R-03 without R-04/R-05 risks landing on the second failure path (C-09).
3. **R-06** — relocate the scheduler **in the same release** as R-03, otherwise the backend comes up with pension notifications and backups silently disabled (C-10).
4. **R-07 / R-08 / R-09 / R-10 / R-11** — P1/P2 hardening and correctness.
5. **R-12 – R-16** — hygiene.

### 17.2 Regression risks and regression tests

| Change | Principal regression risk | Required test |
|---|---|---|
| R-03 entry point | Cron jobs silently stop (C-10); the eager DB check disappears so DB outages surface later | Confirm both jobs still fire after the change; confirm DB failure behaviour is acceptable |
| R-04 JWT guard | A mis-set environment now fails fast instead of silently generating secrets | Verify a production boot with secrets present, and the error path with one missing |
| R-06 cron relocation | Duplicate execution across instances; backups written to ephemeral `/tmp` | Manual idempotency check; two-instance duplicate check; confirm backup durability target |
| R-07 CORS allowlist | A typo in the allowlist breaks the login page in production | Allowed-origin and disallowed-origin preflight checks |
| R-08 shared rate-limit store | New network dependency on the hot path | 11-failed-login check across two instances; store-outage behaviour |
| R-09 barang scope | Legitimate cross-satker deletion blocked | Authorised and unauthorised `DELETE` cases |
| R-10 migration restore | Duplicate object creation against an existing production database | `prisma migrate status` against production **before** any apply; scratch-DB `migrate deploy` |
| R-13 lockfile resolution | Wrong zod major in either workspace breaks form validation at runtime | Build both workspaces; exercise one form validation path per workspace |

---

## 18. Acceptance Gates

| Gate | Criterion | Status | Evidence |
|---|---|---|---|
| **G1 — Repository Integrity** | Correct repository identified | **PASS** | `git rev-parse --show-toplevel` → `/home/kir/Documents/BMN/projek BMN/BMN` (E-01) |
| | Correct branch identified | **PASS** | `git branch --show-current` → `admin` (E-02) |
| | Remote configuration understood | **PASS** | `origin` = `MRafli127/BMN` (canonical, tracked), `fork` = `rakhaftn/BMN` (personal); reflog provenance (E-04, E-05) |
| | Synchronization status verified | **FAIL** | Merge unresolved: `MERGE_HEAD` present, `package-lock.json` conflicted, no merge commit, 2 ahead / 51 behind (E-06, E-07, E-08, E-09) |
| | Local work preserved | **PARTIAL → see note** | 2 local commits intact; 8 untracked recovery docs intact; **but `frontend/package-lock.json` deletion was undone by the merge** (E-10, E-11) |
| **G2 — Deployment Architecture** | Correct Vercel entry point | **FAIL** | `backend/vercel.json` → `src/server.js` in all four refs (E-12) |
| | Valid serverless export | **FAIL** | `backend/src/server.js` has no `module.exports`; `app.js:73` has the valid one but is unreferenced (E-13, E-14) |
| | No incompatible self-starting server | **FAIL** | `app.listen` (18), `process.exit(1)` (48), `setInterval` (28), `registerAllJobs` (16), import-time `mulai()` (52) (E-13) |
| | Startup behaviour understood | **PASS** | `env.js:80` module-load secret generation; `database.js:42-50` eager connect; `server.js:13` (E-16) |
| **G3 — Runtime Reliability** | JWT initialization compatible | **FAIL** | `fs.writeFileSync` at `env.js:72`, no production guard, non-deterministic generation (E-17) |
| | Database initialization compatible | **CONDITIONAL** | Lazy Prisma connect is compatible, but the eager `cekKoneksiDatabase()` in `server.js:13` is not; production `DATABASE_URL` UNKNOWN (E-18, E-45) |
| | Cron lifecycle understood | **PASS** (analysis) | `jobs/index.js:15` ← `server.js:16` only; `node-cron` in-process; relocation required with R-03 (E-19, E-20) |
| | No inappropriate process termination | **FAIL** | `process.exit(1)` at `server.js:48`; `process.exit(0)` at `server.js:40` (E-13) |
| **G4 — Authentication Security** | Login contract preserved | **PASS** | `auth.routes.js:34` unchanged; `auth.controller.js:30-55` unchanged in contract (E-21, E-22) |
| | JWT behavior preserved | **PASS** | `env.js:100-105`, `auth.service.js` unchanged apart from the intentional `gantiPassword` signature change (E-23) |
| | CSRF behavior preserved | **PASS** | `csrf.middleware.js` byte-identical to `HEAD`; OPTIONS skipped (80–83); constant-time compare (25–39) (E-24) |
| | Session invalidation preserved | **PASS** | `invalidateUserSessions` / `blacklistToken` reachable via `auth.routes.js:41, 58` (E-22) |
| | Rate limiting preserved | **CONDITIONAL** | Code intact, but the default in-memory store is per-instance on Vercel → effective limit scales with instance count (NEW-08) (E-25) |
| | Authorization preserved | **FAIL** | `barangScopeMiddleware` absent; `barang.service.js remove()` has no satker-scope check (NEW-06) (E-26) |
| **G5 — CORS** | Explicit origin policy | **FAIL** | `origin: env.clientUrl` is an unvalidated literal with `credentials: true` — any origin is echoed (SEC-01) (E-27) |
| | Correct preflight behavior | **CONDITIONAL** | `cors` is correctly placed and would answer preflight correctly **if the app ran**; unverifiable in production while G2 fails (E-28) |
| | Correct credential behavior | **PASS** | `credentials: true`; cookies `secure` + `SameSite=None` in production (`env.js:117-122`); `withCredentials: true` (`api.ts:27`) (E-29) |
| | No wildcard security regression | **PASS** | No literal `*` in the backend CORS configuration (E-27) |
| **G6 — Production Verification** | Backend responds | **FAIL** | HTTP 500 `FUNCTION_INVOCATION_FAILED` on all six probes (E-30) |
| | OPTIONS succeeds | **FAIL** | `OPTIONS /api/auth/login` → 500 (E-30) |
| | Login endpoint reaches application handler | **FAIL** | 500 platform response; `text/plain` body; no application JSON (E-30) |
| | Frontend/backend communication works | **FAIL** | Frontend 200 and correctly targets `bmn-pi.vercel.app/api`, but the backend cannot respond (E-31, E-32) |
| | No Vercel function invocation failure | **FAIL** | `x-vercel-error: FUNCTION_INVOCATION_FAILED` on every probe (E-30) |

**Note on G1 "Local work preserved":** the user's *commits* and *untracked documents* are intact. One specific uncommitted change — the deletion of `frontend/package-lock.json` — was reverted by the merge. Restoring the user's intent is part of R-01/R-12 and requires an owner decision, because the file is currently *staged* as present.

**No gate is marked PASS without cited evidence. No gate requiring production verification is marked PASS, because the production backend is down.**

---

## 19. Evidence Inventory

| ID | Evidence | Type | Command / source |
|---|---|---|---|
| E-01 | Repository root | Git | `git rev-parse --show-toplevel` |
| E-02 | Branch = `admin` | Git | `git branch --show-current` |
| E-03 | HEAD = `d08b30d` | Git | `git log -1 --oneline --decorate` |
| E-04 | Remotes: `origin` = `MRafli127/BMN`, `fork` = `rakhaftn/BMN` | Git | `git remote -v` |
| E-05 | `fork/admin` = `d08b30d`; reflog "update by push" 2026-08-10 | Git | `git reflog show refs/remotes/fork/admin` |
| E-06 | Merge in progress, `MERGE_HEAD` = `1834268` | Git | `cat .git/MERGE_HEAD`, `.git/MERGE_MSG` |
| E-07 | "You have unmerged paths" | Git | `git status` |
| E-08 | 2 ahead / 51 behind | Git | `git status -sb`, `git rev-list --left-right --count` |
| E-09 | Conflict stages 1/2/3 for `package-lock.json` | Git | `git ls-files -u package-lock.json` |
| E-10 | Conflict markers at 7729/7730/7841; JSON parse failure | File | `grep -n` on `package-lock.json`; `node -e 'require(...)'` |
| E-11 | 194 CRLF-only vs 103 semantic file changes | Git | `git diff --cached --stat` vs `--ignore-all-space --stat`; `git hash-object` per file |
| E-12 | `backend/vercel.json` → `src/server.js` in 4 refs | File / Git | `cat backend/vercel.json`; `git show <ref>:backend/vercel.json` ×4 |
| E-13 | `backend/src/server.js` — no export, `listen`/`exit`/`setInterval`/cron | File | `cat -n backend/src/server.js` |
| E-14 | `backend/src/app.js` — `module.exports = app` (73), cors (37–42) | File | `cat -n backend/src/app.js` |
| E-15 | `vercel.json` history: `16c0ed9` → `e205c79` → `703bb92` → `5b82441` | Git | `git log --all --follow -- backend/vercel.json` |
| E-16 | `env.js:80` module-load `ensureJwtSecrets()`; `database.js:42-50` | File | `cat -n backend/src/config/env.js`, `config/database.js` |
| E-17 | `env.js:72` `fs.writeFileSync`; no `isProduction` guard | File | `cat -n backend/src/config/env.js` |
| E-18 | `env.js:95` `clientUrl`; `env.js:117-122` cookie policy | File | `cat -n backend/src/config/env.js` |
| E-19 | `jobs/index.js:15,27-28`; `notifikasiPensiun.job.js:290`; `backup.job.js:22` | File | `cat -n`, `grep -n` |
| E-20 | `server.js:16` is the only caller of `registerAllJobs` | File | `cat -n backend/src/server.js` |
| E-21 | `auth.routes.js:34` login route unchanged | File | `cat -n backend/src/routes/auth.routes.js` |
| E-22 | `auth.controller.js:30-55` login handler and cookies | File | `cat -n backend/src/controllers/auth.controller.js` |
| E-23 | `auth.service.js` `gantiPassword` + 5-minute activity throttle | File | `git diff HEAD --ignore-all-space` |
| E-24 | `csrf.middleware.js:59-105` double-submit, OPTIONS skip | File | `cat -n backend/src/middleware/csrf.middleware.js` |
| E-25 | `rateLimit.middleware.js:22,26-45,40-44` in-memory store, `ipKeyGenerator` | File | `cat -n backend/src/middleware/rateLimit.middleware.js` |
| E-26 | `role.middleware.js` has no `barangScopeMiddleware`; `barang.service.js remove()` unscoped | File / Git | `grep -n`; `git show b6d8f43 --stat`; `git show d7e9093 --stat` |
| E-27 | `cors({origin: env.clientUrl, credentials:true})` — single instance, no wildcard | File | `cat -n backend/src/app.js:36-42` |
| E-28 | Middleware order: helmet(26) → compression(34) → cors(37) → parsers(45-47) → etag(59) → /api(62) → 404(70) → error(71) | File | `cat -n backend/src/app.js` |
| E-29 | `api.ts:11,25-29` `withCredentials: true`; `api.ts:42-57` CSRF/Auth interceptors | File | `sed -n '1,70p' frontend/src/lib/api.ts` |
| E-30 | **Production backend 500 `FUNCTION_INVOCATION_FAILED` on 6 probes** | HTTP | `curl -X OPTIONS/GET` against `bmn-pi.vercel.app` (E-30a–f) |
| E-31 | **Production frontend 200**, `x-vercel-cache: HIT` | HTTP | `curl https://bmn-s8g6.vercel.app/` |
| E-32 | **Deployed bundle targets `https://bmn-pi.vercel.app/api`** | HTTP | `curl` of `/_next/static/chunks/app/(auth)/login/page-*.js` + grep |
| E-33 | `frontend/vercel.json` has no `rewrites` → no API proxy | File | `cat frontend/vercel.json` |
| E-34 | 51 remote commits enumerated | Git | `git log --oneline b6d8f43..origin/admin` |
| E-35 | Root `package.json` `workspaces` + `overrides` (ours) vs no `overrides` (theirs) | File / Git | `cat package.json`; `git diff HEAD origin/admin -- package.json` |
| E-36 | Lockfile stages: base `5.4.0` hoisted / ours `5.7.1` nested / theirs `5.5.7` hoisted | Git | `git cat-file -p <stage blob>` + JSON parse |
| E-37 | `frontend/package-lock.json` stale: declares `^3.9.1`, resolves `3.10.0` / `zod 3.25.76` | File | `grep -n`; `node -e` |
| E-38 | Installed tree = ours layout: root `zod 3.25.76` + no root resolvers; `frontend/node_modules` = `zod 4.4.3` + `resolvers 5.7.1` | FS | `node -e` on `node_modules/*/package.json` |
| E-39 | **Deleted baseline migration was the only creator of `satker`/`audit_logs`/`notifikasi`** | Git / File | `git show HEAD:…/20260805143022_…/migration.sql`; `grep -rn 'CREATE TABLE "satker"'`; `grep '^model '` on `schema.prisma` |
| E-40 | `schema.prisma` `@@unique([nomorSurat, tahunSurat])` removed; advisory lock removed | File / Git | `git diff HEAD --ignore-all-space -- schema.prisma`, `nomorSurat.service.js` |
| E-41 | `b6d8f43` is the merge base → the revert is in `origin/admin` too | Git | `git merge-base HEAD origin/admin` |
| E-42 | Untracked recovery docs intact (8 files under `backend/docs/`) | FS | `find backend/docs -type f` |
| E-43 | Previous audit report intact | FS | `ls -la docs/audit/` |
| E-44 | **No test files, no test scripts, no test-runner config**; `playwright` unused | FS | `find`, `ls`, `grep -n '"test'` |
| E-45 | Environment-variable inventory (names only, no values) | Static | `grep -rhoE 'process\.env\.[A-Z_0-9]+' backend/src` |
| E-46 | `backend/.env.example` omits `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | File | `grep -oE '^[A-Z_0-9]+=' backend/.env.example` |
| E-47 | `origin/admin` semantic delta = 103 files (backend subset enumerated in §3.4) | Git | `git diff --cached --ignore-all-space --ignore-blank-lines --numstat` |
| E-48 | `auth.routes.js` / `auth.middleware.js` / `auth.service.js` / `auth.controller.js` changed by the remote, consistently | Git | `git diff HEAD --ignore-all-space -- <4 files>` |

---

## 20. Known Limitations

1. **No Vercel project access.** The Vercel dashboard, project settings, environment variables, deployment history and function logs were **not** accessed (not authorised). Consequently the *deployed* commit, the *deployed* branch, the *deployed* project↔repository linkage, the production environment-variable values, and the exact runtime exception are all **UNKNOWN**.
2. **The precise thrown error is undetermined.** The missing default export (`src/server.js`), the `fs.writeFileSync` failure (`env.js:72`), and `process.exit(1)` (`server.js:48`) all surface as the same `FUNCTION_INVOCATION_FAILED`. Distinguishing them requires the function logs (U-05). The remediation is designed to eliminate all three.
3. **No database was contacted.** No `prisma` command, migration, seed, or query was executed — against local, staging, or production. All schema findings are static (migration files vs. `schema.prisma`). Whether the live database already carries the dropped index and the three tables is **UNKNOWN** (U-06).
4. **No build, install, lint, or test was executed.** `node_modules` is partially populated and inconsistent with every lockfile stage (§6.3); the root lockfile is unparseable. Consequently the 51 remote commits have **never been built or type-checked in this repository** — NEW-10 is a real risk, not a formality.
5. **No credentialed production request was made.** The prior audit's single empty-bodied `POST /api/auth/login` (no credentials, no session, no meaningful rate-limit consumption) is **not repeated** here; six `OPTIONS`/`GET` probes suffice to establish the outage and are strictly read-only.
6. **The reason for the `barang` revert is unknown** (NEW-09). No Git, file, or document in the repository explains it.
7. **The merge was not completed, aborted, or altered.** Consequently §5.3's "real semantic delta" describes the *staged merge result*, not a committed state. Any further merge resolution could alter the exact file set.
8. **The deployed frontend bundle was sampled**, not exhaustively hashed. The login-page chunk was verified to contain the production backend URL; other chunks were checked and contained no alternate API URL.
9. **Local `.env` files were inspected for variable *names only*.** No value from `backend/.env`, `frontend/.env`, or `frontend/.env.local` appears anywhere in this report.
10. **The previous audit's local CORS reproduction could not be repeated here** because the local `node_modules` is incomplete (a documented pre-existing limitation). The CORS semantics relied upon (`cors` with a string origin echoes that literal for every request) are the package's documented, stable behaviour and were re-derived from the installed `cors@2.8.5` source semantics rather than re-executed.

---

## 21. Final Verdict

### 21.1 Classification

# FAIL — REPOSITORY INTEGRITY ISSUE

**Rationale.** The mandated classification options are evaluated against the evidence:

- *"PASS — READY FOR REMEDIATION"* requires that repository integrity be established. It is **not**: the working tree is an uncommitted, half-staged, conflicted merge; the root lockfile is unparseable; the branches have diverged 2/51; and one of the user's pre-pull local changes was silently undone by the merge. Source provenance for the intended next state **cannot** be established until the conflict is resolved deliberately.
- *"FAIL — REPOSITORY INTEGRITY ISSUE"* — **applies.** Git synchronization did not complete; the working tree is not a faithful checkout of either side; and the local uncommitted change to `frontend/package-lock.json` was reverted by the merge.
- *"FAIL — BACKEND ARCHITECTURE ISSUE"* — **also substantively true**, but it is the *secondary* condition: `backend/vercel.json` still routes to a non-exporting, self-starting `src/server.js` in the worktree, in `HEAD`, and in `origin/admin`. It is recorded here because the primary classification must be a single value, and the repository-integrity failure is the binding constraint — remediation cannot even begin (no install, no build, no deploy) until it is cleared.
- *"CONDITIONAL PASS"* and *"INVESTIGATION INCOMPLETE"* — **do not apply.** The investigation reached a firm, evidence-backed conclusion on every mandated question.

### 21.2 Production incident status (reported independently of the repository classification)

**AN ACTIVE AVAILABILITY INCIDENT — the BMN backend is fully down.** As of 2026-12-14, `https://bmn-pi.vercel.app` returns HTTP 500 `x-vercel-error: FUNCTION_INVOCATION_FAILED` for every path and method tested. The entire API — including login, logout, token refresh, and all data endpoints — is unavailable. The frontend at `https://bmn-s8g6.vercel.app` is healthy and correctly configured.

Because the backend does not run, the platform-level protections are likewise inert: **rate limiting** (`rateLimit.middleware.js`), **CSRF validation** (`csrf.middleware.js`), and **session invalidation** (`auth.service.js`) are all non-executing. They must be re-verified once the backend is restored.

### 21.3 Answers to the three questions this audit was commissioned to answer

1. **Did the synchronization succeed?** — **No.** It stopped at an unresolved conflict on the root `package-lock.json`; no merge commit exists; the branches remain 2 ahead / 51 behind. The repository must be resolved before anything else.
2. **Does the previous production outage still have the same root cause?** — **Yes, unchanged.** `backend/vercel.json` still points at `src/server.js` in every ref; `src/server.js` still exports no handler and still self-starts; the live backend still returns `FUNCTION_INVOCATION_FAILED` on every probe. The CORS message remains a symptom of a dead function, not a CORS defect.
3. **Are there new regressions introduced by the synchronization?** — **Yes, three significant ones**, all traced to the 51 incoming `origin/admin` commits: the **deletion of the only migration creating `satker`/`audit_logs`/`notifikasi`** (NEW-02), the **removal of the nomor-surat concurrency and uniqueness protections** (NEW-03), and the **restoration of the user's deleted `frontend/package-lock.json`** together with a **mass CRLF→LF rewrite of 194 files** (NEW-04, NEW-05). Separately, the audit **newly identified** a missing object-level authorization on `DELETE /api/barang/:id` (NEW-06), a documented-authorization gap in the CORS policy (SEC-01 / NEW-08), and the complete absence of any automated test coverage (C-16).

### 21.4 Readiness statement

**The project is NOT yet safe to enter remediation deployment.** It is safe to enter *remediation preparation* — the findings are established and the remediation sequence in §17 is defined.

The three blocking preconditions are:

1. **Resolve the merge deliberately** (R-01, R-13) and commit it, so the dependency tree is coherent and installable.
2. **Obtain the Vercel function logs** for `bmn-pi` to identify which of the three failure paths is actually firing in production (U-05) — this is a read-only owner action and materially reduces the risk of the P0 fix.
3. **Confirm the production environment variables** `CLIENT_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DATABASE_URL` (R-05, U-02/U-03/U-04).

Only after those three may the P0 fix (R-03 + R-04 + R-05, deployed together with R-06 so the scheduler is not silently disabled) be applied and the login flow verified end-to-end.

**Nothing in this report constitutes a declaration that the incident is fixed. No remediation, deployment, commit, merge, dependency installation, or database operation was performed. The repository is preserved exactly as found, with the single addition of this report file.**

---

*End of report. Generated by a read-only audit on 2026-12-14. Every finding cites a file path with line references, a Git command, or a captured HTTP response. Where evidence was unavailable it is marked UNKNOWN rather than inferred.*
