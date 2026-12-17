# Punch Live: subtítulos en español para cualquier video

Punch Live pone una barra flotante con subtítulos **en español** sobre lo que estés mirando: cursos, videos de YouTube, reuniones, webinars. Sirve para cualquier audio en inglés que suene en la PC, aunque el video no traiga subtítulos.

Funciona así: Windows escucha el audio y lo pasa a texto en inglés (la función **Subtítulos en directo**), y Punch Live traduce ese texto al español en el momento.

## Qué necesitas

- **Windows 11** (versión 22H2 o más nueva), que es el que trae Subtítulos en directo.
- **Internet**, porque la traducción se hace con Google.
- Nada más: no hay que instalar nada.

## Cómo abrirlo

1. Entra a esta carpeta y haz doble clic en **`Punch Live.cmd`** (o en **`Punch.exe`**, si lo compilaste: ver al final).
2. Punch Live abre los Subtítulos en directo de Windows por sí solo. **No hace falta presionar Win+Ctrl+L**: si lo presionas con los subtítulos ya abiertos, los cierras.
3. Pon el video. Cuando se empieza a hablar, aparece la traducción.

### La primera vez

Windows muestra un aviso de privacidad y puede pedir que descargues el idioma inglés. Acepta el aviso y elige **Inglés (Estados Unidos)**. Es una sola vez. Mientras ese aviso esté abierto, Punch Live espera y no oculta la ventana de Windows.

## Cómo se lee la barra

```
Punch Live  ● escuchando                                   ← estado
Frases que ya terminaron, en gris (hasta 3 renglones)…     ← lo ya traducido
La frase que se está diciendo ahora, más grande            ← en vivo, letra por letra
```

- **Arriba, en gris**: las últimas frases ya terminadas. No cambian más.
- **Abajo, en blanco y más grande**: la frase que se está diciendo. Se va escribiendo letra por letra y se puede corregir sola mientras la persona sigue hablando.

Mensajes de estado que puedes ver:

| Estado | Qué significa |
|---|---|
| ● escuchando / ● traduciendo | Todo bien. |
| ● listo · esperando que se hable en inglés | Windows está listo pero todavía no se habla (o el video está en pausa). |
| ⚠ Google: … | Falló la traducción (sin internet o Google limitó las peticiones). Se recupera solo. |

## Controles

| Acción | Qué hace |
|---|---|
| Arrastrar desde el centro | Mover la barra |
| Arrastrar desde un borde o esquina | Agrandarla o achicarla (más alta = más renglones) |
| Rueda del mouse arriba / abajo | Ver frases anteriores (el texto se pone amarillo) / volver |
| **Esc** | Volver al vivo |
| Flechas ↑ ↓ | Igual que la rueda |
| **Ctrl + rueda** | Tamaño de la letra |
| **Shift + rueda** | Ancho de la barra |
| **Clic derecho** | Menú de opciones |

Punch Live recuerda dónde dejaste la barra, su tamaño y tus opciones para la próxima vez.

## Menú (clic derecho)

- **Ocultar subtítulos originales (inglés)**: esconde la ventana de Windows para que no tape. Viene activado.
- **Mostrar también el inglés (chico)**: agrega el texto original abajo, útil para aprender.
- **Texto centrado**: estilo cine. Si no, va alineado a la izquierda.
- **Escribir letra por letra**: si prefieres que la frase aparezca de golpe, desactívalo.
- **Fondo más transparente**.
- **Volver al vivo (Esc)**.
- **Guardar transcripción en Descargas** / **Copiar transcripción**: todo lo traducido, con la hora y el inglés original. Sirve como apunte de la clase.
- **Volver a la posición y tamaño iniciales**: por si la barra quedó en un lugar raro.
- **Reabrir los subtítulos de Windows (si se trabó)**: si dejó de aparecer texto.
- **Salir**: también cierra los Subtítulos de Windows si los abrió Punch Live.

## Palabras técnicas mal traducidas (glosario)

Google a veces traduce términos de informática de forma rara, por ejemplo "playbook" como "libro de jugadas". Eso se corrige en **`glosario.txt`**, que está en esta misma carpeta:

1. Ábrelo con el Bloc de notas.
2. Agrega una línea por palabra: **`traducción mala = como quieres que aparezca`**. Ejemplos:
   ```
   libro de jugadas = playbook
   canalización = pipeline
   guión = script
   ```
3. Guarda el archivo y **cierra y vuelve a abrir Punch Live**.

No importan las mayúsculas. Las líneas que empiezan con `#` se ignoran. Pon el plural antes o después, da igual: Punch Live prueba las frases más largas primero.

## Problemas comunes

**No aparece nada / se queda en "Abriendo Subtítulos en directo…"**
Si ves la ventana de Windows con un aviso, acéptalo y elige Inglés. Si no, usa clic derecho → **Reabrir los subtítulos de Windows**.

**Dice "esperando que se hable en inglés" pero el video está sonando**
Revisa que el audio salga por los altavoces o audífonos normales del PC. En la configuración de Subtítulos en directo (el engranaje en la ventana de Windows), el idioma tiene que ser Inglés.

**La traducción va atrasada**
Es normal un segundo o dos: primero Windows tiene que entender la frase y después se traduce. Las frases largas sin pausas tardan un poco más.

**Traduce mal un término técnico**
Agrégalo al glosario (ver arriba).

**La barra desapareció de la pantalla**
Cierra y abre Punch Live: si quedó fuera de la pantalla, vuelve sola al centro abajo.

**Dice "Punch Live ya está abierto"**
Ya hay uno abierto (quizás detrás de otra ventana). Búscalo en la barra de tareas.

## Privacidad

El texto en inglés de los subtítulos se manda a Google Translate para traducirlo. El audio no sale del PC: el reconocimiento de voz lo hace Windows en tu equipo. Las transcripciones solo se guardan si las guardas tú desde el menú.

---

*Para quien mantiene el programa:* `punch-live.ps1` es el programa. `Punch.exe` es un lanzador opcional que lo lee al arrancar: se compila con `powershell -ExecutionPolicy Bypass -File build-punch-exe.ps1` y solo hace falta repetirlo si cambia el lanzador.

---

Por **Athan Espinoza** · Licencia [GNU AGPL-3.0](../LICENSE) © 2026 Athan Espinoza.
