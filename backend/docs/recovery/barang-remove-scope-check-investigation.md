# Investigasi: Fungsi `remove()` di `barang.service.js`

**Tanggal:** 2026-08-06
**Proyek:** SIPP-BMN
**Tujuan:** Investigasi scope-check pada fungsi `remove()` — apakah ada pengecekan yang hilang sebelum penghapusan barang
**Metode:** Analisis kode, perbandingan pola service lain, cek schema.prisma, cek git history, cek controller/route

---

## 1. Isi Fungsi `remove()` Saat Ini

Berikut fungsi `remove()` apa adanya (dari working tree yang identik dengan HEAD committed):

```javascript
async function remove(id, adminId = null, requestInfo = {}) {
  // Cek barang ada atau tidak
  const barang = await prisma.barang.findUnique({
    where: { id },
  });
  if (!barang) throw new AppError('Barang tidak ditemukan.', 404);

  // Cek apakah ada detail peminjaman aktif (DIPINJAM)
  const detailAktif = await prisma.detailPeminjaman.findFirst({
    where: { barangId: id, statusItem: 'DIPINJAM' },
  });
  if (detailAktif) {
    throw new AppError('Barang tidak dapat dihapus karena sedang dipinjam.', 400);
  }

  // Cek apakah ada relasi detail_peminjaman APAPUN (termasuk DIKEMBALIKAN)
  // Jika ada, hapus relasi tersebut lebih dulu agar tidak violation foreign key
  const detailPeminjaman = await prisma.detailPeminjaman.findMany({
    where: { barangId: id },
  });

  if (detailPeminjaman.length > 0) {
    // Hapus detail peminjaman terkait lebih dulu
    await prisma.detailPeminjaman.deleteMany({
      where: { barangId: id },
    });
  }

  await prisma.barang.delete({ where: { id } });

  // Audit log: catat penghapusan barang dengan detail lengkap
  const kodeBarangStr = [barang.kodeSatker || '-', barang.kodeBarangBmn || '-', barang.nup || '-'].join(' - ');
  const admin = adminId
    ? await prisma.user.findUnique({ where: { id: adminId }, select: { id: true, nama: true, email: true } })
    : null;

  auditLogService.log({
    userId: admin?.id || null,
    userEmail: admin?.email || null,
    userNama: admin?.nama || 'Admin',
    aksi: auditLogService.AKSI.BARANG_DELETE,
    entitas: auditLogService.ENTITAS.BARANG,
    entitasId: id,
    dataLama: {
      nama: barang.nama,
      merk: barang.merk,
      kodeBarang: barang.kodeBarang,
      kodeSatker: barang.kodeSatker,
      kodeBarangBmn: barang.kodeBarangBmn,
      nup: barang.nup,
      kodeBarangLengkap: kodeBarangStr,
    },
    requestInfo,
  }).catch(() => {});

  return { id };
}
```

---

## 2. Apa yang Seharusnya Dicek Sebelum Barang Dihapus

Dalam konteks SIPP-BMN (manajemen peminjaman barang milik negara), berikut daftar kemungkinan pengecekan yang relevan:

### 2.1. Cek barang sedang dalam transaksi aktif (DIPINJAM)

**Seberapa kritis:** Tinggi

Barang yang sedang dipinjam tidak boleh dihapus karena:
- Akan orphan record `detailPeminjaman` yang mereferensikan `barangId` yang sudah tidak ada (walaupun ada cascade delete, ini perilaku tidak diinginkan).
- Stok yang sedang "dikuasai" oleh peminjam akan hilang dari laporan ketersediaan.
- Peminjam yang sedang menggunakan barang tersebut akan mengalami inkonsistensi data saat barang tiba-tiba tidak ditemukan.

**Status saat ini:** ✅ **SUDAH ADA.** Cek `detailAktif` (baris 212-217) mencegah penghapusan jika `statusItem === 'DIPINJAM'`.

### 2.2. Cek Foreign Key Constraint

**Seberapa kritis:** Sedang

Ada relasi dari `DetailPeminjaman` ke `Barang` via `barangId`. Schema.prisma baris 135 mendefinisikan:

```
barang       Barang     @relation(fields: [barangId], references: [id])
```

Foreign key di level Prisma/client-side tidak secara eksplisit mengatur `onDelete` dari sisi `Barang` ke `DetailPeminjaman`. Namun relasi sebaliknya (`DetailPeminjaman.barang`) hanya menambahkan constraint tanpa ON DELETE yang eksplisit. Ini berarti Prisma membuat constraint `NOT NULL REFERENCES barang(id)` di level DB.

Tanpa menghapus `detailPeminjaman` lebih dulu, `DELETE FROM barang WHERE id = ?` akan menghasilkan error foreign key violation.

**Status saat ini:** ✅ **SUDAH ADA.** Cek `detailPeminjaman` (baris 221-230) menghapus semua relasi terlebih dahulu sebelum `barang.delete()`. Ini bukan "cek" dalam arti throw-error, tapi sudah ditangani secara preemptif.

### 2.3. Cek Permission/Authorization (role-based)

**Seharusnya dicek:** Tinggi

Hanya admin yang boleh menghapus barang. Ini menyangkut keamanan sistem BMN.

**Status saat ini:** ✅ **SUDAH ADA di layer lain.**  
`barang.routes.js` baris 49:

```javascript
router.delete('/:id', roleMiddleware('ADMIN'), barangController.remove);
```

Middleware `roleMiddleware('ADMIN')` berjalan di layer route, sebelum request sampai ke controller/service. Ini mengecek bahwa `req.user` memiliki role `ADMIN` atau `SUPER_ADMIN` (SUPER_ADMIN mendapat akses ADMIN implisit). Verifikasi dilakukan terhadap `req.user.roles` yang diambil live dari database setiap request (bukan dari JWT cache).

### 2.4. Cek Stok Tersedia vs Total

**Seharusnya dicek:** Rendah

Apakah barang dengan `jumlahTersedia === jumlahTotal` (artinya belum pernah dipinjam) boleh dihapus? Ini kebijakan bisnis, bukan masalah integritas teknis.

**Status saat ini:** Tidak dicek. Barang yang belum pernah dipinjam (tersedia penuh) maupun yang sudah dikembalikan semua unitnya, keduanya bisa dihapus. Ini konsisten dengan kebutuhan admin membersihkan data barang yang tidak valid.

### 2.5. Soft-delete vs Hard-delete

**Seharusnya dicek:** Sedang

Soft-delete (menandai `deletedAt` atau kolom `aktif`) lebih aman untuk audit trail. Hard-delete seperti saat ini menghapus record sepenuhnya.

**Status saat ini:** ❌ **Ini adalah hard-delete.** Tidak ada kolom `deletedAt`, `aktif`, atau `isDeleted` di model `Barang` (schema.prisma baris 65-88). Tidak ada scope-check untuk ini.

**Implikasi:**
- Audit log sudah mencatat data lama sebelum penghapusan (audit log `BARANG_DELETE` dengan `dataLama` lengkap).
- Data barang tidak bisa di-recover kecuali dari backup DB.
- Record peminjaman yang sudah menggunakan barang ini akan kehilangan referensi.

---

## 3. Perbandingan dengan Pola Scope-Check di Service Lain

### 3.1. `satker.service.js` — `remove()`

```javascript
async function remove(id) {
  const satker = await prisma.satker.findUnique({ where: { id } });
  if (!satker) throw new AppError('Satker tidak ditemukan.', 404);

  // Cek apakah ada barang dengan satker ini
  const jumlahBarang = await prisma.barang.count({ where: { kodeSatker: satker.kode } });
  if (jumlahBarang > 0) {
    throw new AppError(`Satker tidak dapat dihapus karena masih memiliki ${jumlahBarang} barang.`, 400);
  }

  await prisma.satker.delete({ where: { id } });
  return { id };
}
```

**Pola yang sama:** Cek eksistensi → Cek relasi aktif → Throw error jika ada constraint violation yang tidak boleh diabaikan.

**Perbedaan:** `satker.remove()` throw error, sedangkan `barang.remove()` memilih untuk menghapus preemptively relasi `detailPeminjaman`. Kedua pendekatan valid tergantung semantics yang diinginkan.

### 3.2. `userManagement.service.js` — `remove()`

```javascript
async function remove(id) {
  return await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ ... });
    if (!user) throw new AppError('User tidak ditemukan.', 404);

    // Cek: jangan hapus super admin terakhir
    if (user.roles.includes('SUPER_ADMIN')) {
      const jumlahSuperAdmin = await tx.user.count({ where: { roles: { has: 'SUPER_ADMIN' } } });
      if (jumlahSuperAdmin <= 1) throw new AppError('Tidak dapat menghapus super admin terakhir.', 400);
    }

    // Cek: jangan hapus admin terakhir
    if (user.roles.includes('ADMIN')) {
      const jumlahAdmin = await tx.user.count({ where: { roles: { has: 'ADMIN' } } });
      if (jumlahAdmin <= 1) throw new AppError('Tidak dapat menghapus admin terakhir.', 400);
    }

    // Cek: user punya peminjaman aktif?
    const peminjamanAktif = await tx.peminjaman.count({ where: { userId: id, status: { in: STATUS_AKTIF } } });
    if (peminjamanAktif > 0) {
      throw new AppError(`User memiliki ${peminjamanAktif} peminjaman aktif.`, 400);
    }

    // Hapus riwayat peminjaman lalu user
    await tx.peminjaman.deleteMany({ where: { userId: id } });
    await tx.user.delete({ where: { id } });
  }, { isolationLevel: 'Serializable' });
}
```

**Pola berbeda:**  
- Semua pengecekan dalam `$transaction` dengan `Serializable` isolation — tidak ada race condition antara cek dan hapus.
- Cek peran "terakhir" (super admin terakhir, admin terakhir) — ini protection agar tidak terkunci dari sistem.
- Cek peminjaman aktif dengan `status: { in: STATUS_AKTIF } }` — bukan hanya cek ada/tidaknya record, tapi juga cek statusnya.

**Observasi penting untuk `barang.remove()`:**

### 3.3. `peminjaman.service.js` — `hapus()` dan `hapusBanyak()`

```javascript
// hapus() — satu peminjaman
const memegangStok = ['DISETUJUI', 'DIPINJAM', 'TERLAMBAT'].includes(p.status);
const stokKembali = new Map();
if (memegangStok) {
  for (const d of p.detail) {
    if (d.statusItem === 'DIPINJAM') {
      stokKembali.set(d.barangId, (stokKembali.get(d.barangId) || 0) + d.jumlahPinjam);
    }
  }
}
await prisma.$transaction(async (tx) => {
  for (const [barangId, jumlah] of stokKembali) {
    await tx.barang.update({ where: { id: barangId }, data: { jumlahTersedia: { increment: jumlah } } });
  }
  await tx.peminjaman.delete({ where: { id } });
}, { timeout: 20000, maxWait: 10000 });

// hapusBanyak() — banyak peminjaman sekaligus
const list = await prisma.peminjaman.findMany({ where: { id: { in: daftarId } }, include: { detail: true } });
// ... agregasi stokKembali ...
await prisma.$transaction(async (tx) => {
  for (const [barangId, jumlah] of stokKembali) { ... }
  await tx.peminjaman.deleteMany({ where: { id: { in: daftarId } } });
});
```

**Pola berbeda:**  
- Stok dikembalikan dulu sebelum record dihapus — ini krusial agar `jumlahTersedia` tetap akurat.
- Tidak ada cek "peminjaman aktif" sebelum hapus — admin diizinkan menghapus peminjaman aktif, tapi stok dikembalikan dulu.
- Data dibaca di luar transaksi, update dalam transaksi — strategi yang direkomendasikan untuk DB remote berlatensi tinggi.

**Observasi untuk `barang.remove()`:** `barang.remove()` TIDAK mengembalikan stok `jumlahTersedia` sebelum/menghapus. Ini bisa jadi masalah potensial, tapi perlu konteks lebih lanjut (lihat bagian Temuan #2 di bawah).

---

## 4. Relasi & Constraint di Schema.prisma

Model `Barang` (baris 65-88):

```prisma
model Barang {
  id                String             @id @default(uuid())
  kodeBarang        String             @unique
  ...
  jumlahTotal       Int                @default(0)
  jumlahTersedia    Int                @default(0)
  ...
  detailPeminjaman  DetailPeminjaman[]

  @@unique([kodeSatker, kodeBarangBmn, nup], name: "identitasAset")
  @@map("barang")
}

model DetailPeminjaman {
  id           String     @id @default(uuid())
  peminjamanId String
  barangId     String
  jumlahPinjam Int        @default(1)
  statusItem   StatusItem @default(DIPINJAM)
  barang       Barang     @relation(fields: [barangId], references: [id])
  peminjaman   Peminjaman @relation(fields: [peminjamanId], references: [id], onDelete: Cascade)

  @@index([peminjamanId])
  @@index([barangId])
  @@map("detail_peminjaman")
}

enum StatusItem {
  DIPINJAM
  DIKEMBALIKAN
}
```

### Observasi Schema:

1. **Relasi `DetailPeminjaman.barang` → `Barang`:** Tidak ada `onDelete` yang eksplisit. Default Prisma untuk relasi tanpa `onDelete` di PostgreSQL adalah `ON DELETE RESTRICT` (referential action default). Artinya, DELETE ke `barang` akan ditolak jika masih ada `detailPeminjaman` yang mereferensikannya.

2. **Relasi `DetailPeminjaman.peminjaman` → `Peminjaman`:** Ada `onDelete: Cascade` — jika `peminjaman` dihapus, `detailPeminjaman` ikut terhapus otomatis.

3. **Invariant `jumlahTotal` vs `jumlahTersedia`:** Tidak ada constraint DB yang menjamin `jumlahTersedia >= 0` atau `jumlahTersedia <= jumlahTotal`. Ini sepenuhnya tanggung jawab aplikasi (baris 179-189 di `update()` sudah mengecek ini).

4. **Tidak ada kolom soft-delete** di model `Barang`.

---

## 5. Lapisan Controller & Route — Siapa yang Memanggil `remove()`?

### Route

`barang.routes.js` baris 49:
```javascript
router.delete('/:id', roleMiddleware('ADMIN'), barangController.remove);
```

### Controller

`barang.controller.js` baris 84-87:
```javascript
const remove = asyncHandler(async (req, res) => {
  await barangService.remove(req.params.id, req.user.id, getRequestInfo(req));
  return responsSukses(res, { pesan: 'Barang berhasil dihapus.' });
});
```

### Middleware Stack (dari luar ke dalam):

1. **`authMiddleware`** — memverifikasi JWT token, validate session,拿到 `req.user` dengan `roles` live dari DB, `activeRole`, `satkerAkses`
2. **`roleMiddleware('ADMIN')`** — memastikan user memiliki role ADMIN atau SUPER_ADMIN
3. **`barangController.remove`** — meneruskan ke service dengan `adminId` dan `requestInfo`
4. **`barangService.remove`** — logic penghapusan dengan scope-check

### Satker Scope Check

`barang.routes.js` tidak menggunakan `satkerMiddleware` pada route `delete('/:id')`. Ini berarti admin bisa menghapus barang dari satker manapun, terlepas dari `satkerAkses`-nya. Tidak ada scope-check per-satker untuk operasi delete barang.

---

## 6. Git History

Audit commit demi commit (path: `backend/src/services/barang.service.js`):

| Commit | Pesan | detailAktif (DIPINJAM check) | auditLogService |
|---|---|---|---|
| `2f23247` | fix(nomorSurat): anti-race condition | HAS IT | HAS LOG |
| `035878c` | docs: update nomor-surat-bug-investigation.md | HAS IT | HAS LOG |
| `703bb92` | fix(restore): strip nomorSurat/tahunSurat | HAS IT | HAS LOG |
| `5bf2297` | log akttivitas | HAS IT | **HAS LOG** ← audit log ditambahkan di sini |
| `395cac9` | fix : Transaksi Peminjaman (rollback rapih | HAS IT | NO LOG |
| `4f6b850` | fix: regresi validasi kode BMN | HAS IT | NO LOG |
| `b434f37` | manajemen peminjaman spradm | HAS IT | NO LOG |
| `c572c9f` | manajemen peminjaman spradm | **HAS IT** ← DIPINJAM check sudah ada | NO LOG |
| `dd5c4d2` | tambah barang sekaligus | NO LOG | NO LOG |
| `d478982` | fix : barangService.getSemua() dan getById() | NO LOG | NO LOG |
| `83ca6df` | tampilkan nama peminjam pada tabel barang | NO LOG | NO LOG |
| `d478982`...`c0bdd9c` | (commit awal) | NO LOG | NO LOG |

**Kesimpulan git history:**

- **`detailAktif` (cek DIPINJAM)** sudah ada sejak commit `c572c9f` ("manajemen peminjaman spradm") — sekitar awal fitur peminjaman admin.
- **Audit log** ditambahkan kemudian di commit `5bf2297` ("log akttivitas").
- **Tidak ada commit** yang secara eksplisit menambahkan "scope-check" ke `remove()` — scope-check sudah ada sejak awal, dan catatan lama kemungkinan besar sudah usang atau merujuk ke versi sangat lama sebelum commit `c572c9f`.

---

## 7. Temuan

### Temuan #1: Scope-check untuk barang aktif (DIPINJAM) — ✅ SUDAH ADA

Cek `detailAktif` sudah ada dan berfungsi. Ini mencegah admin menghapus barang yang sedang dipinjam. Dugaan awal bahwa "tidak ada scope-check" adalah **tidak akurat** untuk versi saat ini.

**Kepercayaan: TINGGI** — Ditemukan di 3 sumber independen (working tree, HEAD committed, git history).

### Temuan #2: Penghapusan preemptive `detailPeminjaman` — ⚠️ PERHATIKAN

Fungsi memilih untuk menghapus semua `detailPeminjaman` terkait (bukan hanya yang aktif, tapi juga yang `DIKEMBALIKAN`) sebelum menghapus barang. Ini efektif menghindari foreign key violation, tapi ada efek samping:

- Record `detailPeminjaman` yang **sudah selesai** (barang sudah dikembalikan) akan ikut hilang.
- Ini berarti histori peminjaman barang tersebut **sepenuhnya hilang** dari sistem.
- Audit log `BARANG_DELETE` sudah mencatat data lama barang, tapi **tidak mencatat daftar `detailPeminjaman` yang dihapus**.
- Jika suatu saat ada kebutuhan audit trail "kapan barang ini dipinjam oleh siapa", data tersebut sudah tidak ada.

Ini **bukan bug dalam arti strict** — behaviour ini disengaja (komentar di kode jelas: "agar tidak violation foreign key"). Tapi ini adalah **informed decision** yang mungkin perlu didokumentasikan atau reconsidered.

**Risiko konkret:** Admin menghapus barang yang pernah dipinjam 20 kali. Semua 20 record `detailPeminjaman` hilang. Tidak ada cara melihat histori peminjaman barang itu kecuali dari audit log yang tidak mencakup detail item.

**Kepercayaan: TINGGI** — Kode jelas, behaviour mudah diverifikasi.

### Temuan #3: Tidak ada pengembalian stok `jumlahTersedia`

Tidak seperti `peminjaman.service.js` yang mengembalikan stok saat menghapus peminjaman, `barang.remove()` tidak menyesuaikan `jumlahTersedia`. Namun, karena cek `detailAktif` sudah mencegah penghapusan barang dengan `statusItem === 'DIPINJAM'`, setiap `detailPeminjaman` yang tersisa saat penghapusan sudah pasti `DIKEMBALIKAN` — artinya barang sudah dikembalikan, dan `jumlahTersedia` seharusnya sudah mencakup unit tersebut.

**Namun ada celah:** Jika ada edge case di mana `detailPeminjaman.statusItem === 'DIPINJAM'` tapi cek gagal (race condition, bug, atau data tidak konsisten), `jumlahTersedia` tidak dikembalikan. Ini bukan masalah yang harus ditakuti, tapi worth knowing.

**Kepercayaan: SEDANG** — Ini adalah edge case yang tidak pernah terjadi dalam operasi normal.

### Temuan #4: Tidak ada scope-check per-satker untuk delete

Admin dengan akses satker terbatas bisa menghapus barang dari satker yang tidak masuk `satkerAkses`-nya. Ini tidak ada di level route maupun service. Namun, ini konsisten dengan praktik di service lain (misalnya `peminjaman.service.js` tidak menggunakan `satkerMiddleware` secara universal).

**Kepercayaan: TINGGI** — Diverifikasi dengan membaca `barang.routes.js` dan `role.middleware.js`.

### Temuan #5: Hard-delete tanpa soft-delete

Barang dihapus permanen. Tidak ada mekanisme recovery selain backup DB atau audit log yang tidak cukup granular. Ini kebijakan desain, bukan bug.

**Kepercayaan: TINGGI** — Schema.prisma tidak memiliki kolom soft-delete.

---

## 8. Kesimpulan

**Dugaan awal ("fungsi `remove()` punya masalah scope-check — kemungkinan tidak memanggil semacam validasi/pengecekan sebelum menghapus data") TIDAK AKURAT untuk versi saat ini.**

Fungsi `remove()` saat ini memiliki:

| Pengecekan | Status | Layer |
|---|---|---|
| Cek barang ada | ✅ Ada | Service |
| Cek barang sedang dipinjam (DIPINJAM) | ✅ Ada | Service |
| Hapus relasi detailPeminjaman preemptively | ✅ Ada | Service |
| Otorisasi ADMIN | ✅ Ada | Route middleware |
| Autentikasi user | ✅ Ada | Route middleware |
| Audit log | ✅ Ada | Service |
| Cek scope satker | ❌ Tidak ada | N/A |
| Pengembalian stok sebelum hapus | ⚠️ Tidak ada (tapi tidak menyebabkan masalah karena cek DIPINJAM sudah ada) | N/A |
| Soft-delete | ❌ Tidak ada | N/A |

**Scope-check inti (barang sedang dipinjam) SUDAH ADA dan berfungsi.** Catatan lama kemungkinan besar sudah usang atau merujuk ke versi sebelum commit `c572c9f`.

Yang **sebenarnya perlu diperhatikan** (bukan bug kritis, tapi informed design decision):
- Penghapusan preemptive `detailPeminjaman` yang menghapus histori peminjaman barang secara permanen.
- Tidak ada scope-check per-satker untuk delete barang.

---

## 9. Opsi Perbaikan (Tanpa Implementasi — Keputusan Anda)

### Opsi A: Pertahankan seperti saat ini

Tidak ada perubahan. Scope-check utama sudah ada dan bekerja. Celah yang ada (histori peminjaman hilang, tidak ada scope satker) adalah keputusan desain eksplisit.

**Trade-off:** Risiko minimal. Admin harus menyadari bahwa menghapus barang akan menghilangkan histori peminjaman.

### Opsi B: Simpan histori `detailPeminjaman` yang dihapus ke tabel arsip/backup

Sebelum menghapus `detailPeminjaman`, salin record ke tabel arsip (misalnya `detailPeminjaman_archived` atau `barang_peminjaman_history`). Ini memungkinkan audit trail tanpa mengubah FK constraint.

**Trade-off:** Schema change (tabel baru). Meningkatkan complexity tapi menyediakan auditability penuh.

### Opsi C: Tambah scope-check satker di route

Tambahkan `satkerMiddleware` ke route delete barang agar admin hanya bisa menghapus barang dari satker yang dalam `satkerAkses`-nya.

**Trade-off:** Perubahan kecil (1 baris di route). Perlu memastikan tidak ada satker null/undefined yang perlu ditangani.

### Opsi D: Konversi ke soft-delete

Tambahkan kolom `deletedAt` atau `isDeleted` ke model `Barang`. Delete service menjadi update instead of delete. Laporan barang mengecualikan yang soft-deleted.

**Trade-off:** Schema change + perubahan service + perubahan semua query yang filter barang. Impact paling besar, tapi paling aman untuk auditability.

### Opsi E: Tambah pengembalian stok defensif dalam transaksi

Meskipun cek DIPINJAM sudah ada, tambahkan blok defensif yang menghitung dan mengembalikan `jumlahTersedia` berdasarkan `detailPeminjaman` yang ada saat penghapusan. Ini perlindungan extra terhadap edge case data tidak konsisten.

**Trade-off:** Perubahan kecil di service. Tidak ada schema change. Menambah ketahanan tanpa mengubah behaviour normal.

---

## 10. Status Implementasi (diperbarui 2026-12-14)

Dokumen ini pada awalnya ditulis sebagai investigasi **tanpa implementasi**
(bagian 9 "Opsi Perbaikan (Tanpa Implementasi — Keputusan Anda)"). Selama
pemulihan repository (lihat `docs/recovery/BMN_PRE_REMEDIATION_BASELINE.md` dan
`docs/audit/BMN_POST_PULL_REPOSITORY_AND_RECOVERY_AUDIT.md`), temuan di atas
sudah ditindaklanjuti:

| Temuan | Status | Implementasi |
|---|---|---|
| Tidak ada scope-check per-satker saat delete barang | **DIPERBAIKI** | `barang.service.remove()` memuat cek scope satker terhadap `satkerAkses` aktor, di dalam transaksi, memakai `kodeSatker` terbaru dari database (defense TOCTOU). |
| Opsi C ("scope-check satker di route") | **DIIMPLEMENTASI BERBEDA** | Pengecekan dilakukan di **service**, bukan di route, karena service adalah choke point tunggal untuk penghapusan barang. Route hanya meneruskan identitas & role aktif aktor. |
| `req.user.role` = role AKTIF | dipakai | Role aktif sudah divalidasi terhadap role live oleh `authMiddleware`, jadi aman dipakai sebagai penentu bypass `SUPER_ADMIN`. |
| Barang tanpa `kodeSatker` (legacy) | ditangani | Tidak dimiliki satker mana pun → tidak dianggap "di luar scope" (mengikuti konvensi `cekScopeSatker()` di `peminjaman.service.js`). |
| Penghapusan preemptif `detailPeminjaman` | **tetap** | Mempertahankan perilaku lama. Opsi B (tabel arsip) dan Opsi D (soft delete) **belum** dikerjakan — keduanya mengubah skema dan butuh keputusan pemilik. |

### 10.1 Bukti verifikasi

`backend/tests/barang-scope-authorization.test.js` (butuh `TEST_DATABASE_URL`):

- admin TIDAK boleh menghapus barang satker lain → **403**, barang tetap ada;
- admin boleh menghapus barang di satkernya sendiri → barang terhapus;
- super admin (role aktif `SUPER_ADMIN`) boleh lintas satker → barang terhapus;
- barang tanpa `kodeSatker` tidak terkunci oleh admin berscope → barang terhapus.

### 10.2 Catatan

Revert `b6d8f43` (yang membatalkan `d7e9093`) **tidak disertai alasan** —
commit message-nya hanya boilerplate `git revert`. Karena itu, implementasi di
atas memakai pendekatan yang lebih ketat daripada `d7e9093` (cek di dalam
transaksi + re-check `kodeSatker` terbaru) dan ditopang pengujian otomatis.
