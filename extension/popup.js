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
  const auto = document.getElementById('auto');
  const key = document.getElementById('key');
  const err = document.getElementById('error');

  let host = '';
  try { host = new URL(tab.url).hostname; } catch {}
  document.getElementById('host').textContent = host;

  const restricted = !/^(https?|file):/.test(tab.url || '');
  await setupDiagnostics(tab, restricted);

  // Chrome no deja tocar chrome://, la Web Store, etc.
  if (restricted) {
    btn.disabled = true;
    auto.disabled = true;
    btn.textContent = 'Esta página no se puede traducir';
    return;
  }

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
  // Se guarda mientras escribís (si cerrás el popup sin tocar el botón, no se pierde nada).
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
