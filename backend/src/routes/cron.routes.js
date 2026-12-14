// ============================================================
//  Endpoint untuk job terjadwal (dipanggil Vercel Cron).
//
//  Arsitektur: pada backend yang berjalan di Vercel (serverless) tidak ada
//  proses persisten, sehingga cron in-process (node-cron) tidak pernah
//  berjalan. Job yang sama dieksekusi lewat endpoint HTTP ini, dengan
// jadwal dari platform (Vercel Cron).
//
//  Proteksi  : cronAuthMiddleware (Authorization: Bearer $CRON_SECRET).
//  Idempotensi: modul pension sudah mengecek notifikasi hari yang sama;
//               endpoint ini menambahkan guard "satu eksekusi berjalan
//               per instance" agar tidak ada dua eksekusi paralel.
//  Logging   : setiap eksekusi dicatat di console (terlihat di log
//               platform) dan disimpan sebagai AuditLog.
// ============================================================

const express = require('express');
const cronAuth = require('../middleware/cronAuth.middleware');
const auditLogService = require('../services/auditLog.service');

const router = express.Router();

// Job di-require LAZILY di dalam handler: modul scripts/backup punya
// efek samping di level modul (memeriksa DATABASE_URL, membuat direktori
// output). Mengebutnya saat import akan membuat seluruh aplikasi gagal
// start hanya karena satu endpoint cron tidak terkonfigurasi.

function getJobNotifikasiPensiun() {
  return require('../jobs/notifikasiPensiun.job');
}

function getJobBackup() {
  return require('../../scripts/backup');
}

// Guard eksekusi paralel per instance.
let sedangBerjalan = { notifikasiPensiun: false, backup: false };

function sudahBerjalan(nama) {
  return sedangBerjalan[nama];
}

/**
 * GET|POST /api/cron/notifikasi-pensiun
 * Menjalankan job notifikasi pensiun (peminjam yang mendekati masa pensiun).
 */
async function handlerNotifikasiPensiun(req, res) {
  if (sudahBerjalan('notifikasiPensiun')) {
    return res.status(409).json({
      sukses: false,
      pesan: 'Eksekusi notifikasi pensiun sedang berjalan.',
    });
  }

  sedangBerjalan.notifikasiPensiun = true;
  const mulai = Date.now();

  try {
    const { jalankanNotifikasiPensiun } = getJobNotifikasiPensiun();
    const hasil = await jalankanNotifikasiPensiun();
    const durasi = Date.now() - mulai;

    console.log(`[CRON:PENSIUN] ✅ Selesai via endpoint cron dalam ${durasi}ms`);

    auditLogService.log({
      userId: null,
      userEmail: null,
      userNama: 'CRON',
      aksi: auditLogService.AKSI.SYSTEM_CRON_EXECUTION,
      entitas: auditLogService.ENTITAS.SYSTEM,
      entitasId: 'notifikasi-pensiun',
      dataBaru: { durasiMs: durasi, trigger: 'vercel-cron', hasil: hasil ?? null },
    }).catch(() => {});

    return res.json({ sukses: true, pesan: 'Notifikasi pensiun diproses.', durasiMs: durasi });
  } catch (error) {
    const durasi = Date.now() - mulai;
    console.error('[CRON:PENSIUN] ❌ Gagal:', error.message);

    auditLogService.log({
      userId: null,
      userEmail: null,
      userNama: 'CRON',
      aksi: auditLogService.AKSI.SYSTEM_CRON_EXECUTION,
      entitas: auditLogService.ENTITAS.SYSTEM,
      entitasId: 'notifikasi-pensiun',
      dataBaru: { durasiMs: durasi, trigger: 'vercel-cron', gagal: true, error: error.message },
    }).catch(() => {});

    return res.status(500).json({ sukses: false, pesan: 'Eksekusi notifikasi pensiun gagal.' });
  } finally {
    sedangBerjalan.notifikasiPensiun = false;
  }
}

/**
 * GET|POST /api/cron/backup
 * Menjalankan job backup database (export JSON).
 *
 * CATATAN OPERASIONAL: pada Vercel, filesystem hanya writable di /tmp dan
 * hilang saat instance di-recycle. Backup yang ditulis ke /tmp TIDAK
 * bertahan. Untuk backup yang awet, jalankan proses persisten
 * (npm run backup:schedule) pada host persisten, atau tambahkan upload ke
 * object storage (Vercel Blob / S3).
 */
async function handlerBackup(req, res) {
  if (sudahBerjalan('backup')) {
    return res.status(409).json({
      sukses: false,
      pesan: 'Eksekusi backup sedang berjalan.',
    });
  }

  sedangBerjalan.backup = true;
  const mulai = Date.now();

  try {
    const { runBackup } = getJobBackup();
    const hasil = await runBackup();
    const durasi = Date.now() - mulai;

    if (!hasil.success) {
      console.error(`[CRON:BACKUP] ❌ Backup gagal: ${hasil.error}`);
      return res.status(500).json({ sukses: false, pesan: 'Backup gagal.', error: hasil.error });
    }

    console.log(`[CRON:BACKUP] ✅ Backup selesai dalam ${durasi}ms — ${hasil.filepath}`);

    auditLogService.log({
      userId: null,
      userEmail: null,
      userNama: 'CRON',
      aksi: auditLogService.AKSI.SYSTEM_CRON_EXECUTION,
      entitas: auditLogService.ENTITAS.SYSTEM,
      entitasId: 'backup',
      dataBaru: {
        durasiMs: durasi,
        trigger: 'vercel-cron',
        filepath: hasil.filepath,
        size: hasil.size,
        recordCount: hasil.recordCount,
      },
    }).catch(() => {});

    return res.json({
      sukses: true,
      pesan: 'Backup diproses.',
      durasiMs: durasi,
      filepath: hasil.filepath,
      size: hasil.size,
      recordCount: hasil.recordCount,
    });
  } catch (error) {
    const durasi = Date.now() - mulai;
    console.error('[CRON:BACKUP] ❌ Error:', error.message);

    auditLogService.log({
      userId: null,
      userEmail: null,
      userNama: 'CRON',
      aksi: auditLogService.AKSI.SYSTEM_CRON_EXECUTION,
      entitas: auditLogService.ENTITAS.SYSTEM,
      entitasId: 'backup',
      dataBaru: { durasiMs: durasi, trigger: 'vercel-cron', gagal: true, error: error.message },
    }).catch(() => {});

    return res.status(500).json({ sukses: false, pesan: 'Eksekusi backup gagal.' });
  } finally {
    sedangBerjalan.backup = false;
  }
}

// Registrasi rute.
// Vercel Cron mengirim request GET ke path yang dikonfigurasi di vercel.json.
// POST tetap didaftarkan untuk trigger manual (curl / debugging).
router.get('/notifikasi-pensiun', cronAuth, handlerNotifikasiPensiun);
router.post('/notifikasi-pensiun', cronAuth, handlerNotifikasiPensiun);
router.get('/backup', cronAuth, handlerBackup);
router.post('/backup', cronAuth, handlerBackup);

module.exports = router;
