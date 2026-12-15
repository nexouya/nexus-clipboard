# Run ONLY on an unlocked disposable Windows VM, with pwsh -STA.
# Never reads the current clipboard, deletes a profile, or drives another app.
# This test replaces the disposable session's clipboard with synthetic values.
[CmdletBinding()]
param(
    [switch]$DisposableSession,
    [string]$ExePath = (Join-Path $PSScriptRoot '..\src-tauri\target\release\nexus-clipboard.exe'),
    [string]$ReportPath,
    [switch]$StartupOnly,
    [switch]$CheckLauncherEdges,
    [ValidateRange(5, 120)][int]$IdleSeconds = 15,
    [ValidateRange(5, 100)][int]$Samples = 20
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $DisposableSession) { throw 'Refusing: use -DisposableSession only on a fresh, disposable Windows desktop. Never on a personal session.' }
if ($CheckLauncherEdges -and $StartupOnly) { throw 'Launcher probing requires a full disposable smoke run.' }
if ($PSVersionTable.PSVersion.Major -lt 7 -or -not $IsWindows) { throw 'Requires Windows PowerShell Core 7+.' }
if (-not [Environment]::UserInteractive -or [Threading.Thread]::CurrentThread.GetApartmentState() -ne 'STA') {
    throw 'An interactive desktop with pwsh -STA is required.'
}
if ($env:GITHUB_ACTIONS -eq 'true' -and $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Refusing to drive clipboard tests on a self-hosted runner.'
}
$ExePath = (Resolve-Path -LiteralPath $ExePath).Path
if ([IO.Path]::GetFileName($ExePath) -ne 'nexus-clipboard.exe') { throw 'Expected nexus-clipboard.exe.' }
if (Get-Process -Name nexus-clipboard -ErrorAction SilentlyContinue) { throw 'An instance is already running.' }
$dataDir = Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'dev.nexus.clipboard'
if (Test-Path -LiteralPath $dataDir) { throw 'Profile exists. Refusing to launch; provision a clean disposable account instead.' }
if ($ReportPath -and (Test-Path -LiteralPath $ReportPath)) { throw 'Report path already exists.' }
if (-not $StartupOnly) {
    $nodePath = (Get-Command node -CommandType Application).Source
    if ([int](& $nodePath -p 'Number(process.versions.node.split(".")[0])') -lt 24) { throw 'Node 24+ is required.' }
    Add-Type -AssemblyName System.Windows.Forms
    if ($CheckLauncherEdges -and -not ('NexusQA.LauncherEdges' -as [type])) {
        Add-Type -Path (Join-Path $PSScriptRoot 'qa/LauncherEdges.cs')
    }
}

function Get-Snapshot([int]$RootId) {
    # Do not collect paths, window titles or command lines.
    $all = @(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name)
    $ids = [Collections.Generic.HashSet[int]]::new()
    [void]$ids.Add($RootId)
    do {
        $before = $ids.Count
        foreach ($p in $all) {
            if ($ids.Contains([int]$p.ParentProcessId) -and $p.Name -eq 'msedgewebview2.exe') {
                [void]$ids.Add([int]$p.ProcessId)
            }
        }
    } until ($ids.Count -eq $before)
    $result = @{}
    foreach ($processId in $ids) {
        $p = Get-Process -Id $processId -ErrorAction SilentlyContinue
        if ($p -and -not $p.HasExited) {
            $result[$processId] = @{
                cpu = $p.TotalProcessorTime.TotalMilliseconds
                ram = $p.WorkingSet64
                privateBytes = $p.PrivateMemorySize64
                started = $p.StartTime.Ticks
            }
        }
    }
    if (-not $result.ContainsKey($RootId) -or $result.Count -lt 2) { throw 'App or WebView2 not found.' }
    return $result
}

function Get-Idle($Before, $After, $Seconds, $RootId) {
    $cpu = 0.0; $working = 0L; $privateBytes = 0L; $stable = 0
    foreach ($key in $After.Keys) {
        $working += $After[$key].ram
        $privateBytes += $After[$key].privateBytes
        if ($Before.ContainsKey($key) -and $Before[$key].started -eq $After[$key].started) {
            $cpu += ($After[$key].cpu - $Before[$key].cpu)
            $stable++
        }
    }
    $logical = [Environment]::ProcessorCount
    $rootCpu = $After[$RootId].cpu - $Before[$RootId].cpu
    return [ordered]@{
        elapsed_s = [math]::Round($Seconds, 3)
        logical_processors = $logical
        app_cpu_machine_percent = [math]::Round(100 * $rootCpu / (1000 * $Seconds * $logical), 4)
        app_working_set_mib = [math]::Round($After[$RootId].ram / 1MB, 2)
        app_private_mib = [math]::Round($After[$RootId].privateBytes / 1MB, 2)
        tree_cpu_machine_percent = [math]::Round(100 * $cpu / (1000 * $Seconds * $logical), 4)
        tree_summed_working_set_mib = [math]::Round($working / 1MB, 2)
        tree_private_mib = [math]::Round($privateBytes / 1MB, 2)
        processes_start = $Before.Count
        processes_end = $After.Count
        cpu_sampled_processes = $stable
    }
}

function Get-Latencies([double[]]$Values) {
    $sorted = @($Values | Sort-Object)
    return @{
        samples = $sorted.Count
        p50_ms = [math]::Round($sorted[[int][math]::Ceiling($sorted.Count * 0.50) - 1], 3)
        p95_ms = [math]::Round($sorted[[int][math]::Ceiling($sorted.Count * 0.95) - 1], 3)
        max_ms = [math]::Round($sorted[-1], 3)
    }
}

function Write-Fixture([string]$Kind, [string]$Value) {
    # The poller is already running. Timing includes SetText and IPC to a
    # read-only SQLite observer; it is an upper bound, not an internal timer.
    $line = @{ kind = $Kind; text = $Value } | ConvertTo-Json -Compress
    $timer = [Diagnostics.Stopwatch]::StartNew()
    [Windows.Forms.Clipboard]::SetText($Value)
    $probe.StandardInput.WriteLine($line)
    $reply = $probe.StandardOutput.ReadLineAsync().WaitAsync([TimeSpan]::FromSeconds(8)).GetAwaiter().GetResult()
    $timer.Stop()
    if ($reply -ne 'ok') { throw "Capture/classification failed for $Kind." }
    return $timer.Elapsed.TotalMilliseconds
}

$proc = $null; $probe = $null; $form = $null; $probeStarted = $false
$oldLog = $env:NEXUS_LOG; $oldDir = $env:NEXUS_DATA_DIR
$out = [IO.Path]::GetTempFileName()
$err = [IO.Path]::GetTempFileName()
try {
    $env:NEXUS_LOG = 'info'
    $env:NEXUS_DATA_DIR = $dataDir
    $proc = Start-Process -FilePath $ExePath -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
    $startup = [Diagnostics.Stopwatch]::StartNew()
    do {
        if ($proc.HasExited) { throw 'Nexus exited during startup.' }
        Start-Sleep -Milliseconds 250
        $logs = [IO.File]::ReadAllText($out) + [IO.File]::ReadAllText($err)
        $logged = ($logs -match 'clipboard watcher started' -and $logs -match 'Nexus Clipboard is ready')
        # A GUI-subsystem release may have no inherited stdout. The smoke
        # path proves capture via exact SQLite rows plus an actual paste. A
        # startup-only run cannot provide that fallback, so require both logs.
        $hasDb = Test-Path -LiteralPath (Join-Path $dataDir 'history.db')
        $ready = $hasDb -and ($logged -or (-not $StartupOnly -and $startup.Elapsed.TotalSeconds -ge 6))
    } until ($ready -or $startup.Elapsed.TotalSeconds -gt 30)
    if (-not $ready -or -not (Test-Path -LiteralPath (Join-Path $dataDir 'history.db'))) {
        throw 'Missing startup log or history database.'
    }
    if ($logs -match '\b(WARN|ERROR)\b') { throw 'Startup reported a degraded subsystem. Inspect the disposable VM logs locally.' }
    $marker = Join-Path $dataDir '.nexus-qa'
    [IO.File]::WriteAllText($marker, 'nexus.synthetic.v1')
    $report = [ordered]@{
        scope = 'Disposable Windows desktop, native synthetic capture and quick paste'
        executable_sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $ExePath).Hash
        windows_version = [Environment]::OSVersion.VersionString
        startup = 'ok'
        startup_log_observed = $logged
    }

    if (-not $StartupOnly) {
        # Sample idle state before the probe/test form or any capture traffic.
        Start-Sleep -Seconds 6
        $before = Get-Snapshot $proc.Id
        $watch = [Diagnostics.Stopwatch]::StartNew()
        Start-Sleep -Seconds $IdleSeconds
        $after = Get-Snapshot $proc.Id
        $watch.Stop()
        $report['idle'] = Get-Idle $before $after $watch.Elapsed.TotalSeconds $proc.Id

        $probe = [Diagnostics.Process]::new()
        $probe.StartInfo.FileName = $nodePath
        $probe.StartInfo.UseShellExecute = $false
        $probe.StartInfo.RedirectStandardInput = $true
        $probe.StartInfo.RedirectStandardOutput = $true
        $probe.StartInfo.ArgumentList.Add((Join-Path $PSScriptRoot 'qa\capture-probe.mjs'))
        $probeStarted = $probe.Start()
        if (-not $probeStarted) { throw 'Cannot start fixture probe.' }
        $probe.StandardInput.AutoFlush = $true
        $response = $probe.StandardOutput.ReadLineAsync().WaitAsync([TimeSpan]::FromSeconds(8)).GetAwaiter().GetResult()
        if ($response -ne 'ready') { throw 'Fixture probe failed.' }

        $form = [Windows.Forms.Form]::new()
        $form.Text = 'Nexus synthetic paste target'
        $field = [Windows.Forms.TextBox]::new()
        $form.Controls.Add($field)
        $form.Show()
        $form.Activate()
        [void]$field.Focus()
        [Windows.Forms.Application]::DoEvents()
        if (-not $field.Focused) { throw 'No interactive foreground target.' }

        $seed = [Guid]::NewGuid().ToString('N').Substring(0, 8)
        [void](Write-Fixture 'link' "https://example.com/qa-$seed")
        [void](Write-Fixture 'json' ('{"fixture":"' + $seed + '"}'))
        [void](Write-Fixture 'code' "pub fn sample() {`n    let mut n = 42;`n    println!(`"{}`", n);`n}")
        [void](Write-Fixture 'secret' 'password=NexusFixturePlaintextCannotPersist')

        $captures = @(); $pastes = @()
        for ($i = 0; $i -le $Samples; $i++) {
            # Two new rows guarantee the second-most-recent target. The first
            # complete pair is an unmeasured warmup. No reads of clipboard data.
            $first = "Synthetic note $seed alpha $i"
            $last = "Synthetic note $seed beta $i"
            [void](Write-Fixture 'text' $first)
            [Windows.Forms.Application]::DoEvents()
            Start-Sleep -Milliseconds 30
            $capture = Write-Fixture 'text' $last
            $field.Clear()
            [Windows.Forms.Application]::DoEvents()
            if (-not $field.Focused -or $proc.HasExited) { throw 'Paste target lost focus or Nexus exited.' }
            $timer = [Diagnostics.Stopwatch]::StartNew()
            [Windows.Forms.SendKeys]::SendWait('^+b')
            while ($field.Text.Length -eq 0 -and $timer.ElapsedMilliseconds -lt 5000) {
                [Windows.Forms.Application]::DoEvents()
                [Threading.Thread]::Sleep(2)
            }
            $timer.Stop()
            if ($field.Text -cne $first) { throw 'Wrong or missing quick-paste result.' }
            if ($i -gt 0) { $captures += $capture; $pastes += $timer.Elapsed.TotalMilliseconds }
            Start-Sleep -Milliseconds 250
        }
        $report['clipboard_to_db'] = Get-Latencies $captures
        $report['hotkey_to_textbox'] = Get-Latencies $pastes
        $report['classified_kinds'] = @('text','link','json','code','secret')
        & $nodePath (Join-Path $PSScriptRoot 'inspect-db.mjs')
        if ($LASTEXITCODE -ne 0) { throw 'Missing fixture rows.' }
        & $nodePath (Join-Path $PSScriptRoot 'verify-encryption.mjs')
        if ($LASTEXITCODE -ne 0) { throw 'Synthetic encryption check failed.' }
        $report['encrypted_fixture'] = 'ok'
        if ($CheckLauncherEdges) {
            # Only after all latency samples. The picker is opened from our
            # disposable foreground textbox, and only its own DC is sampled.
            [Windows.Forms.Application]::DoEvents()
            if (-not $field.Focused -or $proc.HasExited) { throw 'Test textbox lost focus.' }
            [Windows.Forms.SendKeys]::SendWait('^+v')
            $timer = [Diagnostics.Stopwatch]::StartNew()
            do {
                [Windows.Forms.Application]::DoEvents()
                Start-Sleep -Milliseconds 40
                $ours = [NexusQA.LauncherEdges]::IsPicker($proc.Id)
            } until ($ours -or $timer.ElapsedMilliseconds -gt 5000)
            if (-not $ours) { throw 'Native picker did not take foreground focus.' }
            Start-Sleep -Milliseconds 500
            $report['launcher_edges'] = [NexusQA.LauncherEdges]::Probe($proc.Id)
            if ([NexusQA.LauncherEdges]::IsPicker($proc.Id)) { [Windows.Forms.SendKeys]::SendWait('{ESC}') }
        }
    }
    if ($proc.HasExited) { throw 'Unexpected Nexus exit.' }
    $json = $report | ConvertTo-Json -Depth 6
    if ($ReportPath) { $json | Out-File -LiteralPath $ReportPath -NoClobber -Encoding utf8 }
    $json
    if ($CheckLauncherEdges -and $report['launcher_edges']['suspect_band']) {
        throw 'Possible white picker band: inspect the edge widths and confirm visually on the test VM.'
    }
}
finally {
    if ($form) { $form.Dispose() }
    if ($probe -and $probeStarted -and -not $probe.HasExited) {
        $probe.StandardInput.Close()
        if (-not $probe.WaitForExit(2000)) { $probe.Kill() }
    }
    if ($proc -and -not $proc.HasExited) { $proc.Kill(); [void]$proc.WaitForExit(5000) }
    $env:NEXUS_LOG = $oldLog
    $env:NEXUS_DATA_DIR = $oldDir
    # Retain the synthetic database for local inspection. Discard the entire VM
    # after testing. Never delete, rename or replace an application profile.
}
