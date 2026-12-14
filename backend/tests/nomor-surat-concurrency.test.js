// ============================================================
//  Integritas nomor surat (invariant: tidak boleh ada nomor surat duplikat).
//
//  Menguji tiga lapis proteksi sekaligus:
//   1. Advisory lock  (pg_advisory_xact_lock) — serialisasi alokasi.
//   2. Upsert atomik  (INSERT ... ON CONFLICT DO UPDATE RETURNING).
//   3. Unique index parsial pada (nomorSurat, tahunSurat) di database.
//
//  Butuh database. Set TEST_DATABASE_URL untuk mengaktifkan; tanpa itu test
//  di-skip (bukan lulus diam-diam).
// ============================================================

const test = require('node:test');
const assert = require('node:assert');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const skip = TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL belum diset — test dilewati';

test('alokasi nomor surat paralel menghasilkan nomor unik dan tanpa celah', { skip }, async () => {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.DIRECT_URL = TEST_DATABASE_URL;

  const { prisma } = require('../src/config/database');
  const nomorSuratService = require('../src/services/nomorSurat.service');

  const TAHUN = 2099; // tahun uji — tidak menyentuh data tahun berjalan
  const JUMLAH = 25;
  const jenis = 'PEMINJAMAN';

  // Bersihkan sisa test sebelumnya.
  await prisma.$executeRaw`DELETE FROM "nomor_surat_counter" WHERE "jenis" = ${jenis} AND "tahun" = ${TAHUN}`;

  // Jalankan JUMLAH transaksi secara paralel; setiap transaksi mengambil
  // satu nomor lewat service (dengan advisory lock + upsert atomik).
  const nomor = await Promise.all(
    Array.from({ length: JUMLAH }, async () => {
      return prisma.$transaction(async (tx) => {
        return nomorSuratService.ambil(tx, jenis, TAHUN);
      });
    })
  );

  assert.strictEqual(nomor.length, JUMLAH, 'semua alokasi harus mengembalikan nomor');

  const unik = new Set(nomor);
  assert.strictEqual(
    unik.size,
    JUMLAH,
    `nomor surat duplikat terdeteksi: ${nomor.length - unik.size} duplikat dari ${JUMLAH} alokasi`
  );

  // Nomor harus membentuk rentang kontigu tanpa celah dan tanpa duplikat.
  const urut = [...nomor].sort((a, b) => a - b);
  assert.strictEqual(urut[0], 1, `nomor pertama harus 1, dapat ${urut[0]}`);
  assert.strictEqual(
    urut[urut.length - 1],
    JUMLAH,
    `nomor terakhir harus ${JUMLAH}, dapat ${urut[urut.length - 1]}`
  );
  for (let i = 1; i < urut.length; i++) {
    assert.strictEqual(
      urut[i],
      urut[i - 1] + 1,
      `terdapat celah/duplikat di antara ${urut[i - 1]} dan ${urut[i]}`
    );
  }

  await prisma.$executeRaw`DELETE FROM "nomor_surat_counter" WHERE "jenis" = ${jenis} AND "tahun" = ${TAHUN}`;
  await prisma.$disconnect();
});

test('index unik parsial menolak nomor surat duplikat di level database', { skip }, async () => {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.DIRECT_URL = TEST_DATABASE_URL;

  const { prisma } = require('../src/config/database');

  // Pastikan index parsial benar-benar ada di database.
  const index = await prisma.$queryRaw`
    SELECT indexname FROM pg_indexes
    WHERE tablename = 'peminjaman'
      AND indexname = 'peminjaman_nomor_surat_tahun_surat_unique'
  `;
  assert.strictEqual(index.length, 1, 'index unik parsial nomor surat tidak ditemukan di database');

  // Dua record dengan nomor + tahun sama harus ditolak database.
  const user = await prisma.user.create({
    data: {
      nama: 'Uji Nomor Surat',
      email: `uji-nomor-${Date.now()}@test.local`,
      nip: `NIP-UJI-NOMOR-${Date.now()}`,
      password: 'hash-uji-tidak-dipakai',
      roles: ['PEMINJAM'],
    },
  });

  const base = {
    kodePeminjaman: `UJI-${Date.now()}`,
    userId: user.id,
    status: 'MENUNGGU',
    tanggalPengajuan: new Date(),
  };

  await prisma.peminjaman.create({ data: { ...base, nomorSurat: 777001, tahunSurat: 2099 } });

  let ditolak = false;
  try {
    await prisma.peminjaman.create({ data: { ...base, kodePeminjaman: `${base.kodePeminjaman}-2`, nomorSurat: 777001, tahunSurat: 2099 } });
  } catch (e) {
    ditolak = e.code === 'P2002' || /unique/i.test(e.message);
  }
  assert.ok(ditolak, 'database harus menolak nomor surat + tahun yang duplikat');

  // Record dengan nomorSurat NULL tetap boleh banyak (partial index).
  const nullA = await prisma.peminjaman.create({ data: { ...base, kodePeminjaman: `${base.kodePeminjaman}-3`, nomorSurat: null, tahunSurat: 2099 } });
  const nullB = await prisma.peminjaman.create({ data: { ...base, kodePeminjaman: `${base.kodePeminjaman}-4`, nomorSurat: null, tahunSurat: 2099 } });
  assert.ok(nullA.id && nullB.id, 'record dengan nomorSurat NULL harus tetap bisa banyak');

  // Bersihkan.
  await prisma.peminjaman.deleteMany({ where: { userId: user.id } });
  await prisma.user.delete({ where: { id: user.id } });
  await prisma.$disconnect();
});
