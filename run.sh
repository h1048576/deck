#!/usr/bin/env bash
# deck 的 Windows 发布构建脚本，与 build/build-windows.ps1 的编译步骤一致，
# 但只产出可执行文件，不打包 zip、不生成校验值；构建完成后默认启动 deck.exe。
# 适用于 Git Bash / WSL / Linux 下交叉编译，纯 Linux 环境只构建不运行。
#
# 产物：dist/deck.exe、~/.deck/deck-cli.exe

set -euo pipefail

ROOT_DIR="$(dirname -- "$(realpath -- "${BASH_SOURCE[0]}")")"
SCRIPT_NAME="$(basename -- "${BASH_SOURCE[0]}")"

DEFAULT_VERSION="0.0.1"
VERSION="$DEFAULT_VERSION"
RUN_AFTER_BUILD=1
EXE_PATH="$ROOT_DIR/dist/deck.exe"
CLI_DIR="$HOME/.deck"
CLI_PATH="$CLI_DIR/deck-cli.exe"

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

command -v go >/dev/null 2>&1 || fail "未找到 go 命令，请先安装 Go"

# Windows 下正在运行的 deck.exe 会锁定输出文件，导致 go build 失败，
# 因此构建前先结束正在运行的实例。

# 成功输出命令名并返回 0；非 Windows 环境返回 1。
windows_process_cmd() {
    local name="$1"
    if command -v "$name.exe" >/dev/null 2>&1; then
        echo "$name.exe"
        return 0
    fi
    if command -v "$name" >/dev/null 2>&1; then
        echo "$name"
        return 0
    fi
    return 1
}

deck_is_running() {
    local tasklist_cmd output
    tasklist_cmd="$(windows_process_cmd tasklist)" || return 1

    output="$(MSYS_NO_PATHCONV=1 "$tasklist_cmd" /FI "IMAGENAME eq deck.exe" /NH 2>/dev/null || true)"
    # tasklist 的提示信息随系统语言变化，统一转小写后只匹配映像名。
    output="$(printf '%s' "$output" | tr '[:upper:]' '[:lower:]')"
    case "$output" in
        *deck.exe*) return 0 ;;
        *) return 1 ;;
    esac
}

kill_running_deck() {
    local taskkill_cmd i
    taskkill_cmd="$(windows_process_cmd taskkill)" || return 0

    deck_is_running || return 0

    echo "==> 检测到 deck.exe 正在运行，先结束进程"
    # taskkill 可能因进程刚好自行退出而返回非零，此时不算失败。
    if ! MSYS_NO_PATHCONV=1 "$taskkill_cmd" /F /IM deck.exe >/dev/null 2>&1; then
        deck_is_running || return 0
        fail "结束 deck.exe 失败，请手动关闭后重试"
    fi

    # 等待 Windows 释放可执行文件的句柄
    for ((i = 0; i < 20; i++)); do
        deck_is_running || return 0
        sleep 0.5
    done
    fail "deck.exe 仍在运行，请手动关闭后重试"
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

# go-winres 会生成 <前缀>_windows_amd64.syso，构建结束后清理。
RESOURCE_BASE="rsrc_deck_$$_${RANDOM}"
RESOURCE_PATH="$ROOT_DIR/${RESOURCE_BASE}_windows_amd64.syso"
BUILD_GOPATH="$(mktemp -d)"
cleanup() {
    rm -f "$RESOURCE_PATH"
    find "$BUILD_GOPATH" -depth \( -type l -o -type d \) -delete
}
trap cleanup EXIT

source "$ROOT_DIR/build/gopath.sh"
mkdir -p "$ROOT_DIR/dist" "$CLI_DIR"

echo "==> 生成 Windows 资源（版本 $VERSION）"
go run github.com/tc-hib/go-winres make \
    --in "$ROOT_DIR/build/windows/winres.json" \
    --arch amd64 \
    --out "$ROOT_DIR/$RESOURCE_BASE" \
    --file-version "$VERSION" \
    --product-version "$VERSION" \
    || fail "生成 Windows 图标和版本资源失败"

export GOOS=windows GOARCH=amd64
LDFLAGS="-s -w -X main.version=$VERSION"

echo "==> 构建 deck-cli.exe"
go build -tags production -trimpath -ldflags "$LDFLAGS" -o "$CLI_PATH" deck/cli \
    || fail "构建 deck-cli.exe 失败"

kill_running_deck
echo "==> 构建 deck.exe"
go build -tags production -trimpath -ldflags "$LDFLAGS -H windowsgui" -o "$EXE_PATH" deck \
    || fail "构建 deck.exe 失败"

echo
echo "构建完成："
ls -lh "$EXE_PATH" "$CLI_PATH"

if [ "$RUN_AFTER_BUILD" -eq 1 ]; then
    run_deck
fi
