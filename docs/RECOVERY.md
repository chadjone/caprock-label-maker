# Backups, rolling back and recovery

## What is saved where

| What | Where | How it gets there |
|---|---|---|
| The source code and its whole history | GitHub: `chadjone/caprock-label-maker` | every merged pull request |
| Every released version: installers + files the updater reads | GitHub releases page | the release steps |
| A second copy of all of the above | Dropbox: **Chad and Cassie > Caprock Label Maker Backups** | `scripts/backup-release.py`, run at every release |
| Early test builds 0.2.0 - 0.5.0 (before GitHub) | same Dropbox folder, `versions/early-builds/` | saved once on 2026-12-10 |
| The team's own label designs, printer settings, connection key | each person's computer only (the app's data folder) | not backed up: see below |
| Mac signing certificate and notary login | Chad's Mac keychain only | never copied anywhere |

The Dropbox folder, next to the Cavvy backups ("Caprock Quote Tool Backups"):

    Caprock Label Maker Backups/
      READ-ME.txt        plain-English rollback steps
      LAST-RUN.txt       when the backup last ran, and whether it worked
      versions/v0.6.1/   installers, source-v0.6.1.zip, SHA256SUMS.txt, RELEASE.txt
      versions/...       one folder per version, never changed once saved
      code/              whole-project bundles (newest 10 kept)

Nothing secret is in the backup: the project is public and the script only
reads public files.

**Not backed up, on purpose:** a person's own saved designs ("My labels") live
only on their computer. A design worth keeping should be made a built-in
template (README, "Add or change a built-in label") or saved to a file from the
designer and put in Dropbox by hand.

## Roll back a bad version

The apps never go down a version by themselves, and while a bad version is the
newest release every copy keeps updating to it. So:

1. **Stop it spreading (1 minute).** Mark the bad release as a pre-release. The
   apps only look at the newest full release, so they stop being offered it.
   `gh api -X PATCH repos/chadjone/caprock-label-maker/releases/<release id> -F prerelease=true`
   (or on the release page: pencil > tick "Set as a pre-release" > Update release).
   Do not delete the release.
2. **Computers that already took it** go back by installing the previous version
   over the top. The installer is in Dropbox under `versions/<previous version>/`
   and on the releases page:
   - Windows: run `Caprock-Label-Maker-Setup-X.Y.Z.exe`.
   - Mac: open the `.dmg` (the one with `arm64` for Apple-chip Macs) and drag the
     app onto Applications, choosing Replace.
   Settings and saved designs stay.
3. **Fix forward.** Put the fix (or the previous version's code) on a branch, pull
   request, green check, then release it under a NEW, higher number. That brings
   every computer back onto one version.
4. Write what happened in the thread and add a test for the thing that broke.

To get the source of any version: `source-vX.Y.Z.zip` in its Dropbox folder, or
`git checkout vX.Y.Z`.

## Rebuild the project from nothing

If GitHub is unreachable or the project there is lost:

1. In Dropbox open `Caprock Label Maker Backups/code/` and take the newest
   `.bundle` file.
2. `git clone caprock-label-maker-<date>-<id>.bundle caprock-label-maker`
   This is the whole project with every version and tag.
3. `cd caprock-label-maker && npm ci && npm test`
4. To keep working: create a new GitHub project and `git push --all` and
   `git push --tags` to it. If its name or owner changed, change `publish` and
   `repository` in `package.json` (the apps look for updates there); copies
   already installed still look at the old address and need the new installer once.
5. Installers for every version are in `versions/` in the meantime, so the team
   can keep printing while this is sorted out.

## Check the backup is healthy

    python3 scripts/backup-release.py --check

reports anything on GitHub that is not in Dropbox yet and saves nothing.
`SHA256SUMS.txt` in each version folder proves a file is not damaged:
`shasum -a 256 -c SHA256SUMS.txt` inside that folder.

## New Mac for Chad

Install Apple's developer tools (`xcode-select --install`), Node 22 and `gh`;
clone the project; the Developer ID certificate has to be exported from the old
Mac's Keychain (or a new one made at developer.apple.com) and the notary profile
stored again with `xcrun notarytool store-credentials caprock-notary`.
