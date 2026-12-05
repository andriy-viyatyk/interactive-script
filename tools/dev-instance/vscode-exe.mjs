import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function resolveVscodeExe() {
  const tried = [];
  const check = (p, label) => {
    if (!p) {
      return null;
    }
    tried.push(`${label}: ${p}`);
    return fs.existsSync(p) ? p : null;
  };

  const envPath = check(process.env.VSCODE_EXECUTABLE, 'VSCODE_EXECUTABLE');
  if (envPath) {
    return envPath;
  }

  const lookup = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['code'], { encoding: 'utf8' });
  const codePaths = lookup.status === 0 ? lookup.stdout.split(/\r?\n/).filter(Boolean) : [];
  for (const codePath of codePaths) {
    let real = codePath;
    try {
      real = fs.realpathSync(codePath);
    } catch {
      // keep as is
    }
    const dir = path.dirname(real);
    let candidates;
    if (process.platform === 'win32') {
      candidates = [path.join(dir, '..', 'Code.exe')];
    } else if (process.platform === 'darwin') {
      candidates = [path.join(dir, '..', 'MacOS', 'Electron'), path.join(dir, '..', 'MacOS', 'Code')];
    } else {
      candidates = [path.join(dir, '..', 'code'), path.join(dir, 'code')];
    }
    for (const c of candidates) {
      const hit = check(path.normalize(c), 'code on PATH');
      if (hit) {
        return hit;
      }
    }
  }

  let known;
  if (process.platform === 'win32') {
    known = [
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(process.env.ProgramFiles ?? '', 'Microsoft VS Code', 'Code.exe'),
    ];
  } else if (process.platform === 'darwin') {
    known = [
      '/Applications/Visual Studio Code.app/Contents/MacOS/Electron',
      '/Applications/Visual Studio Code.app/Contents/MacOS/Code',
    ];
  } else {
    known = ['/usr/share/code/code', '/usr/bin/code'];
  }
  for (const k of known) {
    const hit = check(k, 'known location');
    if (hit) {
      return hit;
    }
  }
  throw new Error(`VS Code executable not found. Set VSCODE_EXECUTABLE. Tried:\n  ${tried.join('\n  ')}`);
}

export function resolveVscodeCli(exePath) {
  const candidates = process.platform === 'win32'
    ? [path.join(path.dirname(exePath), 'bin', 'code.cmd')]
    : process.platform === 'darwin'
      ? [path.resolve(path.dirname(exePath), '..', 'Resources', 'app', 'bin', 'code')]
      : [path.join(path.dirname(exePath), 'bin', 'code'), exePath];
  const cliPath = candidates.find(candidate => fs.existsSync(candidate));
  if (!cliPath) {
    throw new Error(`VS Code CLI was not found beside ${exePath}. Expected ${candidates[0]}`);
  }
  return cliPath;
}
