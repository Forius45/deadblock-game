import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  let filePath = path.join(DIST_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

const PORT = 4173;
const url = `http://127.0.0.1:${PORT}`;

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`Сервер игры уже запущен на ${url}. Открываю браузер...`);
    if (!process.env.NO_OPEN) {
      exec(`start "" "${url}"`);
    }
    process.exit(0);
  }
  throw err;
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`==============================================`);
  console.log(`  МЁРТВЫЙ БЛОК запущен: ${url}`);
  console.log(`  Не закрывайте это окно во время игры.`);
  console.log(`==============================================`);
  if (!process.env.NO_OPEN) {
    exec(`start "" "${url}"`);
  }
});
