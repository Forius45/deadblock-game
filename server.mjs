import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { handleMultiplayer } from './multiplayer-server.mjs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const SERVE_DIR = fs.existsSync(path.join(DIST_DIR, 'index.html')) ? DIST_DIR : path.join(__dirname, 'docs');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath.startsWith('/api/') && await handleMultiplayer(req, res, urlPath)) return;
    let filePath = path.resolve(SERVE_DIR, `.${urlPath}`);
    const relative = path.relative(SERVE_DIR, filePath);
    const outside = relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
    if (outside || !fs.statSync(filePath, { throwIfNoEntry: false })?.isFile()) {
      filePath = path.join(SERVE_DIR, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    const file = fs.createReadStream(filePath);
    res.on('close', () => file.destroy());
    file.on('open', () => {
      if (res.destroyed || res.writableEnded) { file.destroy(); return; }
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      file.pipe(res);
    });
    file.on('error', () => {
      if (res.headersSent) res.destroy();
      else res.writeHead(404).end('File not found');
    });
  } catch {
    if (res.headersSent) res.destroy();
    else res.writeHead(500).end('Internal server error');
  }
});

const envPort = Number(process.env.DEADBLOCK_PORT);
const PORT = Number.isInteger(envPort) && envPort >= 1 && envPort <= 65535 ? envPort : 4173;
const lan = process.argv.includes('--lan');
const url = `http://127.0.0.1:${PORT}`;

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && lan) {
    console.error('Порт уже занят. Закройте другое окно сервера или задайте DEADBLOCK_PORT.');
    process.exitCode = 1;
    return;
  }
  if (err.code === 'EADDRINUSE') {
    console.log(`Сервер игры уже запущен на ${url}. Открываю браузер...`);
    if (!process.env.NO_OPEN) {
      exec(`start "" "${url}"`, () => process.exit(0));
    } else {
      process.exit(0);
    }
    return;
  }
  throw err;
});

server.listen(PORT, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`==============================================`);
  console.log(`  МЁРТВЫЙ БЛОК запущен: ${url}`);
  if (lan) {
    for (const addresses of Object.values(networkInterfaces())) {
      for (const address of addresses) {
        if (address.family === 'IPv4' && !address.internal) console.log(`  Адрес для друзей: http://${address.address}:${PORT}`);
      }
    }
  }
  console.log('  Не закрывайте это окно во время игры.');
  console.log(`==============================================`);
  if (!process.env.NO_OPEN) {
    exec(`start "" "${url}"`);
  }
});
