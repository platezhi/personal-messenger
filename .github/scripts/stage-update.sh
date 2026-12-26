#!/usr/bin/env bash
# Trusted updater helper: keep this with the owner workflow, outside release directories.
# Inputs are immutable git objects already fetched from the fixed upstream repository.
set -euo pipefail
wanted=${1:?selected version required}
base=${2:?owner base required}
source=${3:?upstream commit required}
expected=${4:-}
die() { printf '%s\n' "$*" >&2; exit 1; }
[[ "$base" =~ ^[0-9a-f]{40}$ && "$source" =~ ^[0-9a-f]{40}$ ]] || die 'Invalid commit ID'
[[ -z "$expected" || "$expected" =~ ^[0-9a-f]{40}$ ]] || die 'Invalid expected staged tree'
[[ "$wanted" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die 'Invalid selected version'
[[ "$(git rev-parse HEAD^{commit})" = "$base" ]] || die 'Owner base changed'
[[ "$(git rev-parse "$source^{commit}")" = "$source" ]] || die 'Upstream identity changed'
[[ -z "$(git status --porcelain=v1 --untracked-files=all)" ]] || die 'Owner checkout must be clean'

paths=(src public test package.json migrations)
for p in src public test migrations; do
  [[ "$(git cat-file -t "$source:$p")" = tree ]] || die "Required release directory missing: $p"
done
[[ "$(git cat-file -t "$source:package.json")" = blob ]] || die 'Required package.json missing'
for p in tools examples docs package-lock.json npm-shrinkwrap.json; do
  if git cat-file -e "$source:$p" 2>/dev/null; then
    case "$p" in tools|examples|docs) kind=tree;; *) kind=blob;; esac
    [[ "$(git cat-file -t "$source:$p")" = "$kind" ]] || die "Unexpected release path type: $p"
    paths+=("$p")
  fi
done
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
git ls-tree -r -z "$source" -- "${paths[@]}" > "$stage/.release-tree"

# Validate the actual git source tree *before* archive extraction. No links,
# special objects, unusual names or nested Git metadata are accepted.
while IFS= read -r -d '' entry; do
  metadata=${entry%%$'\t'*}; file=${entry#*$'\t'}
  read -r mode type oid <<<"$metadata"
  [[ "$type" = blob && ( "$mode" = 100644 || "$mode" = 100755 ) && "$oid" =~ ^[0-9a-f]{40}$ ]] ||
    die "Unsupported upstream tree entry: $file"
  [[ "$file" =~ ^[A-Za-z0-9_./-]+$ && "$file" != *'//'* && "/$file/" != *'/../'* && "/$file/" != *'/./'* && "/$file/" != *'/.git/'* ]] ||
    die 'Unsupported upstream path'
done < "$stage/.release-tree"
# Check local destination trees before copying. A new release cannot replace
# an owner symlink or traverse one in a managed subtree.
for p in "${paths[@]}"; do
  if [[ -e "$p" || -L "$p" ]]; then
    [[ -z "$(find "$p" ! -type f ! -type d -print -quit)" ]] || die "Unsupported local filesystem entry under $p"
  fi
done

git archive "$source" -- "${paths[@]}" | tar --no-same-owner -xf - -C "$stage"
[[ -z "$(find "$stage" ! -type f ! -type d -print -quit)" ]] || die 'Unsupported staged filesystem entry'
STAGED_RELEASE="$stage/public/release.json" WANTED_VERSION="$wanted" node --input-type=module - <<'JS'
import fs from 'node:fs';
const next=JSON.parse(fs.readFileSync(process.env.STAGED_RELEASE,'utf8'));
const current=JSON.parse(fs.readFileSync('public/release.json','utf8'));
function parse(v){if(typeof v!=='string'||!/^\d+\.\d+\.\d+$/.test(v))throw Error('Invalid version');return v.split('.').map(BigInt);}
const a=parse(next.version),b=parse(current.version);
if(next.version!==process.env.WANTED_VERSION)throw Error('Version changed. Check for updates again: '+next.version);
for(let i=0;i<3;i++){if(a[i]>b[i])break;if(a[i]<b[i])throw Error('Downgrade refused');}
JS

shopt -s nullglob
for p in migrations/* migrations/.[!.]* migrations/..?*; do
  [[ -f "$p" && "$(basename "$p")" =~ ^[0-9A-Za-z_-]+\.sql$ && -f "$stage/$p" ]] && cmp -s "$p" "$stage/$p" ||
    die "Existing migration differs or is not in upstream: $p"
done
# Migration trees contain only direct, conventionally named SQL files.
for p in "$stage"/migrations/* "$stage"/migrations/.[!.]* "$stage"/migrations/..?*; do
  [[ -f "$p" && "$(basename "$p")" =~ ^[0-9A-Za-z_-]+\.sql$ ]] || die 'Invalid migration path'
done
for p in "${paths[@]}"; do
  if [[ "$p" = migrations ]]; then
    for migration in "$stage"/migrations/*.sql; do
      target="migrations/$(basename "$migration")"
      if [[ ! -e "$target" ]]; then cp -- "$migration" "$target"; fi
    done
  else
    cp -a -- "$stage/$p" .
  fi
done

git add -- "${paths[@]}"
# The source archive's precise blobs/modes must be reproduced in the index.
# No CRLF/filter/local collision may silently turn the selected release into
# a different artifact. Unrelated owner files remain at their base blobs.
while IFS= read -r -d '' entry; do
  metadata=${entry%%$'\t'*}; file=${entry#*$'\t'}
  read -r mode type oid <<<"$metadata"
  actual=$(git ls-files --stage -- "$file")
  [[ "$actual" = "$mode $oid 0"$'\t'"$file" ]] || die "Staged blob/mode differs from upstream: $file"
done < "$stage/.release-tree"
git diff --cached --name-only --no-renames -z "$base" > "$stage/.changed-paths"
while IFS= read -r -d '' file; do
  case "$file" in
    src/*|public/*|test/*|migrations/*|tools/*|examples/*|docs/*|package.json|package-lock.json|npm-shrinkwrap.json) ;;
    *) die "Unexpected staged owner path: $file";;
  esac
done < "$stage/.changed-paths"
git diff --quiet || die 'Working tree differs from staged release'
tree=$(git write-tree)
[[ -z "$expected" || "$tree" = "$expected" ]] || die 'Staged tree differs from independently resolved tree'
printf '%s\n' "$tree"
