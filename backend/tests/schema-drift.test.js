// ============================================================
//  Konsistensi schema vs database.
//
//  `prisma migrate diff` membandingkan schema.prisma dengan schema
//  yang benar-benar ada di database. Kalau keduanya identik, command
//  tidak menghasilkan SQL.
//
//  Ini menangkap drift yang tidak terlihat dari kode saja: kolom yang
//  ada di database tapi tidak ada di datamodel, index yang hilang, dsb.
//
//  DEVIASI YANG DISENGAJA (known & accepted):
//  Migration 20260729000000 membuat index unik nomor surat sebagai index
//  PARSIAL (WHERE "nomorSurat" IS NOT NULL AND "tahunSurat" IS NOT NULL),
//  sedangkan datamodel memakai @@unique([nomorSurat, tahunSurat]) yang
//  di Prisma berarti index unik biasa. Prisma tidak bisa merepresentasikan
//  index parsial, jadi `migrate diff` selalu menunjukkan "CreateIndex" untuk
//  index tersebut.
//
//  Perilaku keduanya identik di PostgreSQL: NULL dianggap berbeda antar
//  baris, sehingga banyak baris dengan nomorSurat=NULL tetap diizinkan.
//  Menyelaraskan index di production adalah keputusan pemilik (butuh
//  DROP + CREATE UNIQUE INDEX di tabel peminjaman) — Until then deviasi
//  ini dikecualikan secara eksplisit, bukan dibiarkan diam-diam.
//
//  Butuh database. Set TEST_DATABASE_URL untuk mengaktifkan.
// ============================================================

const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const skip = TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL belum diset — test dilewati';

const BACKEND = path.join(__dirname, '..');
const ROOT = path.join(BACKEND, '..');
const SCHEMA = path.join(BACKEND, 'prisma', 'schema.prisma');

// Deviasi yang sudah disetujui (lihat komentar di atas).
const DEVIASI_YANG_DITERIMA = [
  {
    nama: 'index unik nomor surat (partial di DB vs @@unique di datamodel)',
    pola: /CREATE UNIQUE INDEX "peminjaman_nomor_surat_tahun_surat_unique"[^;]*;/g,
  },
];

// CLI prisma bisa ter-hoist ke root workspace (npm workspaces) atau
// tinggal di backend/node_modules. Cari yang tersedia.
function cariPrismaCli() {
  const kandidat = [
    path.join(BACKEND, 'node_modules', 'prisma', 'build', 'index.js'),
    path.join(ROOT, 'node_modules', 'prisma', 'build', 'index.js'),
  ];
  return kandidat.find((p) => fs.existsSync(p)) || null;
}

test('schema.prisma dan database tidak berbeda (tidak ada drift tak terduga)', { skip }, () => {
  const prismaCli = cariPrismaCli();
  assert.ok(prismaCli, 'CLI prisma tidak ditemukan di node_modules');

  let stdout = '';
  let stderr = '';
  let kode = 0;

  try {
    stdout = execFileSync(
      process.execPath,
      [
        prismaCli,
        'migrate',
        'diff',
        `--from-url=${TEST_DATABASE_URL}`,
        `--to-schema-datamodel=${SCHEMA}`,
        '--script',
      ],
      { cwd: BACKEND, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
  } catch (e) {
    kode = e.status ?? 1;
    stdout = e.stdout || '';
    stderr = e.stderr || '';
  }

  let sql = String(stdout);

  // Buang deviasi yang memang disengaja.
  for (const deviasi of DEVIASI_YANG_DITERIMA) {
    sql = sql.replace(deviasi.pola, '');
  }
  // Buang sisa baris komentar SQL yang menyertai statement di atas.
  sql = sql
    .split('\n')
    .filter((baris) => !/^\s*--/.test(baris))
    .join('\n')
    .trim();

  assert.strictEqual(kode, 0, `perintah migrate diff gagal:\n${stderr}`);
  assert.strictEqual(
    sql,
    '',
    `terdapat drift antara schema.prisma dan database:\n${sql}`
  );
});
