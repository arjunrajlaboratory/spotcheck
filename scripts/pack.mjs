import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
mkdirSync('artifacts', { recursive: true });
for (const name of ['core', 'voice', 'web']) {
  execFileSync(
    process.execPath,
    [
      process.env.npm_execpath,
      'pack',
      '--offline',
      '--ignore-scripts',
      '--pack-destination',
      'artifacts',
      './packages/' + name,
    ],
    { stdio: 'inherit' }
  );
}
