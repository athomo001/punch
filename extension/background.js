// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// Service worker: traduce textos, guarda el estado por pestaña y coordina todos los frames.
// Secciones: Config · Caché · Motores (Strategy) · Límite de concurrencia · Traducción · Estado · Mensajes.

// self.PunchGlossary: términos técnicos que no se traducen (modo Técnico).
// Chrome (service worker) lo carga aquí; Firefox lo carga antes desde manifest "background.scripts".
if (typeof importScripts === 'function' && !self.PunchGlossary) importScripts('glossary.js');

// ---------- Config ----------
const MAX_CACHE = 20000;
const MAX_PARALLEL = 3; // global: todos los frames/pestañas comparten este límite (evita error 429)

// ---------- Caché ----------
const cache = new Map();
const inflight = new Map(); // texto -> Promise<traducción>: si dos frames piden lo mismo, una sola petición
function cacheSet(k, v) {
  cache.set(k, v);
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
}

// ---------- Motores (Strategy) ----------
// Para agregar otro (DeepL, LibreTranslate...), suma una función (texts[]) -> Promise<string[]> aquí.
class HttpError extends Error {
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
}

async function googleFree(texts, html, sl = 'en', tl = 'es') {
  const body = new URLSearchParams();
  texts.forEach((t) => body.append('q', t));
  const url = `https://translate.googleapis.com/translate_a/t?client=gtx&sl=${sl}&tl=${tl}` + (html ? '&format=html' : '');
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body,
  });
  if (!r.ok) throw new HttpError(r.status, 'Google respondió ' + r.status);
  const data = await r.json();
  const arr = typeof data === 'string' ? [data] : data;
  return arr.map((x) => (Array.isArray(x) ? x[0] : x));
}

async function googleCloud(texts, key, html, sl = 'en', tl = 'es') {
  const r = await fetch('https://translation.googleapis.com/language/translate/v2', {
    method: 'POST',
    // La clave va en un header y no en la URL, para que no quede en logs.
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
    body: JSON.stringify({ q: texts, source: sl, target: tl, format: html ? 'html' : 'text' }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(r.status, d.error?.message || 'Cloud Translation ' + r.status);
  if (!Array.isArray(d.data?.translations)) throw new Error('Cloud Translation devolvió una respuesta inesperada');
  return d.data.translations.map((t) => t.translatedText);
}

const ENGINES = {
  free: () => googleFree,
  cloud: (key) => (texts, html, sl, tl) => googleCloud(texts, key, html, sl, tl),
};

// termMode: 'tecnico' = deja la jerga de informática en inglés (playbook, pipeline...); 'literal' = traduce todo.
const DEFAULTS = {
  apiKey: '',
  autoSites: [],
  diagEnabled: true,
  diagSamples: true,
  termMode: 'tecnico',
  customTerms: '',
  suggestions: [],
};
// Se leen una vez y se guardan en memoria: translateAll corre en cada lote y no conviene ir al disco cada vez.
let settingsPromise = null;
const getSettings = () =>
  (settingsPromise ||= chrome.storage.local.get(DEFAULTS).catch((e) => {
    settingsPromise = null; // que un error de lectura no quede guardado para siempre
    throw e;
  }));
const forgetSettings = () => (settingsPromise = null);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (Object.keys(changes).some((k) => k in DEFAULTS)) forgetSettings();
  if (changes.suggestions || changes.customTerms || changes.termMode) cache.clear();
});

// Huella corta de "Mis términos" para la clave de caché (no hace falta que sea criptográfica).
function hashOf(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// Devuelve (texts[]) -> Promise<string[]> ya con el modo y sugerencias aplicados, y la "firma" para la caché
// (cambiar de modo, "Mis términos" o sugerencias cambia la firma: nunca se sirve una traducción vieja).
// keeps[i] (opcional): frases que deben quedar en inglés en texts[i] (excepciones del sitio, en los dos modos).
async function currentEngine(host = '') {
  const { apiKey, termMode, customTerms, suggestions } = await getSettings();
  const rawEngine = apiKey ? ENGINES.cloud(apiKey) : ENGINES.free();
  const G = self.PunchGlossary;
  const activeSugs = (Array.isArray(suggestions) ? suggestions : []).filter(
    (s) => s && s.enabled !== false && (!s.host || s.host === host)
  );
  const sug = G.compileSuggestions(activeSugs);
  const sugSig = activeSugs.length ? ':S' + hashOf(JSON.stringify(activeSugs)) : '';
  const isTecnico = termMode !== 'literal';
  const mode = (isTecnico ? 'T' + hashOf(customTerms) : 'L') + sugSig;

  return {
    mode,
    engine: async (texts, keeps) => {
      const out = new Array(texts.length);
      const todo = [];
      texts.forEach((t, i) => {
        if (!keeps?.[i]?.length) {
          const hit = G.matchWhole(t, sug);
          if (hit) {
            out[i] = hit.text;
            return;
          }
        }
        todo.push(i);
      });
      if (!todo.length) return out;

      const todoTexts = todo.map((i) => texts[i]);
      const needsHtml = isTecnico || !!sug.phrase.re || todo.some((i) => keeps?.[i]?.length);
      const matchedList = todo.map(() => new Set());
      const translated = needsHtml
        ? (
            await rawEngine(
              todoTexts.map((t, k) =>
                G.protect(t, isTecnico ? customTerms : '', {
                  builtin: isTecnico,
                  keep: keeps?.[todo[k]],
                  suggestions: sug,
                  matchedIds: matchedList[k],
                })
              ),
              true
            )
          ).map(G.unprotect)
        : await rawEngine(todoTexts, false);

      todo.forEach((origIdx, k) => {
        out[origIdx] = G.applySpanishFixes(translated[k], sug, matchedList[k]);
      });
      return out;
    },
  };
}

// Para "Punch: dejar en inglés" sobre un pedazo de frase: retraduce el pedazo al inglés
// y busca en el original las palabras que le corresponden.
async function findOriginal(es, en) {
  const { apiKey } = await getSettings();
  const engine = apiKey ? ENGINES.cloud(apiKey) : ENGINES.free();
  const [back] = await withSlot(() => withRetry(() => engine([es], false, 'es', 'en')));
  return self.PunchGlossary.align(en, back || '');
}

// ---------- Límite de concurrencia y reintentos ----------
let running = 0;
const waiters = [];
async function withSlot(fn) {
  while (running >= MAX_PARALLEL) await new Promise((r) => waiters.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiters.shift()?.();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const retriable = (e) => !(e instanceof HttpError) || e.status === 429 || e.status >= 500;

async function withRetry(fn) {
  for (const wait of [1500, 4000]) {
    try {
      return await fn();
    } catch (e) {
      if (!retriable(e)) throw e; // p. ej. 400/403: clave inválida, no tiene sentido reintentar
      await sleep(wait);
    }
  }
  return fn();
}

// ---------- Traducción ----------
async function translateAll(texts, keeps, host = '') {
  const out = new Array(texts.length);
  const pending = [];
  const waits = [];
  const { engine, mode } = await currentEngine(host);
  // La misma frase se traduce distinto según el modo y las frases que se conservan en inglés.
  const keyAt = (i) => mode + '\u0000' + (keeps?.[i]?.join('\u0002') || '') + '\u0000' + texts[i];
  texts.forEach((t, i) => {
    const k = keyAt(i);
    if (cache.has(k)) out[i] = cache.get(k);
    else if (inflight.has(k)) waits.push(inflight.get(k).then((v) => (out[i] = v)));
    else pending.push(i);
  });

  if (pending.length) {
    const src = pending.map((i) => texts[i]);
    const srcKeeps = keeps && pending.map((i) => keeps[i]);
    const p = withSlot(() => withRetry(() => engine(src, srcKeeps)));
    pending.forEach((i, k) => inflight.set(keyAt(i), p.then((r) => r[k], () => undefined)));
    try {
      const res = await p;
      pending.forEach((i, k) => {
        out[i] = res[k];
        if (res[k]) cacheSet(keyAt(i), res[k]);
      });
    } finally {
      pending.forEach((i) => inflight.delete(keyAt(i)));
    }
  }
  await Promise.all(waits);
  return { ok: true, translations: out };
}

// ---------- Estado por pestaña ----------
const tabKey = (id) => 'tab:' + id;

async function isTabActive(tabId) {
  const o = await chrome.storage.session.get(tabKey(tabId));
  return !!o[tabKey(tabId)];
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

async function diagConfig() {
  const { diagEnabled, diagSamples } = await getSettings();
  return { enabled: diagEnabled, samples: diagSamples };
}

const injectAll = (tabId) =>
  chrome.scripting
    .executeScript({ target: { tabId, allFrames: true }, files: ['diag.js', 'subs.js', 'suggest.js', 'tts.js', 'content.js'] })
    .catch(() => {}); // chrome://, Web Store, etc. Los scripts evitan la doble carga.

async function setActive(tabId, on) {
  await chrome.storage.session.set({ [tabKey(tabId)]: on, lastError: null });
  if (on) await injectAll(tabId); // frames que existían antes de instalar la extensión
  await chrome.tabs
    .sendMessage(tabId, { type: on ? 'tr-es:start' : 'tr-es:stop', diag: await diagConfig() })
    .catch(() => {});
}

// ---------- Registro de diagnóstico (local) ----------
// Sólo guarda páginas que estabas traduciendo o que marcaste: no es un historial de navegación.
const DIAG_MAX_PAGES = 100;
const DIAG_MAX_FRAMES = 15;
let diagPromise = null; // se guarda la promesa: dos reportes simultáneos comparten el mismo objeto

function keyOf(u) {
  try {
    const x = new URL(u);
    return /^https?:$/.test(x.protocol) ? x.origin + x.pathname : x.protocol + x.pathname; // sin ?query ni #hash
  } catch {
    return String(u || '').split(/[?#]/)[0];
  }
}

function diagLoad() {
  diagPromise ||= chrome.storage.local.get({ diagnostics: { pages: {} } }).then((r) => r.diagnostics);
  return diagPromise;
}

async function diagRecord(report, sender) {
  if (!report || (!report.traduciendo && !report.marcadoPorUsuario)) return;
  const { diagEnabled } = await getSettings();
  if (!diagEnabled && !report.marcadoPorUsuario) return;
  const d = await diagLoad();
  const now = new Date().toISOString();
  const pageKey = keyOf(sender.tab?.url || report.frame);
  const p = (d.pages[pageKey] ||= { primeraVez: now, reportes: 0, marcada: null, frames: {} });
  p.ultimaVez = now;
  p.reportes++;
  if (report.marcadoPorUsuario) p.marcada = now;
  p.frames[report.frame] = report;
  const frames = Object.keys(p.frames);
  if (frames.length > DIAG_MAX_FRAMES) delete p.frames[frames[0]];
  const pages = Object.entries(d.pages);
  if (pages.length > DIAG_MAX_PAGES) {
    pages.sort((a, b) => a[1].ultimaVez.localeCompare(b[1].ultimaVez));
    delete d.pages[pages[0][0]];
  }
  await chrome.storage.local.set({ diagnostics: d });
}

async function diagExport() {
  const d = await diagLoad();
  const { apiKey, diagEnabled, diagSamples, termMode } = await getSettings();
  const ignore = /^(about:|javascript:|data:|blob:|$)/;
  const pages = {};
  const worst = [];
  const tech = {};
  for (const [url, p] of Object.entries(d.pages)) {
    const reported = new Set(Object.keys(p.frames));
    const seen = new Set(Object.values(p.frames).flatMap((f) => f.entorno?.iframes || []));
    const missing = [...seen].filter((f) => !ignore.test(f) && !reported.has(f));
    pages[url] = { ...p, framesSinReporte: missing };
    for (const f of Object.values(p.frames)) {
      (f.tecnologia || []).forEach((t) => (tech[t] = (tech[t] || 0) + 1));
      if (f.cobertura?.porcentaje != null && f.cobertura.textosVisibles >= 5) {
        worst.push({ pagina: url, frame: f.frame, porcentaje: f.cobertura.porcentaje, sinTraducir: f.cobertura.enInglesSinTraducir });
      }
    }
  }
  worst.sort((a, b) => a.porcentaje - b.porcentaje);
  return {
    formato: 'punch-diagnostico-1',
    generado: new Date().toISOString(),
    extension: chrome.runtime.getManifest().version,
    navegador: navigator.userAgent,
    ajustes: { diagnostico: diagEnabled, muestrasDeTexto: diagSamples, motor: apiKey ? 'google-cloud' : 'google-gratis', modo: termMode },
    resumen: {
      paginas: Object.keys(pages).length,
      marcadas: Object.values(pages).filter((p) => p.marcada).length,
      tecnologiasDetectadas: tech,
      peorCobertura: worst.slice(0, 15),
    },
    paginas: pages,
  };
}

// ---------- Mensajes ----------
// Límites para lo que puede pedir un content script (corre dentro de páginas ajenas: no se confía a ciegas).
const MAX_TEXTS = 200;
const MAX_TEXT_LEN = 5000;
const validTexts = (t) =>
  Array.isArray(t) && t.length <= MAX_TEXTS && t.every((x) => typeof x === 'string' && x.length <= MAX_TEXT_LEN);
const validTabId = (id) => Number.isInteger(id) && id >= 0;
const validKeeps = (k, n) =>
  k === undefined ||
  (Array.isArray(k) &&
    k.length === n &&
    k.every((x) => x === null || (Array.isArray(x) && x.length <= 20 && x.every((s) => typeof s === 'string' && s.length <= 300))));
// Las órdenes que cambian estado o exportan datos sólo se aceptan desde el popup (páginas de la extensión),
// nunca desde un content script: así una página comprometida no puede borrar/exportar el registro ni
// encender la traducción en otras pestañas.
const POPUP_ONLY = new Set(['set', 'flag', 'diag-export', 'diag-clear', 'terms-changed', 'suggestions-changed', 'tts-start', 'tts-stop']);
const fromExtensionPage = (sender) => !sender.tab && (sender.url || '').startsWith(chrome.runtime.getURL(''));

// Coordina lectura en voz alta entre frames de una misma pestaña (tabId -> frameId activo).
const activeTtsFrame = new Map();

async function stopOtherTts(tabId, keepFrameId = null) {
  const prev = activeTtsFrame.get(tabId);
  if (prev == null || prev === keepFrameId) return;
  activeTtsFrame.delete(tabId);
  await chrome.tabs.sendMessage(tabId, { type: 'tts:cmd', action: 'stop' }, { frameId: prev }).catch(() => {});
}

async function startTtsFromSelectionOrPage(tabId) {
  await injectAll(tabId);
  let targetFrame = 0;
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () => {
        const s = getSelection();
        return !!s && !s.isCollapsed && s.toString().trim().length > 0;
      },
    });
    const hit = res?.find((r) => r.result);
    if (hit && Number.isInteger(hit.frameId)) targetFrame = hit.frameId;
  } catch {}
  await stopOtherTts(tabId, targetFrame);
  await chrome.tabs.sendMessage(tabId, { type: 'tts:start-auto' }, { frameId: targetFrame }).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Sólo aceptamos mensajes de la propia extensión (content scripts y popup).
  if (sender.id !== chrome.runtime.id || !msg || typeof msg.type !== 'string') return;
  if (POPUP_ONLY.has(msg.type) && !fromExtensionPage(sender)) {
    sendResponse({ ok: false, error: 'no permitido' });
    return;
  }
  if ((msg.type === 'set' || msg.type === 'flag' || msg.type === 'tts-start' || msg.type === 'tts-stop') && !validTabId(msg.tabId)) {
    sendResponse({ ok: false, error: 'pestaña inválida' });
    return;
  }
  (async () => {
    switch (msg.type) {
      case 'translate':
        if (!validTexts(msg.texts) || !validKeeps(msg.keeps, msg.texts.length)) {
          return { ok: false, error: 'pedido de traducción inválido' };
        }
        return translateAll(msg.texts, msg.keeps, hostOf(sender.tab?.url));
      case 'find-original':
        if (typeof msg.es !== 'string' || typeof msg.en !== 'string' || msg.es.length > 500 || msg.en.length > MAX_TEXT_LEN) {
          return { ok: false, error: 'pedido inválido' };
        }
        return { ok: true, phrase: await findOriginal(msg.es, msg.en) };
      case 'hello': {
        // Un frame nuevo pregunta si debe traducir (iframes del curso, navegación SPA, etc.)
        const tabId = sender.tab?.id;
        const diag = await diagConfig();
        if (tabId == null) return { active: false, diag };
        if (await isTabActive(tabId)) return { active: true, diag };
        const { autoSites } = await getSettings();
        if (autoSites.includes(hostOf(sender.tab.url))) {
          await chrome.storage.session.set({ [tabKey(tabId)]: true });
          return { active: true, diag };
        }
        return { active: false, diag };
      }
      case 'set':
        await setActive(msg.tabId, msg.on);
        return { ok: true };
      case 'report':
        await diagRecord(msg.report, sender);
        return { ok: true };
      case 'flag':
        // "Esta página tiene partes sin traducir": todos los frames miden ya y se guarda marcado.
        await injectAll(msg.tabId);
        await chrome.tabs.sendMessage(msg.tabId, { type: 'tr-es:audit', diag: await diagConfig() }).catch(() => {});
        return { ok: true };
      case 'suggestions-sync':
        forgetSettings();
        cache.clear();
        return { ok: true };
      case 'terms-changed':
      case 'suggestions-changed': {
        // Cambió el modo, "Mis términos" o sugerencias. Se avisa a TODAS las pestañas.
        forgetSettings(); // el storage.onChanged puede llegar después que este mensaje
        cache.clear();
        const tabs = await chrome.tabs.query({});
        await Promise.all(tabs.map((t) => chrome.tabs.sendMessage(t.id, { type: 'tr-es:restart' }).catch(() => {})));
        return { ok: true };
      }
      case 'tts-start':
        await startTtsFromSelectionOrPage(msg.tabId);
        return { ok: true };
      case 'tts-stop':
        await stopOtherTts(msg.tabId, null);
        await chrome.tabs.sendMessage(msg.tabId, { type: 'tts:cmd', action: 'stop' }, { frameId: 0 }).catch(() => {});
        return { ok: true };
      case 'tts:state': {
        const tabId = sender.tab?.id;
        const frameId = sender.frameId ?? 0;
        if (tabId == null) return { ok: true };
        if (msg.state?.active) activeTtsFrame.set(tabId, frameId);
        else if (activeTtsFrame.get(tabId) === frameId) activeTtsFrame.delete(tabId);
        if (frameId !== 0) {
          await chrome.tabs.sendMessage(tabId, { type: 'tts:ui', state: msg.state }, { frameId: 0 }).catch(() => {});
        }
        return { ok: true };
      }
      case 'tts:command': {
        const tabId = sender.tab?.id;
        if (tabId == null || !msg.cmd || typeof msg.cmd.action !== 'string') return { ok: false };
        const target = activeTtsFrame.get(tabId) ?? 0;
        await chrome.tabs.sendMessage(tabId, { type: 'tts:cmd', ...msg.cmd }, { frameId: target }).catch(() => {});
        return { ok: true };
      }
      case 'diag-export':
        return { ok: true, data: await diagExport() };
      case 'diag-clear':
        diagPromise = Promise.resolve({ pages: {} });
        await chrome.storage.local.set({ diagnostics: await diagPromise });
        return { ok: true };
      default:
        return { ok: false, error: 'mensaje desconocido' };
    }
  })().then(sendResponse, (e) => {
    const error = String(e?.message || e);
    chrome.storage.session.set({ lastError: error }); // el popup lo muestra
    sendResponse({ ok: false, error });
  });
  return true;
});

// ---------- Menú del clic derecho ----------
const MENU_TTS = 'punch-tts-from';
const MENU_SUGGEST = 'punch-suggest';
const MENU_KEEP = 'punch-keep-en';
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_TTS, title: 'Punch: leer desde aquí', contexts: ['selection'] });
    chrome.contextMenus.create({ id: MENU_SUGGEST, title: 'Punch: sugerir traducción', contexts: ['selection'] });
    chrome.contextMenus.create({ id: MENU_KEEP, title: 'Punch: dejar en inglés', contexts: ['selection'] });
  });
});
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (tab?.id == null) return;
  const frameId = info.frameId ?? 0;
  if (info.menuItemId === MENU_KEEP) {
    chrome.tabs.sendMessage(tab.id, { type: 'tr-es:pick' }, { frameId }).catch(() => {});
  } else if (info.menuItemId === MENU_SUGGEST) {
    chrome.tabs.sendMessage(tab.id, { type: 'tr-es:suggest' }, { frameId }).catch(() => {});
  } else if (info.menuItemId === MENU_TTS) {
    await stopOtherTts(tab.id, frameId);
    chrome.tabs.sendMessage(tab.id, { type: 'tts:start-selection' }, { frameId }).catch(() => {});
  }
});

chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (tab?.id == null) return;
  if (cmd === 'toggle-translate') {
    await setActive(tab.id, !(await isTabActive(tab.id)));
  } else if (cmd === 'toggle-tts') {
    if (activeTtsFrame.has(tab.id)) {
      await stopOtherTts(tab.id, null);
    } else {
      await startTtsFromSelectionOrPage(tab.id);
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  activeTtsFrame.delete(tabId);
  chrome.storage.session.remove(tabKey(tabId));
});
