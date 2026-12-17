// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// Diagnóstico LOCAL de Punch: mide qué se tradujo y qué se resistió en cada frame.
// Nada sale del navegador: el reporte va al service worker y se guarda en chrome.storage.local.
// Privacidad: URLs sin parámetros (?token=..., #...), números y emails enmascarados en las muestras.
(() => {
  if (self.PunchDiag) return;

  const MAX_SAMPLES = 25;
  const MAX_NODES = 20000;
  const AUDIT_DELAY = 4000; // espera a que la página "se calme" antes de medir
  const MIN_GAP = 10000; // como mucho un reporte cada 10 s por frame
  const ENGLISH = /\b(the|and|you|your|to|of|is|are|for|with|this|that|click|select|from|will|can|not)\b/i;
  const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/g;

  // Firmas en el DOM de herramientas de cursos / frameworks (el content script no ve variables de la página).
  const SIGNS = {
    'Articulate Storyline': 'script[src*="story_content"], .slide-layer, #slide-window, [data-acc-text]',
    'Articulate Rise': '.block-text, [class*="blocks-"], script[src*="rise"]',
    'Adobe Captivate': '#cpMainContainer, #div_Slide',
    iSpring: '#ispring, script[src*="ispring"]',
    Adapt: 'html.adapt, .adapt',
    H5P: '.h5p-content, .h5p-iframe',
    Lectora: 'script[src*="trivantis"]',
    Docebo: '[her-root], [class*="dcb-"]',
    Angular: '[ng-version]',
    React: '[data-reactroot], #__next, #root',
    Vue: '[data-v-app], [data-server-rendered]',
  };

  let cfg = { enabled: true, samples: true };
  let api = null; // funciones que expone content.js
  const counters = { requested: 0, applied: 0, cacheHits: 0, batches: 0, fights: 0 };
  const errors = {};
  const fights = [];
  let timer = null;
  let last = 0;

  // Se recorta ANTES de aplicar las expresiones: con textos enormes de la página serían lentísimas.
  const mask = (s) => s.slice(0, 300).replace(EMAIL, '<email>').replace(/\d/g, '#').replace(/\s+/g, ' ').slice(0, 100);

  function keyOf(u) {
    try {
      const x = new URL(u, location.href);
      return /^https?:$/.test(x.protocol) ? x.origin + x.pathname : x.protocol + x.pathname;
    } catch {
      return String(u).split(/[?#]/)[0];
    }
  }

  function pathOf(el) {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && parts.length < 4; e = api.parentOf(e)) {
      const cls = typeof e.className === 'string' ? e.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      parts.unshift(e.tagName.toLowerCase() + (cls ? '.' + cls : ''));
    }
    return parts.join(' > ');
  }

  function detect() {
    const found = Object.entries(SIGNS)
      .filter(([, sel]) => {
        try { return document.querySelector(sel); } catch { return false; }
      })
      .map(([name]) => name);
    if (/scormapi|scorm/i.test(location.pathname)) found.push('Lanzador SCORM');
    return found;
  }

  const big = (el) => {
    const r = el.getBoundingClientRect();
    return r.width * r.height > 40000 && (el.checkVisibility?.() ?? true);
  };

  function audit(flagged = false) {
    if (!api || (!cfg.enabled && !flagged)) return;
    clearTimeout(timer);
    timer = null;
    last = Date.now();

    let visible = 0, translated = 0, untranslated = 0, scanned = 0, shadowRoots = 0;
    const samples = new Map();
    const visit = (root) => {
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      while (tw.nextNode() && scanned < MAX_NODES) {
        const n = tw.currentNode;
        if (n.nodeType === 1) {
          const sr = api.shadowOf(n);
          if (sr) { shadowRoots++; visit(sr); }
          continue;
        }
        scanned++;
        const t = n.nodeValue.trim();
        if (!api.isProse(t)) continue;
        const p = api.parentOf(n);
        if (!p || api.insideSkipped(p) || !(p.checkVisibility?.() ?? true)) continue;
        visible++;
        if (api.isApplied(n)) { translated++; continue; }
        if (!ENGLISH.test(t)) continue; // nombres propios, siglas, etc.
        untranslated++;
        const k = mask(t);
        const s = samples.get(k);
        if (s) s.veces++;
        else if (samples.size < MAX_SAMPLES) samples.set(k, { texto: k, donde: pathOf(p), veces: 1 });
      }
    };
    visit(document.documentElement);

    const report = {
      frame: keyOf(location.href),
      esPrincipal: window === window.top,
      fecha: new Date().toISOString(),
      traduciendo: api.isActive(),
      marcadoPorUsuario: flagged,
      tecnologia: detect(),
      cobertura: {
        textosVisibles: visible,
        traducidos: translated,
        enInglesSinTraducir: untranslated,
        porcentaje: visible ? Math.round((translated * 100) / visible) : null,
        recorteAlcanzado: scanned >= MAX_NODES,
      },
      sinTraducir: [...samples.values()]
        .sort((a, b) => b.veces - a.veces)
        .map((s) => (cfg.samples ? s : { donde: s.donde, veces: s.veces })),
      peleas: cfg.samples ? fights : fights.map(({ donde }) => ({ donde })),
      contadores: { ...counters },
      errores: { ...errors },
      entorno: {
        canvasGrandes: [...document.querySelectorAll('canvas')].filter(big).length,
        imagenesGrandes: [...document.images].filter(big).length,
        videos: document.querySelectorAll('video').length,
        videosDetalle: self.PunchSubs?.describe() || [],
        pdfs: document.querySelectorAll('embed[type*="pdf"], object[type*="pdf"], iframe[src*=".pdf"], embed[src*=".pdf"]').length,
        shadowRoots,
        iframes: [...document.querySelectorAll('iframe, frame')].map((f) => keyOf(f.src || 'about:blank')),
      },
    };
    chrome.runtime.sendMessage({ type: 'report', report }).catch(() => {});
  }

  self.PunchDiag = {
    init(a) { api = a; },
    setConfig(c) { cfg = { ...cfg, ...c }; },
    count(name, n = 1) { counters[name] = (counters[name] || 0) + n; },
    error(msg) {
      const k = String(msg).slice(0, 120);
      errors[k] = (errors[k] || 0) + 1;
      this.scheduleAudit();
    },
    fight(text, el) {
      counters.fights++;
      if (fights.length < 10) fights.push({ texto: mask(text), donde: el ? pathOf(el) : '' });
    },
    scheduleAudit() {
      if (!cfg.enabled || timer) return;
      const wait = Math.max(AUDIT_DELAY, MIN_GAP - (Date.now() - last));
      timer = setTimeout(() => audit(false), wait);
    },
    audit,
  };
})();
