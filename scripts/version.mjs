// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// Versionado de Punch a partir de los tags de git (vX.Y.Z). No modifica archivos: el número se escribe
// sólo en el manifest del paquete (scripts/build.mjs con PUNCH_VERSION), así no hay commits del bot
// ni conflictos al mergear develop -> main.
//
//   node scripts/version.mjs latest           -> el tag más alto (entre todas las ramas), sin la "v"
//   node scripts/version.mjs next patch       -> push a develop:  1.4.0 -> 1.4.1
//   node scripts/version.mjs next minor       -> push a main:     1.4.3 -> 1.5.0
//   node scripts/version.mjs next major       -> a mano (Run workflow): 1.9.2 -> 2.0.0
//
// Sin tags todavía, la primera versión es la de extension/manifest.json tal cual.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)$/;

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function latestTag() {
  const out = execFileSync('git', ['tag', '--list', 'v*'], { cwd: ROOT, encoding: 'utf8' });
  const versions = out
    .split(/\r?\n/)
    .map((t) => SEMVER.exec(t.trim()))
    .filter(Boolean)
    .map((m) => m.slice(1).map(Number))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return versions.at(-1) || null;
}

const [cmd, kind] = process.argv.slice(2);
const latest = latestTag();

if (cmd === 'latest') {
  console.log(latest ? latest.join('.') : '');
} else if (cmd === 'next') {
  if (!latest) {
    const base = JSON.parse(readFileSync(join(ROOT, 'extension', 'manifest.json'), 'utf8')).version;
    if (!SEMVER.test(base)) fail(`Versión inválida en manifest.json: ${base}`);
    console.log(base); // primera publicación
  } else {
    let [maj, min, pat] = latest;
    if (kind === 'major') [maj, min, pat] = [maj + 1, 0, 0];
    else if (kind === 'minor') [min, pat] = [min + 1, 0];
    else if (kind === 'patch') pat++;
    else fail('Uso: node scripts/version.mjs next major|minor|patch');
    console.log(`${maj}.${min}.${pat}`);
  }
} else {
  fail('Uso: node scripts/version.mjs latest | next major|minor|patch');
}
