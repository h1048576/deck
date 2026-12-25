param(
    [Parameter(Mandatory = $true)][ValidateSet('codex', 'dsh', 'workbuddy')][string]$ApplicationId,
    [Parameter(Mandatory = $true)][int]$WindowProcessId,
    [int64]$StartTicks = 0,
    [int]$Port = 0
)

$ErrorActionPreference = 'Stop'
$application = Get-Process -Id $WindowProcessId -ErrorAction SilentlyContinue
if (!$application -or $application.HasExited) { return }
$names = switch ($ApplicationId) {
    'dsh' { 'DeepSeek Harness' }
    'workbuddy' { 'WorkBuddy', 'WorkBuddy-app' }
    'codex' { 'Codex', 'ChatGPT' }
}
if ($application.ProcessName -notin $names) { return }
$started = $application.StartTime.ToUniversalTime().Ticks
if (!$StartTicks) {
    # 独立于启动脚本和 Deck，只跟踪这一次启动的桌面进程。
    $arguments = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'),
        '-ApplicationId', $ApplicationId, '-WindowProcessId', $WindowProcessId, '-StartTicks', $started, '-Port', $Port)
    Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -ArgumentList $arguments -WindowStyle Hidden
    return
}
if ($started -ne $StartTicks) { return }
$executable = $application.Path

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

namespace Wide {
    public static class CloseWatcher {
        private delegate bool WindowCallback(IntPtr window, IntPtr parameter);
        [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr window, uint command);
        [DllImport("user32.dll")] private static extern int GetWindowLongW(IntPtr window, int index);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder text, int size);

        // 进入全屏时窗口样式可能改变，已识别的窗口仍按可见性判断。
        private static readonly System.Collections.Generic.HashSet<IntPtr> mainWindows = new System.Collections.Generic.HashSet<IntPtr>();
        // 有可见主窗口返回 1，只有对话框或枚举失败返回 -1，主窗口均已关闭或隐藏返回 0。
        public static int State(int pid) {
            int state = 0;
            var name = new StringBuilder(64);
            bool ok = EnumWindows(delegate(IntPtr hwnd, IntPtr parameter) {
                uint owner;
                GetWindowThreadProcessId(hwnd, out owner);
                if (owner != pid || !IsWindowVisible(hwnd)) return true;
                GetClassName(hwnd, name, name.Capacity);
                if (name.ToString() == "#32770") state = -1;
                if (GetWindow(hwnd, 4) != IntPtr.Zero || !name.ToString().StartsWith("Chrome_WidgetWin_")) return true;
                // 最小化仍计为打开。忽略浮层、启动画面和工具窗口。
                if (mainWindows.Contains(hwnd) || ((GetWindowLongW(hwnd, -20) & 0x80) == 0 &&
                    ((GetWindowLongW(hwnd, -16) & 0x10000) != 0 || IsIconic(hwnd)))) {
                    mainWindows.Add(hwnd);
                    state = 1;
                    return false;
                }
                return true;
            }, IntPtr.Zero);
            return ok || state == 1 ? state : -1;
        }
    }
}
'@

function Request-ApplicationQuit {
    . (Join-Path $PSScriptRoot 'codex-wide/cdp.ps1')
    if ($ApplicationId -eq 'workbuddy') {
        $pagePattern = '/renderer/index\.html(?:$|[?#])'
        $expression = '(() => { if (typeof window.__wbInvoke !== "function") return false; return window.__wbInvoke("executeMenuCommand", {}, "menu.quitApp").then(() => true, () => false); })()'
    } else {
        $pagePattern = '^app://-/index\.html(?:$|[?#])'
        $expression = '(() => { if (!window.electronBridge?.sendMessageFromView) return false; window.electronBridge.sendMessageFromView({type:"quit-app"}); return true; })()'
    }
    $page = Get-CdpTargets $Port | Where-Object {
        $_.url -match $pagePattern -and $_.url -notmatch '[?&]initialRoute=' -and
        $_.webSocketDebuggerUrl -like "ws://127.0.0.1:$Port/devtools/page/*"
    } | Select-Object -First 1
    if (!$page) { return $false }
    if ($application.HasExited -or [Wide.CloseWatcher]::State($WindowProcessId) -ne 0) { return $true }
    # 走应用自身的退出流程，保留用户取消退出的机会。
    $reply = Invoke-CdpCommand $page.webSocketDebuggerUrl 'Runtime.evaluate' @{
        expression = $expression
        awaitPromise = $true
        returnByValue = $true
    } -PassThru
    return $reply.result.result.value -eq $true
}

$opened = $false
while (!$application.WaitForExit(500)) {
    $state = [Wide.CloseWatcher]::State($WindowProcessId)
    if ($state -eq 1) { $opened = $true; continue }
    if (!$opened -or $state -ne 0) { continue }
    # 等待窗口切换、重新显示和应用主动退出。
    if ($application.WaitForExit(1000)) { break }
    if ([Wide.CloseWatcher]::State($WindowProcessId) -ne 0) { continue }
    $opened = $false
    if ($ApplicationId -in 'codex', 'workbuddy' -and $Port) {
        try { if (Request-ApplicationQuit) { continue } }
        catch { if ($application.HasExited) { break } }
    }
    & (Join-Path $PSScriptRoot 'quit-application.ps1') -ExecutablePath $executable -ApplicationId $ApplicationId -ClosedProcess $application
}
