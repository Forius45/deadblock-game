import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = dirname(fileURLToPath(import.meta.url));
const releasePaths = [
  'AGENTS.md', 'art', 'build-singlefile.mjs', 'docs', 'index.html', 'launcher', 'multiplayer-server.mjs',
  'package*.json', 'publish-release.mjs', 'release', 'release-info.json', 'server.mjs', 'src', 'test',
  '*.bat', 'Лаунчер_МёртвыйБлок.exe', 'МёртвыйБлок.html',
];

function git(...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function run(binary, ...args) {
  execFileSync(binary, args, { cwd, stdio: 'inherit' });
}

function readJson(path) {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
}

function checksum(path) {
  return createHash('sha256').update(readFileSync(new URL(path, import.meta.url))).digest('hex');
}

function verifyBuild(version, launcherVersion) {
  const docs = readJson('./docs/version.json');
  const release = readJson('./release/version.json');
  if (docs.version !== version ||
      (launcherVersion && docs.launcherVersion !== launcherVersion) ||
      JSON.stringify(docs) !== JSON.stringify(release)) {
    throw new Error('Манифесты сборки не совпадают с release-info.json.');
  }
  for (const file of ['МёртвыйБлок.html', 'docs/game.html', 'docs/index.html', 'release/game.html', 'release/index.html']) {
    if (checksum(file) !== docs.gameSha256) throw new Error(`Повреждён файл ${file}.`);
  }
  if (launcherVersion) {
    for (const file of ['Лаунчер_МёртвыйБлок.exe', 'docs/launcher.exe', 'release/launcher.exe']) {
      if (checksum(file) !== docs.launcherSha256) throw new Error(`Повреждён файл ${file}.`);
    }
  }
}

function publish() {
  const { version, launcherVersion } = readJson('./release-info.json');
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error('Укажите номер версии в формате 1.2.3 в release-info.json.');
  }
  if (git('branch', '--show-current') !== 'main') {
    throw new Error('Запустите публикацию из ветки main.');
  }

  const ref = `refs/heads/${version}`;
  git('fetch', 'origin', 'main');
  const head = git('rev-parse', 'HEAD');
  const local = git('for-each-ref', '--format=%(objectname)', ref);
  const remote = git('ls-remote', '--heads', 'origin', ref).split(/\s/)[0];

  if (local || remote) {
    if (local !== head || (remote && remote !== local) || git('status', '--porcelain', '--', ...releasePaths)) {
      throw new Error(`Ветка ${version} уже закреплена за сборкой. Для нового релиза измените номер версии.`);
    }
    if (remote) {
      console.log(`Версия ${version} уже опубликована.`);
      return;
    }
    verifyBuild(version, launcherVersion);
  } else {
    run('git', 'merge-base', '--is-ancestor', 'origin/main', 'HEAD');
    if (process.env.npm_execpath && /\.(c?js|mjs)$/i.test(process.env.npm_execpath)) {
      run(process.execPath, process.env.npm_execpath, 'run', 'build:file');
    } else {
      execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build:file'], {
        cwd,
        stdio: 'inherit',
        shell: process.platform === 'win32',
      });
    }
    verifyBuild(version, launcherVersion);
    run('git', 'add', '-A', '--', ...releasePaths);
    run('git', '-c', 'core.safecrlf=false', 'diff', '--cached', '--check', '--', ...releasePaths);
    run('git', 'commit', '--only', '-m', `Release v${version}`, '--', ...releasePaths);
    run('git', 'branch', version);
  }

  run('git', 'push', '--atomic', 'origin', 'refs/heads/main:refs/heads/main', `${ref}:${ref}`);
  console.log(`Версия ${version} отправлена в ветки ${version} и main.`);
}

try {
  publish();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
