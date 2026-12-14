-- ============================================================================
--  Rekonsiliasi: lengkapi chain migrasi agar sama dengan prisma/schema.prisma
--
--  Latar belakang:
--  Sebagian perubahan schema pernah dibuat dengan `prisma db push` (tidak
--  tercatat di _prisma_migrations), sehingga chain migrasi tertinggal dari
--  datamodel. Database production sudah memiliki kolom/enum/index tersebut,
--  tetapi DB yang dibangun dari nol tidak. Migration ini menutup selisih itu
--  agar provisioning fresh DB menghasilkan schema yang sama dengan production.
--
--  Semua stmt bersifat idempoten & aman untuk DB yang SUDAH memiliki
--  objek tersebut (production): memakai IF NOT EXISTS / cek eksistensi.
--  Tidak ada DROP TABLE, tidak ada DELETE, tidak ada perubahan data bisnis.
--
--  Objek yang dicakup:
--   1. Enum "Role"      : nilai 'SUPER_ADMIN'
--   2. Tabel "users"    : satkerAkses, lastActivityAt, sessionInvalidatedAt, tipeLaptop
--   3. Tabel "peminjaman": kodeTransaksi (+ unique index), dikembalikanOleh (+ FK)
--   4. Index "peminjaman": (userId, status) dan (status, updatedAt)
-- ============================================================================

-- 1. Enum Role: tambahkan SUPER_ADMIN (idempoten).
--    PostgreSQL >= 12 mengizinkan ADD VALUE di dalam blok transaksi,
--    selama nilai baru tidak dipakai di transaksi yang sama.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'SUPER_ADMIN';

-- 2. Kolom baru pada tabel "users".
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tipeLaptop" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastActivityAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "sessionInvalidatedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "satkerAkses" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Pastikan baris lama tidak punya satkerAkses NULL (kolom default sudah
-- mengisi nilai untuk baris baru, tapi DB yang sudah ada bisa punya NULL).
UPDATE "users" SET "satkerAkses" = ARRAY[]::TEXT[] WHERE "satkerAkses" IS NULL;

-- 3. Tabel "peminjaman": kodeTransaksi + unique index.
ALTER TABLE "peminjaman" ADD COLUMN IF NOT EXISTS "kodeTransaksi" TEXT;
ALTER TABLE "peminjaman" ADD COLUMN IF NOT EXISTS "dikembalikanOleh" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = current_schema() AND indexname = 'peminjaman_kodeTransaksi_key'
  ) THEN
    -- Gagal keras (bukan diam-diam melewati) bila ada duplikat: index unik
    -- tidak boleh dibuat di atas data duplikat, dan data tidak boleh diubah
    -- secara otomatis oleh migration.
    IF EXISTS (
      SELECT 1 FROM "peminjaman"
      WHERE "kodeTransaksi" IS NOT NULL
      GROUP BY "kodeTransaksi" HAVING COUNT(*) > 1
    ) THEN
      RAISE EXCEPTION 'Duplikat "kodeTransaksi" terdeteksi pada tabel peminjaman. Unique index tidak dapat dibuat — perlu cleansing manual sebelum migration ini dijalankan.';
    END IF;
    CREATE UNIQUE INDEX "peminjaman_kodeTransaksi_key" ON "peminjaman"("kodeTransaksi");
  END IF;
END $$;

-- 4. Relasi peminjaman.dikembalikanOleh -> users.id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'peminjaman_dikembalikanOleh_fkey'
      AND conrelid = '"peminjaman"'::regclass
  ) THEN
    ALTER TABLE "peminjaman"
      ADD CONSTRAINT "peminjaman_dikembalikanOleh_fkey"
      FOREIGN KEY ("dikembalikanOleh") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 5. Index pendukung yang ada di datamodel.
CREATE INDEX IF NOT EXISTS "peminjaman_userId_status_idx" ON "peminjaman"("userId", "status");
CREATE INDEX IF NOT EXISTS "peminjaman_status_updatedAt_idx" ON "peminjaman"("status", "updatedAt");
