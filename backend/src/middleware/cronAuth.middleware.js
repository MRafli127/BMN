// ============================================================
//  Autentikasi endpoint cron.
//
//  Endpoint /api/cron/* dipanggil oleh Vercel Cron. Vercel mengirim
//  header "Authorization: Bearer <CRON_SECRET>" secara otomatis bila
//  environment variable CRON_SECRET diset.
//
//  Aturan:
//  - CRON_SECRET wajib ada di environment. Jika tidak -> 503 (konfigurasi
//    belum benar), endpoint TIDAK boleh terbuka untuk umum.
//  - Perbandingan token memakai timingSafeEqual (constant time).
//  - Jika CRON_SECRET tidak diset, endpoint menolak SEMUA request —
//    tidak ada fallback "buka untuk publik".
// ============================================================

const crypto = require('crypto');

function tolak(res, status, pesan) {
  return res.status(status).json({
    sukses: false,
    pesan,
  });
}

function cronAuthMiddleware(req, res, next) {
  const secret = process.env.CRON_SECRET;

  if (!secret) {
    // Konfigurasi belum lengkap — jangan jalankan job tanpa proteksi.
    console.error('[CRON-AUTH] CRON_SECRET belum diset pada environment. Endpoint cron ditolak.');
    return tolak(res, 503, 'Endpoint cron belum dikonfigurasi (CRON_SECRET belum diset).');
  }

  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';

  const tokenBuf = Buffer.from(token, 'utf8');
  const secretBuf = Buffer.from(secret, 'utf8');

  // Panjang harus sama dulu agar timingSafeEqual tidak melempar,
  // dan perbandingan tetap constant-time untuk token yang sama panjang.
  if (tokenBuf.length === 0 || tokenBuf.length !== secretBuf.length) {
    console.warn('[CRON-AUTH] Permintaan cron ditolak: token tidak valid.');
    return tolak(res, 401, 'Tidak diizinkan.');
  }

  if (!crypto.timingSafeEqual(tokenBuf, secretBuf)) {
    console.warn('[CRON-AUTH] Permintaan cron ditolak: token tidak valid.');
    return tolak(res, 401, 'Tidak diizinkan.');
  }

  next();
}

module.exports = cronAuthMiddleware;
