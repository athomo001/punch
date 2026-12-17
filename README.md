<p align="center">
  <img src="docs/logo.svg" alt="Punch: páginas y videos técnicos, del inglés al español" width="820">
</p>

<p align="center">
  <a href="https://github.com/athomo001/punch/releases/latest"><img alt="Última versión" src="https://img.shields.io/github/v/release/athomo001/punch?label=versi%C3%B3n&color=ef3340"></a>
  <a href="https://github.com/athomo001/punch/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/athomo001/punch/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="Licencia GNU AGPL-3.0" src="https://img.shields.io/badge/licencia-AGPL--3.0-blue"></a>
  <a href="https://github.com/sponsors/athomo001"><img alt="Apoyar en GitHub Sponsors" src="https://img.shields.io/badge/Sponsor-%E2%9D%A4-ea4aaa?logo=githubsponsors&logoColor=white"></a>
</p>

**Punch** traduce del inglés al español las páginas web y los videos que el traductor del navegador deja a medias. Está pensado sobre todo para **cursos y documentación de informática**, donde las palabras técnicas se quedan en inglés en lugar de convertirse en cosas como "libro de jugadas".

Tiene dos partes:

| | Qué es | Dónde funciona |
|---|---|---|
| 🧩 **Extensión Punch** | Traduce la página completa: texto dinámico, iframes, Shadow DOM y subtítulos de video. | Chrome, Edge, Brave, Firefox |
| 🎙️ **Punch Live** | Una barra flotante con subtítulos en español de **cualquier audio** de la PC, aunque el video no traiga subtítulos. | Windows 11 |

## ¿Por qué se creó?

Punch nació estudiando cursos técnicos en inglés en plataformas de e-learning, de ciberseguridad, redes y DevOps. Ahí aparecieron tres problemas que el traductor del navegador no resolvía:

1. **Quedaban partes sin traducir.** Los cursos se arman con iframes de otro dominio, componentes con Shadow DOM y texto que la página cambia todo el tiempo. Además, muchas plataformas marcan su contenido con `translate="no"`, y el traductor integrado lo respeta.
2. **La jerga técnica se traducía mal y se volvía ilegible.** "Run the playbook to deploy the pipeline" salía como "Ejecute el libro de jugadas para implementar la tubería". Quien trabaja en informática dice *playbook*, *pipeline*, *endpoint* y *payload*. Traducirlas complica la lectura.
3. **Los videos no traían subtítulos en español**, y muchos ni siquiera traían subtítulos en inglés.

## Qué soluciona

- **Traduce lo que el navegador no traduce:** contenido que aparece después de cargar, iframes (incluso de otros dominios), Shadow DOM abierto y cerrado, y atributos como `title`, `alt` y `placeholder`. Ignora a propósito `translate="no"`.
- **Modo Técnico:** unos 350 términos de DevOps, redes y ciberseguridad, nombres de productos y fragmentos que parecen código quedan en inglés. Ejemplo: *"Utilice playbooks de Cortex XSOAR para… enriquecer la payload desde cada endpoint"*. Si prefieres traducir todo, está el **modo Literal**.
- **Mis términos:** agregas tus propias palabras, para que queden en inglés (`runbook`) o se traduzcan siempre igual (`deployment = despliegue`).
- **Tú decides qué queda en inglés:** selecciona algo traducido → clic derecho → **"Punch: dejar en inglés"**. Vuelve al inglés solo **ese texto en ese sitio**: un botón como "Ignore outputs", o una palabra dentro de una frase. Las demás apariciones se siguen traduciendo, y Punch lo recuerda la próxima vez.
- **Sugerencias de traducción:** selecciona un texto mal traducido → clic derecho → **"Punch: sugerir traducción"** para corregir términos, frases o estructuras parecidas automáticamente en todas las webs.
- **Lectura en voz alta:** selecciona un texto → clic derecho → **"Punch: leer desde aquí"** (o `Alt+L`) para empezar ahí y seguir leyendo por toda la página.
- **Subtítulos de video:** agrega una pista "Español (Punch)" a los videos HTML5 que traen subtítulos en inglés.
- **Punch Live:** para videos sin subtítulos, reuniones o webinars. Usa los *Subtítulos en directo* de Windows para pasar el audio a texto y lo muestra traducido en una barra que se puede mover y agrandar. Las palabras aparecen letra por letra y deja ver las frases anteriores.
- **Diagnóstico local:** registra qué partes de una página no se pudieron traducir, para mejorar Punch. El registro no sale de tu PC.

## Webs de cursos donde el traductor del navegador falla (y Punch sí funciona)

Muchas plataformas de capacitación técnica arman sus lecciones de forma que el traductor integrado de Chrome/Edge solo traduce el menú exterior y deja el curso en inglés (o lo rompe). Punch está pensado justamente para esos casos:

| Tipo de plataforma / curso | Por qué falla el traductor común | Cómo lo resuelve Punch |
|---|---|---|
| **Docebo** (p. ej. portales como *Palo Alto Networks Beacon*) | Usa **Angular**, **Shadow DOM** (incluso cerrado), iframes y editores de código (**Monaco**) que se rompen si se traducen. | Entra en Shadow DOM abierto/cerrado, observa cambios dinámicos de Angular y saltea a propósito `.monaco-editor`. |
| **Cursos con lanzador SCORM / xAPI** (LMS corporativos, Moodle, Canvas, etc.) | Abren cada módulo dentro de un `<iframe>` de otro dominio o ruta aislada que el traductor del navegador ignora. | Se inyecta en todos los frames (`all_frames: true`) y coordina los iframes desde el service worker. |
| **Articulate Rise 360** y **Articulate Storyline** | Mezclan iframes, contenido dinámico al pasar de diapositiva y etiquetas `translate="no"` / `notranslate`. | Ignora `translate="no"` y retraduce cada bloque nuevo en cuanto aparece en el DOM. |
| **Adobe Captivate, iSpring, Adapt, H5P y Lectora** | Generan actividades, cuestionarios y tarjetas que reemplazan texto en vivo dentro de contenedores o iframes. | Usa `MutationObserver` en cada frame y Shadow Root para traducir las preguntas y opciones nuevas al instante. |
| **Plataformas en Angular / React / Vue y Web Components** | Renderizan texto tarde o reescriben el DOM constantemente al hacer clic o cambiar de pestaña. | Mantiene caché por frase para retraducir al instante cuando el framework actualiza el texto. |
| **Videos técnicos con o sin subtítulos** | Los reproductores con pistas en inglés no traen español, o directamente no tienen subtítulos. | Agrega la pista **Español (Punch)** en `<video>` HTML5 con pistas en inglés; si no hay subtítulos, **Punch Live** traduce el audio en vivo. |

> **Aclaración:** si un curso exportó las diapositivas como **imágenes**, **`<canvas>`** o **PDF incrustado** (sin texto real en el HTML), ningún traductor de página puede leer ese texto; en esos casos puedes apoyarte en **Punch Live** para traducir el audio del instructor.

## Instalación

Descarga los archivos desde la **[última versión](https://github.com/athomo001/punch/releases/latest)**.

### Chrome / Edge / Brave
1. Descarga `punch-chrome-vX.Y.Z.zip` y descomprímelo en una carpeta que no vayas a borrar.
2. Abre `chrome://extensions` (o `edge://extensions`) y activa el **Modo de desarrollador**.
3. Haz clic en **Cargar descomprimida** y elige la carpeta.

### Firefox (140 o más nuevo)
- Si la versión trae `punch-firefox-vX.Y.Z.xpi` (firmado por Mozilla), ábrelo con Firefox y acepta la instalación.
- Si solo trae el `.zip`, puedes probarlo temporalmente en `about:debugging` → **Este Firefox** → **Cargar complemento temporal**. Se borra al cerrar Firefox.
- Si el popup dice que falta permiso, haz clic en **Dar permiso**.

### Punch Live (Windows 11)
Punch Live no viene en la Release: se usa directo desde el repo.
1. Descarga el repo: botón verde **Code → Download ZIP**.
2. Descomprímelo y entra a la carpeta **`punch-live`**.
3. Abre **`Punch Live.cmd`**.

La guía completa está en **[punch-live/README.md](punch-live/README.md)**.

## Uso rápido

- Clic en el ícono de Punch → **Traducir esta pestaña**, o **Alt+T**. Para volver al inglés, otra vez lo mismo.
- **Traducir siempre (sitio)**: traduce ese sitio cada vez que lo abres.
- **Palabras técnicas**: elige entre **Técnico** y **Literal**.
- **Mis términos**: una palabra por línea, por ejemplo `runbook` o `deployment = despliegue`. Vale en todos los sitios.
- **Clic derecho → "Punch: dejar en inglés"** sobre un texto traducido: lo deja en inglés solo en ese lugar del sitio, con **Deshacer** en el aviso. El popup muestra cuántas excepciones tiene el sitio y permite borrarlas.
- **Clic derecho → "Punch: sugerir traducción"**: corrige traducciones erróneas para que se apliquen automáticamente en situaciones parecidas.
- **Clic derecho → "Punch: leer desde aquí"** (o **Alt+L**): lee en voz alta desde el texto seleccionado y continúa por toda la página.
- **Clave de Google Cloud** (opcional): si traduces mucho, usa la API oficial de Cloud Translation. Es más estable y tiene menos límites.

## Límites

Antes de usarlo, conviene saber qué **no** hace:

- **Depende de Google Translate.** Sin clave propia, usa el servicio gratuito y no oficial de Google, que puede limitar las peticiones, fallar o cambiar sin aviso. Para uso intensivo, conviene la clave de Cloud Translation.
- **Solo traduce de inglés a español.**
- **Es traducción automática.** Puede haber errores, y en modo Técnico el resultado a veces queda en "spanglish" ("la payload"). El glosario usa reglas simples y puede dejar en inglés alguna palabra común o traducir un término que querías conservar. Lo ajustas con **Mis términos** o **Sugerencias de traducción**.
- **No traduce:** texto dentro de imágenes, `<canvas>` o PDFs incrustados; texto quemado en el video; ni bloques de código (`<code>`, `<pre>`, editores como Monaco), que se saltean a propósito.
- **Algunas páginas pelean:** si una página vuelve a poner el inglés una y otra vez, Punch deja de insistir después de 5 intentos para no trabarla.
- **Páginas protegidas:** el navegador no deja tocar páginas internas (`chrome://`, `about:`), la Chrome Web Store ni addons.mozilla.org.
- **Subtítulos de la extensión:** solo para videos HTML5 que ya traen subtítulos en inglés como pistas de texto. Para todo lo demás, Punch Live.
- **Punch Live:**
  - Solo funciona en Windows 11 22H2 o más nuevo.
  - Depende de Subtítulos en directo de Windows, así que la calidad depende de cómo se escuche el audio.
  - Va 1 o 2 segundos atrasado.
  - Windows puede mostrar una advertencia la primera vez que abres `Punch Live.cmd`, porque es un script descargado de internet.
- **"Dejar en inglés" sobre un pedazo de frase:** Punch retraduce lo que seleccionaste para encontrar las palabras originales. Si no las encuentra, ofrece dejar toda la frase en inglés. Las excepciones son por sitio y se guardan solo en ese navegador.
- **Firefox:** está menos probado que Chrome.

## Privacidad

- El **texto** de las páginas que traduces, y en Punch Live el texto de los subtítulos, se envía a **Google Translate** para traducirlo. Si cargaste una clave, va a Google Cloud Translation.
- **No traduzcas páginas con información confidencial** (bancos, correo, documentos internos de tu trabajo), sobre todo con "Traducir siempre". Punch solo traduce cuando se lo pides.
- El **audio** nunca sale del PC: el reconocimiento de voz lo hace Windows en tu equipo.
- No hay analíticas, cuentas ni servidores de Punch. Los ajustes y el registro de diagnóstico se guardan solo en tu navegador.

Detalle completo en **[PRIVACY.md](PRIVACY.md)**.

## Seguridad

Para reportar una vulnerabilidad, revisa **[SECURITY.md](SECURITY.md)**. Ahí también está la revisión de seguridad: qué permisos usa Punch y por qué.

## Desarrollo

```
extension/      la extensión (Manifest V3); se carga tal cual en chrome://extensions
punch-live/     Punch Live (PowerShell + WinForms) y el compilador de su lanzador Punch.exe
scripts/        check.mjs (verificaciones) · build.mjs (paquetes) · version.mjs (versionado)
.github/        CI, publicación automática y patrocinio
```

Requiere **Node 22+**, sin dependencias:

```bash
node scripts/check.mjs     # sintaxis, manifest y pruebas del glosario
node scripts/build.mjs     # genera dist/: zips para Chrome y Firefox + SHA256SUMS.txt
```

`Punch.exe` es opcional: un lanzador para que Punch Live aparezca con su nombre y su ícono en el Administrador de tareas. Se compila en Windows, con Windows PowerShell 5.1:

```powershell
powershell -ExecutionPolicy Bypass -File punch-live/build-punch-exe.ps1
```

### Ramas y versiones (automático)

| Rama | Cada push publica | Ejemplo |
|---|---|---|
| `develop` | sube el último número (*patch*), como *pre-release* | 1.4.0 → 1.4.1 → 1.4.2 |
| `main` | sube el del medio (*minor*), como la última versión estable | 1.4.2 → 1.5.0 |

- Se trabaja en `develop`. Cuando algo está listo para todos, se mergea a `main`.
- El número sale del **tag más alto** que exista, sin importar la rama, así nunca se repite. El workflow crea el tag `vX.Y.Z` y la Release con la extensión para **Chrome** y **Firefox**, sus SHA-256 y notas automáticas (commits y PRs desde la versión anterior). No hace commits: la versión se escribe solo dentro del paquete.
- **No publica** si el push solo cambia documentación (`*.md`, `docs/`) o si el mensaje del commit incluye `[skip release]`.
- **Pasar a 2.0.0** es a mano: **Actions → Publicar versión → Run workflow → `major`**.
- [CHANGELOG.md](CHANGELOG.md) es opcional, para resumir los cambios importantes.

Para que la versión de Firefox salga **firmada**, agrega los secretos `AMO_JWT_ISSUER` y `AMO_JWT_SECRET` del repo. Las claves se obtienen en [addons.mozilla.org](https://addons.mozilla.org/developers/addon/api/key/).

## Apoyar el proyecto

Si Punch te ahorra horas de curso, puedes apoyarlo en **[GitHub Sponsors](https://github.com/athomo001/punch)** 💖. También ayuda mucho reportar páginas que no se traducen bien: usa el botón **⚑ Esta página tiene partes sin traducir** del popup, descarga el registro y adjúntalo en un [issue](https://github.com/athomo001/punch/issues).

## Descargo de responsabilidad

- Punch se ofrece **"tal cual", sin garantías** de ningún tipo (ver [LICENSE](LICENSE)). Úsalo bajo tu propia responsabilidad.
- Las traducciones son automáticas y **pueden contener errores**. No te bases solo en ellas para decisiones importantes: configuraciones de seguridad o de producción, exámenes de certificación, ni temas legales o médicos. Ante la duda, revisa el texto original.
- Punch **no está afiliado, respaldado ni patrocinado** por Google, Microsoft, Mozilla, Palo Alto Networks ni ninguna otra empresa mencionada. Las marcas y nombres de productos que aparecen (también en el glosario) pertenecen a sus dueños y se usan solo para identificarlos.
- El uso del servicio gratuito de Google Translate queda sujeto a sus condiciones. Cada usuario es responsable de respetar las condiciones de uso y los derechos de autor de los sitios y cursos que traduce. Punch está pensado para uso personal: leer y entender contenido al que ya tienes acceso.

## Autor y licencia

Creado por **Athan Espinoza**.

[GNU AGPL-3.0](LICENSE) © 2026 Athan Espinoza
