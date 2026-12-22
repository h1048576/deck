#!/usr/bin/env bash
# 由 run.sh 引入。在临时 GOPATH 中引用项目和本地缓存，不改动全局 Go 环境。
export GO111MODULE=off
cache="$(go env GOMODCACHE)"
host="$(go env GOHOSTOS)"
if [ "$host" = windows ]; then
    cache="$(cygpath -u "$cache")"
fi

link_source() {
    local source="$1" target="$BUILD_GOPATH/src/$2"
    mkdir -p "$(dirname -- "$target")"
    if [ "$host" = windows ]; then
        # Git Bash 的 ln -s 默认会复制整个目录。
        MSYS_NO_PATHCONV=1 cmd.exe /c mklink /J "$(cygpath -w "$target")" "$(cygpath -w "$source")" >/dev/null
    else
        ln -s "$source" "$target"
    fi
}

go_version="$(awk '$1 == "go" {print $2}' "$ROOT_DIR/go.mod")"
toolchain="$cache/golang.org/toolchain@v0.0.1-go$go_version.$host-$(go env GOHOSTARCH)"
if [ -d "$toolchain/bin" ]; then
    unset GOROOT
    export PATH="$toolchain/bin:$PATH"
fi

winres="$cache/github.com/tc-hib/go-winres@v0.3.3"
link_source "$ROOT_DIR" deck
if [ -d "$winres" ]; then
    link_source "$winres" github.com/tc-hib/go-winres
fi
for manifest in "$ROOT_DIR/go.mod" "$winres/go.mod"; do
    [ -f "$manifest" ] || continue
    while read -r package version _; do
        [[ "$version" == v* && -d "$cache/$package@$version" ]] || continue
        link_source "$cache/$package@$version" "$package"
    done < "$manifest"
done

if [ "$host" = windows ]; then
    export GOPATH="$(cygpath -w "$BUILD_GOPATH");$(go env GOPATH)"
else
    export GOPATH="$BUILD_GOPATH:$(go env GOPATH)"
fi
