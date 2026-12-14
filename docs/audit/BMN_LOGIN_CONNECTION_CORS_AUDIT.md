# BMN — Login Connection Error: Backend–Frontend CORS, API Connectivity & Vercel Deployment Audit

- **Audit date:** 2026-12-14
- **Mode:** READ-ONLY (no application code, config, env, DB, or deployment was modified)
- **Repo:** `MRafli127/BMN` (fork `rakhaftn/BMN`), branch `admin`, HEAD `d08b30d`
- **Production FE:** https://bmn-s8g6.vercel.app — **Production BE:** https://bmn-pi.vercel.app

---

## 1. Executive Summary

The reported "CORS error" is **not** a CORS configuration defect. It is the downstream symptom of a **completely non-functional backend serverless function**.

Every request to `https://bmn-pi.vercel.app` — `OPTIONS /api/auth/login`, `GET /`, `GET /api`, and `POST /api/auth/login` — returns:

```
HTTP/2 500
x-vercel-error: FUNCTION_INVOCATION_FAILED
A server error has occurred
```

Because the function crashes during bootstrap, Express (and therefore the `cors` middleware at `backend/src/app.js:37-42`) never executes, so **no `Access-Control-Allow-Origin` header is ever emitted**. The browser therefore reports the preflight as failing with *"No 'Access-Control-Allow-Origin' header is present"* — exactly the message in the incident report.

The CORS layer itself is correctly ordered and works when the application boots (VERIFIED by local reproduction, Section 6.3). The root cause is the **Vercel build entry point**: `backend/vercel.json` routes every path to `src/server.js`, which is a long-running HTTP server bootstrap (calls `app.listen`, opens a DB connection, registers cron jobs, installs a keep-alive timer) and **exports no request handler**. `@vercel/node` requires the entry module to export a default request handler, so invocation fails immediately.

Git history shows this is a **regression**: the entry point was explicitly fixed to `src/app.js` on 2026-06-14 and silently reverted to `src/server.js` on 2026-07-07.

**Classification: READY FOR REMEDIATION** (root cause established by repository evidence + live production evidence).

---

## 2. Incident Description

Reported symptom (browser console):

```
login:1
Access to XMLHttpRequest at 'https://bmn-pi.vercel.app/api/auth/login'
from origin 'https://bmn-s8g6.vercel.app' has been blocked by CORS policy:
Response to preflight request doesn't pass access control check:
No 'Access-Control-Allow-Origin' header is present on the requested resource.

POST https://bmn-pi.vercel.app/api/auth/login net::ERR_FAILED
```

Observed by the auditor directly against production (Section 9): the backend returns HTTP 500 `FUNCTION_INVOCATION_FAILED` for **every** route, including non-CORS paths such as `GET /` and `GET /api`. The frontend deployment is healthy (`GET https://bmn-s8g6.vercel.app/` → 200, `x-vercel-cache: HIT`).

The `favicon.ico` 404 is unrelated cosmetic noise.

---

## 3. Repository Architecture

| Item | Finding | Evidence |
|---|---|---|
| Root package | npm workspaces `backend` + `frontend`, name `sipp-bmn` | `package.json` |
| Backend | Node.js (CommonJS) + **Express 4.21.1** + Prisma 5.22 (PostgreSQL) | `backend/package.json` |
| Backend deps of interest | `cors ^2.8.5` (installed 2.8.6), `helmet`, `compression`, `cookie-parser`, `express-rate-limit`, `express-validator`, `jsonwebtoken`, `multer`, `zod` | `backend/package.json` |
| Frontend | **Next.js 14.2.16** (App Router, TypeScript) + React 18.3.1 + **axios 1.7.7** + Zustand 5 + react-hook-form | `frontend/package.json` |
| Deployments | Separate: FE = Next.js project (`frontend/vercel.json`), BE = single serverless function (`backend/vercel.json`) | both `vercel.json` |
| API base URL | `process.env.NEXT_PUBLIC_API_URL` (baked at build time) | `frontend/src/lib/api.ts:11` |
| Production BE routing | `routes: [{ src: "/(.*)", dest: "src/server.js" }]` → `@vercel/node` build of `src/server.js` | `backend/vercel.json` |
| Git state | Branch `admin`, HEAD `d08b30d`; **pre-existing uncommitted changes preserved**: `D frontend/package-lock.json`, untracked `backend/docs/recovery/*` | `git status --short` |
| Auth model | JWT access token (Bearer, `localStorage`) + refresh token & CSRF token in **cookies** (`SameSite=None; Secure` in prod) | `backend/src/config/env.js:117-122`, `backend/src/controllers/auth.controller.js:29-53` |

---

## 4. Frontend Login Flow (VERIFIED)

```
frontend/src/app/(auth)/login/page.tsx:49   handleSubmit -> kirim()
frontend/src/app/(auth)/login/page.tsx:52   await login(data)
frontend/src/hooks/useAuth.ts:14            store.login  (Zustand authStore)
frontend/src/services/auth.service.ts:18    api.post('/auth/login', data)
frontend/src/lib/api.ts:11                  BASE_URL = process.env.NEXT_PUBLIC_API_URL
frontend/src/lib/api.ts:25-29               axios.create({ baseURL, withCredentials:true, headers:{Accept:'application/json'} })
frontend/src/lib/api.ts:42-57               request interceptor: Authorization: Bearer <token>, x-csrf-token (non-safe methods)
frontend/src/lib/api.ts:89-185              response interceptor: 401 -> POST /auth/refresh -> retry; 403+csrf -> GET /auth/csrf-token -> retry
backend/src/routes/auth.routes.js:34        router.post('/login', loginLimiter, validate(loginSchema), authController.login)
backend/src/controllers/auth.controller.js:29  login handler
backend/src/services/auth.service.js:192    DB user lookup -> bcrypt compare -> resetUserSessions -> issue access+refresh token
```

**Production URL origin — VERIFIED from the deployed bundle** (not from a local file):

```
GET https://bmn-s8g6.vercel.app/_next/static/chunks/app/(auth)/login/page-10391d63fbf6119e.js
  -> "https://bmn-pi.vercel.app/api"
```

So the frontend is calling the correct, current backend host. There is **no stale/outdated API URL** in the deployed frontend.

**Preflight is expected and legitimate.** The POST carries `Content-Type: application/json` plus `Authorization` / `x-csrf-token` headers and `withCredentials: true` — all of which require a CORS preflight. A preflight therefore always occurs; it is not itself a defect.

**Frontend CORS-relevant middleware:** `frontend/src/middleware.ts` is a **Next.js server-side route/role guard** (reads `sipp_token`/`sipp_role` cookies). It does not proxy or handle API requests and is not part of the CORS path.

---

## 5. Backend API Flow (VERIFIED, if the function boots)

```
HTTP request
  -> helmet (app.js:26-30)
  -> compression (app.js:34)
  -> cors({ origin: env.clientUrl, credentials: true })   <-- app.js:37-42
  -> express.json / urlencoded / cookieParser              <-- app.js:45-47
  -> morgan (dev only)                                    <-- app.js:50-52
  -> static /uploads                                      <-- app.js:55
  -> etagMiddleware on /api (GET only)                    <-- app.js:59
  -> app.use('/api', apiRoutes)                           <-- app.js:62
       -> /auth -> POST /login -> loginLimiter -> validate(loginSchema) -> authController.login
  -> notFoundHandler, errorHandler                        <-- app.js:70-71
```

Ordering is **correct**: `cors` is registered before all routes and before error handling, so successful *and* error responses (404/401/403/500 raised inside Express) carry CORS headers. Authentication middleware is only mounted on protected routes (`auth.routes.js:41-45`), never on `/login`.

**Endpoint contract (unchanged, must be preserved):** `POST /api/auth/login` → `{ sukses, pesan, data: { user, accessToken, refreshToken, csrfToken } }`; sets cookies `refreshToken` (httpOnly), `sipp_token`, `sipp_role`, `csrf_token`.

---

## 6. CORS Configuration Audit

### 6.1 Implementation (single, non-duplicated)

`backend/src/app.js:36-42`
```js
// CORS — izinkan frontend mengirim cookie (refresh token)
app.use(
  cors({
    origin: env.clientUrl,
    credentials: true,
  })
);
```
`backend/src/config/env.js:95`
```js
clientUrl: process.env.CLIENT_URL || 'http://localhost:3000',
```

No other CORS middleware exists in the codebase (searched: `cors`, `Access-Control-*`, `preflight`, `OPTIONS` across `backend/src` and `frontend/src` — only the block above, plus the `cors` package's own OPTIONS handling).

### 6.2 CORS control assessment

| Control | Current implementation | Expected behavior | Status |
|---|---|---|---|
| Allowed origin | Single literal string from `CLIENT_URL`; **not validated against the request Origin** (`cors` string mode always emits that literal as ACAO) | Explicit allowlist, request Origin checked and echoed only when allowed | **PARTIAL** (no wildcard, but no real validation; only one origin supported; a comma-separated `CLIENT_URL` would break the browser) |
| Production origin | Value of `CLIENT_URL` on Vercel — **not verifiable** (no dashboard access) | Exactly `https://bmn-s8g6.vercel.app` | **UNKNOWN** (must be set to this value) |
| OPTIONS handling | Handled by the `cors` package (204 + preflight headers) | Preflight answered without auth | **VERIFIED (code)** / not exercised in production because the function crashes |
| Allowed methods | Default `GET,HEAD,PUT,PATCH,POST,DELETE` | Match actual API needs | **VERIFIED (local repro)** |
| Allowed headers | Reflects `Access-Control-Request-Headers` (e.g. `content-type,authorization,x-csrf-token`) | Explicitly allow `content-type, authorization, x-csrf-token` | **VERIFIED (local repro)** |
| Credentials | `credentials: true` + `withCredentials: true` (FE) + `SameSite=None; Secure` cookies in prod | Consistent | **VERIFIED** |
| Middleware order | `cors` before parsers/routes/error handlers | CORS first | **VERIFIED** |
| Error responses | CORS headers applied because `cors` runs before handlers | Headers present on 4xx/5xx | **VERIFIED (code path)** |
| Auth middleware vs preflight | Auth only on protected routes; preflight short-circuits in `cors` | Preflight never touches auth | **VERIFIED** |
| Redirects breaking preflight | None — no redirect logic in the backend; `APP_URL` used only to build file URLs | No redirect on API paths | **VERIFIED** |

### 6.3 Local reproduction of the `cors` package semantics (evidence)

A minimal Express app using the exact same `cors({ origin: '<string>', credentials: true })` config was started locally (isolated test; the repo's own `node_modules` is incomplete — `multer` cannot resolve `xtend` — see Section 17):

| Request | Result |
|---|---|
| `OPTIONS`, `Origin: https://bmn-s8g6.vercel.app` | `204` + `Access-Control-Allow-Origin: https://bmn-s8g6.vercel.app`, `Access-Control-Allow-Credentials: true`, `Access-Control-Allow-Methods: GET,HEAD,PUT,PATCH,POST,DELETE`, `Access-Control-Allow-Headers: content-type,authorization` |
| `OPTIONS`, `Origin: https://evil.example` | `204` + **same fixed ACAO** (the configured literal), no request-Origin validation |
| `OPTIONS`, no `Origin` header | `204` + same fixed ACAO |

**Key diagnostic consequence:** with the current string-based configuration, a *mis-set* `CLIENT_URL` produces a browser error of the form *"The 'Access-Control-Allow-Origin' header has a value 'X' that is not equal to the supplied origin"* — **not** *"No 'Access-Control-Allow-Origin' header is present"*. The incident report shows the **latter**. This is positive proof that the request **never reached the `cors` middleware**, i.e. the failure is upstream of CORS, in the function bootstrap.

### 6.4 Security assessment

| Finding | Severity | Notes |
|---|---|---|
| No wildcard origin (`*`) in code | OK | Verified; `origin` is a single configured string |
| No arbitrary origin reflection | OK | Verified: the package emits a fixed literal, never the request's Origin |
| Origin not actually validated | Low–Medium | A mis-set `CLIENT_URL` (e.g. comma list, or a domain an attacker controls) would emit that value as ACAO. It is not credential-leaking (the browser compares ACAO to the page origin), but it is brittle and can silently break prod |
| Credential policy | OK | `credentials:true` with a fixed ACAO; no `*` + credentials combination |
| Over-permissive methods/headers | Low | Defaults are wider than needed; `x-csrf-token` must remain allowed |
| Trust in forwarded headers | None observed | No `X-Forwarded-*` origin logic anywhere |
| **No CRITICAL security finding** | — | The CORS layer is not the incident's security problem |

---

## 7. Authentication Middleware Audit

- `backend/src/middleware/auth.middleware.js` — JWT Bearer verification, session validation, inactivity timeout, live role resolution. Mounted **only** on protected routes.
- `backend/src/middleware/csrf.middleware.js` — double-submit CSRF; `validateCsrfTokenMiddleware` explicitly skips `GET, HEAD, OPTIONS` (line 80-83).
- `backend/src/routes/auth.routes.js:34` — `POST /login` carries **no** auth middleware (correct) but does carry `loginLimiter` (10 attempts / 15 min per IP+email, `rateLimit.middleware.js:26-45`).
- `backend/src/app.js:59` — `etagMiddleware` runs before auth but only short-circuits GETs **after** verifying the JWT signature (correctly documented in the file header).
- **Conclusion:** no authentication middleware interferes with preflight or with the login endpoint.

---

## 8. Vercel Deployment Audit

### 8.1 Backend configuration (current HEAD)

`backend/vercel.json`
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

`backend/src/server.js` (52 lines) does:
- `require('./app')` (line 5), `require('./config/env')` (6), `require('./config/database')` (8), `require('./jobs')` (9)
- `await cekKoneksiDatabase()` (line 13) → on failure **throws** → caught at line 46 → `process.exit(1)` (line 48)
- `registerAllJobs()` (line 16) — cron jobs
- `app.listen(env.port, ...)` (line 18) — opens a listening socket
- `setInterval` keep-alive (line 28)
- **exports nothing** — no `module.exports`, no default handler.

`@vercel/node` requires the entry module to export a default request handler; a module that only starts a listener and exports nothing cannot serve a request. This is consistent with the observed `FUNCTION_INVOCATION_FAILED` on all paths.

### 8.2 Frontend configuration

`frontend/vercel.json`
```json
{ "framework": "nextjs", "buildCommand": "npm run build", "devCommand": "npm run dev",
  "installCommand": "npm install", "regions": ["sin1"] }
```
No `rewrites`/`redirects` → **no API proxy** (confirmed live: `OPTIONS https://bmn-s8g6.vercel.app/api/auth/login` → `204` with `x-matched-path: /404`). The FE calls the BE cross-origin by design, which is why backend CORS matters.

### 8.3 Deployment-level evidence limits

- No `.vercel/` directory exists in `backend/` → no local link to the `bmn-pi` project; **the exact project/branch/commit behind `bmn-pi` could not be verified** (UNKNOWN).
- No Vercel dashboard / API access was used (per instructions, and no credentials are present in the repo). Therefore the production environment variables (`CLIENT_URL`, `APP_URL`, `DATABASE_URL`, `JWT_*`) are **UNKNOWN**.
- What *is* verifiable: the live BE behaves exactly like a deployment built from the current `backend/vercel.json` (`src/server.js`), and the deployed FE calls `https://bmn-pi.vercel.app/api`, which matches the incident report.

---

## 9. Production HTTP Diagnostics (all read-only)

| # | Request | Result |
|---|---|---|
| 1 | `OPTIONS https://bmn-pi.vercel.app/api/auth/login` with `Origin: https://bmn-s8g6.vercel.app`, `ACRM: POST`, `ACRH: content-type,authorization` | `HTTP/2 500`, `x-vercel-error: FUNCTION_INVOCATION_FAILED`, `content-type: text/plain`, `x-vercel-id: sin1::dwthr-…`. **No `Access-Control-*` headers. No `Location` header. No redirect.** |
| 2 | `GET https://bmn-pi.vercel.app/api` (Origin set) | `HTTP/2 500`, `FUNCTION_INVOCATION_FAILED` |
| 3 | `GET https://bmn-pi.vercel.app/` | `HTTP/2 500`, `FUNCTION_INVOCATION_FAILED` |
| 4 | `POST https://bmn-pi.vercel.app/api/auth/login` with **empty body `{}`, no credentials** (single request; no session created, nothing mutated, rate limiter untouched in any meaningful way) | `HTTP/2 500`, `FUNCTION_INVOCATION_FAILED` — the request never reached the Zod validator (a live app would answer `400`) |
| 5 | `GET https://bmn-s8g6.vercel.app/` | `HTTP/2 200`, `x-vercel-cache: HIT` — frontend healthy |
| 6 | `GET https://bmn-s8g6.vercel.app/_next/.../login/page-*.js` | contains `https://bmn-pi.vercel.app/api` — deployed FE points at the correct BE |
| 7 | `OPTIONS https://bmn-s8g6.vercel.app/api/auth/login` | `204`, `x-matched-path: /404` — no FE proxy exists |

**Interpretation:** the failure is uniform across methods and paths (including the bare root and the non-CORS health path). This is characteristic of a **function bootstrap failure**, not of a route/CORS/middleware defect. A CORS misconfiguration would still return `2xx/4xx` with an HTML/JSON body and missing (but present-response) CORS headers; here the platform itself reports the invocation as failed.

Per the audit constraints, **no** real credentials were submitted, **no** repeated login attempts were made, and **no** state-changing request was performed.

---

## 10. Git Regression Analysis (VERIFIED)

`git log --follow -- backend/vercel.json`:

| Commit | Date | Change | Effect |
|---|---|---|---|
| `9d6c939` "3" | 2026-06-14 | created `vercel.json` with `src/server.js` | broken entry from the start |
| `16c0ed9` **"fix: vercel entry point ke app.js bukan server.js"** | 2026-06-14 | `src/server.js` → **`src/app.js`** (both in `builds` and `routes`) | **correct** — `app.js` ends with `module.exports = app;` (line 73), a valid `@vercel/node` handler |
| `e205c79` "chore: add Vercel deployment configs for frontend and backend" | 2026-07-07 | `src/app.js` → **`src/server.js`**, plus `installCommand`/`devCommand`/`regions` | **REGRESSION** — silently reverted the one-line fix |
| `703bb92` "fix(restore): strip nomorSurat…" | 2026-08-05 | whitespace-only rewrite of `vercel.json` | still `src/server.js` |

Current branch state:
- `admin` (HEAD), `raka`, `backup/local-fix-4poin`, **`origin/main`** → `src/server.js` (broken)
- `main` (local) and `neon` → `src/app.js` (good)

This is the only commit that touched the backend deployment entry point since 2026-07-07, and it is the exact change that makes the deployed backend unloadable as a serverless function. The frontend was never a suspect: it is deployed, healthy, and correctly configured.

**Regression attribution: HIGH confidence.**

---

## 11. Cross-Endpoint Impact Assessment

`backend/vercel.json` maps `/(.*)` to a **single** serverless function. Consequently:

| Endpoint group | Status in production | Evidence |
|---|---|---|
| `GET /` (health) | **DOWN** (500) | Diagnostic #3 |
| `GET /api` (health) | **DOWN** (500) | Diagnostic #2 |
| `POST /api/auth/login` | **DOWN** (500) | Diagnostics #1, #4 |
| `POST /api/auth/refresh`, `GET /api/auth/csrf-token` | **DOWN** (inferred — same function) | same routing |
| All authenticated modules (`/api/barang`, `/api/peminjaman`, `/api/dashboard`, `/api/users`, `/api/qrcode`, `/api/export`, `/api/notifications`, `/api/audit-logs`, `/api/satker`, `/api/import-*`, `/api/search`) | **DOWN** (inferred — same function) | `routes/index.js:32-49` mounts them all under `/api` |

**Impact: 100% of the API is unavailable, not just login.** The user-visible effect is limited to login because that is the only unauthenticated entry point.

Cross-cutting consequences of the crash:
- No CORS headers on any response (including error/404 responses) — because `cors` never runs.
- The FE auto-refresh interceptor (`lib/api.ts:147-167`) can never run; every authenticated call fails identically.
- Login attempts are **not** counted against `loginLimiter` (the limiter lives inside the function that never boots) — so the brute-force protection is currently inert, which is another reason to restore the backend promptly.

---

## 12. Root Cause Analysis

### A. Primary root cause — **HIGH confidence**

**The backend Vercel serverless function fails to bootstrap because `backend/vercel.json` uses `src/server.js` as the `@vercel/node` entry point.** `src/server.js` is a self-starting HTTP server (DB connect check → `process.exit(1)` on failure, cron registration, `app.listen`, keep-alive interval) and **exports no request handler**. `@vercel/node` cannot invoke it, so every request terminates with `FUNCTION_INVOCATION_FAILED` before Express runs.

Evidence:
- `backend/vercel.json` lines 4-13 (build + route to `src/server.js`).
- `backend/src/server.js` lines 5-52 (no `module.exports`; `app.listen` at line 18; `process.exit(1)` at line 48).
- `backend/src/app.js:73` (`module.exports = app;`) — the correct entry, present but not referenced by the config.
- Live: `x-vercel-error: FUNCTION_INVOCATION_FAILED` for `OPTIONS`, `GET /`, `GET /api`, `POST /api/auth/login` (Section 9).
- Git: the fix to `src/app.js` (`16c0ed9`) was reverted by `e205c79` (Section 10).

### B. Contributing factors

| # | Factor | Confidence | Impact |
|---|---|---|---|
| 1 | `backend/src/config/env.js:33-80` (`ensureJwtSecrets`) writes to `backend/.env` when `JWT_ACCESS_SECRET`/`JWT_REFRESH_SECRET` are absent. On Vercel the filesystem is read-only → module-load throw → the *same* `FUNCTION_INVOCATION_FAILED` symptom, even if the entry point were corrected. | MEDIUM (requires dashboard inspection) | Must be confirmed: the two JWT secrets must exist as Vercel env vars, and the write path should be disabled in production |
| 2 | `backend/src/server.js:13` requires DB reachability at cold start; a DB outage/invalid `DATABASE_URL` would `process.exit(1)` the instance. Irrelevant once `app.js` is the entry (no import-time DB connect there), but a risk if `server.js` is retained. | MEDIUM | Favors moving to `app.js` |
| 3 | Cron jobs (`registerAllJobs`, `src/jobs/index.js`) cannot run inside a request-scoped serverless function; `src/server.js` runs them at import. | HIGH | Correct long-term target is Vercel Cron / external scheduler |
| 4 | CORS `origin` is a single unvalidated string (`app.js:39`, `env.js:95`). Not the cause, but it will silently break production again if `CLIENT_URL` is a comma-separated list or wrong value. | HIGH | Hardening item |
| 5 | The production value of `CLIENT_URL` on Vercel is unverifiable from the repo. | UNKNOWN | Must equal `https://bmn-s8g6.vercel.app` exactly after the fix |
| 6 | The FE axios instance (`lib/api.ts:25-29`) sends `withCredentials: true` + JSON content type → preflight on every call. Expected and correct; not a defect, but it means CORS must be right for *every* endpoint, not just login. | HIGH | Design constraint for the fix |

### C. Symptom vs. cause

| Browser-visible symptom | Actual technical fact |
|---|---|
| "Response to preflight request doesn't pass access control check: No 'Access-Control-Allow-Origin' header is present" | The preflight response was a platform-generated **HTTP 500 error page**, not an application response. It never contained CORS headers because the application never ran. |
| `POST …/api/auth/login net::ERR_FAILED` | Same 500 for the actual POST. |
| "CORS policy" message | A **generic browser phrasing** for "the response could not be read by JS"; the browser does not know the server crashed. |

**The CORS message is the symptom. The crash is the cause.** Adding CORS headers would change nothing: the headers must be emitted by a running application, and the application is not running.

### D. Secondary/independent CORS risk (not the incident cause)

Had the function booted, a mis-set `CLIENT_URL` would still have produced a browser CORS error (Section 6.3). This is why the remediation includes both the entry-point fix **and** CORS hardening, and why the deployment's environment variables must be verified explicitly.

---

## 13. Security Findings

| ID | Finding | Severity | Status |
|---|---|---|---|
| SEC-01 | Backend API fully unavailable → authentication, rate limiting (`loginLimiter`), CSRF double-submit, and session invalidation are all inert in production | **High (availability/security-control outage)** | **Open** — this is the incident |
| SEC-02 | CORS `origin` uses a non-validating string; a mis-set `CLIENT_URL` (e.g. comma list) breaks all cross-origin calls silently | Medium | Open (hardening recommended) |
| SEC-03 | `ensureJwtSecrets()` attempts a filesystem write at import time — fails on read-only serverless FS and couples secret provisioning to a file | Medium | Open |
| SEC-04 | Wildcard origin `*` | None present | Verified OK |
| SEC-05 | Arbitrary origin reflection / unsafe regex | None present | Verified OK |
| SEC-06 | `credentials: true` combined with `*` | Not present | Verified OK |
| SEC-07 | CSRF protection on state-changing routes (double-submit + `SameSite=None; Secure`) | Implemented | Verified OK — must be preserved |
| SEC-08 | `helmet` enabled, `crossOriginResourcePolicy: cross-origin` relaxed only for `/uploads` assets | Intentional | Verified OK |

**No CRITICAL security vulnerability was found in the CORS/authentication implementation.** The dominant risk is the availability outage of the entire backend, which disables all abuse controls.

---

## 14. Remediation Strategy (design only — NOT executed)

### R1 — Restore a valid serverless entry point (fixes the incident) — **PRIMARY**

**File:** `backend/vercel.json` (lines 4-13)

Change the build source and route destination from `src/server.js` back to `src/app.js`:

```json
"builds": [ { "src": "src/app.js", "use": "@vercel/node" } ],
"routes": [ { "src": "/(.*)", "dest": "src/app.js" } ]
```

Rationale: `src/app.js` ends with `module.exports = app;` (line 73) — an Express app is a valid `@vercel/node` handler (the platform invokes it per request). This is the exact configuration that was proven to work in `16c0ed9`, and it is still present on the `main` and `neon` branches.

**Regression risk:** none for request handling. `app.js` never calls `app.listen`, never connects to the DB at import, and never registers cron jobs — all of which are inappropriate for a serverless runtime anyway. The local `npm run dev` path (`src/server.js`) remains untouched for development.

**Alternative (cleaner, optional, higher effort):** add a dedicated entry `backend/api/index.js` containing `module.exports = require('../src/app');` and use Vercel zero-config (`/api` directory auto-detection) with no `builds`/`routes` in `vercel.json`. This removes the need for the catch-all `routes` block and is the most Vercel-idiomatic shape.

### R2 — Make startup side-effect free (defence in depth)

**File:** `backend/src/config/env.js` (lines 33-80)

Guard `ensureJwtSecrets()` so it never writes to disk in production:
- If `process.env.NODE_ENV === 'production'` and either secret is missing → log a fatal configuration error and throw (fail fast with a clear message) instead of attempting `fs.writeFileSync` to a read-only filesystem.
- Never auto-generate secrets in production; require them from the environment.

### R3 — Move scheduled jobs off the request path

**Files:** `backend/src/server.js` (line 16), `backend/src/jobs/index.js`

Cron registration must not happen on import inside a serverless function. Move to Vercel Cron (`vercel.json` → `crons`) invoking a dedicated endpoint/function, or an external scheduler (the repo already contains `backend/scripts/scheduler.js`).

### R4 — CORS hardening (explicit allowlist, no wildcard)

**File:** `backend/src/app.js` (lines 36-42), `backend/src/config/env.js` (line 95)

Replace the string `origin` with an allowlist function that:
- Parses `CLIENT_URL` (and optionally `CLIENT_URLS`, comma-separated) into a set of exact origins.
- Echoes the request's `Origin` **only** when it is in the set; otherwise omits `Access-Control-Allow-Origin` entirely (browser then blocks the request).
- Never returns `*`; keeps `credentials: true`.
- Explicitly sets `methods: ['GET','HEAD','POST','PATCH','PUT','DELETE','OPTIONS']` and `allowedHeaders: ['Content-Type','Authorization','X-CSRF-Token']`.
- Continues to answer `OPTIONS` preflights with `204` before any authentication/validation middleware.

Keep a single CORS configuration — do not add a second one in a router.

### R5 — Correct production environment variables (backend project `bmn-pi`)

| Variable | Required value |
|---|---|
| `NODE_ENV` | `production` |
| `CLIENT_URL` | `https://bmn-s8g6.vercel.app` (exact, no trailing slash, no comma list) |
| `APP_URL` | `https://bmn-pi.vercel.app` (used to build file/QR URLs) |
| `DATABASE_URL` | valid PostgreSQL (Neon) connection string, `sslmode=require` |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | ≥32 chars, set in Vercel (prevents the `ensureJwtSecrets` write crash) |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | e.g. `60m` / `7d` |
| `MAX_FILE_SIZE_MB` | as required |
| `BLOB_READ_WRITE_TOKEN` | if Vercel Blob is used for uploads (README §Deployment) |

### R6 — Frontend configuration (project `bmn-s8g6`)

| Variable | Required value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://bmn-pi.vercel.app/api` (already deployed correctly — verify it stays) |
| `NEXT_PUBLIC_BACKEND_URL` | `https://bmn-pi.vercel.app` |

No frontend code change is required to fix the incident.

### R7 — Preserve (do not weaken)

- `POST /api/auth/login` response contract and cookies (`refreshToken`, `sipp_token`, `sipp_role`, `csrf_token`).
- `loginLimiter` (10/15 min per IP+email), `registerLimiter`, `passwordLimiter`.
- JWT + session validation, inactivity timeout, live role resolution.
- CSRF double-submit validation on all state-changing routes; `x-csrf-token` must stay in the CORS allowed-headers list.
- Next.js `middleware.ts` route/role gating.

### R8 — Deployment / rollback hygiene

- Re-point the backend project `bmn-pi` to the corrected `backend/vercel.json` on the intended branch (`admin` / `main`).
- Verify the deployment's source branch & commit in the Vercel dashboard before promoting (this audit could not verify it).
- Consider adding a CI smoke test that asserts the BE root returns HTTP 200 (not 500) after each backend deployment — this incident would have been caught automatically.

---

## 15. Verification Plan (post-remediation)

```bash
# 1) Function must boot — plain GET, no Origin
curl -i https://bmn-pi.vercel.app/            # expect 200 + JSON, NOT 500

# 2) Health endpoint
curl -i https://bmn-pi.vercel.app/api         # expect 200 + {sukses:true,...}

# 3) Preflight from the production origin
curl -i -X OPTIONS 'https://bmn-pi.vercel.app/api/auth/login' \
  -H 'Origin: https://bmn-s8g6.vercel.app' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: content-type,x-csrf-token,authorization'
# expect: 204/200 + Access-Control-Allow-Origin: https://bmn-s8g6.vercel.app
#         + Access-Control-Allow-Credentials: true
#         + Access-Control-Allow-Headers containing x-csrf-token

# 4) Unauthorized origin must NOT be reflected
curl -i -X OPTIONS 'https://bmn-pi.vercel.app/api/auth/login' \
  -H 'Origin: https://evil.example' -H 'Access-Control-Request-Method: POST'
# expect: NO Access-Control-Allow-Origin header (or a value != evil.example)

# 5) Unauthenticated protected endpoint must still be 401 (not 500, not 200)
curl -i https://bmn-pi.vercel.app/api/auth/me  # expect 401 with CORS headers present

# 6) Login end-to-end (manual, by the owner, in the browser only)
#    - browser DevTools → Network → login → expect 200, no CORS error in console
#    - confirm cookies refreshToken / csrf_token / sipp_token are set
```

---

## 16. Acceptance Criteria

| ID | Acceptance criterion | Verification method | Expected result | Evidence | Status |
|---|---|---|---|---|---|
| AC-01 | Production FE origin explicitly allowed | OPTIONS preflight with `Origin: https://bmn-s8g6.vercel.app` | ACAO equals that origin | curl output | NOT TESTED |
| AC-02 | Unauthorized origins not arbitrarily accepted | OPTIONS preflight with `Origin: https://evil.example` | no ACAO for that origin | curl output | NOT TESTED |
| AC-03 | OPTIONS preflight handled correctly | OPTIONS `/api/auth/login` | 2xx + CORS headers, no 404/405/500 | curl output | NOT TESTED |
| AC-04 | OPTIONS requires no authentication | OPTIONS without `Authorization` | 2xx (not 401) | curl output | NOT TESTED |
| AC-05 | POST login still validates credentials | manual login in browser | 200 on success, 401 on bad credentials | browser Network | NOT TESTED |
| AC-06 | Required request headers allowed | OPTIONS with `ACRH: content-type,x-csrf-token,authorization` | echoed in `Access-Control-Allow-Headers` | curl output | NOT TESTED |
| AC-07 | Allowed methods match API needs | OPTIONS response header review | matches R4 list | curl output | NOT TESTED |
| AC-08 | Credential policy consistent with FE | review `withCredentials:true` vs `credentials:true` | consistent | code review | VERIFIED (code) |
| AC-09 | CORS headers on error responses | `GET /api/auth/me` without token | 401 **with** ACAO | curl output | NOT TESTED |
| AC-10 | No redirect breaks preflight | inspect `Location` header on OPTIONS | no `Location` | curl output | VERIFIED (today: none) |
| AC-11 | API routing resolves to intended handler | `GET /api` and `GET /api/auth/csrf-token` | 200, JSON from the Express app | curl output | NOT TESTED |
| AC-12 | Production env configuration consistent | Vercel dashboard env inspection + dashboard vars checklist R5 | all vars present, `CLIENT_URL` exact | dashboard screenshot/export | NOT TESTED (no dashboard access) |
| AC-13 | Login API contract unchanged | manual login; inspect response JSON/cookies | same shape as `auth.controller.js:29-53` | browser Network | NOT TESTED |
| AC-14 | Existing authorization behavior preserved | request protected endpoints without/with token | 401/403 as before | curl/browser | NOT TESTED |
| AC-15 | No sensitive information exposed | review response headers & logs | no tokens/secrets in responses | curl output | VERIFIED (today: no app response at all) |
| AC-16 | Other API endpoints functional | `GET /api`, `GET /api/barang` (with token) | 200 / expected 401 | curl | NOT TESTED |
| AC-17 | Unauthorized origin behaviour tested | see AC-02 | blocked | curl output | NOT TESTED |
| AC-18 | Production deployment verification documented | Vercel dashboard: project, branch, commit, env vars, function logs | recorded | dashboard | NOT TESTED |
| AC-19 | No wildcard CORS in effect | code review of `app.js` + response headers | no `*` with credentials | code + curl | VERIFIED (code) |
| AC-20 | Original CORS failure gone | browser console during login | no CORS error; login succeeds | browser | NOT TESTED |

No criterion is marked PASS — **no remediation or production verification has been performed in this audit.**

---

## 17. Evidence Inventory

| # | Evidence | Source |
|---|---|---|
| E-01 | `backend/vercel.json` → `src/server.js` for both `builds` and `routes` | file, lines 4-13 |
| E-02 | `backend/src/server.js` — no export; `app.listen` (18); `process.exit(1)` (48) | file |
| E-03 | `backend/src/app.js:73` — `module.exports = app;` | file |
| E-04 | `backend/src/app.js:37-42` — single `cors` middleware, `origin: env.clientUrl`, `credentials:true`, before routes | file |
| E-05 | `backend/src/config/env.js:95` — `clientUrl` from `CLIENT_URL`, default localhost | file |
| E-06 | `backend/src/config/env.js:33-80` — `ensureJwtSecrets` writes `backend/.env` | file |
| E-07 | `backend/src/routes/auth.routes.js:34` — login route without auth middleware | file |
| E-08 | `backend/src/middleware/csrf.middleware.js:80-83` — OPTIONS skipped by CSRF validation | file |
| E-09 | `backend/src/middleware/error.middleware.js` — central error handler registered last (`app.js:71`) | file |
| E-10 | `frontend/src/lib/api.ts:11,25-29,42-57` — base URL, `withCredentials`, interceptors | file |
| E-11 | `frontend/src/services/auth.service.ts:18` — `api.post('/auth/login')` | file |
| E-12 | `frontend/src/app/(auth)/login/page.tsx:49-65` — submit handler | file |
| E-13 | `frontend/src/middleware.ts` — server-side role guard, not an API proxy | file |
| E-14 | Deployed FE bundle contains `https://bmn-pi.vercel.app/api` | live HTTP fetch of `/_next/static/chunks/app/(auth)/login/page-*.js` |
| E-15 | Live `OPTIONS`/`GET`/`POST` to `bmn-pi` → 500 `FUNCTION_INVOCATION_FAILED` | live curl, Section 9 |
| E-16 | Live `GET https://bmn-s8g6.vercel.app/` → 200 | live curl |
| E-17 | Live `OPTIONS https://bmn-s8g6.vercel.app/api/auth/login` → 204 `x-matched-path: /404` (no FE proxy) | live curl |
| E-18 | `cors` string-origin semantics reproduced locally (fixed ACAO regardless of request Origin) | local isolated Express test |
| E-19 | Git: `16c0ed9` fixed entry to `app.js`; `e205c79` (2026-07-07) reverted it to `server.js` | `git log --follow -- backend/vercel.json` |
| E-20 | Branch matrix: `admin`/`raka`/`origin/main` = `server.js`; `main`/`neon` = `app.js` | `git show <branch>:backend/vercel.json` |
| E-21 | `cors` installed version 2.8.6 | `node -p require('cors/package.json').version` |

---

## 18. Known Limitations

1. **No Vercel dashboard / API access.** The exact project, branch, commit, build logs, and environment variables of `bmn-pi` could not be inspected. The mechanism of the bootstrap crash is therefore established from code + observed platform behaviour, while the *precise* thrown error (e.g. "No exports found in module" vs. a filesystem/DB error) remains unconfirmed — **the Vercel function logs are required to distinguish these**.
2. **`CLIENT_URL` in production is UNKNOWN.** It must be set to `https://bmn-s8g6.vercel.app`; if it is wrong, a second, distinct CORS failure will appear after the entry point is fixed.
3. **The local `node_modules` is incomplete** — `multer` cannot resolve `xtend`, so the full app cannot be booted locally (`Cannot find module 'xtend'`). CORS behaviour was therefore verified with an isolated Express + `cors` app using the identical configuration, not with the repository's own app. Vercel installs dependencies fresh, so this does not affect the deployed backend, but it does block local end-to-end reproduction.
4. **No credentials were used** and no login was attempted against production; the login *contract* could not be exercised end-to-end.
5. **The favicon 404** was not investigated (cosmetic, unrelated).
6. File-upload durability on Vercel (local `uploads/` directory vs. Vercel Blob) was only partially reviewed and is outside the incident scope.
7. Working tree was left **exactly** as found; pre-existing uncommitted changes (`D frontend/package-lock.json`, untracked `backend/docs/recovery/*`) were preserved.

---

## 19. Final Audit Verdict

**READY FOR REMEDIATION**

- **Primary root cause (HIGH confidence):** the backend serverless function cannot bootstrap because `backend/vercel.json` points the `@vercel/node` build and the catch-all route at `src/server.js`, which exports no request handler and performs startup side effects (DB check + `process.exit(1)`, cron registration, `app.listen`). Result: `FUNCTION_INVOCATION_FAILED` on every request.
- **The CORS error is a symptom, not the cause.** The application-level CORS configuration is correctly placed, single-sourced, non-wildcard, and demonstrably functional when the app runs; it simply never executes in production.
- **Regression confirmed (HIGH confidence)** in commit `e205c79` (2026-07-07), which reverted the explicit entry-point fix `16c0ed9` (2026-06-14).
- **Blast radius:** the entire backend API is down, not only login; all security controls (rate limiting, CSRF, session invalidation) are inert while it stays down.
- **Secondary hardening required:** explicit origin allowlist (R4), production-safe secret provisioning (R2), and cron relocation (R3), plus verification of the production environment variables (R5).

**Security classification: no CRITICAL security vulnerability found.** Availability-level risk (complete backend outage with abuse controls disabled) is the material security consequence and is addressed by R1.

**The incident has NOT been fixed by this audit.** No code, configuration, environment variable, database, or deployment was modified; no production login was performed.
