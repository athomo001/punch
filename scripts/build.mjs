// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// Empaqueta Punch para publicar. Sin dependencias: sólo Node 22+.
//
//   node scripts/build.mjs          -> extensión para Chrome y Firefox (lo que publica la Release)
//   node scripts/build.mjs --live   -> además, un .zip de Punch Live (uso local; no se publica)
//
// Genera en dist/:
//   punch-chrome-vX.Y.Z.zip      extensión para Chrome / Edge / Brave (Manifest V3)
//   punch-firefox-vX.Y.Z.zip     extensión para Firefox (manifest adaptado; también queda sin comprimir en dist/firefox/)
//   punch-live-vX.Y.Z.zip        sólo con --live (incluye Punch.exe si existe dist/Punch.exe)
//   SHA256SUMS.txt               huellas para verificar las descargas
//
// Versión: la de extension/manifest.json, o PUNCH_VERSION si viene (la calcula el workflow con scripts/version.mjs
// a partir de los tags). Sólo se escribe en el manifest del paquete; el del repo no se toca.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(ROOT, 'extension');
const LIVE = join(ROOT, 'punch-live');
const DIST = join(ROOT, 'dist');

// Firefox: id fijo (necesario para firmar y actualizar) y versión mínima con todo lo que usa Punch
// (content scripts en el mundo MAIN desde la 128; data_collection_permissions desde la 140).
const GECKO = {
  id: 'punch@athomo001',
  strict_min_version: '140.0',
  // Punch manda el texto de las páginas a Google Translate para traducirlo: hay que declararlo.
  data_collection_permissions: { required: ['websiteContent'] },
};

// Archivos de la extensión que NO van en el paquete.
const EXT_SKIP = [/\.ico$/i, /(^|\/)\.DS_Store$/, /(^|\/)Thumbs\.db$/i];

// ---------- ZIP mínimo (deflate) ----------
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  // Fecha fija: dos builds del mismo código dan el mismo .zip (builds reproducibles).
  const dosTime = 0;
  const dosDate = ((2024 - 1980) << 9) | (1 << 5) | 1;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const crc = crc32(data) >>> 0;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4); // versión necesaria
    head.writeUInt16LE(0x0800, 6); // nombres en UTF-8
    head.writeUInt16LE(useDeflate ? 8 : 0, 8);
    head.writeUInt16LE(dosTime, 10);
    head.writeUInt16LE(dosDate, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(nameBuf.length, 26);
    head.writeUInt16LE(0, 28);
    locals.push(head, nameBuf, body);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(useDeflate ? 8 : 0, 10);
    cen.writeUInt16LE(dosTime, 12);
    cen.writeUInt16LE(dosDate, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    centrals.push(cen, nameBuf);
    offset += head.length + nameBuf.length + body.length;
  }
  const cenSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cenSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

// ---------- Utilidades ----------
function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}
const posix = (p) => p.split(sep).join('/');

function extensionEntries(manifest) {
  const entries = listFiles(EXT)
    .map((full) => ({ name: posix(relative(EXT, full)), full }))
    .filter(({ name }) => !EXT_SKIP.some((re) => re.test(name)))
    .map(({ name, full }) => ({
      name,
      data: name === 'manifest.json' ? Buffer.from(JSON.stringify(manifest, null, 2) + '\n') : readFileSync(full),
    }));
  entries.push({ name: 'LICENSE', data: readFileSync(join(ROOT, 'LICENSE')) });
  return entries;
}

function firefoxManifest(m) {
  const f = structuredClone(m);
  // Firefox MV3 no tiene service workers de extensión: usa una página de fondo con scripts.
  f.background = { scripts: ['glossary.js', 'background.js'] };
  delete f.minimum_chrome_version;
  for (const cs of f.content_scripts || []) delete cs.match_origin_as_fallback; // clave sólo de Chrome
  f.browser_specific_settings = { gecko: GECKO };
  return f;
}

// ---------- Build ----------
const manifest = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8'));
const version = process.env.PUNCH_VERSION || manifest.version;
manifest.version = version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Versión inválida en manifest.json: ${version}`);

// Se borra lo generado antes, pero se conserva Punch.exe si lo compiló el paso anterior (CI).
mkdirSync(DIST, { recursive: true });
for (const name of readdirSync(DIST)) if (name !== 'Punch.exe') rmSync(join(DIST, name), { recursive: true, force: true });

const outputs = [];
function write(name, buf) {
  writeFileSync(join(DIST, name), buf);
  outputs.push(name);
  console.log(`  ${name}  (${(buf.length / 1024).toFixed(1)} KB)`);
}

console.log(`Punch v${version}`);

write(`punch-chrome-v${version}.zip`, zip(extensionEntries(manifest)));

const ffEntries = extensionEntries(firefoxManifest(manifest));
write(`punch-firefox-v${version}.zip`, zip(ffEntries));
for (const { name, data } of ffEntries) {
  // Copia sin comprimir: la usa "web-ext sign" en el workflow de publicación.
  const dest = join(DIST, 'firefox', name);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, data);
}

const withLive = process.argv.includes('--live');
const liveFiles = !withLive ? [] : [
  ['punch-live.ps1', join(LIVE, 'punch-live.ps1')],
  ['Punch Live.cmd', join(LIVE, 'Punch Live.cmd')],
  ['glosario.txt', join(LIVE, 'glosario.txt')],
  ['README.md', join(LIVE, 'README.md')],
  ['icon48.png', join(EXT, 'icons', 'icon48.png')],
  ['LICENSE', join(ROOT, 'LICENSE')],
];
if (withLive) {
  const exe = join(DIST, 'Punch.exe');
  if (existsSync(exe)) liveFiles.push(['Punch.exe', exe]);
  else console.log('  (sin Punch.exe: se compila en Windows con punch-live/build-punch-exe.ps1 -Out dist/Punch.exe)');
  write(
    `punch-live-v${version}.zip`,
    zip(liveFiles.map(([name, full]) => ({ name: `punch-live/${name}`, data: readFileSync(full) })))
  );
}

const sums = outputs
  .map((name) => `${createHash('sha256').update(readFileSync(join(DIST, name))).digest('hex')}  ${name}`)
  .join('\n');
writeFileSync(join(DIST, 'SHA256SUMS.txt'), sums + '\n');
console.log('  SHA256SUMS.txt');
