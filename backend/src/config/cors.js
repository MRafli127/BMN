// ============================================================
//  Allowlist origin CORS.
//
//  Aturan:
//  - TIDAK PERNAH memakai "*". Dengan `credentials: true`, wildcard
//    tidak diizinkan browser dan akan mencurigai.
//  - Header Access-Control-Allow-Origin hanya dikirim untuk origin
//    yang ada di allowlist. Request dari origin lain tetap boleh
//    diproses server, tetapi browser memblokir responsnya karena
//    tidak ada header CORS.
//  - Di production allowlist bersifat ketat: hanya CLIENT_URL +
//    CLIENT_URLS. Di development, origin localhost/127.0.0.1
//    dengan port apa pun diizinkan agar workflow lokal lancar.
// ============================================================

const env = require('./env');

function normalisasi(origin) {
  return typeof origin === 'string' ? origin.trim().replace(/\/+$/, '') : '';
}

const ALLOWLIST = new Set(
  [normalisasi(env.clientUrl), ...(env.clientUrls || []).map(normalisasi)].filter(Boolean)
);

const ORIGIN_LOKAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function isOriginDiizinkan(origin) {
  const o = normalisasi(origin);
  if (!o) return false;
  if (ALLOWLIST.has(o)) return true;
  if (!env.isProduction && ORIGIN_LOKAL.test(o)) return true;
  return false;
}

// Fungsi `origin` untuk paket cors.
// callback(null, origin)  → kirim header ACAO untuk origin tersebut
// callback(null, false)  → jangan kirim header CORS sama sekali
function originAllowlist(origin, callback) {
  // Request tanpa header Origin (curl, server-to-server, health check):
  // tidak ada browser yang perlu diizinkan → boleh lewat.
  if (!origin) return callback(null, true);

  if (isOriginDiizinkan(origin)) return callback(null, normalisasi(origin));

  return callback(null, false);
}

module.exports = { originAllowlist, isOriginDiizinkan, ALLOWLIST };
