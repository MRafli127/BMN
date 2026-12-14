# Audit: Tabel `nomor_surat_reservasi`

**Tanggal audit:** 2026-08-06
**Proyek:** SIPP-BMN
**Tujuan:** Mencari SEMUA referensi ke `nomor_surat_reservasi` di level database production
**Metode:** Query read-only ke `information_schema` dan `pg_catalog`

---

## 0. Migration File (Sumber)

**File:** `prisma/migrations/20260702000000_add_nomor_surat_reservasi/migration.sql`

**Tanggal folder:** 2026-07-02

**SQL lengkap:**

```sql
-- Reservasi nomor surat per peminjam: memastikan dua akun berbeda tidak pernah
-- memperoleh nomor surat yang sama di "Formulir Pengajuan Peminjaman".

-- CreateTable: reservasi nomor surat per (userId, jenis, tahun)
CREATE TABLE "nomor_surat_reservasi" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jenis" TEXT NOT NULL,
    "tahun" INTEGER NOT NULL,
    "urutan" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nomor_surat_reservasi_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: satu reservasi aktif per (userId, jenis, tahun)
CREATE UNIQUE INDEX "nomor_surat_reservasi_userId_jenis_tahun_key" ON "nomor_surat_reservasi"("userId", "jenis", "tahun");
```

**Observasi SQL:**
- Tabel ini murni untuk reservasi nomor surat per `(userId, jenis, tahun)` dengan urutan integer.
- **Tidak ada foreign key** dari tabel lain ke `nomor_surat_reservasi`.
- **Tidak ada FK dari `nomor_surat_reservasi` ke tabel lain** (hanya `userId` sebagai kolom biasa, tanpa constraint).
- Tidak ada trigger, procedure, atau constraint selain PK dan UNIQUE index.
- Migration ini tercatat sebagai `applied` di `_prisma_migrations`.

---

## 1. Functions & Procedures

**Query:**

```sql
-- information_schema.routines
SELECT routine_name, routine_type, routine_definition
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_definition ILIKE '%nomor_surat_reservasi%'

-- pg_proc (plpgsql/sql)
SELECT p.oid::regprocedure AS func_signature,
       pg_get_functiondef(p.oid) AS func_def,
       l.lanname AS lang
FROM pg_proc p
JOIN pg_language l ON l.oid = p.prolang
WHERE p.pronamespace = 'public'::regnamespace
  AND pg_get_functiondef(p.oid) ILIKE '%nomor_surat_reservasi%'
```

**Hasil:**

```json
{
  "routines": [],
  "pg_proc": []
}
```

**Tidak ada satu pun function atau stored procedure** yang mereferensikan `nomor_surat_reservasi`.

---

## 2. Triggers

**Query:**

```sql
-- information_schema.triggers
SELECT trigger_name, event_object_table, action_statement, action_timing, event_manipulation
FROM information_schema.triggers
WHERE event_object_schema = 'public'

-- pg_trigger (dengan function def)
SELECT t.tgname AS trigger_name,
       c.relname AS table_name,
       pg_get_triggerdef(t.oid) AS trigger_def,
       p.proname AS function_name
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE NOT t.tgisinternal
  AND c.relnamespace = 'public'::regnamespace
```

**Hasil:**

```json
{
  "triggers_schema": [],
  "pg_triggers": []
}
```

**Tidak ada satu pun trigger aktif** di database ini. Tidak ada trigger yang terpasang pada `peminjaman` atau tabel lain yang bisa secara tidak langsung mereferensikan `nomor_surat_reservasi`.

---

## 3. Views

**Query:**

```sql
-- information_schema.views
SELECT table_name, view_definition
FROM information_schema.views
WHERE table_schema = 'public'
  AND view_definition ILIKE '%nomor_surat_reservasi%'

-- pg_views
SELECT viewname, definition
FROM pg_views
WHERE schemaname = 'public'
  AND definition ILIKE '%nomor_surat_reservasi%'
```

**Hasil:**

```json
{
  "views_schema": [],
  "pg_views": []
}
```

**Tidak ada satu pun view** yang mendefinisikan atau mereferensikan `nomor_surat_reservasi`.

---

## 4. Sequences

**Query:**

```sql
-- information_schema.sequences
SELECT sequence_name
FROM information_schema.sequences
WHERE sequence_schema = 'public'
  AND sequence_name ILIKE '%nomor_surat_reservasi%'

-- pg_class (relkind = 'S' untuk sequence)
SELECT relname, relkind
FROM pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relname ILIKE '%nomor_surat_reservasi%'
```

**Hasil:**

```json
{
  "sequences": [],
  "pg_sequences": []
}
```

**Tidak ada sequence** yang berasosiasi dengan nama `nomor_surat_reservasi`. Tidak ada jejak `id` sequence yang tersisa.

---

## 5. pg_depend (Dependency Graph)

**Query:**

```sql
SELECT d.classid::regclass AS source_object,
       d.refclassid::regclass AS referenced_object,
       d.deptype
FROM pg_depend d
JOIN pg_class cs ON cs.oid = d.classid
JOIN pg_class cr ON cr.oid = d.refclassid
WHERE (cs.relnamespace = 'public'::regnamespace OR cr.relnamespace = 'public'::regnamespace)
  AND (cs.relname ILIKE '%nomor_surat_reservasi%' OR cr.relname ILIKE '%nomor_surat_reservasi%')
```

**Hasil:**

```json
{
  "pg_depend": []
}
```

**Tidak ada dependensi** yang melibatkan `nomor_surat_reservasi` di `pg_depend`. Ini berarti tidak ada objek lain di database yang bergantung pada (atau menjadi dependensi dari) tabel ini.

---

## 6. Schema.prisma

**Query:** `grep -n "nomor_surat_reservasi" prisma/schema.prisma`

**Hasil:** Tidak ada output. Tabel `nomor_surat_reservasi` **tidak ada** di schema.prisma saat ini.

---

## Ringkasan Temuan

| Kategori | Objek | Ditemukan? |
|---|---|---|
| Migration file | `20260702000000_add_nomor_surat_reservasi/migration.sql` | ✅ Ada — tabel + unique index, tanpa FK |
| Tabel fisik di DB | `nomor_surat_reservasi` | ❌ Tidak ada |
| Function/Procedure | Pg catalog | ❌ 0 referensi |
| Trigger | pg_trigger / information_schema.triggers | ❌ 0 referensi |
| View | pg_views / information_schema.views | ❌ 0 referensi |
| Sequence | pg_class relkind=S / information_schema.sequences | ❌ 0 referensi |
| Dependency | pg_depend | ❌ 0 referensi |
| Schema.prisma | — | ❌ Tidak ada model |
| Kode aplikasi | grep codebase | ❌ 0 referensi (sesuai konteks sesi sebelumnya) |

---

## Kesimpulan Audit

### Temuan Teknis

Tabel `nomor_surat_reservasi` adalah candidate kuat untuk dikategorikan sebagai **migration artifact yang tidak pernah benar-benar dipakai**:

1. **Migration tercatat sebagai applied** (`_prisma_migrations` menandai ini sudah jalan), tapi tabelnya sendiri **tidak ada** di database. Ini tidak normal — jika `CREATE TABLE` berhasil, tabelnya akan ada. Kemungkinan:
   - Tabel dibuat, lalu di-drop manual/direct SQL setelahnya (tanpa mencermati migration tracking)
   - Atau migration tercatat karena pernah dijalankan, tapi tabel di-drop kemudian

2. **Tidak ada satu pun jejak di level database** yang menyinggung nama ini: tidak ada function, trigger, view, sequence, atau dependency graph. Jika tabel ini pernah dipakai (meski sesaat), logika aplikasi yang memakainya akan meninggalkan setidaknya satu referensi di function atau trigger. Tidak ada.

3. **Tidak ada foreign key** di SQL migration yang mengikat tabel ini ke tabel lain. Tabel ini berdiri sendiri, sehingga tidak ada contraint integrity check yang perlu di-maintain.

4. **Tidak ada referensi di kode aplikasi** (0 grep results di codebase), yang memperkuat hipotesis tabel ini tidak pernah menjadi bagian aktif dari sistem.

### Indikasi Bahwa Tidak Ada Masalah Runtime

**Tidak ditemukan trigger atau function yang berpotensi error jika tabel tidak ada.** Karena tidak ada satu pun objek database (function, trigger, view) yang mereferensikan `nomor_surat_reservasi`, tidak ada risiko error runtime yang dipicu oleh ketiadaan tabel ini. Tidak ada logika aplikasi yang akan mencoba INSERT/SELECT dari tabel ini dan gagal.

### Kategorisasi

Berdasarkan bukti yang dikumpulkan, `nomor_surat_reservasi` termasuk dalam kategori:

> **Migration artifact dengan tabel fisik yang gagal/hilang tetapi tidak menyebabkan masalah runtime karena tidak ada referensi aktif di database maupun kode aplikasi.**

Ini bukan indikasi drift, bukan indikasi broken dependency, dan bukan indikasi risiko error — ini adalah **dead code di level migration history** yang tidak memiliki pasangan fisik di database.

---

## Catatan

- Keputusan GO/NO-GO (abaikan / hapus dari migration history / buat ulang tabel) adalah hak prerogatif Anda sebagai decision authority dan **tidak dibuat di dokumen ini**.
- Jika keputusan selanjutnya adalah menghapus migration dari `_prisma_migrations` (`migrate resolve --rolled-back`), perlu dipertimbangkan bahwa ini adalah operasi write ke `_prisma_migrations` dan sebaiknya dijalankan di sandbox terlebih dahulu (kembali ke SOP normal).
- Jika keputusan selanjutnya adalah membuat ulang tabel, SQL sudah tersedia persis di `migration.sql` — tidak perlu merancang ulang.
