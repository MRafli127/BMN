# RLS Audit Summary

**Tanggal audit:** 2026-08-06
**Nilai:** READ-ONLY (tidak ada perubahan policy/role)

---

## Hasil Query

### pg_policies

```json
[]
```

Tidak ada satu pun Row Level Security policy pada tabel manapun di database ini.

### pg_roles (current_user)

```json
[
  {
    "rolname": "postgres",
    "rolbypassrls": true,
    "rolcanlogin": true
  }
}
```

Role yang dipakai oleh `DIRECT_URL` maupun `DATABASE_URL` (keduanya menggunakan user `postgres.obtwexsnltpwznrighej`) memiliki `rolbypassrls = true`, yang berarti semua RLS checks dibypass sepenuhnya.

---

## Interpretasi

| Temuan | Nilai |
|---|---|
| RLS policies | 0 (tidak ada) |
| RLS aktif | **TIDAK AKTIF** |
| rolbypassrls untuk role postgres | **true** |

Ini konsisten dengan arsitektur Supabase standar: RLS diatur per-table via Supabase dashboard, bukan langsung di PostgreSQL. Aplikasi ini mengandalkan **middleware auth + Prisma query-layer** untuk kontrol akses, bukan RLS di level database.

**Implikasi:** Tidak ada proteksi RLS tambahan di level baris. Jika ada query SQL yang lolos middleware (misalnya via `prisma.$executeRaw` langsung), tidak ada guard di database. Untuk volume kecil (~10-15 transaksi/hari) dan single-service architecture, ini acceptable — tetapi perlu dicatat sebagai catatan hardening di production.
