import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcPath = path.join(__dirname, 'Launcher.cs');
const tempCs = path.join(__dirname, '_LauncherBuild.cs');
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

const rawUrl = (process.argv[2] || 'https://forius45.github.io/deadblock-game').trim().replace(/\/+$/, '');
let code = fs.readFileSync(srcPath, 'utf8');
if (rawUrl) {
  const escaped = rawUrl.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  code = code.replace('__DEFAULT_UPDATE_URL__', escaped);
}
fs.writeFileSync(tempCs, code, 'utf8');

try {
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
      tempCs,
    ],
    { stdio: 'inherit' }
  );
  const kb = (fs.statSync(outExe).size / 1024).toFixed(1);
  console.log(`Лаунчер собран: ${outExe} (${kb} КБ)`);
  if (rawUrl) {
    console.log(`Вшитый адрес обновлений: ${rawUrl}`);
  }
} finally {
  if (fs.existsSync(tempCs)) fs.unlinkSync(tempCs);
}
