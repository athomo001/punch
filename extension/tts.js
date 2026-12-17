// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// Lectura en voz alta (TTS) de Punch: empieza en el texto seleccionado y sigue por toda la página.
// Soporta Shadow DOM abierto/cerrado, contenido dinámico y coordinación entre iframes y el frame principal.
(() => {
  if (self.PunchTTS) return;

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS', 'MATH',
    'AUDIO', 'VIDEO', 'OBJECT', 'EMBED', 'TEXTAREA', 'SELECT', 'INPUT',
  ]);
  const BLOCK_TAGS = new Set([
    'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'PRE',
    'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'ASIDE',
    'TR', 'TD', 'TH', 'DT', 'DD', 'FIGCAPTION', 'ADDRESS', 'SUMMARY',
    'CAPTION', 'LABEL', 'BUTTON', 'LEGEND', 'FORM', 'FIELDSET',
    'UL', 'OL', 'TABLE', 'DL', 'NAV',
  ]);
  const NAV_SEL = 'nav, [role="navigation"], [role="menubar"], [role="menu"]';
  const SKIP_SEL = '.monaco-editor, .monaco-diff-editor, [data-punch-skip], [hidden], [aria-hidden="true"]';
  const HAS_CONTENT = /[\p{L}\p{N}]/u;
  const PUA_ONLY = /^[\uE000-\uF8FF\s]+$/u;
  const ES_HINT = /[áéíóúüñ¿¡]/i;
  const ES_WORDS = /\b(el|la|los|las|de|del|en|para|con|por|que|una|uno|es|son|como|pero|más|su|sus|este|esta|se|al|lo)\b/gi;
  const EN_WORDS = /\b(the|and|to|of|is|are|for|with|this|that|from|will|can|not|you|your|in|on)\b/gi;

  let api = {
    shadowOf: (el) => el.shadowRoot,
    parentOf: (n) => n.parentElement || (n.parentNode instanceof ShadowRoot ? n.parentNode.host : null),
    isActive: () => false,
  };

  // ---------- Estado del lector ----------
  let active = false;
  let paused = false;
  let allowNav = false;
  let speakGen = 0;
  let watchdog = null;
  let activeUtt = null; // mantiene referencia para evitar GC prematuro en Chrome
  let anchorNode = null;
  let anchorEl = null;
  let currentBlock = null;
  let chunks = [];
  let chunkIdx = 0;
  let currentLang = 'es';
  const history = []; // pila de anchorNodes anteriores para "Anterior"
  let prefs = { rate: 1, voiceEs: '', voiceEn: '' };

  chrome.storage.local
    .get({ ttsRate: 1, ttsVoiceEs: '', ttsVoiceEn: '' })
    .then((r) => {
      prefs = { rate: Number(r.ttsRate) || 1, voiceEs: r.ttsVoiceEs || '', voiceEn: r.ttsVoiceEn || '' };
    })
    .catch(() => {});

  // ---------- Recolector de bloques legibles ----------
  function isHiddenEl(el) {
    if (SKIP_TAGS.has((el.tagName || '').toUpperCase())) return true;
    try {
      if (el.matches?.(SKIP_SEL)) return true;
      if (!allowNav && el.matches?.(NAV_SEL)) return true;
      if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return true;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 && r.height <= 1) {
        const cs = getComputedStyle(el);
        if (cs.overflow === 'hidden' || cs.clip !== 'auto') return true;
      }
    } catch {}
    return false;
  }

  function isBlockEl(el) {
    const tag = (el.tagName || '').toUpperCase();
    if (BLOCK_TAGS.has(tag)) return true;
    try {
      const d = getComputedStyle(el).display;
      return d && !d.startsWith('inline') && d !== 'contents';
    } catch {
      return false;
    }
  }

  function insideNav(node) {
    for (let e = node?.nodeType === 1 ? node : api.parentOf(node); e; e = api.parentOf(e)) {
      if (e.matches?.(NAV_SEL)) return true;
    }
    return false;
  }

  function collectBlocks() {
    const blocks = [];
    let pieces = []; // { kind: 'text', node } | { kind: 'space' }

    const flush = () => {
      if (!pieces.length) return;
      let text = '';
      const runs = [];
      let prevSpace = true; // recorta espacios iniciales
      for (const p of pieces) {
        if (p.kind === 'space') {
          if (!prevSpace) {
            text += ' ';
            prevSpace = true;
          }
          continue;
        }
        const raw = p.node.nodeValue || '';
        let tStart = text.length;
        let nStart = -1;
        for (let i = 0; i < raw.length; i++) {
          const ch = raw[i];
          if (/\s/.test(ch)) {
            if (!prevSpace) {
              if (nStart >= 0) {
                runs.push({ node: p.node, tStart, tEnd: text.length, nStart, nEnd: i });
                nStart = -1;
              }
              text += ' ';
              tStart = text.length;
              prevSpace = true;
            }
          } else {
            if (nStart < 0) {
              nStart = i;
              tStart = text.length;
            }
            text += ch;
            prevSpace = false;
          }
        }
        if (nStart >= 0) {
          runs.push({ node: p.node, tStart, tEnd: text.length, nStart, nEnd: raw.length });
        }
      }
      text = text.trimEnd();
      pieces = [];
      if (runs.length && HAS_CONTENT.test(text) && !PUA_ONLY.test(text)) {
        blocks.push({ text, runs });
      }
    };

    const visit = (node) => {
      if (!node) return;
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.nodeValue && node.nodeValue.trim()) pieces.push({ kind: 'text', node });
        else if (node.nodeValue) pieces.push({ kind: 'space' });
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;

      if (node.nodeType === Node.ELEMENT_NODE) {
        if (isHiddenEl(node)) return;
        const tag = (node.tagName || '').toUpperCase();
        if (tag === 'BR') {
          pieces.push({ kind: 'space' });
          return;
        }
        if (tag === 'IFRAME') {
          try {
            if (node.contentDocument?.body) {
              flush();
              visit(node.contentDocument.body);
              flush();
            }
          } catch {}
          return;
        }
        const blk = isBlockEl(node);
        if (blk) flush();

        const sr = api.shadowOf(node);
        if (sr) {
          for (const c of sr.childNodes) visit(c);
        } else if (tag === 'SLOT' && typeof node.assignedNodes === 'function') {
          const assigned = node.assignedNodes({ flatten: true });
          if (assigned.length) assigned.forEach(visit);
          else for (const c of node.childNodes) visit(c);
        } else {
          for (const c of node.childNodes) visit(c);
        }

        if (blk) flush();
        return;
      }

      for (const c of node.childNodes) visit(c);
    };

    visit(document.body || document.documentElement);
    flush();
    return blocks;
  }

  function blockOffsetFor(block, node, nodeOffset) {
    let best = 0;
    for (const r of block.runs) {
      if (r.node !== node) continue;
      if (nodeOffset <= r.nStart) return r.tStart;
      if (nodeOffset <= r.nEnd) return r.tStart + (nodeOffset - r.nStart);
      best = r.tEnd;
    }
    return best;
  }

  function domPointFor(block, charPos, isEnd) {
    for (let i = 0; i < block.runs.length; i++) {
      const r = block.runs[i];
      if (charPos <= r.tStart) return { node: r.node, offset: r.nStart };
      if (charPos < r.tEnd || (isEnd && charPos === r.tEnd)) {
        return { node: r.node, offset: r.nStart + (charPos - r.tStart) };
      }
    }
    const last = block.runs[block.runs.length - 1];
    return { node: last.node, offset: last.nEnd };
  }

  // ---------- División en oraciones / fragmentos ----------
  function splitChunks(text, from = 0) {
    const out = [];
    let pos = Math.max(0, from);
    while (pos < text.length && /\s/.test(text[pos])) pos++;
    if (pos >= text.length) return out;

    const MAX = 190;
    const pushPiece = (s, e) => {
      while (s < e && /\s/.test(text[s])) s++;
      while (e > s && /\s/.test(text[e - 1])) e--;
      if (e > s) out.push({ text: text.slice(s, e), start: s, end: e });
    };

    // Corta primero por puntuación fuerte (. ! ? …) y luego sub-corta fragmentos largos.
    const sub = text.slice(pos);
    let cursor = 0;
    const sentRe = /[.!?…]+(?:\s+|$)/g;
    const sentences = [];
    for (let m; (m = sentRe.exec(sub)); ) {
      const end = m.index + m[0].length;
      sentences.push([pos + cursor, pos + end]);
      cursor = end;
    }
    if (cursor < sub.length) sentences.push([pos + cursor, text.length]);

    for (let [s, e] of sentences) {
      while (e - s > MAX) {
        const slice = text.slice(s, s + MAX);
        let cut = -1;
        for (const sep of [/[,;:—]\s+/g, /\s+/g]) {
          let last = -1;
          for (let m; (m = sep.exec(slice)); ) last = m.index + m[0].length;
          if (last > 40) {
            cut = last;
            break;
          }
        }
        if (cut <= 0) cut = MAX;
        pushPiece(s, s + cut);
        s += cut;
      }
      pushPiece(s, e);
    }
    return out;
  }

  // ---------- Resaltado (CSS.highlights + fallback) ----------
  const styledRoots = new WeakSet();
  let fallbackEl = null;

  function ensureHighlightStyle(node) {
    const root = node?.getRootNode?.();
    if (root instanceof ShadowRoot) {
      if (styledRoots.has(root)) return;
      styledRoots.add(root);
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('::highlight(punch-tts){background:#fde047;color:#111;}');
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      } catch {}
      return;
    }
    const doc = node?.ownerDocument || document;
    if (doc.getElementById('punch-tts-style')) return;
    const st = doc.createElement('style');
    st.id = 'punch-tts-style';
    st.textContent = '::highlight(punch-tts){background:#fde047;color:#111;}';
    (doc.head || doc.documentElement).append(st);
  }

  function clearHighlight() {
    try { window.CSS?.highlights?.delete?.('punch-tts'); } catch {}
    if (fallbackEl) {
      fallbackEl.style.outline = '';
      fallbackEl = null;
    }
  }

  function highlightRange(block, start, end) {
    clearHighlight();
    const p1 = domPointFor(block, start, false);
    const p2 = domPointFor(block, end, true);
    const doc = p1.node.ownerDocument || document;
    try {
      const range = doc.createRange();
      range.setStart(p1.node, p1.offset);
      range.setEnd(p2.node, p2.offset);

      const rect = range.getBoundingClientRect();
      if (rect.height > 0 && (rect.top < 40 || rect.bottom > window.innerHeight - 96)) {
        const target = p1.node.parentElement || api.parentOf(p1.node);
        target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      }

      if (window.CSS?.highlights && window.Highlight && p1.node.getRootNode() === p2.node.getRootNode()) {
        ensureHighlightStyle(p1.node);
        window.CSS.highlights.set('punch-tts', new window.Highlight(range));
        return;
      }
    } catch {}

    const el = p1.node.parentElement || api.parentOf(p1.node);
    if (el) {
      fallbackEl = el;
      el.style.outline = '2px solid #fbbc04';
    }
  }

  // ---------- Idioma y voces ----------
  function detectLang(text) {
    if (ES_HINT.test(text)) return 'es';
    const esHits = (text.match(ES_WORDS) || []).length;
    const enHits = (text.match(EN_WORDS) || []).length;
    if (esHits > enHits) return 'es';
    if (enHits > esHits) return 'en';
    if (api.isActive()) return 'es';
    const docLang = (document.documentElement.lang || '').slice(0, 2).toLowerCase();
    return docLang === 'en' ? 'en' : 'es';
  }

  function getVoicesFor(lang) {
    const all = speechSynthesis.getVoices() || [];
    const matched = all.filter((v) => (v.lang || '').toLowerCase().startsWith(lang));
    return matched.sort((a, b) => {
      const score = (v) =>
        (/natural|google|online/i.test(v.name) ? 4 : 0) + (v.localService ? 2 : 0) + (v.default ? 1 : 0);
      return score(b) - score(a);
    });
  }

  function pickVoice(lang) {
    const list = getVoicesFor(lang);
    const saved = lang === 'es' ? prefs.voiceEs : prefs.voiceEn;
    if (saved) {
      const found = list.find((v) => v.name === saved || v.voiceURI === saved);
      if (found) return found;
    }
    return list[0] || null;
  }

  // ---------- Sincronización de estado y barra flotante ----------
  function currentStatePayload() {
    const chunk = chunks[chunkIdx];
    const voices = getVoicesFor(currentLang).map((v) => ({ name: v.name, lang: v.lang }));
    const savedVoice = currentLang === 'es' ? prefs.voiceEs : prefs.voiceEn;
    return {
      active,
      paused,
      lang: currentLang,
      rate: prefs.rate,
      voice: savedVoice,
      voices,
      snippet: chunk ? chunk.text : currentBlock?.text || '',
      hasPrev: history.length > 0 || chunkIdx > 0,
    };
  }

  function notifyUI() {
    const state = currentStatePayload();
    if (window === window.top) renderBar(state);
    chrome.runtime.sendMessage({ type: 'tts:state', state }).catch(() => {});
  }

  // ---------- Reproducción ----------
  function clearSpeech() {
    speakGen++;
    clearTimeout(watchdog);
    watchdog = null;
    activeUtt = null;
    try { speechSynthesis.cancel(); } catch {}
  }

  function stop() {
    if (!active && !paused) return;
    active = false;
    paused = false;
    clearSpeech();
    clearHighlight();
    currentBlock = null;
    anchorNode = null;
    anchorEl = null;
    chunks = [];
    chunkIdx = 0;
    history.length = 0;
    notifyUI();
  }

  function speakCurrentChunk() {
    if (!active || paused) return;
    const chunk = chunks[chunkIdx];
    if (!chunk) return nextBlock();

    clearSpeech();
    const myGen = speakGen;
    highlightRange(currentBlock, chunk.start, chunk.end);
    currentLang = detectLang(chunk.text);
    notifyUI();

    const utt = new SpeechSynthesisUtterance(chunk.text);
    const voice = pickVoice(currentLang);
    if (voice) utt.voice = voice;
    utt.lang = voice?.lang || (currentLang === 'es' ? 'es-ES' : 'en-US');
    utt.rate = prefs.rate;
    activeUtt = utt;

    const advance = () => {
      if (!active || paused || myGen !== speakGen) return;
      clearTimeout(watchdog);
      watchdog = null;
      chunkIdx++;
      if (chunkIdx < chunks.length) speakCurrentChunk();
      else nextBlock();
    };

    utt.onend = advance;
    utt.onerror = (ev) => {
      if (myGen !== speakGen || !active || paused) return;
      if (ev.error === 'canceled' || ev.error === 'interrupted') return;
      advance();
    };

    // Seguro por si Chrome cuelga una locución remota sin disparar onend.
    const maxMs = Math.max(15000, Math.round((chunk.text.length * 180) / Math.max(0.5, prefs.rate)));
    watchdog = setTimeout(advance, maxMs);

    // Pequeña espera tras cancel() para evitar que Chrome ignore la nueva locución.
    setTimeout(() => {
      if (myGen !== speakGen || !active || paused) return;
      try { speechSynthesis.speak(utt); } catch { advance(); }
    }, 25);
  }

  function enterBlock(block, startOffset = 0, pushHist = false) {
    if (pushHist && anchorNode) history.push(anchorNode);
    if (history.length > 100) history.shift();
    currentBlock = block;
    anchorNode = block.runs[0].node;
    anchorEl = api.parentOf(anchorNode);
    chunks = splitChunks(block.text, startOffset);
    chunkIdx = 0;
    if (!chunks.length) return nextBlock();
    speakCurrentChunk();
  }

  function nextBlock() {
    if (!active) return;
    const blocks = collectBlocks();
    let idx = blocks.findIndex((b) => b.runs.some((r) => r.node === anchorNode));
    if (idx >= 0) {
      if (idx + 1 < blocks.length) return enterBlock(blocks[idx + 1], 0, true);
      return stop();
    }
    // Si el DOM cambió mientras leíamos este bloque, buscamos el siguiente respecto a anchorEl.
    if (anchorEl?.isConnected) {
      const next = blocks.find((b) => {
        try { return !!(anchorEl.compareDocumentPosition(b.runs[0].node) & Node.DOCUMENT_POSITION_FOLLOWING); }
        catch { return false; }
      });
      if (next) return enterBlock(next, 0, true);
    }
    stop();
  }

  function prevBlock() {
    if (!active) return;
    if (chunkIdx > 0) {
      chunkIdx = 0;
      if (!paused) speakCurrentChunk();
      else {
        highlightRange(currentBlock, chunks[0].start, chunks[0].end);
        notifyUI();
      }
      return;
    }
    const prevNode = history.pop();
    if (!prevNode) return;
    const blocks = collectBlocks();
    const target = blocks.find((b) => b.runs.some((r) => r.node === prevNode));
    if (target) {
      currentBlock = target;
      anchorNode = target.runs[0].node;
      anchorEl = api.parentOf(anchorNode);
      chunks = splitChunks(target.text, 0);
      chunkIdx = 0;
      if (!paused) speakCurrentChunk();
      else if (chunks[0]) {
        highlightRange(currentBlock, chunks[0].start, chunks[0].end);
        notifyUI();
      }
    }
  }

  function findStartFromSelection() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    let node = range.startContainer;
    let offset = range.startOffset;

    if (node.nodeType !== Node.TEXT_NODE) {
      const startRoot = node.childNodes?.[offset] || node;
      const tw = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let found = null;
      while (tw.nextNode()) {
        const n = tw.currentNode;
        if (range.intersectsNode(n) && n.nodeValue?.trim()) {
          found = n;
          break;
        }
      }
      if (!found && startRoot.nodeType === Node.TEXT_NODE) found = startRoot;
      if (!found) return null;
      node = found;
      offset = 0;
    }

    allowNav = insideNav(node);
    const blocks = collectBlocks();
    for (const b of blocks) {
      if (b.runs.some((r) => r.node === node)) {
        const charOff = blockOffsetFor(b, node, offset);
        if (charOff < b.text.length) return { block: b, offset: charOff };
      }
    }
    const after = blocks.find((b) => {
      try { return !!(node.compareDocumentPosition(b.runs[0].node) & Node.DOCUMENT_POSITION_FOLLOWING); }
      catch { return false; }
    });
    return after ? { block: after, offset: 0 } : null;
  }

  function start(fromSelectionOnly = false) {
    let target = findStartFromSelection();
    if (!target) {
      if (fromSelectionOnly) return false;
      allowNav = false;
      const blocks = collectBlocks();
      if (!blocks.length) return false;
      target = { block: blocks[0], offset: 0 };
    }
    clearSpeech();
    history.length = 0;
    active = true;
    paused = false;
    enterBlock(target.block, target.offset, false);
    return true;
  }

  function handleCmd(cmd) {
    switch (cmd.action) {
      case 'stop':
        stop();
        break;
      case 'toggle-pause':
        if (!active) return;
        paused = !paused;
        if (paused) {
          clearSpeech();
          notifyUI();
        } else {
          speakCurrentChunk();
        }
        break;
      case 'next':
        if (active) nextBlock();
        break;
      case 'prev':
        if (active) prevBlock();
        break;
      case 'rate': {
        const r = Number(cmd.rate);
        if (r >= 0.5 && r <= 3) {
          prefs.rate = r;
          chrome.storage.local.set({ ttsRate: r }).catch(() => {});
          if (active && !paused) speakCurrentChunk();
          else notifyUI();
        }
        break;
      }
      case 'voice': {
        const v = String(cmd.voice || '');
        if (currentLang === 'es') {
          prefs.voiceEs = v;
          chrome.storage.local.set({ ttsVoiceEs: v }).catch(() => {});
        } else {
          prefs.voiceEn = v;
          chrome.storage.local.set({ ttsVoiceEn: v }).catch(() => {});
        }
        if (active && !paused) speakCurrentChunk();
        else notifyUI();
        break;
      }
    }
  }

  // ---------- Mini-reproductor flotante (sólo en el frame principal) ----------
  let barHost = null;
  let barRefs = null;

  function sendBarCmd(cmd) {
    if (active) handleCmd(cmd);
    else {
      if (cmd.action === 'stop') renderBar({ active: false });
      chrome.runtime.sendMessage({ type: 'tts:command', cmd }).catch(() => {});
    }
  }

  function renderBar(state) {
    if (!state?.active) {
      barHost?.remove();
      barHost = null;
      barRefs = null;
      return;
    }
    if (!barHost || !barHost.isConnected) {
      barHost?.remove();
      barHost = document.createElement('div');
      barHost.id = 'punch-tts-bar';
      barHost.setAttribute('data-punch-skip', '');
      const root = barHost.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = `
        .bar { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647;
          width: min(430px, calc(100vw - 32px)); background: #202124; color: #e8eaed;
          font: 13px/1.35 system-ui, -apple-system, sans-serif; padding: 10px 12px;
          border-radius: 12px; box-shadow: 0 8px 28px rgba(0,0,0,.42); border: 1px solid #3c4043;
          display: flex; flex-direction: column; gap: 8px; box-sizing: border-box; }
        .top { display: flex; align-items: center; gap: 8px; min-width: 0; }
        .dot { width: 8px; height: 8px; border-radius: 50%; background: #34a853; flex: 0 0 auto; }
        .dot.paused { background: #fbbc04; }
        .snip { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #bdc1c6; font-size: 12px; }
        .row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
        button { background: #303134; color: #e8eaed; border: 0; border-radius: 6px; padding: 6px 9px;
          font: 600 13px system-ui, sans-serif; cursor: pointer; line-height: 1; }
        button:hover { background: #3c4043; }
        button:disabled { opacity: .4; cursor: default; }
        button.play { background: #1a73e8; color: #fff; min-width: 36px; }
        button.play:hover { background: #1967d2; }
        button.close { margin-left: auto; background: transparent; color: #9aa0a6; }
        button.close:hover { color: #fff; background: #3c4043; }
        select { background: #303134; color: #e8eaed; border: 1px solid #5f6368; border-radius: 6px;
          padding: 4px 6px; font: 12px system-ui, sans-serif; max-width: 155px; }
      `;
      const bar = document.createElement('div');
      bar.className = 'bar';
      const top = document.createElement('div');
      top.className = 'top';
      const dot = document.createElement('span');
      dot.className = 'dot';
      const snip = document.createElement('span');
      snip.className = 'snip';
      top.append(dot, snip);

      const row = document.createElement('div');
      row.className = 'row';
      const prevBtn = document.createElement('button');
      prevBtn.textContent = '⏮';
      prevBtn.title = 'Bloque anterior';
      const playBtn = document.createElement('button');
      playBtn.className = 'play';
      playBtn.title = 'Pausar / Reanudar';
      const nextBtn = document.createElement('button');
      nextBtn.textContent = '⏭';
      nextBtn.title = 'Siguiente bloque';

      const rateSel = document.createElement('select');
      rateSel.title = 'Velocidad';
      for (const r of [0.8, 1, 1.15, 1.25, 1.5, 1.75, 2]) {
        const o = document.createElement('option');
        o.value = String(r);
        o.textContent = r + 'x';
        rateSel.append(o);
      }

      const voiceSel = document.createElement('select');
      voiceSel.title = 'Voz';

      const closeBtn = document.createElement('button');
      closeBtn.className = 'close';
      closeBtn.textContent = '✕';
      closeBtn.title = 'Detener lectura (Alt+L)';

      prevBtn.addEventListener('click', (ev) => ev.isTrusted && sendBarCmd({ action: 'prev' }));
      playBtn.addEventListener('click', (ev) => ev.isTrusted && sendBarCmd({ action: 'toggle-pause' }));
      nextBtn.addEventListener('click', (ev) => ev.isTrusted && sendBarCmd({ action: 'next' }));
      closeBtn.addEventListener('click', (ev) => ev.isTrusted && sendBarCmd({ action: 'stop' }));
      rateSel.addEventListener('change', (ev) => ev.isTrusted && sendBarCmd({ action: 'rate', rate: Number(rateSel.value) }));
      voiceSel.addEventListener('change', (ev) => ev.isTrusted && sendBarCmd({ action: 'voice', voice: voiceSel.value }));

      row.append(prevBtn, playBtn, nextBtn, rateSel, voiceSel, closeBtn);
      bar.append(top, row);
      root.append(style, bar);
      (document.body || document.documentElement).append(barHost);
      barRefs = { dot, snip, prevBtn, playBtn, rateSel, voiceSel };
    }

    barRefs.dot.classList.toggle('paused', !!state.paused);
    barRefs.snip.textContent = (state.paused ? 'En pausa · ' : '') + (state.snippet || 'Leyendo…');
    barRefs.playBtn.textContent = state.paused ? '▶' : '⏸';
    barRefs.prevBtn.disabled = !state.hasPrev;
    barRefs.rateSel.value = String(state.rate || 1);

    const sig = state.lang + '|' + (state.voices || []).map((v) => v.name).join(',');
    if (barRefs.voiceSig !== sig) {
      barRefs.voiceSig = sig;
      barRefs.voiceSel.textContent = '';
      const auto = document.createElement('option');
      auto.value = '';
      auto.textContent = `Voz auto (${(state.lang || 'es').toUpperCase()})`;
      barRefs.voiceSel.append(auto);
      for (const v of state.voices || []) {
        const o = document.createElement('option');
        o.value = v.name;
        o.textContent = v.name;
        barRefs.voiceSel.append(o);
      }
    }
    barRefs.voiceSel.value = state.voice || '';
  }

  // En Chrome las voces cargan de forma asíncrona: actualizamos el selector cuando llegan.
  if (typeof speechSynthesis !== 'undefined') {
    speechSynthesis.addEventListener?.('voiceschanged', () => {
      if (active) notifyUI();
    });
  }
  window.addEventListener('pagehide', () => stop());

  self.PunchTTS = {
    init(a) { api = a; },
    start,
    stop,
    cmd: handleCmd,
    updateUI(state) { if (window === window.top) renderBar(state); },
  };
})();
