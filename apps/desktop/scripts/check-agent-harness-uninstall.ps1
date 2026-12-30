# Install and uninstall Agent Harness silently; the folders of DeepSeek Harness must survive.
param([Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = 'Stop'
$installed = "$env:LOCALAPPDATA\Programs\Agent Harness"
$others = "$HOME\.dsh", "$env:APPDATA\@deepseek-ai\dsh-desktop", "$env:APPDATA\DeepSeek Harness", "$env:LOCALAPPDATA\@deepseek-aidsh-desktop-updater"
foreach ($folder in $others) {
    New-Item -ItemType Directory -Force $folder | Out-Null
    Set-Content "$folder\keep-me.txt" 'belongs to DeepSeek Harness'
}
$own = "$env:APPDATA\Agent Harness"
New-Item -ItemType Directory -Force $own | Out-Null
Set-Content "$own\mine.txt" 'belongs to Agent Harness'

$setup = Start-Process $Installer '/S' -PassThru
if (-not $setup.WaitForExit(300000) -or $setup.ExitCode) { throw "The installer ended with $($setup.ExitCode)" }
if (-not (Test-Path "$installed\Agent Harness.exe")) { throw "Not installed in $installed" }
$entry = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' | Where-Object DisplayName -like 'Agent Harness*'
if (-not $entry) { throw 'No entry in Installed apps' }
"Installed: $($entry.DisplayName)"

Start-Process "$installed\Uninstall Agent Harness.exe" '/S' -Wait
$deadline = (Get-Date).AddMinutes(4)
while ((Test-Path "$installed\Agent Harness.exe") -and (Get-Date) -lt $deadline) { Start-Sleep 2 }
if (Test-Path "$installed\Agent Harness.exe") { throw 'Still installed' }
Start-Sleep 5
$lost = $others | Where-Object { -not (Test-Path "$_\keep-me.txt") }
if ($lost) { throw "Uninstalling Agent Harness deleted DeepSeek Harness data: $($lost -join ', ')" }
"Uninstalled. DeepSeek Harness folders kept: $($others.Count) of $($others.Count). Own data removed: $(-not (Test-Path "$own\mine.txt"))"
