#!/usr/bin/env bash
# 两个构建入口共用 Windows 资源生成、编译参数和启动流程。
SCRIPT_NAME="$(basename -- "$0")"
DEFAULT_VERSION="0.0.1"
EXE_PATH="$ROOT_DIR/dist/deck.exe"

usage() {
    cat <<EOF
用法: ./$SCRIPT_NAME [选项] [版本号]

选项:
  -v, --version <版本>  指定版本号（形如 0.1.0），默认 $DEFAULT_VERSION
  -n, --no-run          构建完成后不运行
  -h, --help            显示本帮助

示例:
  ./$SCRIPT_NAME
  ./$SCRIPT_NAME 0.1.0
  ./$SCRIPT_NAME --version 0.1.0 --no-run

产物:
  dist/deck.exe
  $CLI_PATH
EOF
}

fail() {
    echo "错误：$*" >&2
    exit 1
}

parse_options() {
    CLI_PATH="$1/deck-cli.exe"
    shift
    VERSION="$DEFAULT_VERSION"
    RUN_AFTER_BUILD=1
    while [ $# -gt 0 ]; do
        case "$1" in
            -h|--help)
                usage
                exit 0
                ;;
            -v|--version)
                [ $# -ge 2 ] || fail "选项 $1 缺少版本号"
                VERSION="$2"
                shift 2
                ;;
            -n|--no-run)
                RUN_AFTER_BUILD=0
                shift
                ;;
            -*)
                fail "未知选项 $1（使用 --help 查看用法）"
                ;;
            *)
                VERSION="$1"
                shift
                ;;
        esac
    done

    if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
        fail "版本号必须形如 0.0.1，当前为 $VERSION"
    fi
}

# 先走窗口的忙碌检查和自动保存，只清理已失去窗口和子进程的桌面实例。
close_target() {
    local target
    case "$(uname -s)" in
        MINGW*|MSYS*|CYGWIN*) target="$(cygpath -w "$EXE_PATH")" ;;
        Linux*) command -v wslpath >/dev/null || return 0
                target="$(wslpath -w "$EXE_PATH")" ;;
        *) return 0 ;;
    esac
    command -v powershell.exe >/dev/null || return 0
    DECK_BUILD_TARGET="$target" powershell.exe -NoProfile -NonInteractive -Command '
        $ErrorActionPreference = "Stop"
        foreach ($app in (Get-Process -Name deck -ErrorAction SilentlyContinue)) {
            if ($app.Path -ne $env:DECK_BUILD_TARGET -or $app.HasExited) { continue }
            if ($app.SessionId -ne [System.Diagnostics.Process]::GetCurrentProcess().SessionId) {
                Write-Host "其他会话正在使用 deck.exe (PID $($app.Id))"
                exit 1
            }

            # 前端保存检查最多等待 15 秒，再留出退出时间。
            $timeout = if ($app.CloseMainWindow()) { 20000 } else { 5000 }
            if ($app.WaitForExit($timeout)) { continue }
            $app.Refresh()
            if ($app.HasExited) { continue }

            # serve/web 也可能没有窗口，只有桌面程序会加载 WebView2。
            if ($app.MainWindowHandle -ne 0 -or
                $app.Modules.ModuleName -notcontains "EmbeddedBrowserWebView.dll" -or
                (Get-CimInstance Win32_Process -Filter "ParentProcessId=$($app.Id)")) {
                Write-Host "deck.exe 仍在运行 (PID $($app.Id))，未强制结束"
                exit 1
            }
            Write-Host "==> 清理残留的桌面进程 deck.exe (PID $($app.Id))"
            $app.Kill()
            if (!$app.WaitForExit(5000)) { throw "进程退出超时 (PID $($app.Id))" }
        }
        exit 0
    ' || fail "请先关闭 $EXE_PATH，再重新构建"
}

# 启动构建产物。deck.exe 是 GUI 程序，用 start 脱离当前终端。
run_deck() {
    local uname_s
    uname_s="$(uname -s 2>/dev/null || true)"
    case "$uname_s" in
        MINGW*|MSYS*|CYGWIN*)
            if ! command -v cmd.exe >/dev/null 2>&1; then
                echo "==> 未找到 cmd.exe，跳过运行"
                return 0
            fi
            echo "==> 运行 deck.exe"
            MSYS_NO_PATHCONV=1 cmd.exe /c start "" "$(cygpath -w "$EXE_PATH")"
            ;;
        Linux*)
            if [ -n "${WSL_DISTRO_NAME:-}" ] || grep -qi microsoft /proc/version 2>/dev/null; then
                if ! command -v cmd.exe >/dev/null 2>&1; then
                    echo "==> 未找到 cmd.exe，跳过运行"
                    return 0
                fi
                echo "==> 运行 deck.exe"
                cmd.exe /c start "" "$(wslpath -w "$EXE_PATH")"
            else
                echo "==> 当前为 Linux 环境，跳过运行"
            fi
            ;;
        *)
            echo "==> 当前环境无法运行 Windows 可执行文件，跳过运行"
            ;;
    esac
}

# 在子进程内构建，避免将 GOROOT、临时 GOPATH 和编译目标传给桌面程序。
build_windows() (
    local resource="rsrc_deck_$$_$RANDOM"
    cd "$ROOT_DIR"
    mkdir -p "$ROOT_DIR/dist" "$(dirname -- "$CLI_PATH")"
    trap 'rm -f "${resource}_windows_amd64.syso"' EXIT

    echo "==> $(go version)"
    echo "==> 生成 Windows 资源（版本 $VERSION）"
    unset GOOS GOARCH
    go "$@" make --in build/windows/winres.json --arch amd64 \
        --out "$resource" --file-version "$VERSION" --product-version "$VERSION" \
        || fail "生成 Windows 图标和版本资源失败"

    export GOOS=windows GOARCH=amd64
    local ldflags="-s -w -X main.version=$VERSION"

    echo "==> 构建 deck-cli.exe"
    go build -tags production -trimpath -ldflags "$ldflags" -o "$CLI_PATH" deck/cli \
        || fail "构建 deck-cli.exe 失败"

    echo "==> 构建 deck.exe"
    close_target
    go build -tags production -trimpath \
        -ldflags "$ldflags -X github.com/egoist/mygo.production=1 -H windowsgui" \
        -o "$EXE_PATH" deck || fail "构建 deck.exe 失败"
)

finish_build() {
    echo "构建完成"
    ls -lh "$EXE_PATH" "$CLI_PATH"
    if [ "$RUN_AFTER_BUILD" -eq 1 ]; then
        run_deck
    fi
}
