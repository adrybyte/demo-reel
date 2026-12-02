#!/bin/sh
# demo-reel installer (macOS / Linux / WSL).
#
#   curl -fsSL https://raw.githubusercontent.com/adrybyte/demo-reel/main/install.sh | sh
#
# Or, from a downloaded copy of the repository:
#   ./install.sh              install
#   ./install.sh --update     refresh an existing install
#   ./install.sh --force      reinstall over an existing copy
#   ./install.sh --uninstall  remove it
#
# No configuration files are touched: OpenCode discovers any folder inside
# ~/.config/opencode/skills automatically.

set -eu

REPO="adrybyte/demo-reel"
VERSION="v1.0.0"
SKILL_NAME="demo-reel"
DOCS_URL="https://github.com/adrybyte/demo-reel"

TARGET="${OPENCODE_SKILLS_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode/skills}/$SKILL_NAME"
UPDATE=0
FORCE=0
UNINSTALL=0

usage() {
  cat <<'EOF'
demo-reel installer (macOS / Linux / WSL)

  ./install.sh              install
  ./install.sh --update     refresh an existing install
  ./install.sh --force      reinstall over an existing copy
  ./install.sh --uninstall  remove it

Options:
  --version <tag>   release to install (default: v1.0.0)
  --target <dir>    install somewhere other than ~/.config/opencode/skills/demo-reel

With curl:
  curl -fsSL https://raw.githubusercontent.com/adrybyte/demo-reel/main/install.sh | sh
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="${2:?--version needs a value}"; shift 2 ;;
    --version=*) VERSION="${1#*=}"; shift ;;
    --target) TARGET="${2:?--target needs a value}"; shift 2 ;;
    --target=*) TARGET="${1#*=}"; shift ;;
    --update) UPDATE=1; shift ;;
    --force) FORCE=1; shift ;;
    --uninstall) UNINSTALL=1; shift ;;
    -h|--help)
      usage
      exit 0
      ;;
    *) echo "unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
done

say() { printf '  %s\n' "$1"; }
ok() { printf '  [ok] %s\n' "$1"; }
warn() { printf '  [!!] %s\n' "$1"; }
fail() { printf '  [xx] %s\n' "$1"; }

printf '\n  Demo Reel installer\n'
say "target: $TARGET"
printf '\n'

if [ "$UNINSTALL" -eq 1 ]; then
  if [ ! -e "$TARGET" ]; then
    warn 'not installed, nothing to remove'
    exit 0
  fi
  rm -rf "$TARGET"
  ok 'removed'
  exit 0
fi

# --- requirements ---------------------------------------------------------

if ! command -v node >/dev/null 2>&1; then
  fail 'Node.js is not installed.'
  say 'Download the LTS version from https://nodejs.org and run this again.'
  exit 1
fi

NODE_VERSION="$(node -v 2>/dev/null | tr -d 'v\n')"
NODE_MAJOR="$(printf '%s' "$NODE_VERSION" | cut -d. -f1)"
case "$NODE_MAJOR" in
  ''|*[!0-9]*)
    fail "could not read the Node.js version (got '$NODE_VERSION')"
    exit 1
    ;;
esac
if [ "$NODE_MAJOR" -lt 18 ]; then
  fail "Node.js v$NODE_VERSION is too old. Version 18 or newer is required."
  say 'Download the LTS version from https://nodejs.org and run this again.'
  exit 1
fi
ok "Node.js v$NODE_VERSION"

if ! command -v npm >/dev/null 2>&1; then
  fail 'npm was not found. Reinstall Node.js from https://nodejs.org'
  exit 1
fi

if ! command -v opencode >/dev/null 2>&1; then
  warn 'OpenCode was not found on PATH. Install it from https://opencode.ai'
  say 'The skill will still be installed and works with Claude Code too.'
fi
ok 'requirements met'

# --- existing install -----------------------------------------------------

BACKUP=""
restore() {
  if [ -n "$BACKUP" ] && [ -e "$BACKUP" ]; then
    rm -rf "$TARGET"
    mv "$BACKUP" "$TARGET"
    warn 'previous copy restored'
  fi
}

if [ -e "$TARGET" ]; then
  if [ "$UPDATE" -eq 0 ] && [ "$FORCE" -eq 0 ]; then
    printf '\n'
    warn 'already installed at the target above'
    say 'Run with --update to refresh it, --force to overwrite, --uninstall to remove.'
    exit 0
  fi
  BACKUP="$TARGET.bak"
  rm -rf "$BACKUP"
  mv "$TARGET" "$BACKUP"
  say "previous copy moved to $BACKUP"
fi

# --- download ------------------------------------------------------------

TMP="$(mktemp -d 2>/dev/null || mktemp -d -t demo-reel)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT INT TERM

URL="https://codeload.github.com/$REPO/tar.gz/refs/tags/$VERSION"
ARCHIVE="$TMP/skill.tar.gz"
say "downloading $VERSION"

if command -v curl >/dev/null 2>&1; then
  if ! curl -fsSL "$URL" -o "$ARCHIVE"; then
    fail "could not download $URL"
    say "Check your connection, or install manually: $DOCS_URL"
    restore
    exit 1
  fi
elif command -v wget >/dev/null 2>&1; then
  if ! wget -q "$URL" -O "$ARCHIVE"; then
    fail "could not download $URL"
    say "Check your connection, or install manually: $DOCS_URL"
    restore
    exit 1
  fi
else
  fail 'neither curl nor wget is available.'
  say "Download the ZIP from $DOCS_URL and copy the demo-reel folder by hand."
  restore
  exit 1
fi

mkdir -p "$TMP/unzipped"
if ! tar -xzf "$ARCHIVE" -C "$TMP/unzipped" 2>/dev/null; then
  fail 'could not extract the download'
  restore
  exit 1
fi

SOURCE="$(find "$TMP/unzipped" -type d -name "$SKILL_NAME" -exec test -f '{}/SKILL.md' \; -print 2>/dev/null | head -n 1)"
if [ -z "$SOURCE" ]; then
  fail 'the download did not contain the skill folder'
  restore
  exit 1
fi

mkdir -p "$(dirname "$TARGET")"
if ! cp -R "$SOURCE" "$TARGET"; then
  fail 'could not copy the skill files'
  restore
  exit 1
fi
ok 'files copied'

say 'installing dependencies (this takes a few seconds)'
if ! (cd "$TARGET" && npm install --omit=dev --no-audit --no-fund --loglevel=error); then
  fail 'npm install failed'
  rm -rf "$TARGET"
  restore
  exit 1
fi
ok 'dependencies installed'

MISSING=""
for package in playwright-core gifenc pngjs yaml; do
  if [ ! -d "$TARGET/node_modules/$package" ]; then
    MISSING="$MISSING $package"
  fi
done
if [ -n "$MISSING" ]; then
  fail "missing packages:$MISSING"
  rm -rf "$TARGET"
  restore
  exit 1
fi
ok 'install verified'

rm -rf "$BACKUP"

printf '\n'
ok 'Demo Reel is installed.'
printf '\n'
say 'Next:'
say '  1. Open a terminal in your project folder and run: opencode'
say '  2. Paste this prompt:'
printf '\n'
printf '       Use demo-reel to record a GIF of this app and put it in the README\n'
printf '\n'
say 'Check the setup any time with:'
say "  node \"$TARGET/scripts/doctor.mjs\""
say "Docs: $DOCS_URL"
printf '\n'
