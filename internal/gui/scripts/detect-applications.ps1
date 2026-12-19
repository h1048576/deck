# 同一次状态查询共用 PowerShell、Appx 模块和注册表快照。各应用仍在独立脚本作用域执行。
$ErrorActionPreference = 'Stop'
$inputReader = [IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
$requests = $inputReader.ReadToEnd() | ConvertFrom-Json
$deckDetectionBatch = @{}
$results = @{}
foreach ($request in $requests) {
    $id = $request.id
    $scriptPath = Join-Path $PSScriptRoot "$id-wide/$id.ps1"
    try {
        $output = & $scriptPath -DetectOnly -ExecutablePath $request.path 6>$null
        if ($LASTEXITCODE -eq 0) {
            $results[$id] = $output | ConvertFrom-Json
        } else {
            $results[$id] = $null
        }
    } catch {
        # 缺少结果的条目交回 Go 单独检测。
        continue
    }
}
ConvertTo-Json -InputObject $results -Compress
exit 0
