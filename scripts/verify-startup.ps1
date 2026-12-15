# Same disposable-desktop requirements as the smoke test. No real profile.
[CmdletBinding()]
param(
    [switch]$DisposableSession,
    [string]$ExePath = (Join-Path $PSScriptRoot '..\src-tauri\target\release\nexus-clipboard.exe'),
    [string]$ReportPath
)
& (Join-Path $PSScriptRoot 'smoke.ps1') -StartupOnly -DisposableSession:$DisposableSession -ExePath $ExePath -ReportPath $ReportPath
