// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// Subtítulos en español para <video> HTML5 que ya traen subtítulos en inglés (pistas <track> / textTracks).
// Agrega una pista "Español (Punch)" al reproductor. Si el reproductor dibuja él mismo los subtítulos
// como texto en la página, no hace falta esto: content.js ya traduce ese texto.
(() => {
  if (self.PunchSubs) return;

  const LABEL = 'Español (Punch)';
  const SYNC_EVERY = 2000; // revisa videos nuevos y subtítulos que llegan por partes (streaming)
  const BATCH = 60;

  let active = false;
  let timer = null;
  const players = new Map(); // video -> { src, es, wasMode, nativo }
  let doneCues = new WeakSet(); // cues de origen ya traducidas
  let onError = () => {};

  const clean = (t) => t.replace(/<[^>]+>/g, '').replace(/\s*\n\s*/g, ' ').trim();

  function pickSource(video) {
    const tracks = [...video.textTracks].filter(
      (t) => (t.kind === 'subtitles' || t.kind === 'captions') && t.label !== LABEL
    );
    return (
      tracks.find((t) => /^en/i.test(t.language)) ||
      tracks.find((t) => /english|ingl[eé]s/i.test(t.label)) ||
      tracks[0]
    );
  }

  async function translate(texts) {
    const out = [];
    for (let i = 0; i < texts.length; i += BATCH) {
      const res = await chrome.runtime.sendMessage({ type: 'translate', texts: texts.slice(i, i + BATCH) });
      if (!res?.ok) throw new Error(res?.error || 'sin respuesta');
      out.push(...res.translations);
    }
    return out;
  }

  function setup(video) {
    const src = pickSource(video);
    if (!src) return null;
    // 'hidden' en origen = el reproductor dibuja los subtítulos como texto en la página → ya se traducen solos.
    const nativo = src.mode !== 'hidden';
    const p = { src, es: null, wasMode: src.mode, nativo };
    if (src.mode === 'disabled') src.mode = 'hidden'; // sin esto el navegador no carga las cues
    if (nativo) {
      p.es = [...video.textTracks].find((t) => t.label === LABEL) || video.addTextTrack('subtitles', LABEL, 'es');
    }
    players.set(video, p);
    return p;
  }

  async function sync(video) {
    let p = players.get(video);
    if (!p) p = setup(video);
    if (!p || !p.nativo || p.busy) return;
    // Tras apagar/encender, la pista original pudo quedar 'disabled': sin esto sus cues no cargan nunca.
    if (p.src.mode === 'disabled') p.src.mode = 'hidden';
    const cues = [...(p.src.cues || [])].filter((c) => !doneCues.has(c) && clean(c.text));
    if (!cues.length) return;
    p.busy = true;
    try {
      const tr = await translate(cues.map((c) => clean(c.text)));
      if (!active) return;
      cues.forEach((c, i) => {
        doneCues.add(c);
        const cue = new VTTCue(c.startTime, c.endTime, tr[i] || clean(c.text));
        for (const k of ['line', 'position', 'align', 'size', 'snapToLines']) {
          try { cue[k] = c[k]; } catch {}
        }
        p.es.addCue(cue);
        p.added = (p.added || 0) + 1;
      });
      p.es.mode = 'showing';
      p.src.mode = 'hidden'; // ocultamos el inglés para que no se superpongan
    } catch (e) {
      onError(String(e?.message || e));
    } finally {
      p.busy = false;
    }
  }

  const tick = () => document.querySelectorAll('video').forEach((v) => sync(v));

  self.PunchSubs = {
    onError(fn) { onError = fn; },
    async start() {
      if (active) return;
      active = true; // se marca antes del await: un stop() durante la lectura del ajuste gana
      const { subsEnabled } = await chrome.storage.local.get({ subsEnabled: true });
      if (!active) return; // se apagó mientras leíamos el ajuste
      if (!subsEnabled) {
        active = false;
        return;
      }
      // Los navegadores no permiten quitar pistas: al volver a encender reutilizamos la pista española.
      // (Se cuenta `added` a mano: track.cues es null mientras la pista está desactivada.)
      for (const p of players.values()) if (p.es && p.added) { p.es.mode = 'showing'; p.src.mode = 'hidden'; }
      tick();
      timer = setInterval(tick, SYNC_EVERY);
    },
    stop() {
      if (!active) return;
      active = false;
      clearInterval(timer);
      timer = null;
      for (const p of players.values()) {
        if (p.es) p.es.mode = 'disabled';
        p.src.mode = p.wasMode; // deja los subtítulos originales como estaban
      }
    },
    // Cambió el modo Técnico/Literal: se borran los subtítulos ya traducidos para rehacerlos (llamar apagado).
    reset() {
      doneCues = new WeakSet();
      for (const p of players.values()) {
        if (!p.es) continue;
        const was = p.es.mode;
        if (was === 'disabled') p.es.mode = 'hidden'; // con la pista desactivada, cues es null
        for (const c of [...(p.es.cues || [])]) p.es.removeCue(c);
        p.es.mode = was;
        p.added = 0;
      }
    },
    // Para el diagnóstico: qué tiene cada video.
    describe() {
      return [...document.querySelectorAll('video')].slice(0, 10).map((v) => {
        let origen = '';
        const s = v.currentSrc || v.src;
        try { origen = s ? new URL(s, location.href).host || 'blob/stream' : 'desconocido'; } catch {}
        return {
          origen,
          duracionSeg: Math.round(v.duration) || null,
          pistas: [...v.textTracks].map((t) => ({ tipo: t.kind, idioma: t.language, etiqueta: t.label, modo: t.mode })),
          punch: players.get(v)?.nativo === false ? 'reproductor propio (se traduce como texto)' : players.get(v)?.added ? 'pista Español (Punch)' : v.textTracks.length ? 'pendiente' : 'sin subtítulos (necesitaría voz a texto)',
        };
      });
    },
  };
})();
