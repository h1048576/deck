#!/usr/bin/env bash
# 直接运行时转发 go 参数，构建脚本也可在子 shell 中引入。
deck_go_env() {
    local version g_home bin
    version="$(tr -d '\r' < "$(dirname -- "${BASH_SOURCE[0]}")/../.go-version")" || return 1
    if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
        echo "错误：.go-version 需要完整的 Go 版本号" >&2
        return 1
    fi

    g_home="${G_HOME:-$HOME/.g}"
    case "$(uname -s)" in
        MINGW*|MSYS*|CYGWIN*) g_home="$(cygpath -u "$g_home")" ;;
    esac
    bin="$g_home/versions/$version/bin"
    if [[ -x "$bin/go" || -x "$bin/go.exe" ]]; then
        export PATH="$bin:$PATH"
    fi
    # 让 go 按自身安装目录定位标准库，避免沿用 g 的全局软链接。
    unset GOROOT
    export GOTOOLCHAIN=local GO111MODULE=on
    if [[ "$(go env GOVERSION 2>/dev/null)" != "go$version" ]]; then
        echo "错误：未找到 Go $version，请检查 $bin 或 PATH 中的 Go 版本。" >&2
        return 1
    fi
}

deck_go_env || exit 1
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    exec go "$@"
fi
