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
  // Subtítulos de video (subs.js), mismo criterio.
  const S = self.PunchSubs || { start: noop, stop: noop, reset: noop, onError: noop };
  S.onError((m) => D.error('subtítulos: ' + m));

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
    if (!isProse(t)) return;
    if (!ancestorsChecked) {
      const p = parentOf(node);
      if (p && insideSkipped(p)) return;
    }
    if (fighting(node, cur)) return;
    st.original.set(node, cur);
    enqueue(t, { kind: 'text', node, raw: cur, gen });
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
      if (!isProse(t)) continue;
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

  function enqueue(text, target) {
    if (cache.has(text)) {
      D.count('cacheHits');
      return apply(target, cache.get(text));
    }
    let arr = queue.get(text);
    if (!arr) queue.set(text, (arr = []));
    arr.push(target);
    if (!timer) timer = setTimeout(flush, CFG.flushDelay);
  }

  function toBatches(entries) {
    const batches = [];
    let b = [];
    let chars = 0;
    for (const e of entries) {
      if (b.length && (b.length >= CFG.batchItems || chars + e[0].length > CFG.batchChars)) {
        batches.push(b);
        b = [];
        chars = 0;
      }
      b.push(e);
      chars += e[0].length;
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
          const res = await chrome.runtime.sendMessage({ type: 'translate', texts: batch.map((e) => e[0]) });
          if (!res?.ok) throw new Error(res?.error || 'sin respuesta');
          batch.forEach(([text, targets], i) => {
            const tr = res.translations[i];
            if (!tr) return;
            // Si mientras tanto se cambió de modo (restart), esta traducción es vieja: no se guarda.
            if (gen === myGen) cacheSet(text, tr);
            targets.forEach((t) => apply(t, tr));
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
