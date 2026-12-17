# Punch Live — Copyright (C) 2026 Athan Espinoza
# SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
# Compila Punch.exe: un lanzador chico que ejecuta punch-live.ps1 dentro de un proceso llamado "Punch"
# (así se ve con ese nombre y el ícono de la lata en el Administrador de tareas).
# Usa el compilador de C# que ya trae Windows. Correr de nuevo sólo si se cambia este archivo;
# los cambios en punch-live.ps1 se toman solos, porque Punch.exe lo lee al arrancar.

# Uso: powershell -File build-punch-exe.ps1 [-Out ruta\Punch.exe]
# Tiene que correr en Windows PowerShell 5.1 (powershell.exe), no en pwsh: enlaza System.Management.Automation 5.1.
param([string]$Out = (Join-Path $PSScriptRoot 'Punch.exe'))

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$out = [System.IO.Path]::GetFullPath($Out)
New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null # p. ej. dist/ todavía no existe
$ico = Join-Path $here '..\extension\icons\punch.ico'
# La versión del .exe es la misma de la extensión (extension/manifest.json), así todo sale numerado igual.
$version = (Get-Content (Join-Path $here '..\extension\manifest.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw "Versión inválida en manifest.json: $version" }

$src = @'
using System;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using System.Management.Automation;
using System.Management.Automation.Runspaces;

[assembly: AssemblyTitle("Punch")]
[assembly: AssemblyProduct("Punch")]
[assembly: AssemblyDescription("Punch Live: subtitulos en vivo traducidos al espanol")]
[assembly: AssemblyCompany("Athan Espinoza")]
[assembly: AssemblyCopyright("Copyright (C) 2026 Athan Espinoza — GNU AGPL-3.0")]
[assembly: AssemblyVersion("__VERSION__.0")]
[assembly: AssemblyFileVersion("__VERSION__.0")]

public static class PunchMain
{
    [STAThread]
    public static int Main()
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(dir, "punch-live.ps1");
        string logDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PunchLive");
        if (!File.Exists(script))
        {
            MessageBox.Show("No encuentro punch-live.ps1 al lado de Punch.exe.", "Punch");
            return 1;
        }

        // Mismo comportamiento que "Punch Live.cmd": política Bypass sólo para este proceso,
        // y el hilo principal en STA, que WinForms necesita.
        InitialSessionState iss = InitialSessionState.CreateDefault();
        iss.ExecutionPolicy = Microsoft.PowerShell.ExecutionPolicy.Bypass;
        using (Runspace rs = RunspaceFactory.CreateRunspace(iss))
        {
            rs.ApartmentState = ApartmentState.STA;
            rs.ThreadOptions = PSThreadOptions.UseCurrentThread;
            rs.Open();
            using (PowerShell ps = PowerShell.Create())
            {
                ps.Runspace = rs;
                ps.AddCommand(script); // como archivo: así $PSScriptRoot apunta a esta carpeta
                try
                {
                    ps.Invoke();
                }
                catch (Exception e)
                {
                    Log(logDir, e.ToString());
                    MessageBox.Show("Punch Live se cerró por un error:\n\n" + e.Message +
                        "\n\nDetalle en %APPDATA%\\PunchLive\\error.log", "Punch");
                    return 1;
                }
                if (ps.HadErrors)
                {
                    foreach (ErrorRecord r in ps.Streams.Error) Log(logDir, r.ToString() + "\n" + r.InvocationInfo.PositionMessage);
                }
            }
        }
        return 0;
    }

    static void Log(string dir, string msg)
    {
        try
        {
            Directory.CreateDirectory(dir);
            File.AppendAllText(Path.Combine(dir, "error.log"), DateTime.Now.ToString("s") + "  " + msg + Environment.NewLine);
        }
        catch { }
    }
}
'@

$cp = New-Object System.CodeDom.Compiler.CompilerParameters
$cp.GenerateExecutable = $true
$cp.OutputAssembly = $out
$cp.CompilerOptions = "/target:winexe /win32icon:`"$((Resolve-Path $ico).Path)`""
[void]$cp.ReferencedAssemblies.AddRange(@('System.dll', 'System.Core.dll', 'System.Windows.Forms.dll', [psobject].Assembly.Location))
if (Test-Path $out) { Remove-Item $out }
Add-Type -TypeDefinition $src.Replace('__VERSION__', $version) -CompilerParameters $cp
"Listo: $out"
