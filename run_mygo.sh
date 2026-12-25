#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(dirname -- "$(realpath -- "${BASH_SOURCE[0]}")")"
source "$ROOT_DIR/build/run-windows.sh"

# 使用项目锁定的 Go 和 go.mod，桌面端与 CLI 一起输出到 dist。
parse_options "$ROOT_DIR/dist" "$@"
(
    source "$ROOT_DIR/build/go.sh"
    build_windows tool -modfile=build/tools.mod go-winres
)
finish_build
