// ============================================================
//  Kontrak entry point serverless (Vercel).
//
//  Regresi yang diperbaiki: backend/vercel.json menunjuk ke src/server.js
//  yang memanggil app.listen() dan tidak mengekspor handler, sehingga
//  Vercel membalas FUNCTION_INVOCATION_FAILED untuk seluruh path.
//
//  Test ini tidak butuh database.
// ============================================================

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const BACKEND = path.resolve(__dirname, '..');

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

/** Buang komentar agar assertion tidak salah menangkap teks di komentar. */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

test('backend/vercel.json valid dan menunjuk ke entry point yang ada', () => {
  const vercel = readJson(path.join(BACKEND, 'vercel.json'));
  assert.ok(Array.isArray(vercel.builds) && vercel.builds.length > 0, 'vercel.json harus punya builds');

  for (const build of vercel.builds) {
    assert.strictEqual(build.use, '@vercel/node', 'build harus memakai @vercel/node');
    const target = path.join(BACKEND, build.src);
    assert.ok(fs.existsSync(target), `entry point tidak ditemukan: ${build.src}`);
  }

  for (const route of vercel.routes || []) {
    const target = path.join(BACKEND, route.dest);
    assert.ok(fs.existsSync(target), `route dest tidak ditemukan: ${route.dest}`);
  }
});

test('entry point serverless mengekspor handler, tanpa app.listen dan tanpa cron', () => {
  const vercel = readJson(path.join(BACKEND, 'vercel.json'));
  const entry = vercel.builds[0].src;
  const source = stripComments(fs.readFileSync(path.join(BACKEND, entry), 'utf8'));

  assert.match(source, /module\.exports\s*=\s*(async\s*)?\(/, 'entry point harus mengekspor fungsi handler');
  assert.doesNotMatch(source, /\.listen\s*\(/, 'entry point serverless tidak boleh memanggil app.listen()');
  assert.doesNotMatch(source, /registerAllJobs/, 'entry point serverless tidak boleh mendaftarkan cron job');
  assert.doesNotMatch(source, /process\.exit/, 'entry point serverless tidak boleh memanggil process.exit()');
});

test('server.js tetap serve sebagai server proses persisten (k lokal/VPS)', () => {
  const source = stripComments(fs.readFileSync(path.join(BACKEND, 'src/server.js'), 'utf8'));
  assert.match(source, /\.listen\s*\(/, 'server.js harus tetap memakai app.listen()');
  assert.match(source, /registerAllJobs/, 'server.js harus tetap mendaftarkan cron job');
});

test('app.js hanya membangun aplikasi Express (tidak listen, tidak cron)', () => {
  const source = stripComments(fs.readFileSync(path.join(BACKEND, 'src/app.js'), 'utf8'));
  assert.doesNotMatch(source, /\.listen\s*\(/, 'app.js tidak boleh memanggil app.listen()');
  assert.doesNotMatch(source, /registerAllJobs/, 'app.js tidak boleh mendaftarkan cron job');
  assert.match(source, /module\.exports\s*=\s*app/, 'app.js harus mengekspor aplikasi Express');
});

test('cron job hanya dipanggil dari entry point proses persisten', () => {
  const server = stripComments(fs.readFileSync(path.join(BACKEND, 'src/server.js'), 'utf8'));
  const app = stripComments(fs.readFileSync(path.join(BACKEND, 'src/app.js'), 'utf8'));
  assert.match(server, /registerAllJobs/, 'server.js harus memanggil registerAllJobs()');
  assert.doesNotMatch(app, /registerAllJobs/, 'app.js tidak boleh memanggil registerAllJobs()');
});

test('cron pada vercel.json memakai jadwal harian pada UTC yang setara 00:00 WIB', () => {
  const vercel = readJson(path.join(BACKEND, 'vercel.json'));
  const crons = vercel.crons || [];
  assert.ok(crons.length >= 2, 'harus ada minimal dua cron (notifikasi pensiun + backup)');

  for (const cron of crons) {
    assert.match(cron.path, /^\/api\/cron\//, `path cron harus berada di /api/cron/: ${cron.path}`);
    assert.strictEqual(cron.schedule, '0 17 * * *', `jadwal cron tidak sesuai 00:00 WIB: ${cron.schedule}`);
  }
});

test('env.js tidak menulis ke filesystem pada mode production', () => {
  const source = fs.readFileSync(path.join(BACKEND, 'src/config/env.js'), 'utf8');
  const fungsi = source.slice(source.indexOf('function ensureJwtSecrets()'));
  // Cabang production = dari awal fungsi sampai sebelum blok generate secret
  // (yang hanya boleh berjalan di development).
  const cabangProduction = fungsi.slice(0, fungsi.indexOf('const newAccessSecret = crypto.randomBytes'));

  assert.match(
    cabangProduction,
    /if\s*\(isProduction\)/,
    'ensureJwtSecrets() harus punya cabang eksplisit untuk production'
  );
  assert.match(
    cabangProduction,
    /throw new Error/,
    'production harus gagal eksplisit (fail fast) bila secret tidak dikonfigurasi'
  );
  assert.doesNotMatch(
    cabangProduction,
    /writeFileSync/,
    'production tidak boleh menulis file (fs.writeFileSync)'
  );
});
