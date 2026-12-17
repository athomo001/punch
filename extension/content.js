// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// Corre en CADA frame (página principal + iframes de cursos, incluso de otro dominio).
// Secciones: Config · Filtros · Estado · Recolector (DOM) · Cola/Transporte · Ciclo de vida.
(() => {
  if (window.__trEsLoaded) return;
  window.__trEsLoaded = true;

  // ---------- Config ----------
  const CFG = {
    // OJO: a propósito IGNORAMOS translate="no" y class="notranslate" (motivo por el que Chrome deja partes sin traducir).
    skipTags: new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'TEXTAREA', 'KBD', 'SAMP', 'TEMPLATE', 'CANVAS', 'MATH']),
    // Docebo (learn.paloaltonetworks.com) incluye el editor de código Monaco: traducirlo lo rompería.
    skipSelector: '.monaco-editor, .monaco-diff-editor, [data-punch-skip]',
    attrs: ['title', 'alt', 'placeholder', 'aria-label'],
    shadowMark: 'data-tr-es-shadow', // lo pone page-hook.js cuando un elemento crea Shadow DOM tarde
    batchItems: 60,
    batchChars: 4000,
    parallel: 3,
    flushDelay: 120,
    maxFights: 5, // si la página revierte el mismo texto más veces, dejamos de pelear (evita bucles infinitos)
    maxCache: 5000,
  };
  const LOG = '[Punch]';
  // Diagnóstico (diag.js). Si no está cargado, un objeto mudo: la traducción funciona igual.
  const noop = () => {};
  const D = self.PunchDiag || { init: noop, setConfig: noop, count: noop, error: noop, fight: noop, scheduleAudit: noop, audit: noop };
  // Subtítulos de video (subs.js) y lector en voz (tts.js), mismo criterio.
  const S = self.PunchSubs || { start: noop, stop: noop, reset: noop, onError: noop };
  S.onError((m) => D.error('subtítulos: ' + m));
  const T = self.PunchTTS || { init: noop, start: () => false, stop: noop, cmd: noop, updateUI: noop };

  // ---------- Filtros ----------
  const HAS_WORD = /[A-Za-z]{2,}/;
  // URLs, emails, rutas, versiones, identificadores (sin espacios): no son prosa.
  const NOT_PROSE = /^(?:https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w-]+\.[\w.]+|[\w-]+(?:[./\\:][\w-]+)+)$/;
  // Texto que es SÓLO código aunque no esté en <code> (p. ej. en negrita): comandos "!ad-get-user",
  // parámetros name="John" attributes=displayname, variables ${incident.id} / {{ x }}, camelCase o snake_case
  // sueltos. Traducido no sirve en ningún modo ("!ad-get-usuario", "nombre=..."), así que no se envía.
  const ARG = String.raw`[A-Za-z_][\w.-]*=(?:"[^"]*"|'[^']*'|[^\s"']+)`;
  const TOKEN = String.raw`(?:![A-Za-z][\w-]*|${ARG}|\$\{[^}]*\}|\{\{[^}]*\}\}|[a-z]+[A-Z]\w*|\w+_\w+)`;
  const CODE_ONLY = new RegExp(String.raw`^${TOKEN}(?:\s+${TOKEN})*$`);
  const isCode = (t) => t.length <= 300 && CODE_ONLY.test(t); // tope: la expresión es cara en textos largos
  const isProse = (t) => t.length >= 2 && HAS_WORD.test(t) && !NOT_PROSE.test(t) && !isCode(t);

  const tagOf = (el) => (el.tagName || '').toUpperCase();
  const parentOf = (n) => n.parentElement || (n.parentNode instanceof ShadowRoot ? n.parentNode.host : null);

  const skipEl = (el) =>
    CFG.skipTags.has(tagOf(el)) || el.isContentEditable || (el.matches?.(CFG.skipSelector) ?? false);

  function insideSkipped(el) {
    for (let e = el; e; e = parentOf(e)) {
      if (skipEl(e)) return true;
    }
    return false;
  }

  function shadowOf(el) {
    try {
      // Chrome: chrome.dom; Firefox: el método del elemento. Ambos entran incluso a Shadow DOM "closed".
      if (chrome.dom?.openOrClosedShadowRoot) return chrome.dom.openOrClosedShadowRoot(el);
      if (typeof el.openOrClosedShadowRoot === 'function') return el.openOrClosedShadowRoot();
      return el.shadowRoot;
    } catch {
      return el.shadowRoot;
    }
  }

  // ---------- Estado ----------
  // Todo lo que depende de una "sesión" de traducción vive en `st`; stop() lo reemplaza entero.
  // Sólo WeakMaps/WeakSets: los nodos que el SPA descarta se liberan solos (sin fugas de memoria).
  const newState = () => ({
    original: new WeakMap(), // nodo texto -> texto inglés
    applied: new WeakMap(), // nodo texto -> traducción que pusimos
    attr: new WeakMap(), // elemento -> { orig: {}, applied: {} }
    fights: new WeakMap(), // nodo -> veces que la página revirtió nuestra traducción
    observed: new WeakSet(),
    observers: [],
  });
  let st = newState();
  let active = false;
  let gen = 0; // sube en cada start/stop: los lotes en vuelo de una sesión vieja se descartan
  let queue = new Map(); // texto -> [destinos]
  let timer = null;
  const cache = new Map();

  function cacheSet(k, v) {
    cache.set(k, v);
    if (cache.size > CFG.maxCache) cache.delete(cache.keys().next().value);
  }

  // ---------- Excepciones del sitio ("Punch: dejar en inglés", clic derecho) ----------
  // Guardadas en storage.siteRules[host] = [{ t: texto original exacto, k: frase a conservar | null }].
  //   k = null  -> ese texto queda entero en inglés (p. ej. el botón "Ignore outputs").
  //   k = frase -> ese texto se traduce, pero esa frase queda en inglés. Sólo en ESE texto, no en otros.
  const HOST = location.hostname || location.protocol;
  const MAX_RULES = 500;
  let rules = { whole: new Set(), phrase: new Map() };
  let rulesLoaded = false; // start() espera a leerlas: si no, el primer pasaje traduciría las excepciones
  function setRules(list) {
    const whole = new Set();
    const phrase = new Map();
    for (const r of Array.isArray(list) ? list : []) {
      if (!r || typeof r.t !== 'string') continue;
      if (typeof r.k === 'string' && r.k) phrase.set(r.t, [...(phrase.get(r.t) || []), r.k]);
      else whole.add(r.t);
    }
    rules = { whole, phrase };
  }
  const rulesReady = chrome.storage.local
    .get({ siteRules: {} })
    .then(({ siteRules }) => setRules(siteRules[HOST]))
    .catch(() => {});
  chrome.storage.onChanged.addListener(async (ch, area) => {
    if (area !== 'local') return;
    if (ch.suggestions) {
      cache.clear();
      if (active) {
        await chrome.runtime.sendMessage({ type: 'suggestions-sync' }).catch(() => {});
        stop();
        S.reset();
        start();
      }
      return;
    }
    if (!ch.siteRules) return;
    const after = ch.siteRules.newValue?.[HOST] || [];
    if (JSON.stringify(ch.siteRules.oldValue?.[HOST] || []) === JSON.stringify(after)) return;
    setRules(after);
    if (active) {
      stop(); // vuelve al inglés y traduce de nuevo respetando las excepciones nuevas
      start();
    }
  });

  async function editRules(fn) {
    const { siteRules } = await chrome.storage.local.get({ siteRules: {} });
    const list = fn(Array.isArray(siteRules[HOST]) ? siteRules[HOST] : []).slice(-MAX_RULES);
    if (list.length) siteRules[HOST] = list;
    else delete siteRules[HOST];
    await chrome.storage.local.set({ siteRules });
  }
  const sameRule = (a, b) => a.t === b.t && (a.k || null) === (b.k || null);
  const addRules = (rs) => editRules((list) => [...list, ...rs.filter((r) => !list.some((x) => sameRule(x, r)))]);
  const removeRules = (rs) => editRules((list) => list.filter((x) => !rs.some((r) => sameRule(x, r))));

  function fighting(node, cur) {
    if (st.original.get(node) !== cur || !st.applied.has(node)) return false;
    const n = (st.fights.get(node) || 0) + 1;
    st.fights.set(node, n);
    if (n === CFG.maxFights + 1) D.fight(cur.trim(), parentOf(node));
    return n > CFG.maxFights;
  }

  // ---------- Recolector (DOM) ----------

  function handleText(node, ancestorsChecked = false) {
    const cur = node.nodeValue;
    if (!cur || st.applied.get(node) === cur) return; // es nuestra propia traducción
    const t = cur.trim();
    if (!isProse(t) || rules.whole.has(t)) return; // excepción del sitio: queda en inglés
    if (!ancestorsChecked) {
      const p = parentOf(node);
      if (p && insideSkipped(p)) return;
    }
    if (fighting(node, cur)) return;
    st.original.set(node, cur);
    enqueue(t, { kind: 'text', node, raw: cur, gen }, rules.phrase.get(t));
  }

  function handleAttrs(el) {
    if (!el.getAttribute) return;
    for (const a of CFG.attrs) {
      const v = el.getAttribute(a);
      if (!v) continue;
      let s = st.attr.get(el);
      if (!s) st.attr.set(el, (s = { orig: {}, applied: {} }));
      if (s.applied[a] === v) continue;
      const t = v.trim();
      if (!isProse(t) || rules.whole.has(t)) continue;
      s.orig[a] = v;
      enqueue(t, { kind: 'attr', el, attr: a, raw: v, gen });
    }
  }

  function visitElement(el) {
    handleAttrs(el);
    const sr = shadowOf(el);
    if (sr && !st.observed.has(sr)) {
      observe(sr);
      walk(sr, true);
    }
  }

  function walk(root, ancestorsChecked = false) {
    if (root.nodeType === Node.TEXT_NODE) return handleText(root, ancestorsChecked);
    if (root.nodeType === Node.ELEMENT_NODE) {
      if (ancestorsChecked ? skipEl(root) : insideSkipped(root)) return;
      visitElement(root);
    }
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) =>
        n.nodeType === 1 && skipEl(n)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    });
    while (tw.nextNode()) {
      const n = tw.currentNode;
      n.nodeType === 3 ? handleText(n, true) : visitElement(n);
    }
  }

  // Angular/React reemplazan texto todo el tiempo: observamos y re-traducimos (desde caché es instantáneo).
  function observe(root) {
    if (st.observed.has(root)) return;
    st.observed.add(root);
    const mo = new MutationObserver((muts) => {
      if (!active) return;
      for (const m of muts) {
        if (m.type === 'characterData') handleText(m.target);
        else if (m.type === 'attributes') {
          m.attributeName === CFG.shadowMark ? visitElement(m.target) : handleAttrs(m.target);
        } else m.addedNodes.forEach((n) => (n.nodeType === 1 || n.nodeType === 3) && walk(n));
      }
    });
    mo.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...CFG.attrs, CFG.shadowMark],
    });
    st.observers.push(mo);
  }

  // ---------- Aplicar / restaurar ----------

  function apply(t, tr) {
    if (!active || t.gen !== gen || !tr) return;
    const val = t.raw.match(/^\s*/)[0] + tr + t.raw.match(/\s*$/)[0]; // conserva espacios de borde
    if (t.kind === 'text') {
      if (t.node.nodeValue !== t.raw) return; // la página lo cambió mientras traducíamos
      st.applied.set(t.node, val);
      t.node.nodeValue = val;
    } else {
      const s = st.attr.get(t.el);
      if (!s || t.el.getAttribute(t.attr) !== t.raw) return;
      s.applied[t.attr] = val;
      t.el.setAttribute(t.attr, val);
    }
    D.count('applied');
    D.scheduleAudit();
  }

  // Recorre el DOM actual (incluidos Shadow DOM) y devuelve el inglés donde sigue nuestra traducción.
  function restore(root, s) {
    const visit = (n) => {
      if (n.nodeType === 3) {
        const a = s.applied.get(n);
        if (a !== undefined && n.nodeValue === a) n.nodeValue = s.original.get(n);
      } else if (n.nodeType === 1) {
        const as = s.attr.get(n);
        if (as) for (const k in as.applied) if (n.getAttribute(k) === as.applied[k]) n.setAttribute(k, as.orig[k]);
        const sr = shadowOf(n);
        if (sr) restore(sr, s);
      }
    };
    if (root.nodeType === 1) visit(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (tw.nextNode()) visit(tw.currentNode);
  }

  // ---------- Cola / Transporte ----------

  // keep: frases que deben quedar en inglés en ESTE texto (excepciones del sitio); cambian la traducción,
  // por eso forman parte de la clave de caché y de la cola.
  function enqueue(text, target, keep = null) {
    const key = keep ? text + '\u0001' + keep.join('\u0002') : text;
    if (cache.has(key)) {
      D.count('cacheHits');
      return apply(target, cache.get(key));
    }
    let e = queue.get(key);
    if (!e) queue.set(key, (e = { text, keep, targets: [] }));
    e.targets.push(target);
    if (!timer) timer = setTimeout(flush, CFG.flushDelay);
  }

  function toBatches(entries) {
    const batches = [];
    let b = [];
    let chars = 0;
    for (const e of entries) {
      if (b.length && (b.length >= CFG.batchItems || chars + e[1].text.length > CFG.batchChars)) {
        batches.push(b);
        b = [];
        chars = 0;
      }
      b.push(e);
      chars += e[1].text.length;
    }
    if (b.length) batches.push(b);
    return batches;
  }

  async function flush() {
    timer = null;
    const myGen = gen;
    const batches = toBatches([...queue.entries()]);
    queue = new Map();
    const worker = async () => {
      for (let batch; (batch = batches.shift()); ) {
        try {
          D.count('batches');
          D.count('requested', batch.length);
          const keeps = batch.map(([, e]) => e.keep);
          const res = await chrome.runtime.sendMessage({
            type: 'translate',
            texts: batch.map(([, e]) => e.text),
            ...(keeps.some(Boolean) && { keeps }),
          });
          if (!res?.ok) throw new Error(res?.error || 'sin respuesta');
          batch.forEach(([key, e], i) => {
            const tr = res.translations[i];
            if (!tr) return;
            // Si mientras tanto se cambió de modo (restart), esta traducción es vieja: no se guarda.
            if (gen === myGen) cacheSet(key, tr);
            e.targets.forEach((t) => apply(t, tr));
          });
        } catch (e) {
          const msg = String(e?.message || e);
          // La extensión se recargó/actualizó: este script quedó huérfano, se apaga sin tocar la página.
          if (/context invalidated/i.test(msg)) return shutdown();
          console.warn(LOG, msg);
          D.error(msg);
        }
      }
    };
    await Promise.all(Array.from({ length: CFG.parallel }, worker));
  }

  // ---------- "Punch: dejar en inglés" (menú del clic derecho) ----------

  // Aviso chico abajo a la derecha. Shadow DOM cerrado: la página no puede leerlo ni tocar sus estilos.
  function toast(text, actions = []) {
    document.getElementById('punch-toast')?.remove();
    const host = document.createElement('div');
    host.id = 'punch-toast';
    host.setAttribute('data-punch-skip', ''); // que Punch no se traduzca a sí mismo
    const root = host.attachShadow({ mode: 'closed' });
    const bottom = document.getElementById('punch-tts-bar') ? '106px' : '20px';
    const style = document.createElement('style');
    style.textContent = `
      .box { position: fixed; right: 20px; bottom: ${bottom}; z-index: 2147483647; max-width: 380px;
        background: #202124; color: #fff; font: 14px/1.4 system-ui, sans-serif; padding: 12px 14px;
        border-radius: 10px; box-shadow: 0 6px 24px rgba(0,0,0,.35); display: flex; gap: 10px; align-items: center; }
      button { background: none; border: 0; color: #8ab4f8; font: 600 14px system-ui, sans-serif; cursor: pointer; padding: 4px; }`;
    const box = document.createElement('div');
    box.className = 'box';
    const msg = document.createElement('span');
    msg.textContent = text; // siempre como texto, nunca HTML
    box.append(msg);
    for (const [label, fn] of actions) {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', (ev) => {
        if (!ev.isTrusted) return; // sólo un clic real, no uno simulado por la página
        host.remove();
        fn();
      });
      box.append(b);
    }
    root.append(style, box);
    (document.body || document.documentElement).append(host);
    setTimeout(() => host.remove(), 9000);
  }

  const stripEnd = (s) => s.trim().replace(/[.,;:!?…]+$/, '').trim();

  // Qué textos traducidos tocó la selección, y si los tomó enteros o sólo un pedazo.
  function selectedTranslations() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return [];
    const range = sel.getRangeAt(0);
    const root = range.commonAncestorContainer;
    const nodes = [];
    if (root.nodeType === Node.TEXT_NODE) nodes.push(root);
    else {
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (tw.nextNode()) if (range.intersectsNode(tw.currentNode)) nodes.push(tw.currentNode);
    }
    return nodes
      .filter((n) => st.applied.get(n) === n.nodeValue && st.original.has(n))
      .map((n) => {
        const v = n.nodeValue;
        const piece = v.slice(n === range.startContainer ? range.startOffset : 0, n === range.endContainer ? range.endOffset : v.length);
        return { original: st.original.get(n).trim(), es: piece.trim(), whole: stripEnd(piece) === stripEnd(v) };
      })
      .filter((x) => x.es);
  }

  async function keepSelectionInEnglish() {
    if (!active) return toast('Primero traducí la página con Punch (Alt+T).');
    const picked = selectedTranslations();
    if (!picked.length) return toast('Eso no lo tradujo Punch, o ya está en inglés.');

    let newRules;
    if (picked.every((p) => p.whole)) {
      newRules = picked.map((p) => ({ t: p.original, k: null })); // textos enteros: vuelven tal cual
    } else {
      // Un pedazo de una frase: se busca qué palabras del inglés original le corresponden.
      const p = picked.find((x) => !x.whole) || picked[0];
      const res = await chrome.runtime.sendMessage({ type: 'find-original', es: p.es, en: p.original }).catch(() => null);
      if (!res?.ok || !res.phrase) {
        return toast('No encontré esas palabras en el inglés original.', [
          ['Dejar toda la frase', () => addRules([{ t: p.original, k: null }])],
        ]);
      }
      newRules = [{ t: p.original, k: res.phrase }];
    }
    await addRules(newRules);
    const label = newRules.length === 1 ? `"${(newRules[0].k || newRules[0].t).slice(0, 60)}"` : `${newRules.length} textos`;
    toast(`${label} queda en inglés en este sitio.`, [['Deshacer', () => removeRules(newRules)]]);
  }

  async function suggestTranslation() {
    if (!active) return toast('Primero traducí la página con Punch (Alt+T).');
    const picked = selectedTranslations();
    if (!picked.length) return toast('Seleccioná un texto traducido por Punch para sugerir una corrección.');
    if (!self.PunchSuggest) return toast('No se pudo abrir el editor de sugerencias.');
    await self.PunchSuggest.run(picked, { host: HOST, toast });
  }

  // ---------- Ciclo de vida ----------

  function shutdown() {
    active = false;
    gen++;
    clearTimeout(timer);
    timer = null;
    queue = new Map();
    st.observers.forEach((o) => o.disconnect());
    S.stop();
  }

  function start() {
    if (active) return;
    if (!rulesLoaded) return void rulesReady.then(() => { rulesLoaded = true; start(); });
    active = true;
    gen++;
    observe(document);
    walk(document.documentElement);
    S.start();
    D.scheduleAudit();
  }

  function stop() {
    if (!active) return;
    shutdown();
    const old = st;
    st = newState();
    restore(document.documentElement, old);
  }

  D.init({
    isProse,
    insideSkipped,
    shadowOf,
    parentOf,
    isActive: () => active,
    isApplied: (n) => st.applied.get(n) === n.nodeValue,
  });
  T.init({ shadowOf, parentOf, isActive: () => active });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.diag) D.setConfig(msg.diag);
    if (msg.type === 'tr-es:start') start();
    else if (msg.type === 'tr-es:stop') stop();
    else if (msg.type === 'tr-es:restart') {
      // Cambió el modo Técnico/Literal: vuelve al inglés y traduce de nuevo sin la caché vieja.
      cache.clear();
      if (active) {
        stop();
        S.reset();
        start();
      }
    }
    else if (msg.type === 'tr-es:audit') D.audit(true);
    else if (msg.type === 'tr-es:pick') keepSelectionInEnglish().catch((e) => toast('No se pudo: ' + (e?.message || e)));
    else if (msg.type === 'tr-es:suggest') suggestTranslation().catch((e) => toast('No se pudo: ' + (e?.message || e)));
    else if (msg.type === 'tts:start-selection') {
      if (!T.start(true)) toast('No encontré texto legible desde esa selección.');
    } else if (msg.type === 'tts:start-auto') {
      if (!T.start(false)) toast('No encontré texto legible para leer en esta página.');
    } else if (msg.type === 'tts:cmd') T.cmd(msg);
    else if (msg.type === 'tts:ui') T.updateUI(msg.state);
  });

  // Al cargar (o al aparecer un iframe nuevo), preguntamos si esta pestaña está en modo traducción.
  chrome.runtime
    .sendMessage({ type: 'hello' })
    .then((r) => {
      if (r?.diag) D.setConfig(r.diag);
      if (r?.active) start();
    })
    .catch(() => {});
})();
