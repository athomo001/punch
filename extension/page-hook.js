// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// Corre en el "mundo" de la página, antes que sus scripts. Marca los elementos que crean
// Shadow DOM tarde (componentes que se cargan después), para que content.js los encuentre.
(() => {
  const orig = Element.prototype.attachShadow;
  if (!orig || orig.__trEs) return;
  const patched = function (init) {
    const root = orig.call(this, init);
    const host = this;
    // En microtarea: un custom element no puede tener atributos nuevos dentro de su constructor.
    queueMicrotask(() => {
      try { host.setAttribute('data-tr-es-shadow', ''); } catch {}
    });
    return root;
  };
  patched.__trEs = true;
  Element.prototype.attachShadow = patched;
})();
