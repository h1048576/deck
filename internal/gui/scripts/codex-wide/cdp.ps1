function Get-CdpTargets([int]$CdpPort) {
    try {
        @((Invoke-RestMethod -Uri "http://127.0.0.1:$CdpPort/json/list" -TimeoutSec 1) |
            Where-Object { $_.type -eq 'page' -and $_.webSocketDebuggerUrl })
    } catch {
        @()
    }
}

function Invoke-CdpCommand([string]$WebSocketUrl, [string]$Method, [hashtable]$Params, [switch]$PassThru) {
    $ws = [Net.WebSockets.ClientWebSocket]::new()
    $cts = [Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds(3))
    try {
        $ws.ConnectAsync([Uri]$WebSocketUrl, $cts.Token).GetAwaiter().GetResult()
        $payload = @{
            id     = Get-Random -Minimum 1000 -Maximum 999999
            method = $Method
            params = $Params
        } | ConvertTo-Json -Compress -Depth 8

        $bytes = [Text.Encoding]::UTF8.GetBytes($payload)
        $segment = [ArraySegment[byte]]::new($bytes)
        $ws.SendAsync(
            $segment,
            [Net.WebSockets.WebSocketMessageType]::Text,
            $true,
            $cts.Token
        ).GetAwaiter().GetResult()

        # Read one response so Chromium has processed the command before we disconnect.
        $buffer = New-Object byte[] 65536
        $receiveSegment = [ArraySegment[byte]]::new($buffer)
        $response = $ws.ReceiveAsync($receiveSegment, $cts.Token).GetAwaiter().GetResult()
        if ($PassThru -and $response.EndOfMessage -and $response.Count) {
            [Text.Encoding]::UTF8.GetString($buffer, 0, $response.Count) | ConvertFrom-Json
        }
    } finally {
        try {
            if ($ws.State -eq [Net.WebSockets.WebSocketState]::Open) {
                $ws.CloseAsync(
                    [Net.WebSockets.WebSocketCloseStatus]::NormalClosure,
                    'done',
                    $cts.Token
                ).GetAwaiter().GetResult()
            }
        } catch {}
        $ws.Dispose()
        $cts.Dispose()
    }
}
