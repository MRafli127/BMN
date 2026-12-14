// ============================================================
//  Proteksi endpoint cron.
//
//  Endpoint /api/cron/* menjalankan job terjadwal; endpoint ini tidak boleh
//  bisa dipanggil oleh pihak mana pun tanpa secret yang benar.
//
//  PENTING: test ini TIDAK pernah menjalankan job sungguhan. Job hanya
//  dipanggil kalau otorisasi lulus, sehingga request tanpa token berhenti
//  di middleware. Test token benar dilakukan terhadap middleware-nya
//  secara terisolasi (next() dipanggil tanpa menjalankan handler).
//
//  Test ini tidak butuh database.
// ============================================================

const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

// Requiring handler memuat Prisma Client. Klien harus diputus agar event
// loop test runner kosong dan proses selesai.
after(async () => {
  try {
    const { prisma } = require('../src/config/database');
    await prisma.$disconnect();
  } catch {
    // abaikan — test tidak bergantung pada koneksi database
  }
});

const SECRET = 'secret-uji-cron-yang-panjang-sekali';

function withServer(fn) {
  return async () => {
    const previous = process.env.CRON_SECRET;
    process.env.CRON_SECRET = SECRET;

    const handler = require('../src/handler');
    const server = http.createServer((req, res) => handler(req, res));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));

    const call = (path, headers = {}) =>
      new Promise((resolve) => {
        const req = http.request(
          { host: '127.0.0.1', port: server.address().port, path, method: 'GET', headers, agent: false },
          (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode));
          }
        );
        req.on('error', () => resolve(0));
        req.end();
      });

    try {
      await fn(call);
    } finally {
      server.closeAllConnections();
      server.close();
      if (previous === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = previous;
    }
  };
}

test('endpoint cron menolak request tanpa token', withServer(async (call) => {
  const status = await call('/api/cron/backup');
  assert.strictEqual(status, 401, `harus 401, dapat ${status}`);
}));

test('endpoint cron menolak token yang salah', withServer(async (call) => {
  const status = await call('/api/cron/backup', { Authorization: 'Bearer token-salah' });
  assert.strictEqual(status, 401, `harus 401, dapat ${status}`);
}));

test('endpoint cron menolak header Authorization dengan skema lain', withServer(async (call) => {
  const status = await call('/api/cron/backup', { Authorization: SECRET });
  assert.strictEqual(status, 401, `harus 401, dapat ${status}`);
}));

test('endpoint notifikasi_RETIRED juga dilindungi', withServer(async (call) => {
  const status = await call('/api/cron/notifikasi-pensiun');
  assert.strictEqual(status, 401, `harus 401, dapat ${status}`);
}));

test('cronAuthMiddleware meloloskan token yang benar (diuji terisolasi)', () => {
  const cronAuth = require('../src/middleware/cronAuth.middleware');
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = SECRET;

  try {
    let lanjut = false;
    const req = { headers: { authorization: `Bearer ${SECRET}` } };
    const res = { status: () => ({ json: () => {} }) };
    cronAuth(req, res, () => {
      lanjut = true;
    });
    assert.ok(lanjut, 'middleware harus memanggil next() untuk token yang benar');
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test('tanpa CRON_SECRET middleware menolak semua request (fail closed)', () => {
  const cronAuth = require('../src/middleware/cronAuth.middleware');
  const previous = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;

  try {
    let lanjut = false;
    let statusKode = null;
    const req = { headers: { authorization: `Bearer ${SECRET}` } };
    const res = {
      status: (code) => {
        statusKode = code;
        return { json: () => {} };
      },
    };
    cronAuth(req, res, () => {
      lanjut = true;
    });
    assert.ok(!lanjut, 'middleware tidak boleh meloloskan request tanpa CRON_SECRET');
    assert.strictEqual(statusKode, 503, `harus 503, dapat ${statusKode}`);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});
