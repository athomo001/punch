// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// Verificaciones rápidas antes de publicar (las corre la CI en cada push):
//   - sintaxis de todos los .js de la extensión y de los scripts
//   - manifest.json válido y archivos que referencia presentes
//   - pruebas del glosario técnico (que proteja lo que debe y no lo que no)
//
//   node scripts/check.mjs

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(ROOT, 'extension');
let failed = 0;
const ok = (msg) => console.log('  ✓ ' + msg);
const bad = (msg) => {
  console.error('  ✗ ' + msg);
  failed++;
};

// ---------- Sintaxis ----------
for (const dir of [EXT, join(ROOT, 'scripts')]) {
  for (const f of readdirSync(dir).filter((n) => /\.(m?js)$/.test(n))) {
    try {
      execFileSync(process.execPath, ['--check', join(dir, f)], { stdio: 'pipe' });
      ok(`sintaxis ${f}`);
    } catch (e) {
      bad(`sintaxis ${f}: ${e.stderr}`);
    }
  }
}

// ---------- Manifest ----------
const m = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8'));
const referenced = [
  m.background?.service_worker,
  m.action?.default_popup,
  ...Object.values(m.icons || {}),
  ...Object.values(m.action?.default_icon || {}),
  ...(m.content_scripts || []).flatMap((c) => c.js || []),
  'glossary.js', // lo carga background.js con importScripts
].filter(Boolean);
for (const f of new Set(referenced)) existsSync(join(EXT, f)) ? ok(`existe ${f}`) : bad(`falta ${f} (lo pide manifest.json)`);
/^\d+\.\d+\.\d+$/.test(m.version) ? ok(`versión ${m.version}`) : bad(`versión inválida ${m.version}`);

// ---------- Glosario ----------
const sandbox = { self: {} };
vm.runInNewContext(readFileSync(join(EXT, 'glossary.js'), 'utf8'), sandbox);
const G = sandbox.self.PunchGlossary;
const cases = [
  ['Run the playbook now.', ['playbook'], []],
  ['Open pull requests and check the logs.', ['pull requests', 'logs'], []],
  ['The wizard prompts you for a password.', [], ['prompts']], // verbo: se traduce
  ['Switch to the admin view.', [], ['Switch']],
  ['Configure the trunk port on the switch.', ['trunk port', 'switch'], []],
  ['Teams that adopt zero trust.', ['zero trust'], ['Teams']],
  ['Use Elastic Beanstalk & GitHub Actions <now>.', ['Elastic Beanstalk', 'GitHub Actions'], []],
  ['Run !ad-get-user with name="John Doe" attributes=displayname.', ['!ad-get-user', 'name="John Doe"', 'attributes=displayname'], []],
  ['Use ${incident.id} or {{ user.name }} in the task.', ['${incident.id}', '{{ user.name }}'], []],
  ['Hello! This is great.', [], ['! This']],
];
const kept = (html) => [...html.matchAll(/<span translate="no">(.*?)<\/span>/g)].map((x) => x[1]);
for (const [text, want, notWant] of cases) {
  const k = kept(G.protect(text, ''));
  const miss = want.filter((w) => !k.includes(w));
  const extra = notWant.filter((w) => k.includes(w));
  miss.length || extra.length ? bad(`glosario "${text}" -> ${JSON.stringify(k)}`) : ok(`glosario "${text}"`);
}
const custom = kept(G.protect('Two pipelines.', 'pipeline = canalización'));
custom[0] === 'canalizaciones' ? ok('Mis términos con plural') : bad(`Mis términos con plural -> ${custom}`);
const spawnerOut = kept(G.protect('Spawners and a spawner.', ''));
spawnerOut.join('|') === 'Proceso lanzador|proceso lanzador'
  ? ok('glosario traducción fija Spawners')
  : bad(`glosario Spawners -> ${JSON.stringify(spawnerOut)}`);
const round = G.unprotect('la <span translate="no">payload</span> "x" y <span translate="no">endpoint</span> . &lt;b&gt; &#99999999;');
round === 'la payload "x" y endpoint. <b> &#99999999;' ? ok('unprotect') : bad(`unprotect -> ${JSON.stringify(round)}`);

// "Punch: dejar en inglés": alinear un pedazo retraducido con el original, y conservar frases puntuales.
const alignCases = [
  ['Optimize performance by selecting the Ignore outputs checkbox.', 'Ignore outputs', 'Ignore outputs'],
  ['Deploy the pipeline to staging.', 'pipe', 'pipeline'],
  ['the Extend Issue context field in the Advanced tab', 'extended problem context', 'Extend Issue context'],
  ['Select the checkbox.', 'check box', 'checkbox'],
  ['Run the playbook.', 'banana split', null],
];
for (const [sentence, back, want] of alignCases) {
  const got = G.align(sentence, back);
  got === want ? ok(`align "${back}" -> ${got}`) : bad(`align "${back}" -> ${got} (esperaba ${want})`);
}
const kept2 = kept(G.protect('Select the Ignore outputs checkbox.', '', { builtin: false, keep: ['Ignore outputs'] }));
kept2.join() === 'Ignore outputs' ? ok('keep en modo Literal') : bad(`keep en modo Literal -> ${kept2}`);

// Sugerencias de traducción (frases, estructuras parecidas con variables, y corrección en español).
const sugList = [
  { id: 's1', en: 'playbook', badEs: 'libro de jugadas', es: 'guía operativa', mode: 'phrase', fixSpanish: true, enabled: true },
  { id: 's1b', en: 'pipeline', badEs: 'tubería', es: 'canalización', mode: 'phrase', enabled: true },
  { id: 's2', en: '3 tasks failed in job #402', badEs: '3 tareas fallaron en trabajo #402', es: '3 tareas fallaron en el trabajo #402', mode: 'similar', enabled: true },
  { id: 's3', en: 'workflow', badEs: 'flujo', es: 'flujo de trabajo', mode: 'phrase', fixSpanish: true, enabled: true },
];
const sugC = G.compileSuggestions(sugList);
const matchedIds = new Set();
const sugLit = kept(G.protect('Run the playbooks and pipelines now.', '', { builtin: false, suggestions: sugC, matchedIds }));
sugLit.join('|') === 'guía operativa|canalizaciones' && matchedIds.has('s1') && matchedIds.has('s1b')
  ? ok('sugerencia phrase en modo Literal con plural')
  : bad(`sugerencia phrase Literal -> ${JSON.stringify(sugLit)}`);
const sugHit = G.matchWhole('15 tasks failed in job #999.', sugC);
sugHit?.text === '15 tareas fallaron en el trabajo #999.'
  ? ok('sugerencia similar con variables')
  : bad(`sugerencia similar -> ${JSON.stringify(sugHit)}`);
const esFixed = G.applySpanishFixes('Revise el libro de jugadas y el flujo de trabajo y otro flujo.', sugC, new Set());
esFixed === 'Revise el guía operativa y el flujo de trabajo y otro flujo de trabajo.'
  ? ok('applySpanishFixes sin doble reemplazo')
  : bad(`applySpanishFixes -> ${JSON.stringify(esFixed)}`);

if (failed) {
  console.error(`\n${failed} verificación(es) fallaron`);
  process.exit(1);
}
console.log('\nTodo bien.');
