import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, 'dist');
const assetsDir = path.join(distDir, 'assets');
const releaseDir = path.join(__dirname, 'release');
const docsDir = path.join(__dirname, 'docs');

const htmlPath = path.join(distDir, 'index.html');
const cssFile = fs.readdirSync(assetsDir).find((f) => f.endsWith('.css'));
const jsFile = fs.readdirSync(assetsDir).find((f) => f.endsWith('.js'));

if (!fs.existsSync(htmlPath) || !cssFile || !jsFile) {
  console.error('Сначала выполните npm run build!');
  process.exit(1);
}

let html = fs.readFileSync(htmlPath, 'utf8').replace(/\r*\n/g, '\n');
const css = fs.readFileSync(path.join(assetsDir, cssFile), 'utf8');
const js = fs.readFileSync(path.join(assetsDir, jsFile), 'utf8');

const safeJs = js.replace(/<\/script>/gi, '<\\/script>');
const safeCss = css.replace(/<\/style>/gi, '<\\/style>');

html = html.replace(/<script[^>]*src="[^"]+"[^>]*><\/script>\s*/gi, '');
html = html.replace(/<link[^>]*rel="stylesheet"[^>]*>\s*/gi, '');
html = html.replace(/<link[^>]*rel="modulepreload"[^>]*>\s*/gi, '');

html = html.replace('</head>', () => `  <style>\n${safeCss}\n  </style>\n</head>`);
html = html.replace('</body>', () => `  <script>\n(function(){\n${safeJs}\n})();\n  </script>\n</body>`);

// 1. Standalone root file for quick sharing
const rootOut = path.join(__dirname, 'МёртвыйБлок.html');
fs.writeFileSync(rootOut, html, 'utf8');

// 2. Prepare release/ and dist/ update manifest for the Launcher!
fs.mkdirSync(releaseDir, { recursive: true });
const infoPath = path.join(__dirname, 'release-info.json');
let info = { version: '1.0.0', changelog: 'Обновление игры МЁРТВЫЙ БЛОК.' };
if (fs.existsSync(infoPath)) {
  try {
    info = JSON.parse(fs.readFileSync(infoPath, 'utf8'));
  } catch {
    // keep default
  }
}

const launcherPath = path.join(__dirname, 'Лаунчер_МёртвыйБлок.exe');
const launcher = info.launcherVersion && fs.existsSync(launcherPath) ? fs.readFileSync(launcherPath) : null;
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const versionManifest = JSON.stringify(
  {
    version: info.version || '1.0.0',
    date: new Date().toLocaleDateString('sv-SE'),
    file: 'game.html',
    sizeKb: Math.round(Buffer.byteLength(html, 'utf8') / 1024),
    gameSha256: sha256(html),
    ...(launcher ? {
      launcherVersion: info.launcherVersion,
      launcherFile: 'launcher.exe',
      launcherSha256: sha256(launcher),
    } : {}),
    changelog: info.changelog || '',
  },
  null,
  2
);

// Write to release/ and docs/ (GitHub Pages serves docs/ directly!)
fs.mkdirSync(docsDir, { recursive: true });
for (const dir of [releaseDir, docsDir]) {
  fs.writeFileSync(path.join(dir, 'game.html'), html, 'utf8');
  fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
  fs.writeFileSync(path.join(dir, 'version.json'), versionManifest, 'utf8');
  if (launcher) fs.writeFileSync(path.join(dir, 'launcher.exe'), launcher);
}

// Also place version.json and game.html in dist/ so local server & dist/ uploads work with the launcher too!
fs.writeFileSync(path.join(distDir, 'game.html'), html, 'utf8');
fs.writeFileSync(path.join(distDir, 'version.json'), versionManifest, 'utf8');
if (launcher) fs.writeFileSync(path.join(distDir, 'launcher.exe'), launcher);

const kb = (fs.statSync(rootOut).size / 1024).toFixed(1);
console.log(`Готово! Версия ${info.version} (${kb} КБ) собрана в МёртвыйБлок.html, release/ и docs/`);
