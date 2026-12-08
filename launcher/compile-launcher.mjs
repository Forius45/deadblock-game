import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcPath = path.join(__dirname, 'Launcher.cs');
const sdkVersion = '1.0.4370.26';
const sdkSha256 = '1c0dacac84b70109b3fd42f90c53a0ba942abc3a87590d7a4e0ccd86e4a06cf4';
const outExe = path.join(rootDir, 'Лаунчер_МёртвыйБлок.exe');
const coverPath = path.join(__dirname, 'city-cover.jpg');

const cscCandidates = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
];
const csc = cscCandidates.find((p) => fs.existsSync(p));
if (!csc) {
  console.error('Не найден компилятор .NET Framework csc.exe!');
  process.exit(1);
}

const rawUrl = (process.argv[2]?.trim() || 'https://forius45.github.io/deadblock-game').replace(/[\r\n]+/g, '').replace(/\/+$/, '');
let code = fs.readFileSync(srcPath, 'utf8');
if (rawUrl) {
  const escaped = rawUrl.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  code = code.replace('__DEFAULT_UPDATE_URL__', () => escaped);
}
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deadblock-launcher-'));
const tempCs = path.join(tempDir, 'Launcher.cs');
try {
  const zip = path.join(tempDir, 'webview2.zip');
  const sdk = path.join(tempDir, 'sdk');
  const sdkUrl = `https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${sdkVersion}/microsoft.web.webview2.${sdkVersion}.nupkg`;
  const response = await fetch(sdkUrl, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Не удалось скачать WebView2 SDK (HTTP ${response.status}).`);
  const archive = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(archive).digest('hex') !== sdkSha256) {
    throw new Error('Контрольная сумма пакета WebView2 SDK не совпала.');
  }
  fs.writeFileSync(zip, archive);
  fs.mkdirSync(sdk);
  execFileSync('tar.exe', ['-xf', zip, '-C', sdk], { stdio: 'inherit' });
  fs.writeFileSync(tempCs, code, 'utf8');
  const managed = ['Core', 'WinForms'].flatMap(part => {
    const id = `Microsoft.Web.WebView2.${part}`;
    const dll = path.join(sdk, 'lib', 'net462', `${id}.dll`);
    return [`/reference:${dll}`, `/resource:${dll},DeadBlock.WebView2.${id}`];
  });
  const loaders = ['x86', 'x64', 'arm64'].map(arch =>
    `/resource:${path.join(sdk, 'runtimes', `win-${arch}`, 'native', 'WebView2Loader.dll')},DeadBlock.WebView2.${arch}`);

  execFileSync(
    csc,
    [
      '/nologo',
      '/target:winexe',
      '/optimize+',
      '/utf8output',
      `/out:${outExe}`,
      '/reference:System.dll',
      '/reference:System.Drawing.dll',
      '/reference:System.Windows.Forms.dll',
      `/resource:${coverPath},DeadBlock.City`,
      ...managed,
      ...loaders,
      tempCs,
      path.join(__dirname, 'GameWindow.cs'),
    ],
    { stdio: 'inherit' }
  );
  const kb = (fs.statSync(outExe).size / 1024).toFixed(1);
  console.log(`Лаунчер собран: ${outExe} (${kb} КБ)`);
  if (rawUrl) {
    console.log(`Вшитый адрес обновлений: ${rawUrl}`);
  }
} finally {
  if (path.dirname(tempDir) === path.resolve(os.tmpdir()) && path.basename(tempDir).startsWith('deadblock-launcher-')) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
