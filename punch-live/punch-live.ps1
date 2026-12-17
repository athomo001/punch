# Punch Live — Copyright (C) 2026 Athan Espinoza
# SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
# Punch Live: subtítulos en vivo traducidos al español para CUALQUIER audio de Windows.
# Lee el texto de "Subtítulos en directo" de Windows (accesibilidad / UI Automation),
# Lo traduce con Google y lo muestra en una barra flotante que puedes mover.
# Sin instalar nada: usa PowerShell 5.1 + .NET que ya vienen con Windows.
#
# Uso: doble clic en "Punch Live.cmd".
#   Arrastrar   = mover la barra        Rueda        = historial (arriba = frases anteriores)
#   Bordes      = agrandar / achicar la barra con el mouse (como cualquier ventana)
#   Ctrl+Rueda  = tamaño de letra       Shift+Rueda  = ancho de la barra
#   Esc         = volver al vivo        Clic derecho = opciones, guardar transcripción, salir
#   glosario.txt = corrige términos mal traducidos (ej. "libro de jugadas" -> "playbook")

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing, System.Net.Http
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class PunchWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool ReleaseCapture();
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int msg, int w, int l);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  // Lo mismo que presionar Win+Ctrl+L (abre/cierra "Subtítulos en directo").
  public static void WinCtrlL() {
    byte[] keys = { 0x5B, 0x11, 0x4C };
    foreach (byte k in keys) keybd_event(k, 0, 0, UIntPtr.Zero);
    for (int i = keys.Length - 1; i >= 0; i--) keybd_event(keys[i], 0, 2, UIntPtr.Zero);
  }
}
"@

# Tiene que ir antes de crear cualquier ventana o control; después no tiene efecto.
[System.Windows.Forms.Application]::EnableVisualStyles()

# ---------- Una sola instancia ----------
$mutex = New-Object System.Threading.Mutex($false, 'Local\PunchLive')
if (-not $mutex.WaitOne(0)) {
  [System.Windows.Forms.MessageBox]::Show('Punch Live ya está abierto.', 'Punch Live') | Out-Null
  exit
}

# ---------- Configuración (se recuerda entre usos) ----------
$cfgDir = Join-Path $env:APPDATA 'PunchLive'
$cfgFile = Join-Path $cfgDir 'config.json'
$work = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$cfg = [ordered]@{
  fontSize     = 20
  width        = [int]($work.Width * 0.7)
  height       = $null   # $null = automático según la letra; un número = lo que dejaste con el mouse
  x            = $null
  y            = $null
  opacity      = 0.85
  hideOriginal = $true   # ocultar la ventana en inglés de Windows
  showEnglish  = $false  # mostrar también el inglés, chiquito (para aprender)
  align        = 'left'  # 'left' = el comienzo de la línea no salta; 'center' = estilo cine
  typewriter   = $true   # las palabras nuevas aparecen letra por letra en vez de todas de golpe
}
if (Test-Path $cfgFile) {
  try { (Get-Content $cfgFile -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $cfg[$_.Name] = $_.Value } } catch {}
}
function Save-Config {
  if (-not (Test-Path $cfgDir)) { New-Item -ItemType Directory -Path $cfgDir | Out-Null }
  $cfg.x = $script:form.Left; $cfg.y = $script:form.Top
  $cfg | ConvertTo-Json | Set-Content -Path $cfgFile -Encoding UTF8
}

# ---------- Subtítulos en directo de Windows ----------
$AE = [System.Windows.Automation.AutomationElement]
$script:lc = @{ hwnd = [IntPtr]::Zero; text = $null; origRect = $null; hidden = $false
  launched = [DateTime]::MinValue; tries = 0; ours = $false; since = Get-Date; foundAt = [DateTime]::MinValue }
$LC_WAIT_S = 6 # lo que se le da a Windows para abrir la ventana antes de volver a intentar

# Punch abre "Subtítulos en directo" solo: NO hace falta Win+Ctrl+L (y apretarlo con la ventana
# ya abierta la CIERRA, por eso a veces "fallaba").
function Get-LiveCaptionsWindow {
  $procs = @(Get-Process LiveCaptions -ErrorAction SilentlyContinue)
  $p = $procs | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
  if ($p) { $script:lc.tries = 0; return $p.MainWindowHandle }
  if (((Get-Date) - $script:lc.launched).TotalSeconds -lt $LC_WAIT_S) { return [IntPtr]::Zero } # abriéndose
  $script:lc.launched = Get-Date
  $script:lc.tries++
  if (-not $procs.Count -and $script:lc.tries -le 2) {
    Start-Process (Join-Path $env:WINDIR 'System32\LiveCaptions.exe')
  } else {
    # Quedó un proceso sin ventana, o abrir el .exe no alcanzó: plan B, el mismo atajo del teclado.
    [PunchWin]::WinCtrlL()
  }
  $script:lc.ours = $true
  return [IntPtr]::Zero
}

function Restart-LiveCaptions {
  Get-Process LiveCaptions -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  $script:lc.hwnd = [IntPtr]::Zero; $script:lc.text = $null; $script:lc.hidden = $false
  $script:lc.launched = [DateTime]::MinValue; $script:lc.tries = 0; $script:lc.since = Get-Date
  $script:cap.completing = $null; $script:cap.queuedCur = $null
  $script:hintShown = $false
}

# Al salir: si Punch abrió los subtítulos de Windows, los cierra; si ya estaban, los deja como estaban.
function Close-LiveCaptions {
  if ($script:lc.ours) {
    $closed = $false
    foreach ($p in @(Get-Process LiveCaptions -ErrorAction SilentlyContinue)) { try { $closed = $p.CloseMainWindow() -or $closed } catch {} }
    if ($closed) { return }
  }
  Show-Original # nunca dejar la ventana de Windows perdida fuera de la pantalla
}

function Find-CaptionText($hwnd) {
  $win = $AE::FromHandle($hwnd)
  # Pantalla de bienvenida/privacidad todavía abierta: el usuario tiene que aceptarla, no hay subtítulos aún.
  $privacy = New-Object System.Windows.Automation.PropertyCondition($AE::AutomationIdProperty, 'PrivacyInfoTitleTextBlock')
  if ($win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $privacy)) { return $null }
  $cond = New-Object System.Windows.Automation.PropertyCondition($AE::AutomationIdProperty, 'CaptionsTextBlock')
  $el = $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
  if ($el) { return $el }
  # Plan B por si Microsoft cambia el nombre: el bloque de texto más largo que no sea un aviso.
  $txtCond = New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::Text)
  $best = $null
  foreach ($e in $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $txtCond)) {
    if ($e.Current.AutomationId -match 'Privacy|Title|Info') { continue }
    if (-not $best -or $e.Current.Name.Length -gt $best.Current.Name.Length) { $best = $e }
  }
  return $best
}

$REFIND_S = 2 # cada cuánto se vuelve a buscar el cuadro de texto de Windows
# Mensaje de espera de Windows antes de que se hable ("Listo para mostrar subtítulos en directo en Inglés…").
$READY_MSG = '^\s*(Listo para mostrar subt|Ready to (show live )?caption)'

# Devuelve el texto en inglés, '' si Windows está listo pero nadie habla todavía, o $null si no hay ventana.
function Read-Captions {
  try {
    if ($script:lc.hwnd -eq [IntPtr]::Zero) {
      $script:lc.hwnd = Get-LiveCaptionsWindow
      if ($script:lc.hwnd -eq [IntPtr]::Zero) { return $null }
      Repair-OffscreenWindow $script:lc.hwnd
    }
    # Se vuelve a buscar cada tanto: cuando empieza el audio, Windows REEMPLAZA el cuadro de texto, y el
    # viejo se queda para siempre con "Listo para mostrar…" (por eso no salía nada).
    if (-not $script:lc.text -or ((Get-Date) - $script:lc.foundAt).TotalSeconds -ge $REFIND_S) {
      $el = Find-CaptionText $script:lc.hwnd
      $script:lc.text = $el
      $script:lc.foundAt = Get-Date
      if (-not $el) { return $null }
      # Recién ahora (ya subtitulando) se oculta la original: nunca esconder el aviso que hay que aceptar.
      if ($cfg.hideOriginal) { Hide-Original }
    }
    $t = $script:lc.text.Current.Name
    if ($t -match $READY_MSG) { return '' }
    return $t
  } catch {
    # La ventana se cerró o se recreó: se vuelve a buscar en el próximo tic.
    $script:lc.hwnd = [IntPtr]::Zero; $script:lc.text = $null
    return $null
  }
}

# Ocultar = mover fuera de la pantalla (si se minimiza, Windows deja de actualizar el texto).
function Hide-Original {
  $h = $script:lc.hwnd
  if ($h -eq [IntPtr]::Zero -or $script:lc.hidden) { return }
  $r = New-Object PunchWin+RECT
  [PunchWin]::GetWindowRect($h, [ref]$r) | Out-Null
  $script:lc.origRect = $r
  [PunchWin]::SetWindowPos($h, [IntPtr]::Zero, -32000, -32000, 0, 0, 0x0001 -bor 0x0004 -bor 0x0010) | Out-Null # NOSIZE|NOZORDER|NOACTIVATE
  $script:lc.hidden = $true
}
function Show-Original {
  $h = $script:lc.hwnd
  if ($h -eq [IntPtr]::Zero -or -not $script:lc.hidden) { return }
  $r = $script:lc.origRect
  $x = if ($r -and $r.L -gt -10000) { $r.L } else { 100 }
  $y = if ($r -and $r.T -gt -10000) { $r.T } else { 100 }
  [PunchWin]::SetWindowPos($h, [IntPtr]::Zero, $x, $y, 0, 0, 0x0001 -bor 0x0004 -bor 0x0010) | Out-Null
  $script:lc.hidden = $false
}
# Si Punch Live se cortó de golpe la vez anterior, la ventana original pudo quedar fuera de la pantalla.
function Repair-OffscreenWindow($h) {
  $r = New-Object PunchWin+RECT
  [PunchWin]::GetWindowRect($h, [ref]$r) | Out-Null
  if ($r.L -lt -10000) { [PunchWin]::SetWindowPos($h, [IntPtr]::Zero, 100, 100, 0, 0, 0x0001 -bor 0x0004 -bor 0x0010) | Out-Null }
}

# ---------- Texto: frase terminada + frase en curso ----------
# Subtítulos tipo TV: arriba la última frase TERMINADA (se traduce una vez y no cambia más),
# abajo la frase EN CURSO (se actualiza sólo en pausas o cada ~1,8 s). Así no "baila" todo.
$STABLE_MS = 700    # la frase en curso se traduce cuando el habla hace una pausa así de larga
$MAX_WAIT_MS = 1800 # ...o como mucho cada tanto aunque hable de corrido
$MAX_CUR = 220      # frase en curso sin punto demasiado larga: se corta en una coma

function Split-Captions([string]$text) {
  $t = ($text -replace '\s+', ' ').Trim()
  if (-not $t) { return @{ done = ''; current = '' } }
  $parts = @([regex]::Split($t, '(?<=[\.\!\?])\s+') | Where-Object { $_ })
  $current = $parts[-1]
  $done = if ($parts.Count -ge 2) { $parts[-2] } else { '' }
  if ($current.Length -gt $MAX_CUR) {
    $cut = $current.LastIndexOf(', ', 200)
    if ($cut -lt 80) { $cut = $current.LastIndexOf(' ', 200) }
    if ($cut -gt 0) {
      $done = $current.Substring(0, $cut + 1).Trim()
      $current = $current.Substring($cut + 1).Trim()
    }
  }
  return @{ done = $done; current = $current }
}

# ¿Es la misma frase con alguna corrección? (Windows corrige palabras sobre la marcha)
function Test-Similar([string]$a, [string]$b) {
  if (-not $a -or -not $b) { return $false }
  $n = [Math]::Min($a.Length, $b.Length)
  $i = 0
  while ($i -lt $n -and $a[$i] -eq $b[$i]) { $i++ }
  return $i -ge [Math]::Max(8, [int](0.6 * $n))
}

$HOLD_NEXT_MS = 650   # tiempo mínimo tras terminar de escribir antes de pasar a la frase siguiente
$HOLD_IDLE_MS = 1800  # tiempo de lectura si todavía no llega una frase nueva
$script:cap = @{ doneEn = ''; curEn = ''; curShownEn = ''; curChanged = [DateTime]::MinValue; lastCurReq = [DateTime]::MinValue; completing = $null; queuedCur = $null }

# Historial: cada frase terminada queda guardada para releerla con la rueda mientras sigue traduciendo.
$HISTORY_MAX = 500
$script:history = New-Object System.Collections.ArrayList
$script:histIdx = $null # $null = viendo en vivo; un número = viendo esa frase del historial

function Add-History([string]$en, [string]$es) {
  [void]$script:history.Add([pscustomobject]@{ hora = (Get-Date).ToString('HH:mm:ss'); en = $en; es = $es })
  if ($script:history.Count -gt $HISTORY_MAX) {
    $script:history.RemoveAt(0)
    if ($null -ne $script:histIdx -and $script:histIdx -gt 0) { $script:histIdx-- } # que no se corra lo que estás leyendo
  }
}

# +1 = una frase más vieja, -1 = una más nueva. Pasar la última vuelve al vivo.
function Move-History([int]$step) {
  $n = $script:history.Count
  if ($n -eq 0) { return }
  if ($null -eq $script:histIdx) {
    if ($step -gt 0) { $script:histIdx = $n - 1 }
  } else {
    $script:histIdx -= $step
    if ($script:histIdx -ge $n) { $script:histIdx = $null }
    elseif ($script:histIdx -lt 0) { $script:histIdx = 0 }
  }
  Update-View
}

function Get-Transcript {
  ($script:history | ForEach-Object { "[{0}] {1}`r`n           ({2})" -f $_.hora, $_.es, $_.en }) -join "`r`n"
}

function Commit-Completing {
  $c = $script:cap.completing
  if (-not $c) { return }
  $script:cap.completing = $null
  Add-History $c.en $c.es
  $q = $script:cap.queuedCur
  $script:cap.queuedCur = $null
  $script:typer.shown = ''
  if ($q -and -not (Test-Similar $q.en $c.en)) {
    $script:cap.curShownEn = $q.en
    Show-Current $q.es $q.en
  } else {
    $script:cap.curShownEn = ''
    Show-Current '' ''
  }
}

function Set-Done([string]$en, [string]$es) {
  if ($script:cap.completing) { Commit-Completing }
  $script:cap.doneEn = $en
  $script:cap.completing = @{ en = $en; es = $es; typedAt = $null }
  $script:cap.queuedCur = $null
  # Muestra la frase terminada completa en $caption hasta que termine de escribirse y pase la pausa de lectura.
  $script:cap.curShownEn = $en
  Show-Current $es $en
}
function Set-Current([string]$en, [string]$es) {
  if (Test-Similar $en $script:cap.doneEn) { return } # llegó tarde: esa frase ya está arriba
  if ($script:cap.completing) {
    if (Test-Similar $en $script:cap.completing.en) { return }
    $script:cap.queuedCur = @{ en = $en; es = $es }
    return
  }
  $script:cap.curShownEn = $en
  Show-Current $es $en
}

# Decide qué traducir en este tic. Una petición a la vez; primero la frase terminada.
function Step-Captions([string]$raw, [DateTime]$now) {
  $p = Split-Captions $raw
  if ($p.current -ne $script:cap.curEn) { $script:cap.curEn = $p.current; $script:cap.curChanged = $now }
  if ($script:pending) { return }

  if ($p.done -and $p.done -ne $script:cap.doneEn -and -not (Test-Similar $p.done $script:cap.doneEn)) {
    if ($script:cache.ContainsKey($p.done)) { Set-Done $p.done $script:cache[$p.done] }
    else { Start-Translation $p.done 'done' }
    return
  }

  $cur = $script:cap.curEn
  if (-not $cur -or $cur -eq $script:cap.curShownEn) { return }
  $quiet = ($now - $script:cap.curChanged).TotalMilliseconds
  if (@($cur -split ' ').Count -lt 3 -and $quiet -lt 1200) { return } # 1-2 palabras sueltas: esperar
  if ($quiet -lt $STABLE_MS -and ($now - $script:cap.lastCurReq).TotalMilliseconds -lt $MAX_WAIT_MS) { return }
  $script:cap.lastCurReq = $now
  if ($script:cache.ContainsKey($cur)) { Set-Current $cur $script:cache[$cur] }
  else { Start-Translation $cur 'current' }
}

# ---------- Traducción (sin bloquear la ventana) ----------
$http = New-Object System.Net.Http.HttpClient
$http.Timeout = [TimeSpan]::FromSeconds(8)
$script:cache = @{}
$script:pending = $null
$script:pendingText = ''
$script:pendingKind = ''

# Glosario: "traducción mala = como quieres que aparezca". Se aplica después de traducir.
$glossaryFile = Join-Path $(if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }) 'glosario.txt'
if (-not (Test-Path $glossaryFile)) {
  @(
    '# Glosario de Punch Live: "traducción mala = como quieres que aparezca". Una por línea.'
    '# Se aplica después de traducir, sin importar mayúsculas. Las líneas con # se ignoran.'
    '# Guarda el archivo y reinicia Punch Live para que tome los cambios.'
    'libros de jugadas = playbooks'
    'libro de jugadas = playbook'
    'manuales de estrategias = playbooks'
    'manual de estrategias = playbook'
    'engendradores = proceso lanzador'
    'engendrador = proceso lanzador'
    'spawners = proceso lanzador'
    'spawner = proceso lanzador'
  ) | Set-Content -Path $glossaryFile -Encoding UTF8
}
$script:glossary = @(Get-Content $glossaryFile -Encoding UTF8 | Where-Object { $_ -match '^\s*[^#].*=' } | ForEach-Object {
  $k, $v = $_ -split '=', 2
  [pscustomobject]@{ bad = $k.Trim(); good = $v.Trim() }
} | Where-Object { $_.bad } | Sort-Object { $_.bad.Length } -Descending) # plural antes que singular

function Use-Glossary([string]$es) {
  foreach ($g in $script:glossary) {
    $good = $g.good
    $es = [regex]::Replace($es, '\b' + [regex]::Escape($g.bad) + '\b', {
      param($m)
      # "Libro de jugadas" al comienzo de frase -> "Playbook"
      if ([char]::IsUpper($m.Value[0]) -and $good) { $good.Substring(0, 1).ToUpper() + $good.Substring(1) } else { $good }
    }.GetNewClosure(), 'IgnoreCase')
  }
  return $es
}

function Start-Translation([string]$text, [string]$kind) {
  # Cuerpo de formulario armado a mano (New-Object desarma listas genéricas en PowerShell 5.1).
  $content = [System.Net.Http.StringContent]::new('q=' + [Uri]::EscapeDataString($text), [System.Text.Encoding]::UTF8, 'application/x-www-form-urlencoded')
  # sl=auto: sirve aunque el audio no sea inglés (Subtítulos en directo soporta varios idiomas).
  $script:pending = $http.PostAsync('https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=es', $content)
  $script:pendingText = $text
  $script:pendingKind = $kind
}

function Complete-Translation {
  $task = $script:pending
  $script:pending = $null
  try {
    if ($task.Status -ne 'RanToCompletion' -or -not $task.Result.IsSuccessStatusCode) {
      $code = if ($task.Status -eq 'RanToCompletion') { [int]$task.Result.StatusCode } else { 'sin conexión' }
      Set-Status "⚠ Google: $code"
      return
    }
    $json = $task.Result.Content.ReadAsStringAsync().Result | ConvertFrom-Json
    # Con un solo texto Google devuelve ["traducción"] o ["traducción","idioma"].
    $es = if ($json -is [array]) { if ($json[0] -is [array]) { $json[0][0] } else { $json[0] } } else { [string]$json }
    $es = Use-Glossary $es
    if ($script:cache.Count -gt 500) { $script:cache.Clear() }
    $script:cache[$script:pendingText] = $es
    if ($script:pendingKind -eq 'done') { Set-Done $script:pendingText $es } else { Set-Current $script:pendingText $es }
    Set-Status '● traduciendo'
  } catch {
    Set-Status "⚠ $($_.Exception.Message)"
  }
}

# ---------- Ventana flotante ----------
$form = New-Object System.Windows.Forms.Form
$script:form = $form
$form.Text = 'Punch Live'
$form.FormBorderStyle = 'None'
$form.TopMost = $true
$form.MaximizeBox = $false # doble clic al arrastrar no debe maximizar la barra
$form.KeyPreview = $true
$form.StartPosition = 'Manual'
$form.BackColor = [System.Drawing.Color]::FromArgb(18, 18, 18)
$form.Opacity = $cfg.opacity
# En el .zip de la versión publicada el ícono va al lado del script; en el repo, en la carpeta de la extensión.
$iconPath = @((Join-Path $PSScriptRoot 'icon48.png'), (Join-Path $PSScriptRoot '..\extension\icons\icon48.png')) |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if ($iconPath) {
  try { $form.Icon = [System.Drawing.Icon]::FromHandle(([System.Drawing.Bitmap]::FromFile((Resolve-Path $iconPath))).GetHicon()) } catch {}
}

$status = New-Object System.Windows.Forms.Label
$status.Dock = 'Top'; $status.Height = 18
$status.ForeColor = [System.Drawing.Color]::FromArgb(150, 150, 150)
$status.Font = New-Object System.Drawing.Font('Segoe UI', 8)
$status.Padding = New-Object System.Windows.Forms.Padding(8, 2, 0, 0)

$english = New-Object System.Windows.Forms.Label
$english.Dock = 'Bottom'; $english.Height = 22
$english.ForeColor = [System.Drawing.Color]::FromArgb(170, 170, 170)
$english.Font = New-Object System.Drawing.Font('Segoe UI', 10)
$english.TextAlign = 'MiddleCenter'; $english.AutoEllipsis = $true

# Arriba: lo ya traducido (gris, PREV_LINES renglones; lo más nuevo abajo, pegado a la frase en curso)
$prev = New-Object System.Windows.Forms.Label
$prev.Dock = 'Top'
$prev.ForeColor = [System.Drawing.Color]::FromArgb(175, 175, 175)
$prev.AutoEllipsis = $false # Get-Fitted ya recorta el comienzo con "…"
$prev.Padding = New-Object System.Windows.Forms.Padding(14, 0, 14, 0)
$prev.UseCompatibleTextRendering = $false # mismo motor de texto que Get-Fitted usa para medir

# Línea de abajo: frase en curso (blanca), pegada debajo de la anterior para leer de corrido.
# Si no entra, se recorta lo más viejo del comienzo ("… resto de la frase").
$caption = New-Object System.Windows.Forms.Label
$caption.Dock = 'Fill'
$caption.ForeColor = [System.Drawing.Color]::White
$caption.Padding = New-Object System.Windows.Forms.Padding(14, 2, 14, 6)
$caption.UseCompatibleTextRendering = $false

# Orden de Dock: Fill primero, después los bordes.
$form.Controls.AddRange(@($caption, $prev, $english, $status))

# Doble búfer: sin parpadeo al cambiar el texto.
$dbProp = [System.Windows.Forms.Control].GetProperty('DoubleBuffered', [System.Reflection.BindingFlags]'NonPublic,Instance')
foreach ($c in @($form, $prev, $caption, $english, $status)) { $dbProp.SetValue($c, $true, $null) }

# Lo que llega en vivo se guarda aquí; Update-View decide si mostrarlo o mostrar el historial.
$script:liveView = @{ prev = ''; cur = ''; en = ''; status = '' }
$colorLive = [System.Drawing.Color]::White
$colorHist = [System.Drawing.Color]::FromArgb(255, 232, 150) # amarillo suave = estás viendo el historial

function Set-Status([string]$s) { $script:liveView.status = $s; Update-View }
function Show-Prev([string]$es) { $script:liveView.prev = $es; Update-View }

$PREV_LINES = 3     # renglones de lo ya traducido que se ven arriba
$CUR_SCALE = 1.15   # la frase en curso, un poco más grande que el tamaño elegido
# Las últimas frases terminadas antes de la posición $upTo del historial, en un solo texto.
# Se juntan de más: Get-Fitted después deja sólo lo que entra en los renglones (lo más nuevo).
function Get-RecentText([int]$upTo) {
  if ($upTo -le 0) { return '' }
  $from = [Math]::Max(0, $upTo - 8)
  ($script:history[$from..($upTo - 1)] | ForEach-Object { $_.es }) -join ' '
}
function Show-Current([string]$es, [string]$en) { $script:liveView.cur = $es; $script:liveView.en = $en; Update-View }
function Set-LabelText($label, [string]$t) { if ($label.Text -ne $t) { $label.Text = $t } }

# Recorta el comienzo del texto (por palabras) hasta que entre en la etiqueta: lo nuevo siempre se ve.
$fitFlags = [System.Windows.Forms.TextFormatFlags]'WordBreak, TextBoxControl'
function Get-FitSetup($label) {
  $w = $label.ClientSize.Width - $label.Padding.Horizontal
  $h = $label.ClientSize.Height - $label.Padding.Vertical
  if ($w -le 20 -or $h -le 5) { return $null }
  $box = New-Object System.Drawing.Size($w, [int]::MaxValue)
  # Se cuentan renglones (no píxeles): la altura de un renglón medido puede pasar por poco la de la etiqueta.
  $lineH = [System.Windows.Forms.TextRenderer]::MeasureText('Ág', $label.Font, $box, $fitFlags).Height
  $maxH = [Math]::Max(1, [Math]::Floor(($h + 4) / $lineH)) * $lineH
  @{ box = $box; maxH = $maxH }
}

function Get-FittedParts($label, [string]$text) {
  if (-not $text) { return @{ overflow = ''; visible = '' } }
  $s = Get-FitSetup $label
  if (-not $s) { return @{ overflow = ''; visible = $text } }
  $fits = { param($t) [System.Windows.Forms.TextRenderer]::MeasureText($t, $label.Font, $s.box, $fitFlags).Height -le $s.maxH }
  if (& $fits $text) { return @{ overflow = ''; visible = $text } }
  $words = $text -split ' '
  if ($words.Count -le 1) { return @{ overflow = ''; visible = $text } }
  $lo = 1; $hi = $words.Count - 1; $best = $words.Count - 1
  while ($lo -le $hi) {
    $mid = [int](($lo + $hi) / 2)
    if (& $fits ($words[$mid..($words.Count - 1)] -join ' ')) { $best = $mid; $hi = $mid - 1 }
    else { $lo = $mid + 1 }
  }
  @{ overflow = ($words[0..($best - 1)] -join ' '); visible = ($words[$best..($words.Count - 1)] -join ' ') }
}

function Get-Fitted($label, [string]$text) {
  if (-not $text) { return '' }
  $s = Get-FitSetup $label
  if (-not $s) { return $text }
  $fits = { param($t) [System.Windows.Forms.TextRenderer]::MeasureText($t, $label.Font, $s.box, $fitFlags).Height -le $s.maxH }
  if (& $fits $text) { return $text }
  $words = $text -split ' '
  if ($words.Count -le 1) { return $text }
  $lo = 1; $hi = $words.Count - 1; $best = $words.Count - 1
  while ($lo -le $hi) {
    $mid = [int](($lo + $hi) / 2)
    if (& $fits ('… ' + ($words[$mid..($words.Count - 1)] -join ' '))) { $best = $mid; $hi = $mid - 1 }
    else { $lo = $mid + 1 }
  }
  return '… ' + ($words[$best..($words.Count - 1)] -join ' ')
}

function Render-LiveCaption {
  $parts = Get-FittedParts $caption ([string]$script:typer.shown)
  $recent = Get-RecentText $script:history.Count
  $prevFull = if ($parts.overflow) { ($recent + ' ' + $parts.overflow).Trim() } else { $recent }
  Set-LabelText $prev (Get-Fitted $prev $prevFull)
  Set-LabelText $caption $parts.visible
}

# Máquina de escribir: `target` es el texto completo sin recortar, `shown` lo ya escrito.
# El desplazamiento al renglón de arriba ocurre al dibujar (Render-LiveCaption), nunca reiniciando `shown`.
$script:typer = @{ target = ''; shown = $null }

function Update-View {
  $i = $script:histIdx
  if ($null -eq $i) {
    Set-LabelText $status ('Punch Live  ' + $script:liveView.status)
    $script:typer.target = $script:liveView.cur
    if ($null -eq $script:typer.shown -or -not $cfg.typewriter) {
      $script:typer.shown = $script:typer.target
      Render-LiveCaption
    } else {
      # Actualiza $prev aunque $caption siga escribiendo
      Render-LiveCaption
    }
    Set-LabelText $english $(if ($cfg.showEnglish) { $script:liveView.en } else { '' })
    $caption.ForeColor = $colorLive
  } else {
    $item = $script:history[$i]
    $nuevas = $script:history.Count - 1 - $i
    Set-LabelText $status ('⏸ Historial {0}/{1} · {2}{3}   ·   rueda abajo o Esc = volver al vivo' -f ($i + 1), $script:history.Count, $item.hora, $(if ($nuevas) { "  (+$nuevas más nuevas)" } else { '' }))
    Set-LabelText $prev (Get-Fitted $prev (Get-RecentText $i))
    Set-LabelText $caption (Get-Fitted $caption $item.es)
    $script:typer.shown = $null # al volver al vivo, la frase aparece entera (no se re-escribe)
    Set-LabelText $english $(if ($cfg.showEnglish) { $item.en } else { '' })
    $caption.ForeColor = $colorHist
  }
}

function Update-Layout {
  # Las fuentes son recursos de Windows (GDI): se libera la anterior en vez de acumularlas con cada Ctrl+Rueda.
  $old = @($caption.Font, $prev.Font)
  $caption.Font = New-Object System.Drawing.Font('Segoe UI Semibold', [float]($cfg.fontSize * $CUR_SCALE))
  $prev.Font = New-Object System.Drawing.Font('Segoe UI', [float]([Math]::Max(9, $cfg.fontSize * 0.8)))
  foreach ($f in $old) { if ($f -and $f -ne $form.Font) { $f.Dispose() } }
  $left = $cfg.align -eq 'left'
  $caption.TextAlign = if ($left) { 'TopLeft' } else { 'TopCenter' } # arriba: pegada a la frase anterior
  $prev.TextAlign = if ($left) { 'BottomLeft' } else { 'BottomCenter' } # lo más nuevo, abajo
  $english.TextAlign = if ($left) { 'MiddleLeft' } else { 'MiddleCenter' }
  $english.Visible = [bool]$cfg.showEnglish
  # Alturas de renglón medidas con la fuente real (no estimadas).
  $lineH = [System.Windows.Forms.TextRenderer]::MeasureText('Ág', $caption.Font).Height + 4
  $prev.Height = $PREV_LINES * [System.Windows.Forms.TextRenderer]::MeasureText('Ág', $prev.Font).Height + 4
  $base = $status.Height + $prev.Height + 10 + $(if ($cfg.showEnglish) { $english.Height } else { 0 })
  $minH = $base + $lineH          # al menos un renglón de la frase en curso
  $h = if ($cfg.height) { [Math]::Max($minH, [Math]::Min([int]$cfg.height, $work.Height)) } else { $base + 2 * $lineH }
  $w = [Math]::Max(300, [Math]::Min([int]$cfg.width, $work.Width))
  $form.MinimumSize = New-Object System.Drawing.Size(300, $minH)
  $form.Size = New-Object System.Drawing.Size($w, $h)
  $script:typer.shown = $null
  Update-View # cambió el espacio disponible: se vuelve a recortar el texto
}
Update-Layout

# Posición por defecto: centrada y ~90 px por encima del borde inferior, para no tapar
# los controles del reproductor (play, barra de tiempo, botón CC). Después se recuerda donde la dejes.
if ($null -eq $cfg.x -or $null -eq $cfg.y -or -not ([System.Windows.Forms.Screen]::AllScreens | Where-Object { $_.WorkingArea.Contains([int]$cfg.x + 20, [int]$cfg.y + 20) })) {
  $cfg.x = $work.Left + [int](($work.Width - $form.Width) / 2)
  $cfg.y = $work.Bottom - $form.Height - 90
}
$form.Location = New-Object System.Drawing.Point([int]$cfg.x, [int]$cfg.y)

# Mouse: desde los bordes se agranda/achica (como una ventana normal); desde el resto se arrastra.
# Se le pide a Windows con WM_NCLBUTTONDOWN + la zona: él hace el redimensionado/arrastre nativo.
$EDGE = 8
$HT_CURSORS = @{
  2  = [System.Windows.Forms.Cursors]::Default   # centro: mover
  10 = [System.Windows.Forms.Cursors]::SizeWE;   11 = [System.Windows.Forms.Cursors]::SizeWE
  12 = [System.Windows.Forms.Cursors]::SizeNS;   15 = [System.Windows.Forms.Cursors]::SizeNS
  13 = [System.Windows.Forms.Cursors]::SizeNWSE; 17 = [System.Windows.Forms.Cursors]::SizeNWSE
  14 = [System.Windows.Forms.Cursors]::SizeNESW; 16 = [System.Windows.Forms.Cursors]::SizeNESW
}
function Get-HitZone {
  $p = $script:form.PointToClient([System.Windows.Forms.Cursor]::Position)
  $l = $p.X -lt $EDGE; $r = $p.X -ge $script:form.ClientSize.Width - $EDGE
  $t = $p.Y -lt $EDGE; $b = $p.Y -ge $script:form.ClientSize.Height - $EDGE
  if ($t -and $l) { 13 } elseif ($t -and $r) { 14 } elseif ($b -and $l) { 16 } elseif ($b -and $r) { 17 }
  elseif ($l) { 10 } elseif ($r) { 11 } elseif ($t) { 12 } elseif ($b) { 15 } else { 2 }
}
$mouseDown = {
  param($s, $e)
  if ($e.Button -eq 'Left') { [PunchWin]::ReleaseCapture() | Out-Null; [PunchWin]::SendMessage($script:form.Handle, 0xA1, (Get-HitZone), 0) | Out-Null }
}
$mouseMove = { param($s, $e) $s.Cursor = $HT_CURSORS[(Get-HitZone)] }
foreach ($c in @($form, $caption, $prev, $status, $english)) { $c.Add_MouseDown($mouseDown); $c.Add_MouseMove($mouseMove) }

# Se recuerda el tamaño sólo si cambió (al arrastrar para mover también se dispara ResizeEnd).
$script:sizeBefore = $null
$form.Add_ResizeBegin({ $script:sizeBefore = $script:form.Size })
$form.Add_ResizeEnd({
  if ($script:sizeBefore -and $script:form.Size -ne $script:sizeBefore) {
    $cfg.width = $script:form.Width
    $cfg.height = $script:form.Height
  }
})
$form.Add_Resize({ $script:typer.shown = $null; Update-View })

# Rueda: historial · Ctrl+Rueda: letra · Shift+Rueda: ancho
$form.Add_MouseWheel({
  param($s, $e)
  $step = [Math]::Sign($e.Delta)
  $mods = [System.Windows.Forms.Control]::ModifierKeys
  if ($mods -band [System.Windows.Forms.Keys]::Control) {
    $cfg.fontSize = [Math]::Max(10, [Math]::Min(48, [int]$cfg.fontSize + 2 * $step))
  } elseif ($mods -band [System.Windows.Forms.Keys]::Shift) {
    $cfg.width = [int]$cfg.width + 60 * $step
  } else {
    Move-History $step # rueda arriba = frase anterior
    return
  }
  $cx = $script:form.Left + $script:form.Width / 2
  Update-Layout
  $script:form.Left = [int]($cx - $script:form.Width / 2)
})
# Teclado: flechas = historial, Esc = volver al vivo
$form.Add_KeyDown({
  param($s, $e)
  switch ($e.KeyCode) {
    'Up'     { Move-History 1 }
    'Down'   { Move-History -1 }
    'Escape' { $script:histIdx = $null; Update-View }
  }
})
foreach ($c in @($caption, $prev, $status)) { $c.Add_MouseEnter({ $script:form.Focus() | Out-Null }) } # para que la rueda llegue

# Menú de clic derecho
$menu = New-Object System.Windows.Forms.ContextMenuStrip
function Add-MenuItem($text, $action, [bool]$checked = $false) {
  $item = $menu.Items.Add($text)
  $item.Checked = $checked
  $item.Add_Click($action)
  return $item
}
$miOriginal = Add-MenuItem 'Ocultar subtítulos originales (inglés)' {
  $cfg.hideOriginal = -not $cfg.hideOriginal
  $miOriginal.Checked = $cfg.hideOriginal
  if ($cfg.hideOriginal) { Hide-Original } else { Show-Original }
} $cfg.hideOriginal
$miEnglish = Add-MenuItem 'Mostrar también el inglés (chico)' {
  $cfg.showEnglish = -not $cfg.showEnglish
  $miEnglish.Checked = $cfg.showEnglish
  Update-Layout
} $cfg.showEnglish
$miCenter = Add-MenuItem 'Texto centrado (si no, alineado a la izquierda)' {
  $cfg.align = if ($cfg.align -eq 'left') { 'center' } else { 'left' }
  $miCenter.Checked = $cfg.align -eq 'center'
  Update-Layout
} ($cfg.align -eq 'center')
$miTyping = Add-MenuItem 'Escribir letra por letra (más fluido)' {
  $cfg.typewriter = -not $cfg.typewriter
  $miTyping.Checked = $cfg.typewriter
  $script:typer.shown = $null; Update-View
} ([bool]$cfg.typewriter)
$miOpacity = Add-MenuItem 'Fondo más transparente' {
  $cfg.opacity = if ($cfg.opacity -gt 0.7) { 0.6 } else { 0.85 }
  $script:form.Opacity = $cfg.opacity
  $miOpacity.Checked = $cfg.opacity -lt 0.7
} ($cfg.opacity -lt 0.7)
$menu.Items.Add('-') | Out-Null
Add-MenuItem 'Volver al vivo (Esc)' { $script:histIdx = $null; Update-View } | Out-Null
Add-MenuItem 'Guardar transcripción en Descargas' {
  if (-not $script:history.Count) { Set-Status '· todavía no hay frases para guardar'; return }
  $dir = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads'
  $file = Join-Path $dir ('punch-live-{0}.txt' -f (Get-Date).ToString('yyyy-MM-dd_HHmm'))
  Get-Transcript | Set-Content -Path $file -Encoding UTF8
  Set-Status "· guardado en Descargas\$(Split-Path $file -Leaf)"
} | Out-Null
Add-MenuItem 'Copiar transcripción' {
  if ($script:history.Count) { [System.Windows.Forms.Clipboard]::SetText((Get-Transcript)); Set-Status '· transcripción copiada' }
} | Out-Null
$menu.Items.Add('-') | Out-Null
Add-MenuItem 'Volver a la posición y tamaño iniciales' {
  $cfg.width = [int]($work.Width * 0.7); $cfg.height = $null
  Update-Layout
  $script:form.Left = $work.Left + [int](($work.Width - $script:form.Width) / 2)
  $script:form.Top = $work.Bottom - $script:form.Height - 90
} | Out-Null
Add-MenuItem 'Reabrir los subtítulos de Windows (si se trabó)' { Restart-LiveCaptions } | Out-Null
Add-MenuItem 'Salir' { $script:form.Close() } | Out-Null
$form.ContextMenuStrip = $menu

# ---------- Máquina de escribir ----------
# Cada 40 ms agrega letras: rápido si falta mucho (no se atrasa) y más lento al final (se lee cómodo).
$anim = New-Object System.Windows.Forms.Timer
$anim.Interval = 40
$anim.Add_Tick({
  if ($null -ne $script:histIdx -or $null -eq $script:typer.shown) { return }
  $s = $script:typer.shown; $t = $script:typer.target
  if ($s -ne $t) {
    $n = [Math]::Min($s.Length, $t.Length); $k = 0
    while ($k -lt $n -and $s[$k] -eq $t[$k]) { $k++ }
    if ($k -lt $s.Length) { $s = $t.Substring(0, $k) } # Google cambió el final de la frase: se reescribe desde ahí
    $rest = $t.Length - $s.Length
    $step = [Math]::Min($rest, [Math]::Max(1, [int][Math]::Ceiling($rest / 10)))
    $script:typer.shown = $t.Substring(0, $s.Length + $step)
    Render-LiveCaption
    return
  }
  if ($script:cap.completing) {
    if ($null -eq $script:cap.completing.typedAt) {
      $script:cap.completing.typedAt = Get-Date
      return
    }
    $elapsed = ((Get-Date) - $script:cap.completing.typedAt).TotalMilliseconds
    $wait = if ($script:cap.queuedCur) { $HOLD_NEXT_MS } else { $HOLD_IDLE_MS }
    if ($elapsed -ge $wait) { Commit-Completing }
  }
})

# ---------- Bucle ----------
$script:hintShown = $false
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 300
$timer.Add_Tick({
  if ($script:pending -and $script:pending.IsCompleted) { Complete-Translation }

  $raw = Read-Captions
  if ($null -eq $raw) {
    if (-not $script:hintShown) {
      Show-Prev ''
      Show-Current 'Abriendo "Subtítulos en directo" de Windows…' ''
      Set-Status '· se abren solos, no hace falta Win+Ctrl+L'
      $script:hintShown = $true
    } elseif (((Get-Date) - $script:lc.since).TotalSeconds -gt 20 -and -not $script:lc.slowHint) {
      # Primera vez: Windows muestra un aviso que hay que aceptar y baja el idioma.
      Set-Status '· ¿tarda? Si ves la ventana de Windows, acepta el aviso y elige Inglés. Clic derecho = reabrir'
      $script:lc.slowHint = $true
    }
    return
  }
  if ($script:hintShown) { Show-Current '' ''; Set-Status '● escuchando'; $script:hintShown = $false; $script:lc.slowHint = $false; $script:lc.since = Get-Date }

  if ($raw -eq '') {
    $wait = '● listo · esperando que se hable en inglés'
    if ($script:liveView.status -ne $wait -and -not $script:history.Count) { Set-Status $wait }
    return
  }
  if ($script:liveView.status -like '● listo*') { Set-Status '● escuchando' }
  Step-Captions $raw (Get-Date)
})

$form.Add_Shown({ Set-Status '● iniciando'; $timer.Start(); $anim.Start() })
$form.Add_FormClosing({
  $timer.Stop(); $anim.Stop()
  Close-LiveCaptions
  Save-Config
  $http.Dispose()
})

[System.Windows.Forms.Application]::Run($form)
$mutex.ReleaseMutex()
