// ============================================================
//  Otorisasi per-satker untuk penghapusan barang.
//
//  Invariant: user terautentikasi tidak boleh menghapus barang di luar
//  satker yang diizinkan olehnya. Penegakan harus di server, bukan di
//  filter frontend, dan harus atomik dengan penghapusannya.
//
//  Butuh database. Set TEST_DATABASE_URL untuk mengaktifkan.
// ============================================================

const test = require('node:test');
const assert = require('node:assert');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const skip = TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL belum diset — test dilewati';

const SATKER_A = 'UJI-SATKER-A';
const SATKER_B = 'UJI-SATKER-B';

async function seed() {
  const { prisma } = require('../src/config/database');

  const adminA = await prisma.user.create({
    data: {
      nama: 'Admin Satker A',
      email: `admin-a-${Date.now()}@test.local`,
      nip: `NIP-A-${Date.now()}`,
      password: 'hash-uji-tidak-dipakai',
      roles: ['ADMIN'],
      satkerAkses: [SATKER_A],
    },
  });

  const superAdmin = await prisma.user.create({
    data: {
      nama: 'Super Admin Uji',
      email: `super-${Date.now()}@test.local`,
      nip: `NIP-SUPER-${Date.now()}`,
      password: 'hash-uji-tidak-dipakai',
      roles: ['SUPER_ADMIN'],
      satkerAkses: [],
    },
  });

  const barangA = await prisma.barang.create({
    data: {
      kodeBarang: `UJI-A-${Date.now()}`,
      nama: 'Barang Satker A',
      kodeSatker: SATKER_A,
      kodeBarangBmn: 'UJI-A',
      nup: '1',
      jumlahTotal: 1,
      jumlahTersedia: 1,
    },
  });

  const barangB = await prisma.barang.create({
    data: {
      kodeBarang: `UJI-B-${Date.now()}`,
      nama: 'Barang Satker B',
      kodeSatker: SATKER_B,
      kodeBarangBmn: 'UJI-B',
      nup: '1',
      jumlahTotal: 1,
      jumlahTersedia: 1,
    },
  });

  return { prisma, adminA, superAdmin, barangA, barangB };
}

async function cleanup({ prisma, adminA, superAdmin, barangA, barangB }) {
  await prisma.barang.deleteMany({ where: { id: { in: [barangA.id, barangB.id] } } });
  await prisma.user.deleteMany({ where: { id: { in: [adminA.id, superAdmin.id] } } });
  await prisma.$disconnect();
}

test('admin tidak boleh menghapus barang satker lain', { skip }, async () => {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.DIRECT_URL = TEST_DATABASE_URL;

  const barangService = require('../src/services/barang.service');
  const data = await seed();

  let error = null;
  try {
    await barangService.remove(data.barangB.id, data.adminA.id, {}, 'ADMIN');
  } catch (e) {
    error = e;
  }

  assert.ok(error, 'penghapusan barang satker lain harus DITOLAK');
  assert.strictEqual(error.statusCode, 403, `harus 403, dapat ${error.statusCode}`);

  // Barang harus masih ada.
  const masihAda = await data.prisma.barang.findUnique({ where: { id: data.barangB.id } });
  assert.ok(masihAda, 'barang tidak boleh terhapus setelah penolakan otorisasi');

  await cleanup(data);
});

test('admin boleh menghapus barang di satkernya sendiri', { skip }, async () => {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.DIRECT_URL = TEST_DATABASE_URL;

  const barangService = require('../src/services/barang.service');
  const data = await seed();

  await barangService.remove(data.barangA.id, data.adminA.id, {}, 'ADMIN');

  const masihAda = await data.prisma.barang.findUnique({ where: { id: data.barangA.id } });
  assert.strictEqual(masihAda, null, 'barang di satker sendiri harus terhapus');

  await cleanup(data);
});

test('super admin (role aktif SUPER_ADMIN) boleh lintas satker', { skip }, async () => {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.DIRECT_URL = TEST_DATABASE_URL;

  const barangService = require('../src/services/barang.service');
  const data = await seed();

  await barangService.remove(data.barangB.id, data.superAdmin.id, {}, 'SUPER_ADMIN');

  const masihAda = await data.prisma.barang.findUnique({ where: { id: data.barangB.id } });
  assert.strictEqual(masihAda, null, 'super admin harus bisa menghapus barang lintas satker');

  await cleanup(data);
});

test('barang tanpa kodeSatker tidak terkunci oleh admin berscope', { skip }, async () => {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.DIRECT_URL = TEST_DATABASE_URL;

  const barangService = require('../src/services/barang.service');
  const { prisma } = require('../src/config/database');

  const adminA = await prisma.user.create({
    data: {
      nama: 'Admin Satker A (tanpa satker barang)',
      email: `admin-nosatker-${Date.now()}@test.local`,
      nip: `NIP-NOSATKER-${Date.now()}`,
      password: 'hash-uji-tidak-dipakai',
      roles: ['ADMIN'],
      satkerAkses: [SATKER_A],
    },
  });

  const barangTanpaSatker = await prisma.barang.create({
    data: {
      kodeBarang: `UJI-NOSATKER-${Date.now()}`,
      nama: 'Barang tanpa satker',
      kodeSatker: null,
      kodeBarangBmn: 'UJI-NS',
      nup: '1',
      jumlahTotal: 1,
      jumlahTersedia: 1,
    },
  });

  // Barang tanpa satker tidak dimiliki satker mana pun -> tidak boleh
  // ternodata "di luar scope" admin.
  await barangService.remove(barangTanpaSatker.id, adminA.id, {}, 'ADMIN');

  const masihAda = await prisma.barang.findUnique({ where: { id: barangTanpaSatker.id } });
  assert.strictEqual(masihAda, null, 'barang tanpa satker harus bisa dihapus admin berscope');

  await prisma.user.delete({ where: { id: adminA.id } });
  await prisma.$disconnect();
});
