#!/usr/bin/env python3
"""Project version tool: vMAJOR.MINOR.PATCH+BUILD_COUNT.

The repo-root VERSION file is the single source of truth, e.g. `1.4.2+37`
(no leading "v"). Git tags and GitHub releases use `v1.4.2+37`.

  version.py show            print the version (1.4.2+37)
  version.py tag             print the git tag  (v1.4.2+37)
  version.py bump major|minor|patch|build
                             bump, then sync every manifest
  version.py set 2.0.0       set MAJOR.MINOR.PATCH (BUILD still +1), then sync
  version.py init [1.0.0]    create VERSION (default 0.1.0+1), then sync
  version.py sync            write VERSION into every manifest found
  version.py check           exit 1 if any manifest disagrees with VERSION

Every bump adds 1 to BUILD_COUNT. BUILD_COUNT never resets: it is the
Android versionCode / store build number and must always go up.

Standard library only. Run from anywhere inside the repo.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

VERSION_RE = re.compile(r"^(\d+)\.(\d+)\.(\d+)\+(\d+)$")
SKIP_DIRS = {".git", "node_modules", "target", "build", "dist", ".gradle", "Library", "Temp", "gen"}


# --- Version value -----------------------------------------------------------

class Version:
    def __init__(self, major: int, minor: int, patch: int, build: int):
        self.major, self.minor, self.patch, self.build = major, minor, patch, build

    @classmethod
    def parse(cls, text: str) -> "Version":
        m = VERSION_RE.match(text.strip().lstrip("v"))
        if not m:
            die(f"'{text.strip()}' is not MAJOR.MINOR.PATCH+BUILD_COUNT (e.g. 1.4.2+37)")
        return cls(*map(int, m.groups()))

    @property
    def base(self) -> str:
        return f"{self.major}.{self.minor}.{self.patch}"

    def __str__(self) -> str:
        return f"{self.base}+{self.build}"

    @property
    def tag(self) -> str:
        return f"v{self}"


def die(msg: str) -> None:
    print(f"error: {msg}", file=sys.stderr)
    sys.exit(2)


def repo_root() -> Path:
    try:
        out = subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True, check=True)
        return Path(out.stdout.strip())
    except (subprocess.CalledProcessError, FileNotFoundError):
        here = Path.cwd()
        for p in [here, *here.parents]:
            if (p / "VERSION").exists():
                return p
        return here


ROOT = repo_root()
VERSION_FILE = ROOT / "VERSION"


def read_version() -> Version:
    if not VERSION_FILE.exists():
        die(f"{VERSION_FILE} not found. Run: version.py init")
    return Version.parse(VERSION_FILE.read_text())


def write_version(v: Version) -> None:
    VERSION_FILE.write_text(f"{v}\n")


# --- Manifest targets --------------------------------------------------------
# Each target: (glob, reader, writer). reader returns {field: value} as found;
# writer returns new text. Only files that exist are touched.

def files(pattern: str) -> list[Path]:
    return sorted(p for p in ROOT.rglob(pattern) if not (set(p.relative_to(ROOT).parts[:-1]) & SKIP_DIRS))


def sub_once(pattern: str, repl: str, text: str, flags: int = 0) -> str:
    return re.sub(pattern, repl, text, count=1, flags=flags)


def json_target(path: Path, v: Version, write: bool) -> dict:
    data = json.loads(path.read_text())
    found, want = {}, {}
    if path.name == "package-lock.json":
        found["version"] = data.get("version")
        found['packages[""].version'] = data.get("packages", {}).get("", {}).get("version")
        want = {k: v.base for k in found}
        if write:
            data["version"] = v.base
            data.setdefault("packages", {}).setdefault("", {})["version"] = v.base
    else:
        found["version"] = data.get("version")
        want["version"] = v.base
        android = data.get("bundle", {}).get("android") if path.name.startswith("tauri.") else None
        if isinstance(android, dict) and "versionCode" in android:
            found["bundle.android.versionCode"] = android["versionCode"]
            want["bundle.android.versionCode"] = v.build
            if write:
                android["versionCode"] = v.build
        if write:
            data["version"] = v.base
    if write:
        indent = 2 if '\n  "' in path.read_text() else 4
        path.write_text(json.dumps(data, indent=indent, ensure_ascii=False) + "\n")
    return {k: (found[k], want[k]) for k in found}


def cargo_target(path: Path, v: Version, write: bool) -> dict:
    text = path.read_text()
    m = re.search(r'(?ms)^\[package\].*?^version\s*=\s*"([^"]*)"', text)
    if not m or "workspace = true" in m.group(0):
        return {}
    if write:
        start, end = m.span(1)
        path.write_text(text[:start] + v.base + text[end:])
    return {"[package].version": (m.group(1), v.base)}


def manifest_target(path: Path, v: Version, write: bool) -> dict:
    text = path.read_text()
    out = {}
    for attr, want in (("versionName", v.base), ("versionCode", str(v.build))):
        m = re.search(rf'android:{attr}="([^"]*)"', text)
        if m:
            out[attr] = (m.group(1), want)
            text = sub_once(rf'android:{attr}="[^"]*"', f'android:{attr}="{want}"', text)
    if write and out:
        path.write_text(text)
    return out


def gradle_target(path: Path, v: Version, write: bool) -> dict:
    text = path.read_text()
    out = {}
    m = re.search(r'versionName\s*=?\s*"([^"]*)"', text)
    if m:
        out["versionName"] = (m.group(1), v.base)
        text = sub_once(r'(versionName\s*=?\s*)"[^"]*"', rf'\g<1>"{v.base}"', text)
    m = re.search(r"versionCode\s*=?\s*(\d+)", text)
    if m:
        out["versionCode"] = (m.group(1), str(v.build))
        text = sub_once(r"(versionCode\s*=?\s*)\d+", rf"\g<1>{v.build}", text)
    if write and out:
        path.write_text(text)
    return out


def pubspec_target(path: Path, v: Version, write: bool) -> dict:
    text = path.read_text()
    m = re.search(r"(?m)^version:\s*(\S+)", text)
    if not m:
        return {}
    if write:
        path.write_text(sub_once(r"(?m)^version:\s*\S+", f"version: {v}", text))
    return {"version": (m.group(1), str(v))}


def unity_target(path: Path, v: Version, write: bool) -> dict:
    text = path.read_text()
    out = {}
    for key, want in (("bundleVersion", v.base), ("AndroidBundleVersionCode", str(v.build))):
        m = re.search(rf"(?m)^(\s*{key}:\s*)(\S*)", text)
        if m:
            out[key] = (m.group(2), want)
            text = sub_once(rf"(?m)^(\s*{key}:\s*)\S*", rf"\g<1>{want}", text)
    if write and out:
        path.write_text(text)
    return out


TARGETS = [
    ("package.json", json_target),
    ("package-lock.json", json_target),
    ("tauri.conf.json", json_target),
    ("Cargo.toml", cargo_target),
    ("AndroidManifest.xml", manifest_target),
    ("build.gradle", gradle_target),
    ("build.gradle.kts", gradle_target),
    ("pubspec.yaml", pubspec_target),
    ("ProjectSettings.asset", unity_target),
]


def walk(v: Version, write: bool) -> list[tuple[Path, str, object, object]]:
    rows = []
    for pattern, fn in TARGETS:
        for path in files(pattern):
            for field, (have, want) in fn(path, v, write).items():
                rows.append((path, field, have, want))
    return rows


# --- Commands ----------------------------------------------------------------

def cmd_sync(v: Version) -> None:
    rows = walk(v, write=True)
    for path, field, have, want in rows:
        mark = "updated" if str(have) != str(want) else "ok     "
        print(f"  {mark} {path.relative_to(ROOT)}  {field} = {want}")
    if not rows:
        print("  (no manifests found; only VERSION is set)")


def cmd_check(v: Version) -> int:
    bad = [(p, f, h, w) for p, f, h, w in walk(v, write=False) if str(h) != str(w)]
    for path, field, have, want in bad:
        print(f"  mismatch {path.relative_to(ROOT)}  {field}: {have} (want {want})")
    if not bad:
        print(f"all manifests match {v}")
    return 1 if bad else 0


def main(argv: list[str]) -> int:
    cmd = argv[0] if argv else "show"
    if cmd == "init":
        if VERSION_FILE.exists():
            die(f"{VERSION_FILE} already exists: {VERSION_FILE.read_text().strip()}")
        base = argv[1] if len(argv) > 1 else "0.1.0"
        v = Version.parse(f"{base}+1")
        write_version(v)
        print(f"VERSION = {v}")
        cmd_sync(v)
        return 0

    v = read_version()
    if cmd == "show":
        print(v)
    elif cmd == "tag":
        print(v.tag)
    elif cmd == "bump":
        part = argv[1] if len(argv) > 1 else ""
        if part == "major":
            v = Version(v.major + 1, 0, 0, v.build + 1)
        elif part == "minor":
            v = Version(v.major, v.minor + 1, 0, v.build + 1)
        elif part == "patch":
            v = Version(v.major, v.minor, v.patch + 1, v.build + 1)
        elif part == "build":
            v = Version(v.major, v.minor, v.patch, v.build + 1)
        else:
            die("bump needs one of: major, minor, patch, build")
        write_version(v)
        print(f"VERSION = {v}  (tag {v.tag})")
        cmd_sync(v)
    elif cmd == "set":
        if len(argv) < 2 or not re.match(r"^\d+\.\d+\.\d+$", argv[1].lstrip("v")):
            die("set needs MAJOR.MINOR.PATCH, e.g. set 2.0.0")
        v = Version.parse(f"{argv[1].lstrip('v')}+{v.build + 1}")
        write_version(v)
        print(f"VERSION = {v}  (tag {v.tag})")
        cmd_sync(v)
    elif cmd == "sync":
        print(f"VERSION = {v}")
        cmd_sync(v)
    elif cmd == "check":
        return cmd_check(v)
    else:
        die(f"unknown command '{cmd}'. See the docstring at the top of this file.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
