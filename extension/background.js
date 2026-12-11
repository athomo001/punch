// Service worker: traduce textos, guarda el estado por pestaña y coordina todos los frames.
// Secciones: Config · Caché · Motores (Strategy) · Límite de concurrencia · Traducción · Estado · Mensajes.

// self.PunchGlossary: términos técnicos que no se traducen (modo Técnico).
// Chrome (service worker) lo carga acá; Firefox lo carga antes desde manifest "background.scripts".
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
// Para agregar otro (DeepL, LibreTranslate...), sumar una función (texts[]) -> Promise<string[]> acá.
class HttpError extends Error {
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
}

async function googleFree(texts, html) {
  const body = new URLSearchParams();
  texts.forEach((t) => body.append('q', t));
  const r = await fetch('https://translate.googleapis.com/translate_a/t?client=gtx&sl=en&tl=es' + (html ? '&format=html' : ''), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body,
  });
  if (!r.ok) throw new HttpError(r.status, 'Google respondió ' + r.status);
  const data = await r.json();
  const arr = typeof data === 'string' ? [data] : data;
  return arr.map((x) => (Array.isArray(x) ? x[0] : x));
}

async function googleCloud(texts, key, html) {
  const r = await fetch('https://translation.googleapis.com/language/translate/v2', {
    method: 'POST',
    // La clave va en un header y no en la URL, para que no quede en logs.
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
    body: JSON.stringify({ q: texts, source: 'en', target: 'es', format: html ? 'html' : 'text' }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(r.status, d.error?.message || 'Cloud Translation ' + r.status);
  if (!Array.isArray(d.data?.translations)) throw new Error('Cloud Translation devolvió una respuesta inesperada');
  return d.data.translations.map((t) => t.translatedText);
}

const ENGINES = {
  free: () => googleFree,
  cloud: (key) => (texts, html) => googleCloud(texts, key, html),
};

// termMode: 'tecnico' = deja la jerga de informática en inglés (playbook, pipeline...); 'literal' = traduce todo.
const DEFAULTS = {
  apiKey: '',
  autoSites: [],
  diagEnabled: true,
  diagSamples: true,
  termMode: 'tecnico',
  customTerms: '',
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
  if (area === 'local' && Object.keys(changes).some((k) => k in DEFAULTS)) forgetSettings();
});

// Huella corta de "Mis términos" para la clave de caché (no hace falta que sea criptográfica).
function hashOf(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// Devuelve (texts[]) -> Promise<string[]> ya con el modo aplicado, y la "firma" del modo para la caché
// (cambiar de modo o de "Mis términos" cambia la firma: nunca se sirve una traducción del modo anterior).
async function currentEngine() {
  const { apiKey, termMode, customTerms } = await getSettings();
  const engine = apiKey ? ENGINES.cloud(apiKey) : ENGINES.free();
  if (termMode === 'literal') return { engine: (texts) => engine(texts, false), mode: 'L' };
  const G = self.PunchGlossary;
  return {
    engine: async (texts) => (await engine(texts.map((t) => G.protect(t, customTerms)), true)).map(G.unprotect),
    mode: 'T' + hashOf(customTerms),
  };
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
async function translateAll(texts) {
  const out = new Array(texts.length);
  const pending = [];
  const waits = [];
  const { engine, mode } = await currentEngine();
  const key = (t) => mode + '\u0000' + t; // la misma frase se traduce distinto en modo Técnico y Literal
  texts.forEach((t, i) => {
    const k = key(t);
    if (cache.has(k)) out[i] = cache.get(k);
    else if (inflight.has(k)) waits.push(inflight.get(k).then((v) => (out[i] = v)));
    else pending.push(i);
  });

  if (pending.length) {
    const src = pending.map((i) => texts[i]);
    const p = withSlot(() => withRetry(() => engine(src)));
    src.forEach((t, k) => inflight.set(key(t), p.then((r) => r[k], () => undefined)));
    try {
      const res = await p;
      pending.forEach((i, k) => {
        out[i] = res[k];
        if (res[k]) cacheSet(key(texts[i]), res[k]);
      });
    } finally {
      src.forEach((t) => inflight.delete(key(t)));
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
    .executeScript({ target: { tabId, allFrames: true }, files: ['diag.js', 'subs.js', 'content.js'] })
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
// Las órdenes que cambian estado o exportan datos sólo se aceptan desde el popup (páginas de la extensión),
// nunca desde un content script: así una página comprometida no puede borrar/exportar el registro ni
// encender la traducción en otras pestañas.
const POPUP_ONLY = new Set(['set', 'flag', 'diag-export', 'diag-clear', 'terms-changed']);
const fromExtensionPage = (sender) => !sender.tab && (sender.url || '').startsWith(chrome.runtime.getURL(''));

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Sólo aceptamos mensajes de la propia extensión (content scripts y popup).
  if (sender.id !== chrome.runtime.id || !msg || typeof msg.type !== 'string') return;
  if (POPUP_ONLY.has(msg.type) && !fromExtensionPage(sender)) {
    sendResponse({ ok: false, error: 'no permitido' });
    return;
  }
  if ((msg.type === 'set' || msg.type === 'flag') && !validTabId(msg.tabId)) {
    sendResponse({ ok: false, error: 'pestaña inválida' });
    return;
  }
  (async () => {
    switch (msg.type) {
      case 'translate':
        if (!validTexts(msg.texts)) return { ok: false, error: 'pedido de traducción inválido' };
        return translateAll(msg.texts);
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
      case 'terms-changed': {
        // Cambió el modo o "Mis términos". Se avisa a TODAS las pestañas: las que traducen se re-traducen,
        // las demás vacían su caché para no mostrar traducciones del modo anterior al volver a encenderse.
        forgetSettings(); // el storage.onChanged puede llegar después que este mensaje
        cache.clear();
        const tabs = await chrome.tabs.query({});
        await Promise.all(tabs.map((t) => chrome.tabs.sendMessage(t.id, { type: 'tr-es:restart' }).catch(() => {})));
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

chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd === 'toggle-translate' && tab?.id != null) {
    await setActive(tab.id, !(await isTabActive(tab.id)));
  }
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(tabKey(tabId)));
