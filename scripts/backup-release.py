#!/usr/bin/env python3
"""Caprock Label Maker - save every released version into Dropbox.

Safe to run any time, as often as you like. It only ADDS files. It never
deletes or changes a version that is already saved (the one exception is its
own older whole-project bundles in code/, where the newest 10 are kept).

    python3 scripts/backup-release.py                 # run now
    python3 scripts/backup-release.py --dest /folder  # save somewhere else
    python3 scripts/backup-release.py --check         # only report, save nothing

What it saves, under <dest>/ :

    versions/v0.6.1/      one folder per released version:
        source-v0.6.1.zip     the exact source code of that version
        (installers)          every file on that version's GitHub release page
        SHA256SUMS.txt        fingerprints, to prove a file is not damaged
        RELEASE.txt           when it was released and from which commit
    code/                 a Git "bundle" of the whole project with every version
                          ever made (one file the whole project can be rebuilt from)
    READ-ME.txt           how to roll back, in plain English
    LAST-RUN.txt          what happened last time, including any failure

Everything comes from the public GitHub project, so this needs no password
and no key. It needs git and python3 (both come with Apple's developer tools).
"""
import argparse
import datetime
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request

REPO = "chadjone/caprock-label-maker"
DEFAULT_DEST = os.path.expanduser(
    "~/Library/CloudStorage/Dropbox-CaprockRentals/Chad and Cassie/Caprock Label Maker Backups")
KEEP_BUNDLES = 10

READ_ME = """CAPROCK LABEL MAKER - BACKUPS

This folder holds every released version of the Caprock Label Maker.
It is filled in by itself each time a new version is released. Do not move,
rename or delete anything in here.

WHAT IS HERE
  versions/        one folder per version. Inside each one:
                     - the installers for that version (Windows .exe, Mac .dmg)
                     - source-vX.Y.Z.zip, the source code of that version
                     - SHA256SUMS.txt and RELEASE.txt (records)
  versions/early-builds/   the first test builds, from before the project was on GitHub
  code/            the whole project with its full history, in one file each
  LAST-RUN.txt     when the backup last ran and whether it worked

TO GO BACK TO AN OLDER VERSION ON ONE COMPUTER
  1. Open versions/ and open the folder of the version you want.
  2. Windows: double-click "Caprock-Label-Maker-Setup-X.Y.Z.exe".
     Mac with an Apple chip: open "Caprock-Label-Maker-X.Y.Z-arm64.dmg" and
     drag the app onto Applications (choose Replace).
     Older Intel Mac: use the .dmg without "arm64" in its name.
  3. Tell Claude in the Label Maker project that you rolled back and why.
     Until the bad version is taken down, the app will update itself forward
     again. Claude takes the bad version down (see docs/RECOVERY.md in the
     project).

IF THE WHOLE PROJECT IS EVER LOST (GitHub gone, laptop gone)
  The newest file in code/ rebuilds everything:
     git clone "caprock-label-maker-....bundle" caprock-label-maker
  The full steps are in docs/RECOVERY.md inside the project, and inside every
  source-vX.Y.Z.zip.
"""


def say(log, msg):
    line = "[%s] %s" % (datetime.datetime.now().strftime("%H:%M:%S"), msg)
    print(line)
    log.append(line)


def http(url, token=None, accept="application/vnd.github+json"):
    req = urllib.request.Request(url, headers={"User-Agent": "label-maker-backup", "Accept": accept})
    if token:
        req.add_header("Authorization", "Bearer " + token)
    return urllib.request.urlopen(req, timeout=120)


def releases(token):
    out, page = [], 1
    while True:
        with http("https://api.github.com/repos/%s/releases?per_page=100&page=%d" % (REPO, page), token) as r:
            batch = json.load(r)
        out += batch
        if len(batch) < 100:
            return [x for x in out if not x.get("draft")]
        page += 1


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def download(asset, dest, token):
    """Download to a temporary name, check the size, then move into place."""
    tmp = dest + ".part"
    with http(asset["url"], token, accept="application/octet-stream") as r, open(tmp, "wb") as f:
        shutil.copyfileobj(r, f, 1 << 20)
    if os.path.getsize(tmp) != asset["size"]:
        os.remove(tmp)
        raise IOError("size did not match")
    os.replace(tmp, dest)


def git(args, cwd=None):
    return subprocess.run(["git"] + args, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dest", default=os.environ.get("BACKUP_DEST", DEFAULT_DEST))
    ap.add_argument("--check", action="store_true", help="report what is missing, save nothing")
    ap.add_argument("--skip", default="", help="comma list of file endings to leave out, e.g. -mac.zip")
    a = ap.parse_args()
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")  # optional; the project is public
    skip = tuple(s for s in a.skip.split(",") if s)
    dest = a.dest
    log, fails, added = [], [], 0

    if not a.check:
        os.makedirs(os.path.join(dest, "versions"), exist_ok=True)
        os.makedirs(os.path.join(dest, "code"), exist_ok=True)
        with open(os.path.join(dest, "READ-ME.txt"), "w") as f:
            f.write(READ_ME)
    say(log, "Backup to: " + dest)

    # ---- a full copy of the project, straight from GitHub ----
    work = tempfile.mkdtemp(prefix="labelmaker-backup-")
    mirror = os.path.join(work, "mirror.git")
    url = "https://github.com/%s.git" % REPO
    r = git(["clone", "--quiet", "--mirror", url, mirror])
    have_git = r.returncode == 0
    if not have_git:
        fails.append("could not copy the project from GitHub")
        say(log, "code: FAILED (%s)" % r.stderr.strip()[:200])

    # ---- 1. every release ----
    try:
        rels = releases(token)
    except Exception as e:  # noqa: BLE001
        rels = []
        fails.append("could not read the release list")
        say(log, "releases: FAILED (%s)" % e)
    for rel in sorted(rels, key=lambda x: x.get("published_at") or ""):
        tag = rel["tag_name"]
        vdir = os.path.join(dest, "versions", tag)
        todo = []
        for asset in rel.get("assets", []):
            if asset["name"].endswith(skip) if skip else False:
                continue
            p = os.path.join(vdir, asset["name"])
            if not (os.path.exists(p) and os.path.getsize(p) == asset["size"]):
                todo.append(asset)
        src = os.path.join(vdir, "source-%s.zip" % tag)
        need_src = not os.path.exists(src)
        if not todo and not need_src:
            say(log, "%s: already saved" % tag)
            continue
        if a.check:
            fails.append("%s is missing %d file(s)" % (tag, len(todo) + int(need_src)))
            say(log, "%s: MISSING %s" % (tag, ", ".join([x["name"] for x in todo] + (["source"] if need_src else []))))
            continue
        os.makedirs(vdir, exist_ok=True)
        ok = True
        for asset in todo:
            try:
                download(asset, os.path.join(vdir, asset["name"]), token)
                added += 1
            except Exception as e:  # noqa: BLE001
                ok = False
                fails.append("%s %s" % (tag, asset["name"]))
                say(log, "%s: FAILED %s (%s)" % (tag, asset["name"], e))
        commit = ""
        if have_git:
            commit = git(["rev-list", "-n", "1", tag], cwd=mirror).stdout.strip()
            if need_src:
                tmp = src + ".part"
                r = git(["archive", "--format=zip", "--prefix=caprock-label-maker-%s/" % tag, "-o", tmp, tag], cwd=mirror)
                if r.returncode == 0:
                    os.replace(tmp, src)
                    added += 1
                else:
                    ok = False
                    fails.append("%s source" % tag)
                    say(log, "%s: FAILED source (%s)" % (tag, r.stderr.strip()[:200]))
        elif need_src:
            ok = False
        # records (rewritten whenever a file was added, e.g. the Mac files arriving later)
        names = sorted(n for n in os.listdir(vdir) if n not in ("SHA256SUMS.txt", "RELEASE.txt") and not n.endswith(".part"))
        with open(os.path.join(vdir, "SHA256SUMS.txt"), "w") as f:
            for n in names:
                f.write("%s  %s\n" % (sha256(os.path.join(vdir, n)), n))
        with open(os.path.join(vdir, "RELEASE.txt"), "w") as f:
            f.write("Caprock Label Maker %s\nReleased: %s\nCommit: %s\nPage: %s\n\n%s\n" % (
                tag, rel.get("published_at") or "", commit, rel.get("html_url") or "", (rel.get("body") or "").strip()))
        say(log, "%s: %s  (%d files)" % (tag, "OK" if ok else "PROBLEMS", len(names)))

    # ---- 2. the whole project in one file ----
    if have_git:
        head = git(["rev-parse", "--short=10", "HEAD"], cwd=mirror).stdout.strip()
        refs = git(["for-each-ref", "--format=%(refname) %(objectname)"], cwd=mirror).stdout
        fp = hashlib.sha1(refs.encode()).hexdigest()[:8]
        cdir = os.path.join(dest, "code")
        existing = [n for n in os.listdir(cdir)] if os.path.isdir(cdir) else []
        if any(n.endswith("-%s-%s.bundle" % (head, fp)) for n in existing):
            say(log, "code: already saved (nothing changed since the last bundle)")
        elif a.check:
            fails.append("the whole-project bundle is out of date")
            say(log, "code: OUT OF DATE")
        else:
            name = "caprock-label-maker-%s-%s-%s.bundle" % (datetime.date.today().strftime("%Y%m%d"), head, fp)
            tmp = os.path.join(work, name)
            r1 = git(["bundle", "create", tmp, "--all"], cwd=mirror)
            r2 = git(["bundle", "verify", tmp], cwd=mirror) if r1.returncode == 0 else r1
            if r2.returncode == 0:
                shutil.copyfile(tmp, os.path.join(cdir, name))
                added += 1
                say(log, "code: OK  %s" % name)
                bundles = sorted((n for n in os.listdir(cdir) if n.endswith(".bundle")),
                                 key=lambda n: os.path.getmtime(os.path.join(cdir, n)), reverse=True)
                for old in bundles[KEEP_BUNDLES:]:
                    os.remove(os.path.join(cdir, old))
            else:
                fails.append("code bundle")
                say(log, "code: FAILED")
    shutil.rmtree(work, ignore_errors=True)

    result = "ALL OK" if not fails else "PROBLEMS - " + "; ".join(fails)
    say(log, "Result: %s (%d file(s) added)" % (result, added))
    if not a.check:
        with open(os.path.join(dest, "LAST-RUN.txt"), "w") as f:
            f.write("Last run: %s\nResult: %s\n\n%s\n" % (datetime.datetime.now().strftime("%c"), result, "\n".join(log)))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
