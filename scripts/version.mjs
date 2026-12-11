// Sube la versión de Punch y prepara el CHANGELOG. Lo usa el workflow de publicación, y también se puede correr a mano.
//
//   node scripts/version.mjs patch|minor|major|X.Y.Z   -> cambia extension/manifest.json y CHANGELOG.md, imprime la versión nueva
//   node scripts/version.mjs current                   -> imprime la versión actual
//   node scripts/version.mjs notes X.Y.Z               -> imprime las notas de esa versión (para la Release de GitHub)
//
// CHANGELOG.md: lo nuevo se anota bajo "## [Sin publicar]"; al publicar, ese bloque pasa a "## [X.Y.Z] - fecha".

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(ROOT, 'extension', 'manifest.json');
const CHANGELOG = join(ROOT, 'CHANGELOG.md');
const UNRELEASED = '## [Sin publicar]';

const [cmd, arg] = process.argv.slice(2);
const manifestText = readFileSync(MANIFEST, 'utf8');
const current = JSON.parse(manifestText).version;
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function bump(v, kind) {
  const m = SEMVER.exec(v);
  if (!m) fail(`Versión actual inválida: ${v}`);
  let [maj, min, pat] = m.slice(1).map(Number);
  if (kind === 'major') [maj, min, pat] = [maj + 1, 0, 0];
  else if (kind === 'minor') [min, pat] = [min + 1, 0];
  else if (kind === 'patch') pat++;
  else if (SEMVER.test(kind)) return kind;
  else fail('Uso: node scripts/version.mjs patch|minor|major|X.Y.Z|current|notes X.Y.Z');
  return `${maj}.${min}.${pat}`;
}

function notes(v) {
  const text = readFileSync(CHANGELOG, 'utf8');
  const start = text.indexOf(`## [${v}]`);
  if (start < 0) return `Punch v${v}`;
  const rest = text.slice(start).split('\n').slice(1);
  const end = rest.findIndex((l) => l.startsWith('## ['));
  return rest.slice(0, end < 0 ? undefined : end).join('\n').trim() || `Punch v${v}`;
}

if (cmd === 'current') {
  console.log(current);
} else if (cmd === 'notes') {
  if (!SEMVER.test(arg || '')) fail('Uso: node scripts/version.mjs notes X.Y.Z');
  console.log(notes(arg));
} else {
  const next = bump(current, cmd);
  if (next === current) fail(`La versión ya es ${current}`);
  // Se reemplaza sólo el campo version, sin reformatear el resto del manifest.
  writeFileSync(MANIFEST, manifestText.replace(/("version"\s*:\s*")[^"]+(")/, `$1${next}$2`));

  const log = readFileSync(CHANGELOG, 'utf8');
  if (!log.includes(UNRELEASED)) fail(`CHANGELOG.md no tiene la sección "${UNRELEASED}"`);
  const date = new Date().toISOString().slice(0, 10);
  writeFileSync(CHANGELOG, log.replace(UNRELEASED, `${UNRELEASED}\n\n## [${next}] - ${date}`));
  console.log(next);
}
