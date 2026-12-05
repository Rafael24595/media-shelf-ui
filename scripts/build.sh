#!/usr/bin/env bash
# Builds media-shelf-ui: compiles the interface with Node (ADR-0018), runs the tests and
# compiles the executable, which embeds the interface. The release workflow runs it too, so a
# local build is made the same way as a published one.
#
# Usage: scripts/build.sh [options]
#   --all              compile every release platform, with versioned names and checksums
#   --target OS/ARCH   compile for that platform (default: this machine's)
#   --version V        version to stamp (default: the one in go.package.yml)
#   --out DIR          where to write the executables (default: dist)
#   --skip-tests       do not run the tests
#   -h, --help         show this help
set -euo pipefail

readonly NAME=media-shelf-ui
readonly PACKAGE=./cmd/media-shelf-ui
readonly RELEASE_TARGETS=(linux/amd64 windows/amd64 darwin/arm64 darwin/amd64)

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

usage() {
  sed -n '/^# Usage:/,/^set /p' "${BASH_SOURCE[0]}" | sed '$d; s/^# \{0,1\}//'
}

fail() {
  echo "build: $*" >&2
  exit 1
}

step() {
  echo "==> $*"
}

# The version in go.package.yml, the file the release workflow reads it from.
package_version() {
  sed -n "s/^  version:[[:space:]]*['\"]\{0,1\}\([^'\"]*\)['\"]\{0,1\}[[:space:]]*$/\1/p" \
    "$root/go.package.yml"
}

# Executable name for GOOS GOARCH; versioned when building every platform.
artifact() {
  local os=$1 arch=$2 ext=""
  [[ $os == windows ]] && ext=.exe
  if [[ $all == true ]]; then
    echo "$NAME-$version-$os-$arch$ext"
  else
    echo "$NAME$ext"
  fi
}

compile() {
  local os=$1 arch=$2 file
  file=$(artifact "$os" "$arch")
  step "Compiling $file"
  GOOS=$os GOARCH=$arch CGO_ENABLED=0 go build -trimpath \
    -ldflags "-s -w -X main.version=$version" -o "$out/$file" "$PACKAGE"
}

all=false
targets=()
version=""
out=dist
tests=true

while (($#)); do
  case $1 in
    --all) all=true ;;
    --target) [[ $# -ge 2 ]] || fail "--target needs OS/ARCH"; targets+=("$2"); shift ;;
    --version) [[ $# -ge 2 ]] || fail "--version needs a value"; version=$2; shift ;;
    --out) [[ $# -ge 2 ]] || fail "--out needs a directory"; out=$2; shift ;;
    --skip-tests) tests=false ;;
    -h | --help) usage; exit 0 ;;
    *) fail "unknown option '$1' (see --help)" ;;
  esac
  shift
done

[[ $all == true && ${#targets[@]} -gt 0 ]] && fail "--all and --target exclude each other"
command -v npm >/dev/null || fail "npm not found: install Node 22 or later"
command -v go >/dev/null || fail "go not found"

cd "$root"
[[ -n $version ]] || version=$(package_version)
[[ -n $version ]] || fail "no version in go.package.yml"
if [[ $all == true ]]; then
  targets=("${RELEASE_TARGETS[@]}")
elif ((${#targets[@]} == 0)); then
  targets=("$(go env GOOS)/$(go env GOARCH)")
fi

step "Building the interface"
(
  cd web
  npm ci --no-audit --no-fund
  [[ $tests == true ]] && npm test
  npm run build
)

if [[ $tests == true ]]; then
  step "Testing"
  go test ./...
fi

mkdir -p "$out"
for target in "${targets[@]}"; do
  [[ $target == */* ]] || fail "target '$target' is not OS/ARCH"
  compile "${target%/*}" "${target#*/}"
done

if [[ $all == true ]]; then
  step "Writing checksums"
  (cd "$out" && sha256sum "$NAME"-"$version"-* > checksums.txt)
fi

step "Done: $NAME $version in $out/"
