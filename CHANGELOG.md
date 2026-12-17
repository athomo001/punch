# Cambios

Todos los cambios importantes de Punch se anotan aquí. Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/); versiones con [SemVer](https://semver.org/lang/es/).

Cada Release de GitHub trae además notas automáticas con todos los commits. Aquí se resumen los cambios importantes.

## [Sin publicar]

### Agregado
- **Clic derecho → "Punch: dejar en inglés"** sobre un texto traducido: vuelve al inglés solo ese texto, en ese sitio (un botón como "Ignore outputs", o una palabra dentro de una frase), y lo recuerda. El aviso trae **Deshacer** y el popup permite borrar las excepciones del sitio. Funciona en los dos modos.
- Comandos y parámetros fuera de bloques de código ya no se traducen, en ningún modo: `!ad-get-user`, `name="John" attributes=displayname`, variables `${incident.id}` y `{{ user.name }}`. Antes salían cosas como `!ad-get-usuario` o `nombre="John" atributos=nombre para mostrar`.

## [1.4.0] - 2026-12-11

### Agregado
- **Modo Técnico / Literal** para la jerga de informática. En modo Técnico, unos 350 términos (playbook, pipeline, endpoint, payload, threat hunting…), nombres de productos (Elastic Beanstalk, GitHub Actions, WildFire…) y cosas que parecen código (`getUserName`, `--force`, rutas, archivos) quedan en inglés.
- **Mis términos**: palabras propias que no se traducen, o con la traducción que prefieras (`deployment = despliegue`), incluido el plural.
- Versión para **Firefox** (140 o más nuevo) y botón para dar permiso de acceso a las páginas si Firefox no lo otorgó.
- Punch Live: abre solo los Subtítulos en directo de Windows (no hace falta Win+Ctrl+L), efecto letra por letra, 3 renglones de lo ya traducido, frase en curso más grande, barra redimensionable con el mouse, opción "Reabrir los subtítulos de Windows".
- Empaquetado automático (`scripts/build.mjs`), versionado (`scripts/version.mjs`) y publicación con GitHub Actions: cada Release trae la extensión para Chrome y Firefox.

### Corregido
- Al cambiar de modo, las pestañas (también las apagadas) y los subtítulos de video se vuelven a traducir sin mezclar traducciones viejas.
- Punch Live se quedaba en "Listo para mostrar subtítulos…" y no traducía nada.
- Espacios y comillas mal puestos alrededor de los términos técnicos; símbolos raros en la respuesta de Google ya no hacen fallar un lote entero.
- Punch Live: fuga de recursos al cambiar el tamaño de letra y estilos visuales de Windows activados tarde.

### Seguridad
- Las órdenes que cambian estado o exportan el registro sólo se aceptan desde el popup, nunca desde una página.
- Se validan los pedidos de traducción (cantidad y largo de los textos).
- Expresiones regulares acotadas para que textos enormes de una página no congelen la extensión.

## [1.3.0] - 2026-12-10

### Agregado
- Primera versión: traducción de páginas inglés → español con contenido dinámico, iframes y Shadow DOM; subtítulos de video en español; registro de diagnóstico local; Punch Live.
