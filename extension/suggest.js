// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// Modal en página para "Punch: sugerir traducción".
// Guarda correcciones del usuario para aplicarlas en situaciones parecidas (en todos los modos).
(() => {
  if (self.PunchSuggest) return;

  const MAX_SUGGESTIONS = 1000;
  const HAS_VARS = /[\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/\S+|"[^"]*"|'[^']*'|\$\{[^}]+\}|\{\{[^}]+\}\}|#?\d+(?:[.,:/-]\d+)*/;

  const makeId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  async function saveSuggestion(entry) {
    const { suggestions } = await chrome.storage.local.get({ suggestions: [] });
    const list = Array.isArray(suggestions) ? [...suggestions] : [];
    const norm = (s) => String(s || '').trim().toLowerCase().replace(/[\s-]+/g, ' ');
    const idx = list.findIndex(
      (x) => x && norm(x.en) === norm(entry.en) && (x.host || null) === (entry.host || null) && (x.mode || 'phrase') === entry.mode
    );
    const prev = idx >= 0 ? list[idx] : null;
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
    const trimmed = list.slice(-MAX_SUGGESTIONS);
    await chrome.storage.local.set({ suggestions: trimmed });
    await chrome.runtime.sendMessage({ type: 'suggestions-sync' }).catch(() => {});
    return async () => {
      const cur = (await chrome.storage.local.get({ suggestions: [] })).suggestions || [];
      const next = prev
        ? cur.map((x) => (x.id === entry.id ? prev : x))
        : cur.filter((x) => x.id !== entry.id);
      await chrome.storage.local.set({ suggestions: next });
      await chrome.runtime.sendMessage({ type: 'suggestions-sync' }).catch(() => {});
    };
  }

  function openModal({ en, badEs, defaultMode, host, toast }) {
    document.getElementById('punch-suggest-modal')?.remove();
    const el = document.createElement('div');
    el.id = 'punch-suggest-modal';
    el.setAttribute('data-punch-skip', '');
    const root = el.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
      .backdrop { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0,0,0,.45);
        display: flex; align-items: center; justify-content: center; padding: 16px;
        font: 14px/1.4 system-ui, -apple-system, sans-serif; }
      .card { width: 100%; max-width: 440px; background: #fff; color: #202124; border-radius: 12px;
        box-shadow: 0 12px 36px rgba(0,0,0,.35); padding: 18px; box-sizing: border-box; }
      h2 { margin: 0 0 4px; font-size: 16px; font-weight: 600; }
      .sub { margin: 0 0 14px; font-size: 12px; color: #5f6368; }
      label.fld { display: block; margin-bottom: 10px; font-size: 12px; font-weight: 600; color: #3c4043; }
      input[type=text], select { width: 100%; box-sizing: border-box; margin-top: 4px; padding: 8px 10px;
        border: 1px solid #dadce0; border-radius: 6px; font: 14px system-ui, sans-serif;
        background: #fff; color: #202124; }
      input[type=text]:focus, select:focus { outline: 2px solid #1a73e8; border-color: transparent; }
      .bad { margin: -4px 0 12px; font-size: 12px; color: #5f6368; background: #f8f9fa;
        padding: 6px 8px; border-radius: 6px; word-break: break-word; }
      .chk { display: flex; gap: 8px; align-items: flex-start; margin: 8px 0; font-size: 13px;
        color: #3c4043; cursor: pointer; }
      .chk input { margin-top: 2px; }
      .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
      button { border: 0; border-radius: 6px; padding: 8px 14px; font: 600 13px system-ui, sans-serif; cursor: pointer; }
      .cancel { background: #f1f3f4; color: #3c4043; }
      .save { background: #1a73e8; color: #fff; }
      .err { color: #c5221f; font-size: 12px; margin: 6px 0 0; min-height: 16px; }
      @media (prefers-color-scheme: dark) {
        .card { background: #202124; color: #e8eaed; border: 1px solid #3c4043; }
        .sub, .bad { color: #9aa0a6; }
        .bad { background: #292a2d; }
        label.fld, .chk { color: #e8eaed; }
        input[type=text], select { background: #292a2d; color: #e8eaed; border-color: #5f6368; }
        .cancel { background: #3c4043; color: #e8eaed; }
      }
    `;

    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop';
    const card = document.createElement('form');
    card.className = 'card';

    const h2 = document.createElement('h2');
    h2.textContent = 'Sugerir mejor traducción';
    const sub = document.createElement('p');
    sub.className = 'sub';
    sub.textContent = 'Punch va a usar tu corrección automáticamente en situaciones parecidas.';

    const enLbl = document.createElement('label');
    enLbl.className = 'fld';
    enLbl.textContent = 'Texto original en inglés (disparador)';
    const enInput = document.createElement('input');
    enInput.type = 'text';
    enInput.value = en;
    enInput.required = true;
    enLbl.append(enInput);

    const badBox = document.createElement('div');
    badBox.className = 'bad';
    badBox.textContent = 'Traducción actual: ' + badEs;

    const esLbl = document.createElement('label');
    esLbl.className = 'fld';
    esLbl.textContent = 'Tu traducción en español';
    const esInput = document.createElement('input');
    esInput.type = 'text';
    esInput.value = badEs;
    esInput.placeholder = 'Escribí cómo debería traducirse…';
    esInput.required = true;
    esLbl.append(esInput);

    const modeLbl = document.createElement('label');
    modeLbl.className = 'fld';
    modeLbl.textContent = 'Cómo aplicarla';
    const modeSel = document.createElement('select');
    for (const [val, txt] of [
      ['phrase', 'Cada vez que aparezca esta frase/término (recomendado)'],
      ['similar', 'Frases con estructura parecida (mantiene números o IDs)'],
      ['exact', 'Solo cuando coincida la frase completa'],
    ]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = txt;
      modeSel.append(opt);
    }
    modeSel.value = defaultMode;
    modeLbl.append(modeSel);

    const fixChkLbl = document.createElement('label');
    fixChkLbl.className = 'chk';
    const fixChk = document.createElement('input');
    fixChk.type = 'checkbox';
    fixChk.checked = badEs.trim().split(/\s+/).length >= 2;
    const fixTxt = document.createElement('span');
    fixTxt.textContent = `También corregir "${badEs.slice(0, 45)}${badEs.length > 45 ? '…' : ''}" si aparece desde otra frase parecida`;
    fixChkLbl.append(fixChk, fixTxt);
    if (badEs.trim().length < 3) fixChkLbl.hidden = true;

    const siteChkLbl = document.createElement('label');
    siteChkLbl.className = 'chk';
    const siteChk = document.createElement('input');
    siteChk.type = 'checkbox';
    const siteTxt = document.createElement('span');
    siteTxt.textContent = `Aplicar solo en ${host} (si no, vale en todas las webs)`;
    siteChkLbl.append(siteChk, siteTxt);

    const err = document.createElement('p');
    err.className = 'err';

    const actions = document.createElement('div');
    actions.className = 'actions';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'cancel';
    cancelBtn.textContent = 'Cancelar';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'save';
    saveBtn.textContent = 'Guardar y aplicar';
    actions.append(cancelBtn, saveBtn);

    card.append(h2, sub, enLbl, badBox, esLbl, modeLbl, fixChkLbl, siteChkLbl, err, actions);
    backdrop.append(card);
    root.append(style, backdrop);
    (document.body || document.documentElement).append(el);

    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      el.remove();
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        close();
      }
    };
    document.addEventListener('keydown', onKey, true);

    cancelBtn.addEventListener('click', (ev) => {
      if (ev.isTrusted) close();
    });
    backdrop.addEventListener('click', (ev) => {
      if (ev.isTrusted && ev.target === backdrop) close();
    });
    card.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!ev.isTrusted) return;
      const cleanEn = enInput.value.trim();
      const cleanEs = esInput.value.trim();
      if (!cleanEn || !cleanEs) {
        err.textContent = 'Completá el texto en inglés y tu traducción en español.';
        return;
      }
      saveBtn.disabled = true;
      try {
        const entry = {
          id: makeId(),
          en: cleanEn,
          badEs: badEs.trim(),
          es: cleanEs,
          mode: modeSel.value,
          host: siteChk.checked ? host : null,
          fixSpanish: !fixChkLbl.hidden && fixChk.checked,
          enabled: true,
          createdAt: Date.now(),
        };
        const undo = await saveSuggestion(entry);
        close();
        toast(`Sugerencia aplicada: "${cleanEn.slice(0, 32)}" → "${cleanEs.slice(0, 32)}"`, [['Deshacer', undo]]);
      } catch (e) {
        saveBtn.disabled = false;
        err.textContent = 'No se pudo guardar: ' + (e?.message || e);
      }
    });

    esInput.focus();
    esInput.select();
  }

  self.PunchSuggest = {
    async run(picked, { host, toast }) {
      const joinedEn = picked.map((p) => p.original).join(' ').trim();
      const joinedEs = picked.map((p) => p.es).join(' ').trim();
      const allWhole = picked.every((p) => p.whole);

      let en = joinedEn;
      if (!allWhole && joinedEs.length <= 500) {
        const res = await chrome.runtime
          .sendMessage({ type: 'find-original', es: joinedEs, en: joinedEn })
          .catch(() => null);
        if (res?.ok && res.phrase) en = res.phrase;
      }
      const defaultMode = allWhole && HAS_VARS.test(en) ? 'similar' : 'phrase';
      openModal({ en, badEs: joinedEs, defaultMode, host, toast });
    },
  };
})();
