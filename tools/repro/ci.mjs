import { spawnSync } from 'node:child_process';

const cases = [
  { file: 'tools/repro/hello.js', required: ['hello from hello.js', 'exit code 0'] },
  { file: 'tools/repro/py-unicode-out.py', required: ['print: café 100€', 'print: Привіт', 'exit code 0'] },
  { file: 'tools/repro/ps-burst.ps1', required: ['message 300', 'plain output after the burst', 'finished', 'exit code 0'] },
];

let failed = false;
for (const { file, required, env = {} } of cases) {
  const result = spawnSync(process.execPath, ['tools/repro/e2e.js', file, '20000'],
    { encoding: 'utf8', timeout: 25000, windowsHide: true, env: { ...process.env, ...env } });
  const output = (result.stdout ?? '') + (result.stderr ?? '');
  process.stdout.write(output);
  const missing = required.filter((text) => !output.includes(text));
  if (result.error || result.status !== 0 || output.includes('TIMEOUT') || missing.length) {
    console.error(`${file}: failed; status=${result.status}, error=${result.error ?? 'none'}, missing=${missing.join(', ')}`);
    failed = true;
  }
}

if (failed) process.exitCode = 1;
