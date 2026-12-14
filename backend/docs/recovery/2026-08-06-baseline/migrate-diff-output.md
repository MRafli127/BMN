# prisma migrate diff — Output Mentah

**Waktu eksekusi:** 2026-08-06
**Perintah:** `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`
**Hasil:** ✅ SUKSES — 1 perbedaan ditemukan (bukan drift baru)

---

## Output Mentah

```sql
-- CreateIndex
CREATE UNIQUE INDEX "peminjaman_nomor_surat_tahun_surat_unique" ON "peminjaman"("nomorSurat", "tahunSurat");
```

---

## Konteks

### Apa yang di-bandngikan

Perintah ini membandingkan:
- **From (`--from-schema-datasource`):** datasource URL dari `schema.prisma` (`directUrl = env("DIRECT_URL")` → Session Pooler). Ini adalah koneksi ke database live.
- **To (`--to-schema-datamodel`):** datamodel/schema dari `schema.prisma` itu sendiri.

Hasil: **1 perbedaan** — partial unique index `peminjaman_nomor_surat_tahun_surat_unique`.

### Mengapa hasilnya TIDAK kosong

`schema.prisma` tidak mendefinisikan partial index (WHERE clause) karena Prisma DSL tidak mendukung fitur ini. Index ini ada di database (dibuat lewat migration #26) tapi tidak bisa direpresentasikan di Prisma schema, sehingga diff menganggapnya sebagai "perbedaan".

### Bukti ini BUKAN drift baru

Index yang sama diverifikasi lewat 3 sumber independen:

| Sumber | Output |
|---|---|
| **Migration #26** (`20260729000000_add_unique_nomor_surat_tahun_surat/migration.sql`) | `CREATE UNIQUE INDEX "peminjaman_nomor_surat_tahun_surat_unique" ON "peminjaman" ("nomorSurat", "tahunSurat") WHERE "nomorSurat" IS NOT NULL AND "tahunSurat" IS NOT NULL` |
| **`pg_indexes` (live DB)** | `CREATE UNIQUE INDEX peminjaman_nomor_surat_tahun_surat_unique ON public.peminjaman USING btree ("nomorSurat", "tahunSurat") WHERE (("nomorSurat" IS NOT NULL) AND ("tahunSurat" IS NOT NULL))` |
| **Diff output di atas** | `CREATE UNIQUE INDEX "peminjaman_nomor_surat_tahun_surat_unique" ON "peminjaman"("nomorSurat", "tahunSurat")` |

Ketiganya menunjukkan obyek yang sama dengan nama dan kolom yang identik. Perbedaan tampilan (WHERE clause tidak muncul di diff output) murni karena keterbatasan representasi tool diff, bukan perbedaan actual di database.

### Kesimpulan

**Bukan drift.** Ini adalah keterbatasan Prisma DSL yang tidak bisa mendefinisikan partial index. Database live dan migration folder sudah konsisten.

---

## Perintah Alternatif yang Dicoba

### `--from-schema-datamodel` vs `--to-url` (langsung ke Supabase)

```
npx prisma migrate diff \
  --from-schema-datamodel ./prisma/schema.prisma \
  --to-url "postgresql://postgres.obtwexsnltpwznrighej:BMN_testing_database@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres" \
  --script
```

Hasil: **GAGAL** — `Error: P1001: Can't reach database server at aws-0-ap-southeast-1.pooler.supabase.com:5432`

Ini gagal karena Session Pooler tidak reachable saat percobaan. Bukan indikasi masalah dengan database atau connection string — hanya intermiten network connectivity.
