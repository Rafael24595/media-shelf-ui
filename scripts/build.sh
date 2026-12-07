#!/usr/bin/env bash
# Builds media-shelf-ui: compiles the interface with Node (ADR-0018), runs the tests and
# compiles the executable, which embeds the interface. The release workflow runs it too, so a
# local build is made the same way as a published one.
#
# Usage: scripts/build.sh [options]
#   --all              compile every release platform, with versioned names and checksums
#   --target OS/ARCH   compile for that platform (default: this machine's); repeatable
#   --list-targets     list the release platforms and every one Go can target, and exit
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

# Every OS/ARCH pair this Go toolchain can compile for.
go_targets() {
  go tool dist list
}

# list_targets prints the release platforms and every one Go knows, grouped by OS.
list_targets() {
  echo "Release platforms (--all):"
  printf '  %s\n' "${RELEASE_TARGETS[@]}"
  echo
  echo "Every platform Go can target ($(go env GOVERSION)); --target checks that"
  echo "media-shelf-ui compiles for it before building anything:"
  go_targets | awk -F/ '
    $1 != os { if (os != "") print line; os = $1; line = sprintf("  %-10s", os) }
    { line = line " " $2 }
    END { if (os != "") print line }'
}

# check_targets refuses, before the slow steps, a target that is not OS/ARCH, one Go does
# not know, or one media-shelf-ui does not compile for (some need cgo, e.g. android, ios).
check_targets() {
  local target known tmp log
  known=$(go_targets)
  for target in "${targets[@]}"; do
    [[ $target == */* ]] || fail "target '$target' is not OS/ARCH (see --list-targets)"
    grep -qxF "$target" <<<"$known" || fail "Go cannot target '$target' (see --list-targets)"
  done
  step "Checking that it compiles for ${targets[*]}"
  tmp=$(mktemp -d)
  log="$tmp/log"
  for target in "${targets[@]}"; do
    if ! GOOS=${target%/*} GOARCH=${target#*/} CGO_ENABLED=0 go build -trimpath \
      -o "$tmp/check" "$PACKAGE" 2>"$log"; then
      cat "$log" >&2
      rm -rf "$tmp"
      fail "media-shelf-ui does not compile for '$target'"
    fi
  done
  rm -rf "$tmp"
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
list=false

while (($#)); do
  case $1 in
    --all) all=true ;;
    --target) [[ $# -ge 2 ]] || fail "--target needs OS/ARCH"; targets+=("$2"); shift ;;
    --version) [[ $# -ge 2 ]] || fail "--version needs a value"; version=$2; shift ;;
    --out) [[ $# -ge 2 ]] || fail "--out needs a directory"; out=$2; shift ;;
    --skip-tests) tests=false ;;
    --list-targets) list=true ;;
    -h | --help) usage; exit 0 ;;
    *) fail "unknown option '$1' (see --help)" ;;
  esac
  shift
done

[[ $all == true && ${#targets[@]} -gt 0 ]] && fail "--all and --target exclude each other"
command -v go >/dev/null || fail "go not found"
if [[ $list == true ]]; then
  list_targets
  exit 0
fi
command -v npm >/dev/null || fail "npm not found: install Node 22 or later"

cd "$root"
[[ -n $version ]] || version=$(package_version)
[[ -n $version ]] || fail "no version in go.package.yml"
if [[ $all == true ]]; then
  targets=("${RELEASE_TARGETS[@]}")
elif ((${#targets[@]} == 0)); then
  targets=("$(go env GOOS)/$(go env GOARCH)")
fi
check_targets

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
  compile "${target%/*}" "${target#*/}"
done

if [[ $all == true ]]; then
  step "Writing checksums"
  (cd "$out" && sha256sum "$NAME"-"$version"-* > checksums.txt)
fi

step "Done: $NAME $version in $out/"
