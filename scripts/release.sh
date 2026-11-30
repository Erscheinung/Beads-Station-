#!/usr/bin/env bash
# Release Beads Station to the public repository (Code-d2o.9).
#
# Turns the manual procedure in CLAUDE.md ("Two repositories") into one
# command. It never pushes, tags or publishes: it stops with a one-screen
# summary and prints the commands to run once the owner has said yes.
#
#   scripts/release.sh v0.2.3                 full run: patch, scan, gates, DMG
#   scripts/release.sh v0.2.3 --dry-run       patch and scan only (no build)
#   scripts/release.sh --self-test            check the scanner on fixtures
#
# Options:
#   --base <ref>     private commit the last public release was made from
#                    (default: the newest tag before the version)
#   --scratch <dir>  work folder outside iCloud (default: a new temp folder)
#   --skip-gates     do not run npm test / test:live / cargo test in the clone
#
# Steps:
#   1. Fresh clone of the public repo into the scratch folder (never the iCloud copy).
#   2. Patch = git diff <base> HEAD in this repo, minus private paths; applied with --3way.
#   3. Audit: every hunk that touches a repo URL, DEFAULT_REPOSITORY or "private".
#   4. Deny-list scan of the patched tree, the patch and the commit message. The
#      terms come from the gitignored CLAUDE.local.md; they are never written here.
#   5. Version check: package.json, Cargo.toml and tauri.conf.json all say the version.
#   6. Gates and a DMG built from the PUBLIC tree with home and scratch paths remapped.
#   7. DMG checks: hdiutil verify, codesign --verify, strings for home/scratch paths
#      and the private repo name; SHA-256.
set -euo pipefail

PUBLIC_URL="https://github.com/Erscheinung/Beads-Station-.git"
EXCLUDES=(':(exclude).beads' ':(exclude)release-assets' ':(exclude)artifacts' ':(exclude)CLAUDE.md' ':(exclude)AGENTS.md' ':(exclude)CLAUDE.local.md')

red() { printf '\033[31m%s\033[0m\n' "$*"; }
ok() { printf '\033[32m✓\033[0m %s\n' "$*"; }
step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
die() { red "✗ $*"; exit 1; }

# ---------- deny-list ----------

# Backtick-quoted terms on the deny-list line of a CLAUDE.local.md.
deny_terms() {
  local file="$1"
  [ -f "$file" ] || die "No $file: the deny-list lives there (gitignored). Refusing to scan without it."
  awk '/deny-list/ {found=1} found && /`/ {print; exit}' "$file" | grep -o '`[^`]*`' | tr -d '`'
}

# Scan a folder (tracked files) and a text file for the terms. Prints hits; returns 1 on any hit.
# Terms made only of letters match whole words (so a term never matches inside a longer word).
scan() {
  local dir="$1" text="$2" hits=0 term flag
  while IFS= read -r term; do
    [ -n "$term" ] || continue
    if [[ "$term" =~ ^[A-Za-z]+$ ]]; then flag="-w"; else flag=""; fi
    if git -C "$dir" grep -I -n -F $flag -e "$term" -- . >/dev/null 2>&1; then
      red "deny-list hit in files: $term"; git -C "$dir" grep -I -n -F $flag -e "$term" -- . | head -5; hits=1
    fi
    if [ -s "$text" ] && grep -n -F $flag -e "$term" "$text" >/dev/null 2>&1; then
      red "deny-list hit in patch/messages: $term"; grep -n -F $flag -e "$term" "$text" | head -5; hits=1
    fi
  done
  return $hits
}

self_test() {
  local tmp; tmp=$(mktemp -d)
  mkdir -p "$tmp/repo"
  git -C "$tmp/repo" init -q
  printf '## Public repo deny-list\n\nMust match nothing:\n`ALPHA`, `beta.example`, `/Home/`.\n' > "$tmp/local.md"
  printf 'bottom ALPHABET fine\n' > "$tmp/repo/a.txt"
  git -C "$tmp/repo" add a.txt
  : > "$tmp/patch.txt"
  local terms; terms=$(deny_terms "$tmp/local.md")
  [ "$(echo "$terms" | wc -l | tr -d ' ')" = 3 ] || die "self-test: expected 3 terms, got: $terms"
  echo "$terms" | scan "$tmp/repo" "$tmp/patch.txt" >/dev/null || die "self-test: a word inside a longer word must not match"
  printf 'uses ALPHA here\n' > "$tmp/repo/b.txt"; git -C "$tmp/repo" add b.txt
  if echo "$terms" | scan "$tmp/repo" "$tmp/patch.txt" >/dev/null; then die "self-test: a whole-word hit was missed"; fi
  git -C "$tmp/repo" rm -q --cached b.txt; rm "$tmp/repo/b.txt"
  printf 'path /Home/someone\n' > "$tmp/patch.txt"
  if echo "$terms" | scan "$tmp/repo" "$tmp/patch.txt" >/dev/null; then die "self-test: a hit in the patch was missed"; fi
  rm -rf "$tmp"
  ok "self-test passed"
}

# ---------- arguments ----------

VERSION="" BASE="" SCRATCH="" DRY=0 GATES=1
while [ $# -gt 0 ]; do
  case "$1" in
    --self-test) self_test; exit 0 ;;
    --dry-run) DRY=1 ;;
    --skip-gates) GATES=0 ;;
    --base) BASE="$2"; shift ;;
    --scratch) SCRATCH="$2"; shift ;;
    v[0-9]*.[0-9]*.[0-9]*) VERSION="$1" ;;
    *) die "Unknown argument: $1" ;;
  esac
  shift
done
[ -n "$VERSION" ] || die "Usage: scripts/release.sh vX.Y.Z [--dry-run] [--base <ref>] [--scratch <dir>] [--skip-gates]"
PLAIN="${VERSION#v}"

PRIVATE=$(git rev-parse --show-toplevel)
cd "$PRIVATE"
# The newest version tag other than this one. Not `git describe`: a release tag
# sits on the merge into main, which is not an ancestor of the working branch.
[ -z "$BASE" ] && BASE=$(git tag --list 'v*' --sort=-v:refname | grep -v -x -F "$VERSION" | head -1 || true)
[ -n "$BASE" ] || die "No --base and no earlier tag to start from."
[ -n "$SCRATCH" ] || SCRATCH=$(mktemp -d "${TMPDIR:-/tmp}/bs-release-XXXX")
case "$SCRATCH" in *Mobile\ Documents*|*/Documents/*|*/Desktop/*) die "Scratch folder must be outside iCloud-synced folders: $SCRATCH" ;; esac
mkdir -p "$SCRATCH"
SUMMARY="$SCRATCH/summary.txt"; : > "$SUMMARY"
note() { echo "$*" | tee -a "$SUMMARY"; }

step "1. Fresh public clone"
rm -rf "$SCRATCH/public"
git clone -q "$PUBLIC_URL" "$SCRATCH/public"
git -C "$SCRATCH/public" fsck --no-progress >/dev/null 2>&1 || die "The fresh public clone fails git fsck."
ok "cloned into $SCRATCH/public ($(git -C "$SCRATCH/public" rev-parse --short HEAD))"

step "2. Patch $BASE..HEAD (private paths excluded)"
PATCH="$SCRATCH/release.patch"
git diff --binary "$BASE" HEAD -- . "${EXCLUDES[@]}" > "$PATCH"
[ -s "$PATCH" ] || die "Empty patch: nothing to release since $BASE."
FILES=$(git diff --name-only "$BASE" HEAD -- . "${EXCLUDES[@]}" | wc -l | tr -d ' ')
if ! git -C "$SCRATCH/public" apply --3way --whitespace=nowarn "$PATCH"; then
  die "The patch does not apply cleanly to the public tree. Resolve in $SCRATCH/public by hand."
fi
if git -C "$SCRATCH/public" diff --name-only --diff-filter=U | grep -q . || git -C "$SCRATCH/public" grep -n -I -e '^<<<<<<< ' -e '^>>>>>>> ' -- . >/dev/null 2>&1; then
  die "The patch left conflicts in $SCRATCH/public. Resolve them by hand."
fi
ok "applied $FILES files"
note "patch: $BASE..$(git rev-parse --short HEAD), $FILES files"

step "3. Audit: repo URLs and private references in the patch"
AUDIT="$SCRATCH/audit.txt"
grep -n -E '^[+-].*(github\.com/Erscheinung|DEFAULT_REPOSITORY|[Pp]rivate repo|Beads-Station\.git)' "$PATCH" > "$AUDIT" || true
if [ -s "$AUDIT" ]; then
  red "Hunks that touch a repo URL or 'private' (check each one):"; cat "$AUDIT"
  note "audit: $(wc -l < "$AUDIT" | tr -d ' ') lines to check by eye (see $AUDIT)"
else
  ok "no repo URL or private reference changed"; note "audit: clean"
fi
grep -q 'DEFAULT_REPOSITORY: &str = "Erscheinung/Beads-Station-"' "$SCRATCH/public/src-tauri/src/update.rs" \
  || die "The public update.rs no longer points at the public repo."
ok "public updater still checks the public repo"

step "4. Deny-list scan"
MESSAGES="$SCRATCH/scan-text.txt"
{ cat "$PATCH"; git log --format='%B' "$BASE"..HEAD; } > "$MESSAGES"
git -C "$SCRATCH/public" add -A >/dev/null
if deny_terms "$PRIVATE/CLAUDE.local.md" | scan "$SCRATCH/public" "$MESSAGES"; then
  ok "no deny-list term in the tree, the patch or the commit messages"; note "deny-list: clean"
else
  die "Deny-list hits. Nothing was pushed. Fix them before releasing."
fi

step "5. Version files"
for file in package.json src-tauri/Cargo.toml src-tauri/tauri.conf.json; do
  grep -q "\"version\": \"$PLAIN\"\|^version = \"$PLAIN\"" "$SCRATCH/public/$file" || die "$file is not at $PLAIN"
done
ok "all three at $PLAIN"

if [ "$DRY" = 1 ]; then
  step "Dry run: stopping before gates and the build"
  cat "$SUMMARY"; exit 0
fi

cd "$SCRATCH/public"
step "6. Gates and DMG from the public tree"
npm ci --silent
if [ "$GATES" = 1 ]; then
  npm run build
  npm test
  npm run test:live
  cargo test --manifest-path src-tauri/Cargo.toml --quiet -- --test-threads=1
  note "gates: build, unit, live, cargo passed"
fi
RUSTFLAGS="--remap-path-prefix=$HOME=~ --remap-path-prefix=$SCRATCH=/build" npm run tauri build -- --bundles dmg
DMG=$(ls -t src-tauri/target/release/bundle/dmg/*.dmg | head -1)
[ -f "$DMG" ] || die "No DMG was built."

step "7. DMG checks"
hdiutil verify "$DMG" >/dev/null && ok "hdiutil verify"
APP=$(ls -d src-tauri/target/release/bundle/macos/*.app | head -1)
codesign --verify --deep --strict "$APP" && ok "codesign --verify --deep --strict"
BIN="$APP/Contents/MacOS/$(defaults read "$PWD/$APP/Contents/Info" CFBundleExecutable)"
# The private repo is "Erscheinung/Beads-Station" with no trailing "-".
if strings "$BIN" | grep -F -e "$HOME" -e "$SCRATCH" | head -3 | grep -q . || strings "$BIN" | grep -q -E 'Erscheinung/Beads-Station([^-]|$)'; then
  die "The binary contains a home path, the scratch path or the private repo name."
fi
ok "no home path, scratch path or private repo name in the binary"
if deny_terms "$PRIVATE/CLAUDE.local.md" | while IFS= read -r term; do [[ "$term" =~ ^[A-Za-z]+$ ]] && continue; strings "$BIN" | grep -q -F -e "$term" && echo "$term"; done | grep -q .; then
  die "A deny-list term is in the binary."
fi
ok "no deny-list path or id in the binary"
SHA=$(shasum -a 256 "$DMG" | cut -d' ' -f1)
SIZE=$(stat -f %z "$DMG")
cp "$DMG" "$SCRATCH/"
note "dmg: $SCRATCH/$(basename "$DMG") ($SIZE bytes)"
note "sha256: $SHA"

step "Summary (nothing was pushed)"
cat "$SUMMARY"
cat <<EOF

After the owner confirms $VERSION, from $SCRATCH/public:
  git checkout -b release/$VERSION && git commit -am "Release $VERSION" && git push origin HEAD:main
  git tag $VERSION && git push origin $VERSION
  gh release create $VERSION "$SCRATCH/$(basename "$DMG")" --repo Erscheinung/Beads-Station- --prerelease --notes-file docs/releases/$VERSION.md
EOF
