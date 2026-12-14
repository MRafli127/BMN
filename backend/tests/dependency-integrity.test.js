// ============================================================
//  Integritas dependency & lockfile workspace.
//
//  Menangkap kelas regresi yang ditemukan saat recovery: lockfile hasil
//  "regenerate" manual bisa kehilangan entri transitif (mis. xtend milik
//  multer) sehingga `npm ci` selesai tanpa error tetapi aplikasi gagal
//  start dengan MODULE_NOT_FOUND saat runtime.
//
//  Test ini tidak butuh database.
// ============================================================

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const lockPath = path.join(ROOT, 'package-lock.json');
const rootPkgPath = path.join(ROOT, 'package.json');

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

/** Resolve `dep` dari `fromPath` dengan mengikuti aturan node_modules. */
function resolveDep(packages, fromPath, dep) {
  const segs = fromPath === '' ? [] : fromPath.split('/node_modules/');
  for (let i = segs.length; i >= 0; i--) {
    const prefix = segs.slice(0, i).join('/node_modules/');
    const candidate = (prefix ? prefix + '/node_modules/' : 'node_modules/') + dep;
    if (packages[candidate]) return candidate;
  }
  return null;
}

test('root package-lock.json adalah JSON yang valid', () => {
  assert.doesNotThrow(() => readJson(lockPath), 'package-lock.json tidak bisa diparse');
});

test('lockfile memakai lockfileVersion yang didukung npm >= 7', () => {
  const lock = readJson(lockPath);
  assert.ok(lock.lockfileVersion >= 2, `lockfileVersion tidak terduga: ${lock.lockfileVersion}`);
});

test('lockfile mendaftarkan workspace yang sama dengan package.json', () => {
  const lock = readJson(lockPath);
  const pkg = readJson(rootPkgPath);
  const declared = lock.packages[''].workspaces || [];
  assert.deepStrictEqual(
    declared.slice().sort(),
    (pkg.workspaces || []).slice().sort(),
    'daftar workspace pada lockfile tidak sama dengan package.json'
  );
});

test('setiap dependency yang dideklarasikan punya entri yang bisa di-resolve', () => {
  const lock = readJson(lockPath);
  const packages = lock.packages;
  const missing = [];

  for (const [location, meta] of Object.entries(packages)) {
    if (!location || meta.link) continue;
    for (const dep of Object.keys(meta.dependencies || {})) {
      if (!resolveDep(packages, location, dep)) {
        missing.push(`${location} -> ${dep}`);
      }
    }
  }

  assert.deepStrictEqual(
    missing,
    [],
    `entri dependency hilang dari lockfile (npm ci akan menghasilkan tree tidak lengkap):\n${missing.join('\n')}`
  );
});

test('lockfile mencatat rentang dependency workspace sesuai manifest', () => {
  const lock = readJson(lockPath);
  const pkg = readJson(rootPkgPath);

  for (const workspace of pkg.workspaces || []) {
    const manifest = readJson(path.join(ROOT, workspace, 'package.json'));
    const locked = lock.packages[workspace];
    assert.ok(locked, `workspace ${workspace} tidak ada di lockfile`);

    const declared = { ...(manifest.dependencies || {}), ...(manifest.devDependencies || {}) };
    for (const [name, range] of Object.entries(declared)) {
      assert.strictEqual(
        locked.dependencies?.[name] ?? locked.devDependencies?.[name],
        range,
        `rentang ${name} pada lockfile tidak cocok dengan ${workspace}/package.json`
      );
    }
  }
});

test('zod v4 dipakai frontend dan zod v3 dipakai backend (kompatibilitas resolver)', () => {
  const lock = readJson(lockPath);
  const frontend = lock.packages['frontend'];
  const backend = lock.packages['backend'];

  assert.match(frontend.dependencies.zod, /^\^4\./, 'frontend harus memakai zod v4');
  assert.match(backend.dependencies.zod, /^\^3\./, 'backend harus memakai zod v3');

  // @hookform/resolvers harus berada di subtree frontend agar mewarisi zod v4,
  // bukan zod v3 milik backend yang ter-hoist di root.
  const resolversKey = Object.keys(lock.packages).find((k) => k.endsWith('@hookform/resolvers'));
  assert.ok(resolversKey, 'entri @hookform/resolvers tidak ditemukan di lockfile');
  assert.ok(
    resolversKey.startsWith('frontend/'),
    `@hookform/resolvers harus ter-hoist di subtree frontend, ditemukan di: ${resolversKey}`
  );
});
