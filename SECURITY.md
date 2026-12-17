# Seguridad

## Reportar una vulnerabilidad

**No abras un issue público.** Usa el reporte privado de GitHub: pestaña **Security → Report a vulnerability** de este repositorio. Cuenta qué pasa, cómo reproducirlo y qué versión usas. La idea es responder dentro de los 7 días y publicar el arreglo en una versión nueva, con crédito para quien lo reportó si así lo quiere.

Solo se mantiene la última versión publicada.

## Revisión de seguridad (v1.4.0)

### Qué permisos usa la extensión y por qué

| Permiso | Para qué |
|---|---|
| `host_permissions: <all_urls>` | Leer y reemplazar el texto de las páginas que pedís traducir, incluidos los iframes de otros dominios (los cursos los usan mucho). |
| `scripting` | Inyectar el traductor en pestañas y frames que ya estaban abiertos antes de instalar o encender Punch. |
| `storage` | Guardar ajustes, sitios de "Traducir siempre", "Mis términos", las excepciones por sitio ("dejar en inglés"), la clave opcional de Google Cloud y el registro de diagnóstico local. |
| `contextMenus` | La opción "Punch: dejar en inglés" del clic derecho sobre texto seleccionado. |
| Content script en el mundo `MAIN` (`page-hook.js`) | Detectar componentes que crean Shadow DOM tarde. Solo agrega un atributo marcador: no lee ni envía datos. |

Conexiones de red: solo `translate.googleapis.com` (gratuito) o `translation.googleapis.com` (con clave), siempre por HTTPS. No hay código remoto, `eval` ni analíticas.

### Modelo de amenazas y cómo se cubre

| Riesgo | Mitigación |
|---|---|
| **Inyección de HTML/scripts** a través de la traducción (una traducción maliciosa o con `<script>`) | Las traducciones se escriben solo como texto (`nodeValue`, `setAttribute`), nunca como HTML. En modo Técnico, el HTML de marcado que va a Google se escapa antes de enviarse, y la respuesta se limpia de etiquetas y se decodifica a texto plano. Los subtítulos se crean como `VTTCue`, que no ejecuta HTML. |
| **Una página maliciosa intenta controlar la extensión** | Los mensajes solo se aceptan de la propia extensión (`sender.id`). Las órdenes que cambian estado o exportan datos (encender la traducción en una pestaña, marcar, exportar o borrar el registro, cambiar de modo) **solo se aceptan desde el popup**, nunca desde un content script. Los pedidos de traducción se validan: máximo 200 textos de hasta 5000 caracteres. |
| **Una página intenta deshacer o crear excepciones** ("dejar en inglés") | Solo se crean desde el menú del clic derecho, que es parte del navegador y la página no puede activarlo. El aviso con **Deshacer** vive en un Shadow DOM cerrado y solo acepta clics reales (`isTrusted`). El texto del aviso se escribe como texto, nunca como HTML. |
| **Bloqueo de la página por expresiones regulares** (ReDoS) con textos enormes | Los textos se recortan antes de aplicar expresiones en el diagnóstico. Las expresiones del glosario no tienen cuantificadores anidados ambiguos, y los términos de "Mis términos" se escapan antes de armar la expresión. |
| **Bucles infinitos** con páginas que revierten el texto | Después de 5 reversiones del mismo nodo, Punch deja de insistir. |
| **Fuga de datos** | El texto que se traduce va a Google (necesario para traducir; está avisado en el README y en [PRIVACY.md](PRIVACY.md)). El registro de diagnóstico es local, guarda URLs sin `?query` ni `#hash`, y enmascara números y emails en las muestras de texto (también se puede desactivar). |
| **Clave de Google Cloud** | Se guarda en `chrome.storage.local`, igual que en cualquier extensión, sin cifrar en disco. Viaja en un header y no en la URL, para que no quede en logs. Recomendación: **restringí la clave** en Google Cloud Console a la API Cloud Translation, y poné un presupuesto o alerta. |

### Punch Live

| Riesgo | Mitigación |
|---|---|
| Ejecución de scripts | `Punch.exe` y `Punch Live.cmd` ejecutan **solo** `punch-live.ps1` de su misma carpeta, con la política `Bypass` limitada a ese proceso. Quien pueda modificar esa carpeta podría cambiar el script, como con cualquier programa portable: guardala en una carpeta tuya. |
| Ejecutables | El repo no incluye binarios. `Punch.exe` es un lanzador opcional que cada uno compila desde el código (`build-punch-exe.ps1`). `Punch Live.cmd` hace lo mismo con PowerShell. |
| Teclas simuladas | Solo si Windows no abre Subtítulos en directo, Punch simula una vez **Win+Ctrl+L**. No registra ni lee el teclado. |
| Datos | Lee el texto de la ventana de Subtítulos en directo (UI Automation) y lo envía a Google Translate por HTTPS. El audio lo procesa Windows en el equipo. Las transcripciones solo se guardan si lo pedís desde el menú. |
| Glosario | `glosario.txt` se lee como texto y cada término se escapa antes de usarse como expresión regular. |

### Cadena de publicación

- La CI y la publicación corren en GitHub Actions con permisos mínimos: `contents: read` en la CI, y `contents: write` solo en el workflow de publicación.
- Los parámetros del workflow se pasan como variables de entorno, nunca interpolados en los comandos.
- Los secretos de firma de Firefox (`AMO_JWT_*`) solo se exponen en el paso que firma.
- Cada Release publica solo la extensión (Chrome y Firefox) e incluye `SHA256SUMS.txt`. Los `.zip` son reproducibles: el mismo código genera los mismos bytes.
- Dependabot mantiene al día las Actions. Pendiente recomendado: fijarlas por hash de commit (hoy usan etiquetas de versión, como `@v7`).
