// ============================================================
//  Alur autentikasi end-to-end (R-14):
//  login -> token CSRF -> endpoint terproteksi -> logout.
//
//  Membuktikan bahwa:
//  - login menerbitkan access token + CSRF token
//  - endpoint terproteksi menolak tanpa token (401)
//  - endpoint terproteksi menerima access token yang valid
//  - request state-changing (logout) TANPA CSRF ditolak (403)
//  - logout meng-invalidasi sesi: token yang sama tidak lagi berlaku (401)
//
//  Butuh database. Set TEST_DATABASE_URL untuk mengaktifkan.
// ============================================================

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const skip = TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL belum diset — test dilewati';

const PASSWORD = 'Password-Uji-123!';

async function seedUser() {
  const { prisma } = require('../src/config/database');
  const { hashPassword } = require('../src/utils/hashPassword');

  const email = `uji-auth-${Date.now()}@test.local`;
  const user = await prisma.user.create({
    data: {
      nama: 'Pengguna Uji Alur Auth',
      email,
      nip: `NIP-UJI-AUTH-${Date.now()}`,
      password: await hashPassword(PASSWORD),
      roles: ['PEMINJAM'],
    },
  });

  return { prisma, user, email };
}

async function hapusUser({ prisma, user }) {
  await prisma.user.deleteMany({ where: { id: user.id } });
  await prisma.$disconnect();
}

function withServer(fn) {
  return async () => {
    const handler = require('../src/handler');
    const server = http.createServer((req, res) => handler(req, res));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));

    const call = (path, { method = 'GET', body, headers = {} } = {}) =>
      new Promise((resolve) => {
        const payload = body === undefined ? null : JSON.stringify(body);
        const req = http.request(
          {
            host: '127.0.0.1',
            port: server.address().port,
            path,
            method,
            agent: false,
            headers: {
              ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
              ...headers,
            },
          },
          (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => {
              let json = null;
              try {
                json = JSON.parse(data);
              } catch {
                json = null;
              }
              resolve({ status: res.statusCode, headers: res.headers, json });
            });
          }
        );
        req.on('error', () => resolve({ status: 0, headers: {}, json: null }));
        if (payload) req.write(payload);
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

test('alur login -> CSRF -> endpoint terproteksi -> logout', { skip }, async () => {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.DIRECT_URL = TEST_DATABASE_URL;

  const data = await seedUser();

  try {
    await withServer(async (call) => {
      // 1. Endpoint terproteksi menolak tanpa token.
      const tanpaToken = await call('/api/auth/me');
      assert.strictEqual(tanpaToken.status, 401, 'endpoint terproteksi harus 401 tanpa token');

      // 2. Login berhasil dan menerbitkan access token + CSRF token.
      const login = await call('/api/auth/login', {
        method: 'POST',
        body: { email: data.email, password: PASSWORD },
      });
      assert.strictEqual(login.status, 200, `login harus 200, dapat ${login.status}`);
      assert.ok(login.json?.data?.accessToken, 'login harus mengembalikan accessToken');
      assert.ok(login.json?.data?.csrfToken, 'login harus mengembalikan csrfToken');

      const accessToken = login.json.data.accessToken;
      const csrfToken = login.json.data.csrfToken;
      const authHeaders = { Authorization: `Bearer ${accessToken}` };

      // 3. Endpoint terproteksi menerima access token yang valid.
      const me = await call('/api/auth/me', { headers: authHeaders });
      assert.strictEqual(me.status, 200, `/api/auth/me harus 200, dapat ${me.status}`);
      assert.strictEqual(me.json?.data?.email, data.email);

      // 4. Logout tanpa CSRF token harus ditolak.
      const logoutTanpaCsrf = await call('/api/auth/logout', {
        method: 'POST',
        headers: authHeaders,
      });
      assert.strictEqual(
        logoutTanpaCsrf.status,
        403,
        `logout tanpa CSRF harus 403, dapat ${logoutTanpaCsrf.status}`
      );

      // 5. Logout dengan CSRF token yang benar (double submit) berhasil.
      const logout = await call('/api/auth/logout', {
        method: 'POST',
        headers: {
          ...authHeaders,
          'x-csrf-token': csrfToken,
          Cookie: `csrf_token=${csrfToken}`,
        },
      });
      assert.strictEqual(logout.status, 200, `logout harus 200, dapat ${logout.status}`);

      // 6. Sesi sudah di-invalidasi: token yang sama tidak lagi berlaku.
      const setelahLogout = await call('/api/auth/me', { headers: authHeaders });
      assert.strictEqual(
        setelahLogout.status,
        401,
        `setelah logout token harus tidak berlaku, dapat ${setelahLogout.status}`
      );
    })();
  } finally {
    await hapusUser(data);
  }
});
