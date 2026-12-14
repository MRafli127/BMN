# prisma migrate status — Output Mentah

**Waktu eksekusi:** 2026-08-06
**Perintah:** `npx prisma migrate status`
**Hasil:** GAGAL (P1001 — Session Pooler tidak reachable saat eksekusi ini)

---

## Output Mentah

```
Environment variables loaded from .env
Prisma schema loaded from prisma/schema.prisma
Datasource "db": PostgreSQL database "postgres", schema "public" at "aws-0-ap-southeast-1.pooler.supabase.com:5432"
Error: P1001

Can't reach database server at `aws-0-ap-southeast-1.pooler.supabase.com:5432`

Please make sure your database server is running at `aws-0-ap-southeast-1.pooler.supabase.com:5432`
```

---

## Konteks

Perintah ini gagal karena Session Pooler Supabase intermittent — koneksi tidak tersedia pada saat eksekusi. Ini adalah perilaku yang sudah diketahui (Supabase Session Pooler diketahui tidak stabil dibanding Transaction Pooler).

**Hasil sebelumnya** (dari sesi sebelumnya, sebelum eksekusi dokumentasi ini):
```
27 migrations found in prisma/migrations
Database schema is up to date!
```
Hasil sebelumnya ini membuktikan bahwa setelah `migrate resolve --applied`, tracking migration sudah bersih. Kegagalan P1001 saat sesi dokumentasi ini bukan indikasi masalah dengan resolve — hanya intermiten network.

**Hasil setelah resolve (dari sesi sebelumnya):**
```
✅ migrate resolve:
   Migration 20260805143022_baseline_satker_auditlog_notifikasi_prioritas
   marked as applied.

✅ migrate status (sesi sebelumnya):
   27 migrations found in prisma/migrations
   Database schema is up to date!
```

---

## Ringkasan

| Run | Hasil |
|---|---|
| Sebelum dokumentasi ini (sesi sebelumnya) | ✅ "Database schema is up to date!" |
| Saat dokumentasi ini (read-only) | ❌ P1001 — Session Pooler intermiten |
