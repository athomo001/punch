# Política de privacidad de Punch

*Última actualización: 11 de diciembre de 2026*

Punch no tiene servidores, cuentas ni analíticas. Esto es todo lo que pasa con tus datos.

## Qué se envía y a quién

- **Texto de las páginas que traducís.** Cuando encendés la traducción en una pestaña, o en un sitio marcado con "Traducir siempre", el texto visible de esa página se envía a **Google Translate** para traducirlo. Si cargaste tu propia clave, va a **Google Cloud Translation**. Se aplican las políticas de privacidad de Google.
- **Punch Live:** el texto en inglés de los Subtítulos en directo de Windows se envía a Google Translate. **El audio no se envía**: lo convierte a texto Windows, en tu equipo.

Punch **no** envía datos a ningún otro lugar, ni al autor del proyecto.

## Qué se guarda en tu equipo

En el almacenamiento local del navegador (`chrome.storage`):
- tus ajustes (modo Técnico/Literal, subtítulos, diagnóstico);
- los sitios de "Traducir siempre";
- "Mis términos";
- la clave de Google Cloud, si la cargaste;
- el **registro de diagnóstico**: hasta 100 páginas que tradujiste o marcaste. Guarda la dirección sin parámetros, cuánto se tradujo, la tecnología detectada y, si lo permitís, muestras cortas de texto sin traducir, con números y emails enmascarados. Se puede desactivar, descargar o borrar desde el popup.

Punch Live guarda su configuración en `%APPDATA%\PunchLive\config.json`. Las transcripciones solo se guardan si las guardás vos desde el menú.

## Recomendaciones

- No traduzcas páginas con información confidencial (bancos, correo, documentos internos).
- Si compartís el registro de diagnóstico en un issue, revisalo antes: contiene direcciones de páginas.

## Contacto

Preguntas sobre privacidad: abrí un [issue](https://github.com/athomo001/punch/issues), o un reporte privado desde la pestaña Security del repositorio.
