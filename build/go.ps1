# 在本次命令内使用 .go-version 指定的 Go，支持 Windows PowerShell 5.1。
$ErrorActionPreference = 'Stop'
$version = (Get-Content -LiteralPath "$PSScriptRoot\..\.go-version" -Raw).Trim()
if ($version -notmatch '^\d+\.\d+\.\d+$') {
    throw '.go-version 需要完整的 Go 版本号'
}

$gHome = if ($env:G_HOME) { $env:G_HOME } else { Join-Path $HOME '.g' }
$bin = Join-Path $gHome "versions\$version\bin"
$oldPath = $env:Path
$oldRoot = $env:GOROOT
$oldToolchain = $env:GOTOOLCHAIN
$oldModuleMode = $env:GO111MODULE
try {
    if (Test-Path -LiteralPath "$bin\go.exe" -PathType Leaf) {
        $env:Path = "$bin;$oldPath"
    }
    $env:GOROOT = $null
    $env:GOTOOLCHAIN = 'local'
    $env:GO111MODULE = 'on'
    $go = Get-Command go.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (!$go -or (& $go.Source env GOVERSION) -ne "go$version") {
        throw "未找到 Go $version，请检查 $bin 或 PATH 中的 Go 版本。"
    }
    # Windows PowerShell 5.1 转发 @args 时会把以减号开头的 ldflags 拆开。
    $goArgs = [string[]]$args
    & $go.Source @goArgs
    exit $LASTEXITCODE
}
finally {
    $env:Path = $oldPath
    $env:GOROOT = $oldRoot
    $env:GOTOOLCHAIN = $oldToolchain
    $env:GO111MODULE = $oldModuleMode
}
