@echo off
rem Punch Live — Copyright (C) 2026 Athan Espinoza · Licencia GNU AGPL-3.0-or-later
rem Abre Punch Live. Si existe Punch.exe lo usa (en el Administrador de tareas aparece como "Punch").
rem Si no, cae a PowerShell sin ventana de consola. La politica "Bypass" aplica solo a este proceso.
if exist "%~dp0Punch.exe" (
  start "" "%~dp0Punch.exe"
) else (
  start "" powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0punch-live.ps1"
)
