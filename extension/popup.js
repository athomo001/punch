// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// ---------- Permiso de acceso a las páginas ----------
// Chrome lo otorga al instalar. Firefox (MV3) puede dejarlo pendiente: sin él no se traduce nada.
(async () => {
  const ALL = { origins: ['<all_urls>'] };
  if (!chrome.permissions?.contains || (await chrome.permissions.contains(ALL))) return;
  const box = document.getElementById('permBox');
  box.hidden = false;
  document.getElementById('perm').onclick = async () => {
    if (await chrome.permissions.request(ALL)) box.hidden = true; // necesita el clic: por eso es un botón
  };
})();

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const btn = document.getElementById('toggle');
  const ttsStart = document.getElementById('ttsStart');
  const ttsStop = document.getElementById('ttsStop');
  const auto = document.getElementById('auto');
  const key = document.getElementById('key');
  const err = document.getElementById('error');

  let host = '';
  try { host = new URL(tab.url).hostname; } catch {}
  document.getElementById('host').textContent = host;

  const restricted = !/^(https?|file):/.test(tab.url || '');
  await setupDiagnostics(tab, restricted);
  await setupSuggestions();

  // Chrome no deja tocar chrome://, la Web Store, etc.
  if (restricted) {
    btn.disabled = true;
    ttsStart.disabled = true;
    ttsStop.disabled = true;
    auto.disabled = true;
    btn.textContent = 'Esta página no se puede traducir';
    return;
  }

  ttsStart.onclick = async () => {
    await chrome.runtime.sendMessage({ type: 'tts-start', tabId: tab.id }).catch(() => {});
    window.close();
  };
  ttsStop.onclick = () => chrome.runtime.sendMessage({ type: 'tts-stop', tabId: tab.id }).catch(() => {});

  const k = 'tab:' + tab.id;
  const session = await chrome.storage.session.get([k, 'lastError']);
  let on = !!session[k];
  if (session.lastError) err.textContent = '⚠ ' + session.lastError;

  const { autoSites, apiKey } = await chrome.storage.local.get({ autoSites: [], apiKey: '' });
  auto.checked = autoSites.includes(host);
  key.value = apiKey;

  const render = () => {
    btn.textContent = on ? 'Mostrar original (inglés)' : 'Traducir esta pestaña';
    btn.classList.toggle('on', on);
  };
  render();

  async function setOn(next) {
    btn.disabled = true;
    const res = await chrome.runtime.sendMessage({ type: 'set', tabId: tab.id, on: next }).catch((e) => ({ error: e.message }));
    btn.disabled = false;
    if (res?.ok) {
      on = next;
      err.textContent = '';
    } else err.textContent = '⚠ ' + (res?.error || 'no se pudo cambiar');
    render();
  }

  btn.onclick = () => setOn(!on);

  auto.onchange = async () => {
    const { autoSites } = await chrome.storage.local.get({ autoSites: [] });
    const set = new Set(autoSites);
    auto.checked ? set.add(host) : set.delete(host);
    await chrome.storage.local.set({ autoSites: [...set] });
    if (auto.checked && !on) setOn(true);
  };

  key.onchange = () => chrome.storage.local.set({ apiKey: key.value.trim() });

  // Excepciones de este sitio (seleccionar texto -> clic derecho -> "Punch: dejar en inglés").
  const box = document.getElementById('rulesBox');
  const showRules = async () => {
    const { siteRules } = await chrome.storage.local.get({ siteRules: {} });
    const n = (siteRules[host] || []).length;
    box.hidden = !n;
    document.getElementById('rulesCount').textContent = n === 1 ? '1 texto' : `${n} textos`;
  };
  await showRules();
  document.getElementById('rulesClear').onclick = async () => {
    const { siteRules } = await chrome.storage.local.get({ siteRules: {} });
    delete siteRules[host];
    await chrome.storage.local.set({ siteRules }); // las pestañas de este sitio se re-traducen solas
    await showRules();
  };
})();

// ---------- Subtítulos ----------
(async () => {
  const box = document.getElementById('subs');
  box.checked = (await chrome.storage.local.get({ subsEnabled: true })).subsEnabled;
  box.onchange = () => chrome.storage.local.set({ subsEnabled: box.checked }); // aplica al próximo encendido
})();

// ---------- Palabras técnicas (modo Técnico / Literal y "Mis términos") ----------
(async () => {
  const radios = document.querySelectorAll('input[name=termMode]');
  const terms = document.getElementById('terms');
  const count = document.getElementById('termsCount');
  const save = document.getElementById('saveTerms');
  const { termMode, customTerms } = await chrome.storage.local.get({ termMode: 'tecnico', customTerms: '' });
  radios.forEach((r) => (r.checked = r.value === termMode));
  terms.value = customTerms;
  const refresh = () => {
    const n = terms.value.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).length;
    count.textContent = n ? `(${n})` : '';
  };
  refresh();
  const retranslate = () => chrome.runtime.sendMessage({ type: 'terms-changed' }).catch(() => {});
  radios.forEach((r) =>
    (r.onchange = async () => {
      await chrome.storage.local.set({ termMode: r.value });
      retranslate();
    })
  );
  // Se guarda mientras escribes (si cierras el popup sin tocar el botón, no se pierde nada).
  // El botón además re-traduce las pestañas abiertas con los términos nuevos.
  let saveTimer = null;
  const store = () => {
    clearTimeout(saveTimer);
    return chrome.storage.local.set({ customTerms: terms.value });
  };
  terms.oninput = () => {
    refresh();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(store, 400);
  };
  save.onclick = async () => {
    await store();
    await retranslate();
    save.textContent = '✓ Guardado';
    setTimeout(() => (save.textContent = 'Guardar y volver a traducir'), 1500);
  };
})();

// ---------- Diagnóstico ----------
async function setupDiagnostics(tab, restricted) {
  const $ = (id) => document.getElementById(id);
  const msg = (t) => ($('diagMsg').textContent = t);

  const refreshCount = async () => {
    const { diagnostics } = await chrome.storage.local.get({ diagnostics: { pages: {} } });
    const n = Object.keys(diagnostics.pages).length;
    $('diagCount').textContent = n ? `(${n} página${n === 1 ? '' : 's'})` : '';
  };
  await refreshCount();

  const s = await chrome.storage.local.get({ diagEnabled: true, diagSamples: true });
  $('diagEnabled').checked = s.diagEnabled;
  $('diagSamples').checked = s.diagSamples;
  $('diagEnabled').onchange = (e) => chrome.storage.local.set({ diagEnabled: e.target.checked });
  $('diagSamples').onchange = (e) => chrome.storage.local.set({ diagSamples: e.target.checked });

  $('flag').disabled = restricted;
  $('flag').onclick = async () => {
    await chrome.runtime.sendMessage({ type: 'flag', tabId: tab.id });
    msg('Midiendo la página…');
    setTimeout(async () => {
      await refreshCount();
      msg('Listo: página marcada en el registro.');
    }, 1500);
  };

  $('download').onclick = async () => {
    const res = await chrome.runtime.sendMessage({ type: 'diag-export' });
    if (!res?.ok) return msg('⚠ ' + (res?.error || 'no se pudo exportar'));
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `punch-diagnostico-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    msg('Descargado en tu carpeta de Descargas.');
  };

  $('clear').onclick = async () => {
    await chrome.runtime.sendMessage({ type: 'diag-clear' });
    await refreshCount();
    msg('Registro borrado.');
  };
}

// ---------- Sugerencias de traducción ----------
async function setupSuggestions() {
  const $ = (id) => document.getElementById(id);
  const modeLabel = { phrase: 'frase', similar: 'parecida', exact: 'exacta' };

  const notifyChanged = () => chrome.runtime.sendMessage({ type: 'suggestions-changed' }).catch(() => {});

  const render = async () => {
    const { suggestions } = await chrome.storage.local.get({ suggestions: [] });
    const list = Array.isArray(suggestions) ? suggestions : [];
    $('sugCount').textContent = list.length ? `(${list.length})` : '';
    $('sugClear').hidden = !list.length;
    const box = $('sugList');
    box.textContent = '';

    for (const s of [...list].reverse()) {
      const row = document.createElement('div');
      row.className = 'sug-item';

      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = s.enabled !== false;
      chk.onchange = async () => {
        const cur = (await chrome.storage.local.get({ suggestions: [] })).suggestions || [];
        const next = cur.map((x) => (x.id === s.id ? { ...x, enabled: chk.checked } : x));
        await chrome.storage.local.set({ suggestions: next });
        notifyChanged();
      };

      const lbl = document.createElement('label');
      const main = document.createElement('span');
      main.textContent = `${s.en} → ${s.es}`;
      const meta = document.createElement('span');
      meta.className = 'meta';
      const tags = [modeLabel[s.mode || 'phrase'] || 'frase', s.host ? s.host : 'todas las webs'];
      if (s.fixSpanish) tags.push('+ES');
      meta.textContent = tags.join(' · ');
      lbl.append(main, meta);

      const del = document.createElement('button');
      del.className = 'sug-del';
      del.textContent = '✕';
      del.title = 'Eliminar sugerencia';
      del.onclick = async () => {
        const cur = (await chrome.storage.local.get({ suggestions: [] })).suggestions || [];
        await chrome.storage.local.set({ suggestions: cur.filter((x) => x.id !== s.id) });
        await render();
        notifyChanged();
      };

      row.append(chk, lbl, del);
      box.append(row);
    }
  };

  $('sugAdd').onclick = async () => {
    const en = $('sugEn').value.trim();
    const es = $('sugEs').value.trim();
    if (!en || !es) return;
    const { suggestions } = await chrome.storage.local.get({ suggestions: [] });
    const list = Array.isArray(suggestions) ? [...suggestions] : [];
    list.push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      en,
      badEs: '',
      es,
      mode: $('sugMode').value,
      host: null,
      fixSpanish: false,
      enabled: true,
      createdAt: Date.now(),
    });
    await chrome.storage.local.set({ suggestions: list.slice(-1000) });
    $('sugEn').value = '';
    $('sugEs').value = '';
    await render();
    notifyChanged();
  };

  $('sugClear').onclick = async () => {
    await chrome.storage.local.set({ suggestions: [] });
    await render();
    notifyChanged();
  };

  await render();
}
