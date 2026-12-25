#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(dirname -- "$(realpath -- "${BASH_SOURCE[0]}")")"
source "$ROOT_DIR/build/run-windows.sh"

# 保留原来的 GOPATH 构建方式和用户目录下的 CLI。
parse_options "$HOME/.deck" "$@"
(
    source "$ROOT_DIR/build/go.sh"
    BUILD_GOPATH="$(mktemp -d)"
    trap 'find "$BUILD_GOPATH" -depth \( -type l -o -type d \) -delete' EXIT
    source "$ROOT_DIR/build/gopath.sh"
    build_windows run github.com/tc-hib/go-winres
)
finish_build
