// ============================================================
//  Allowlist CORS.
//
//  Header Access-Control-Allow-Origin hanya boleh dikirim untuk
//  origin yang ada di allowlist (CLIENT_URL + CLIENT_URLS).
//  Origin asing TIDAK boleh mendapat header CORS — inilah yang
//  mencegah_origin liar memakai cookie sesi.
//
//  Test ini tidak butuh database.
// ============================================================

const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

// Environment harus diset SEBELUM app di-require (env.js membaca
// process.env saat module load). Production dipakai supaya allowlist
// tidak longgar untuk origin localhost.
const ORIGIN_UTAMA = 'https://frontend-utama.contoh.test';
const ORIGIN_PREVIEW = 'https://frontend-preview.contoh.test';
const ORIGIN_ASING = 'https://evil.example';

process.env.NODE_ENV = 'production';
process.env.CLIENT_URL = ORIGIN_UTAMA;
process.env.CLIENT_URLS = ORIGIN_PREVIEW;
process.env.JWT_ACCESS_SECRET = 'secret-uji-cors-access-minimum-32-karakter';
process.env.JWT_REFRESH_SECRET = 'secret-uji-cors-refresh-minimum-32-karakter';

after(async () => {
  try {
    const { prisma } = require('../src/config/database');
    await prisma.$disconnect();
  } catch {
    // abaikan — test tidak bergantung pada koneksi database
  }
});

function withServer(fn) {
  return async () => {
    const handler = require('../src/handler');
    const server = http.createServer((req, res) => handler(req, res));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));

    const call = (path, headers = {}, method = 'GET') =>
      new Promise((resolve) => {
        const req = http.request(
          { host: '127.0.0.1', port: server.address().port, path, method, headers, agent: false },
          (res) => {
            res.resume();
            res.on('end', () =>
              resolve({ status: res.statusCode, headers: res.headers })
            );
          }
        );
        req.on('error', () => resolve({ status: 0, headers: {} }));
        req.end();
      });

    try {
      await fn(call);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  };
}

test('preflight dari origin utama mendapat ACAO yang cocok', withServer(async (call) => {
  const res = await call(
    '/api/auth/login',
    {
      Origin: ORIGIN_UTAMA,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
    'OPTIONS'
  );

  assert.strictEqual(res.status, 204, `preflight harus 204, dapat ${res.status}`);
  assert.strictEqual(
    res.headers['access-control-allow-origin'],
    ORIGIN_UTAMA,
    'ACAO harus persis origin yang diizinkan'
  );
  assert.strictEqual(res.headers['access-control-allow-credentials'], 'true');
}));

test('preflight dari origin preview yang terdaftar juga diizinkan', withServer(async (call) => {
  const res = await call(
    '/api/auth/login',
    { Origin: ORIGIN_PREVIEW, 'Access-Control-Request-Method': 'POST' },
    'OPTIONS'
  );

  assert.strictEqual(res.status, 204);
  assert.strictEqual(res.headers['access-control-allow-origin'], ORIGIN_PREVIEW);
}));

test('preflight dari origin asing tidak mendapat header CORS', withServer(async (call) => {
  const res = await call(
    '/api/auth/login',
    { Origin: ORIGIN_ASING, 'Access-Control-Request-Method': 'POST' },
    'OPTIONS'
  );

  assert.strictEqual(
    res.headers['access-control-allow-origin'],
    undefined,
    'origin yang tidak ada di allowlist TIDAK boleh mendapat ACAO'
  );
  assert.strictEqual(res.headers['access-control-allow-credentials'], undefined);
}));

test('respons biasa hanya membawa ACAO untuk origin yang diizinkan', withServer(async (call) => {
  const diizinkan = await call('/', { Origin: ORIGIN_UTAMA });
  assert.strictEqual(diizinkan.status, 200);
  assert.strictEqual(diizinkan.headers['access-control-allow-origin'], ORIGIN_UTAMA);

  const asing = await call('/', { Origin: ORIGIN_ASING });
  assert.strictEqual(asing.status, 200, 'server tetap merespons; browser yang memblokir');
  assert.strictEqual(asing.headers['access-control-allow-origin'], undefined);
}));

test('tidak ada wildcard di konfigurasi CORS', () => {
  const sumber = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../src/config/cors.js'),
    'utf8'
  );
  assert.ok(!/origin\s*:\s*['"]\*['"]/.test(sumber), 'CORS tidak boleh memakai wildcard');
});
