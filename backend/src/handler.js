// ============================================================
//  Entry point untuk Vercel (@vercel/node).
//
//  Pemisahan tanggung jawab:
//  - app.js     : membangun aplikasi Express (TIDAK listen, TIDAK cron)
//  - handler.js : entry point serverless — tangani request HTTP
//  - server.js  : entry point untuk proses persisten (lokal / VPS):
//                 app.listen() + registrasi cron in-process + keep-alive
//
//  Handler ini TIDAK:
//  - memanggil app.listen()      → tidak butuh proses persisten
//  - mendaftarkan cron job        → job dijalankan lewat Vercel Cron
//  - melakukan koneksi DB eagerly  → Prisma connects lazily saat query pertama
//  - menulis file ke filesystem    → aman untuk serverless read-only
// ============================================================

const app = require('./app');

module.exports = (req, res) => {
  return app(req, res);
};
