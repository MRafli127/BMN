# False Positives — Klaim Drift yang Keliru

**Catatan ini dibuat untuk memastikan klaim keliru tidak propagasi ke dokumentasi masa depan.**

---

## Klaim yang Keliru

Pada sesi audit sebelumnya, dilaporkan bahwa objek berikut adalah "drift tak tertrack":

| Objek | Klaim Awal |
|---|---|
| Tabel `import_logs` | Tidak ada di schema.prisma / tidak ter-track |
| Tabel `nomor_surat_counter` | Tidak ada di schema.prisma / tidak ter-track |
| Enum `SumberAkun` | Tidak ada di schema.prisma / tidak ter-track |
| Enum `SumberBarang` | Tidak ada di schema.prisma / tidak ter-track |

**Klaim ini SALAH.** Keempat objek tersebut sudah ada di codebase sejak lama.

---

## Bukti — schema.prisma

```
prisma/schema.prisma:49:  sumber               SumberAkun   @default(MANUAL)
prisma/schema.prisma:78:  sumber            SumberBarang       @default(MANUAL)
prisma/schema.prisma:150:  @@map("nomor_surat_counter")
prisma/schema.prisma:219:  @@map("import_logs")
prisma/schema.prisma:257:enum SumberBarang {
prisma/schema.prisma:262:enum SumberAkun {
```

---

## Bukti — Migration History

| Objek | Migration Folder |
|---|---|
| `import_logs` | `20260708000000_add_import_logs/` |
| `nomor_surat_counter` | `20260701090000_add_nomor_surat/` |
| `SumberBarang` | `20260618030331_add_sumber_barang/` |
| `SumberAkun` | `20260621120000_add_sumber_akun_user/` |

Semua sudah di-track dan tercatat di `_prisma_migrations`.

---

## Mengapa Klaim Keliru Muncul

Kemungkinan penyebab:
- Saat sesi audit sebelumnya, query ke `_prisma_migrations` gagal (exit code 1, FATAL error tanpa pesan) sehingga history migration tidak bisa diverifikasi lengkap via Prisma client.
- Query langsung ke `information_schema.tables` atau `pg_class` hanya melihat **apa yang ada di database sekarang**, tanpa konteks migration folder atau schema.prisma.
- Tanpa mampu melihat migration history lengkap, objek yang terlihat "asing" padahal sudah ada di codebase lama.

---

## Kesimpulan

Tidak ada drift untuk keempat objek ini. Klaim dalam sesi audit sebelumnya **tidak akurat** dan **tidak boleh** dimasukkan sebagai temuan di dokumentasi manapun.

---

## Checklist Sebelum Melaporkan Drift di Masa Depan

Sebelum melaporkan objek database sebagai "drift tak tertrack":

1. ✅ Cek apakah ada di `prisma/schema.prisma` (langsung grep nama objek)
2. ✅ Cek apakah ada di folder `prisma/migrations/` (grep nama objek di semua `.sql`)
3. ✅ Cek apakah tercatat di `_prisma_migrations` (jika Prisma client reachable)
4. ❌ Jangan hanya mengandalkan `pg_class` atau `information_schema` — itu hanya melihat DB sekarang tanpa konteks codebase
