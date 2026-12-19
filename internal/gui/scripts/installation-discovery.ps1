# 按原优先级枚举，先读名称，避免 PowerShell 为所有已安装程序展开全部注册表属性。
function Read-DeckInstallEntries {
    $uninstall = 'Software\Microsoft\Windows\CurrentVersion\Uninstall'
    $roots = @(
        @{ Hive = [Microsoft.Win32.Registry]::CurrentUser; Path = $uninstall }
        @{ Hive = [Microsoft.Win32.Registry]::LocalMachine; Path = $uninstall }
        @{ Hive = [Microsoft.Win32.Registry]::LocalMachine; Path = 'Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall' }
    )
    foreach ($root in $roots) {
        $parent = $null
        try {
            $parent = $root.Hive.OpenSubKey($root.Path)
            if (-not $parent) { continue }
            foreach ($name in $parent.GetSubKeyNames()) {
                $key = $null
                try {
                    $key = $parent.OpenSubKey($name)
                    if (-not $key) { continue }
                    $display = $key.GetValue('DisplayName')
                    if ($display -notmatch '^(?:Droid|Factory|Paseo|DeepSeek Harness|WorkBuddy|ZCode|Antigravity)(?:\s|$)') { continue }
                    [pscustomobject]@{
                        DisplayName = $display
                        DisplayIcon = $key.GetValue('DisplayIcon')
                        InstallLocation = $key.GetValue('InstallLocation')
                        UninstallString = $key.GetValue('UninstallString')
                    }
                } catch [System.Security.SecurityException], [UnauthorizedAccessException], [IO.IOException] {
                    continue
                } finally {
                    if ($key) { $key.Dispose() }
                }
            }
        } catch [System.Security.SecurityException], [UnauthorizedAccessException], [IO.IOException] {
            continue
        } finally {
            if ($parent) { $parent.Dispose() }
        }
    }
}

function Get-DeckInstallEntries {
    # 仅批量检测设置此对象。启动、重启和单独检测均重新读取。
    if ($null -eq $deckDetectionBatch) { return Read-DeckInstallEntries }
    if (-not $deckDetectionBatch.ContainsKey('entries')) {
        $deckDetectionBatch.entries = @(Read-DeckInstallEntries)
    }
    $deckDetectionBatch.entries
}

# 仅用于安装发现。按进程名先筛选，未运行时不用加载 CIM 或枚举进程详情。
function Get-DeckProcessCandidates([string[]]$Names) {
    $running = $null
    try {
        if ($null -ne $deckDetectionBatch) { $running = $deckDetectionBatch.running }
        if ($null -eq $running) {
            $running = @{}
            foreach ($process in [Diagnostics.Process]::GetProcesses()) {
                try { $running[$process.ProcessName + '.exe'] = $true }
                finally { $process.Dispose() }
            }
            if ($null -ne $deckDetectionBatch) { $deckDetectionBatch.running = $running }
        }
    } catch {
        # 系统进程快照不可用时仍按原途径查找。
        $running = $null
    }
    $filters = foreach ($name in $Names) {
        if ($null -eq $running -or $running.ContainsKey($name)) { "Name = '$name'" }
    }
    if (-not $filters) { return }
    $items = @(Get-CimInstance Win32_Process -Property Name,ExecutablePath -Filter ($filters -join ' OR ') -ErrorAction SilentlyContinue)
    foreach ($name in $Names) {
        foreach ($item in $items) {
            if ($item.Name -eq $name) { $item }
        }
    }
}
