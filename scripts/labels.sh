#!/usr/bin/env bash
# Create (or update) the standard label set on a GitHub repo.
#
# Usage: labels.sh OWNER/NAME [extra-area ...]
#   e.g. labels.sh muhammadzaini213/Portable-FileKit pdf image media archive office ocr
#
# GitHub's default type labels (bug, enhancement, documentation, ...) are kept as they are.
set -euo pipefail

repo="${1:?usage: labels.sh OWNER/NAME [extra-area ...]}"
shift

make() { gh label create "$1" --repo "$repo" --color "$2" --description "$3" --force >/dev/null && echo "ok $1"; }

# Platform / scope
make android    3ddc84 "Android app"
make desktop    24c8db "Desktop app"
make website    fed001 "Project site in docs/"
make plugin     8a6d00 "Plugin system or a plugin package"
make spec       5319e7 "Specification in spec/"
make ci         1d76db "GitHub Actions, builds, releases"
make versioning ededed "VERSION and scripts/version.py"

# Common areas
make ui         c5def5 "Screens, layout, theme"
make i18n       bfdadc "Translations (English / Indonesian)"
make security   ee0701 "Privacy, safety, hardening"

# Project-specific areas, one colour cycle
colors=(b60205 d4c5f9 c2e0c6 bfd4f2 0052cc 006b75 e99695 f9d0c4 fbca04 0e8a16)
i=0
for area in "$@"; do
    make "$area" "${colors[$((i % ${#colors[@]}))]}" "Area: $area"
    i=$((i + 1))
done
