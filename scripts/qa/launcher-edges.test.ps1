# Pure synthetic COLORREF samples; no Win32 calls or real window needed.
$ErrorActionPreference = 'Stop'
if (-not ('NexusQA.LauncherEdges' -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot 'LauncherEdges.cs') }
$dark = [uint[]](@(0x1f2118) * 12)
$light = [uint[]](@(0xfffdfd) * 12)
$white = [uint[]](@(0xffffff) * 12)
$accent = [uint[]](@(0xffffff) * 4 + @(0xabcdef) * 8)
$almost = [uint[]](@(0xffffff) * 11 + @(0x123456))
function Check-Run([uint[][]]$Strip, [int]$Width) {
    $actual = [NexusQA.LauncherEdges]::WhiteRun($Strip)
    if ($actual -ne $Width) { throw "Expected $Width, got $actual" }
}
Check-Run @($dark, $light, $dark) 0
Check-Run @($white, $white, $almost, $dark) 3
Check-Run @($white, $dark, $white, $light) 1
Check-Run @($dark, $accent, $accent, $accent) 0
Check-Run @($light, $white, $white, $light) 2
$invalid = $dark.Clone()
$invalid[4] = [uint32]::MaxValue
$refused = $false
try { [void][NexusQA.LauncherEdges]::WhiteRun(@($dark, $invalid)) }
catch { $refused = $_.Exception.Message -like '*unavailable*' }
if (-not $refused) { throw 'Invalid GDI samples must fail.' }
'PASS: 6 synthetic stripe checks (no native desktop read)'
