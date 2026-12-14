# BMN — LAPORAN REMEDIASI

**Tanggal:** 2026-12-14 (Asia/Jakarta) — diperbarui 2026-12-15 (allowlist CORS, CI, test, penghapusan lockfile frontend)
**Cabang:** `admin`
**Rujukan:** `docs/recovery/BMN_PRE_REMEDIATION_BASELINE.md` (baseline pra-remediasi),
`docs/audit/BMN_POST_PULL_REPOSITORY_AND_RECOVERY_AUDIT.md` (audit post-pull),
`docs/audit/BMN_LOGIN_CONNECTION_CORS_AUDIT.md` (audit CORS/login).

Dokumen ini merangkum **apa yang sudah diperbaiki, buktinya, dan apa yang masih
menunggu keputusan pemilik**. Tidak ada satu pun langkah di bawah yang menyentuh
database production, kredensial, atau deployment.

---

## 1. Ringkasan

| Area | Temuan audit | Status akhir |
|---|---|---|
| G1 Integritas repository | Merge belum selesai (`MERGE_HEAD` aktif, `package-lock.json` konflik) | **SELESAI** — merge commit `17254d8`, lockfile valid, test integritas lockfile |
| G2 Arsitektur deployment | `backend/vercel.json` → `src/server.js` (tanpa export handler) | **SELESAI** — `src/handler.js` jadi entry point Vercel; `src/server.js` tetap untuk proses persisten |
| G3 Reliabilitas runtime | `env.js` menulis `.env` di filesystem + auto-generate secret tiap cold start | **SELESAI** — production gagal-fast dengan pesan eksplisit |
| G4 Otorisasi | `DELETE /api/barang/:id` tanpa scope satker | **SELESAI** — cek scope di service, di dalam transaksi (TOCTOU-safe) |
| G4 Integritas nomor surat | Advisory lock + unique constraint hilang | **SELESAI** — advisory lock, upsert atomik, unique constraint, retry P2002 |
| G5 CORS | `origin: env.clientUrl` (echo, allowlist implisit) | **SELESAI** — allowlist eksplisit (`CLIENT_URL` + `CLIENT_URLS`), tanpa wildcard |
| G6 Produksi | Backend 500 `FUNCTION_INVOCATION_FAILED` di semua path | **TERGANTUNG DEPLOY** — kode sudah siap; perlu deploy + konfigurasi env |
| Migrasi | 23 file migrasi CRLF→LF merusak checksum production | **SELESAI** — byte dikembalikan identik dengan merge base |
| Pengujian | Tidak ada test sama sekali | **SELESAI** — 32 test, `npm test` di root & backend |

---

## 2. Perubahan yang dikomit

### 2.1 Repository (G1)

- Merge `origin/admin` (51 commit) ke `admin` diselesaikan; konflik tunggal
  (`package-lock.json`) diselesaikan dengan resultante yang mempertahankan
  `overrides` `@hookform/resolvers → zod@^4.4.3` **dan** rentang `^5.5.7` dari
  `origin/admin`. Lockfile sekarang valid JSON (674 package) dan diuji oleh
  `backend/tests/dependency-integrity.test.js`.
- 2 commit lokal yang harus bertahan (`8f9c4b4`, `d08b30d`) tetap ada di riwayat.
- `frontend/package-lock.json` **dihapus**: file itu declares `@hookform/resolvers
  ^3.9.1` sementara `frontend/package.json` meminta `^5.5.7`, dan karena repo
  memakai npm workspaces, lockfile yang otoritatif adalah lockfile root.
  Penghapusan ini sekaligus mengembalikan intent pengguna (file dihapus manual
  sebelum pull, lalu tidak sengaja dikembalikan oleh proses merge).

### 2.2 Entry point serverless (G2)

| File | Peran |
|---|---|
| `backend/src/app.js` | Membangun aplikasi Express. Tidak `listen`, tidak cron. |
| `backend/src/handler.js` | Entry point Vercel: mengekspor handler HTTP. |
| `backend/src/server.js` | Entry point proses persisten (lokal/VPS): `listen` + cron in-process. |
| `backend/vercel.json` | `builds`/`routes` → `src/handler.js`; jadwal cron harian `0 17 UTC` (= 00:00 WIB). |

### 2.3 Cron job (P1)

`backend/src/routes/cron.routes.js` + `backend/src/middleware/cronAuth.middleware.js`:
endpoint `/api/cron/*` dilindungi `CRON_SECRET` dengan sifat **fail-closed**
(tanpa `CRON_SECRET` → `503`; token salah → `401`). Job tetap terdaftar di
`server.js` untuk deployment proses persisten, jadi tidak ada mode yang kehilangan job.

### 2.4 JWT secret (G3)

`backend/src/config/env.js`: di production, `JWT_ACCESS_SECRET`/`JWT_REFRESH_SECRET`
yang belum dikonfigurasi **menjdai kegagalan startup yang eksplisit**. Tidak ada lagi
penulisan `.env` di serverless dan tidak ada rotasi secret diam-diam tiap cold start.

### 2.5 Otorisasi scope satker (G4)

`barang.service.remove()` kini:

1. mengambil `satkerAkses` aktor dari database (bukan dari request),
2. menentukan role efektif (role aktif, dengan fallback ke role live),
3. di dalam **satu transaksi**: re-check `kodeSatker` terbaru → tolak `403` bila di luar scope,
4. baru menghapus detail peminjaman dan barangnya.

Barang tanpa `kodeSatker` (legacy) tidak dianggap milik satker mana pun.

### 2.6 Integritas nomor surat

- `nomorSurat.service.ambil()`: `pg_advisory_xact_lock(hashtext(jenis), tahun)` +
  `INSERT ... ON CONFLICT DO UPDATE` (atomik, tanpa celah, tanpa duplikat).
- `peminjaman.service`: retry `P2002` pada `create()` dan `pastikanNomorSurat()`.
- `schema.prisma`: `@@unique([nomorSurat, tahunSurat])` kembali ada.

### 2.7 Migrasi database

- Dipulihkan: `20260729000000_add_unique_nomor_surat_tahun_surat` dan
  `20260805143022_baseline_satker_auditlog_notifikasi_prioritas` — **byte-identik**
  dengan merge base, sehingga checksum yang tercatat di production tetap cocok.
- 23 file migrasi lain dikembalikan ke byte CRLF aslinya. Perubahan CRLF→LF yang
  dibawa `origin/admin` (commit `5b82441`) membuat `prisma migrate deploy` gagal
  dengan "migration file was modified after it was applied".
- Migration baru `20260812000000_reconcile_schema_with_datamodel` menutup selisih
  schema yang sebelumnya hanya ada di production (dibuat lewat `prisma db push`):
  enum `SUPER_ADMIN`, kolom `users`, `kodeTransaksi` + unique index, FK
  `dikembalikanOleh`, index pendukung. Semua stmt idempotent dan tidak menghapus data.

### 2.8 CORS (G5)

`backend/src/config/cors.js` + `app.js`: allowlist eksplisit
(`CLIENT_URL` + `CLIENT_URLS`). Header `Access-Control-Allow-Origin` hanya
dikirim untuk origin terdaftar; origin lain tetap dilayani tanpa header CORS
(browser yang memblokir). Wildcard tidak mungkin muncul.

### 2.9 Timer middleware

`etag.middleware.js`: interval cleanup 10 menit di-`unref()`. Sebelumnya timer ini
menahan event loop — membuat proses test tidak pernah keluar dan menahan instance
serverless tetap hidup.

### 2.10 Pengujian (P2)

`backend/tests/` — 32 test, runner bawaan Node (`node --test`, tanpa dependensi baru):

| Berkas | Cakupan |
|---|---|
| `barang-scope-authorization.test.js` | Otorisasi hapus barang per satker (4 skenario) |
| `nomor-surat-concurrency.test.js` | Alokasi paralel tanpa duplikat/celah + unique index |
| `auth-flow.test.js` | login → CSRF → endpoint terproteksi → logout |
| `cron-endpoint-auth.test.js` | Proteksi endpoint cron |
| `cors-allowlist.test.js` | Preflight & ACAO untuk origin terdaftar vs asing |
| `schema-drift.test.js` | `prisma migrate diff` — tidak ada drift schema/DB |
| `serverless-entrypoint.test.js` | Kontrak entry point Vercel & pemisahan cron |
| `dependency-integrity.test.js` | Lockfile & versi zod/resolvers per workspace |

Test berbasis database **di-skip** (bukan lulus diam-diam) bila `TEST_DATABASE_URL`
tidak diset.

### 2.11 CI

`.github/workflows/ci.yml`: Postgres 16 sebagai service → `prisma validate` →
`migrate deploy` → `prisma generate` → `npm test` → build frontend.

---

## 3. Bukti verifikasi

| Verifikasi | Hasil |
|---|---|
| `npm test` (root) dengan `TEST_DATABASE_URL` | **32 pass / 0 fail / 0 skip** |
| `npm test` (root) tanpa database | **24 pass / 0 fail / 8 skip** (test DB di-skip) |
| `prisma migrate deploy` ke DB bersih | **28 migrasi berhasil**, `migrate status` → *Database schema is up to date!* |
| `prisma migrate diff` (DB bersih vs `schema.prisma`) | Tidak ada drift tak terduga |
| Byte 27 migrasi vs merge base | **0 perbedaan** → checksum production tetap cocok |
| `next build` (frontend) | **Sukses** (exit 0) |
| `node --check` semua file backend yang diubah | Sukses |

---

## 4. Yang masih membutuhkan keputusan / tindakan pemilik

| # | Item | Kenapa belum dikerjakan | Tindakan yang dibutuhkan |
|---|---|---|---|
| O-1 | **Environment variable production** (`NODE_ENV`, `CLIENT_URL`, `APP_URL`, `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CRON_SECRET`, `DIRECT_URL`) | Tidak ada akses ke akun Vercel; nilainya tidak boleh dicatat di repo | Set di dashboard Vercel (Project → Settings → Environment Variables). `backend/.env.example` sudah mendokumentasikan tiap nama & syaratnya. |
| O-2 | **Deploy** | Di luar cakupan eksekusi lokal | Setelah O-1, deploy backend lalu verifikasi `OPTIONS /api/auth/login` menghasilkan `204` + ACAO yang benar, dan `GET /api/auth/me` menjawab `401` (bukan `500`). |
| O-3 | **`CRON_SECRET`** | Wajib ada agar endpoint cron tidak menolak semua request | Buat secret acak ≥32 karakter, set di Vercel, lalu ensure jadwal cron (`0 17 UTC`) aktif pada project. |
| O-4 | **Rate limit bersama antar-instance** (R-08) | Butuh penyedia store (Redis/KV) + kredensial; menambah dependensi jaringan di hot path | Putuskan penyedia (mis. Upstash Redis), lalu ganti `MemoryStore` di `backend/src/middleware/rateLimit.middleware.js`. |
| O-5 | **Index unik nomor surat di production** | `prisma migrate diff` melaporkan satu deviasi yang disengaja: index di DB *parsial* (`WHERE ... IS NOT NULL`), sedangkan datamodel memakai `@@unique` biasa. Prisma tidak bisa merepresentasikan index parsial | Pilih: (a) biarkan (perilaku identik — PostgreSQL memperlakukan NULL sebagai berbeda), atau (b) jalankan migrasi `DROP INDEX` + `CREATE UNIQUE INDEX` di production. Deviasi ini dikecualikan **eksplisit** di `schema-drift.test.js`. |
| O-6 | **Soft-delete / arsip `detailPeminjaman`** (Opsi B & D di dokumen investigasi) | Mengubah skema dan seluruh query | Keputusan produk; belum dikerjakan. |
| O-7 | **`git push`** | Push ke `origin` (kanonik) atau `fork` (personal) belum dijalankan | Setelah review: `git push origin admin` (atau `git push fork admin`). |

---

## 5. Catatan kehati-hatian

- Backup pra-remediasi tetap ada di luar repository:
  `/home/kir/Documents/BMN/BMN_pre_remediation_backup_20261214_174040/`
  (`repository.bundle` + `worktree.tar.gz`).
- `refs/stash` (5 entri) dan branch `backup/local-fix-4poin` **tidak** disentuh.
- Database yang dipakai untuk pengujian adalah Postgres terpisah di Docker
  (`bmn-test-pg`, port 55432) — bukan database production.
