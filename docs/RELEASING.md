# Releasing a version

Publishing a release is this app's "deploy": within a few hours every installed
copy downloads it and switches to it on the next start. Treat it with the same
care as a Cavvy deploy.

## Before

1. The change is on its own branch with a pull request. The pull request's
   **Safety check** is green. It is merged into `main`, one pull request at a time.
2. `package.json` has the new version number. Versions only go up
   (0.6.1 -> 0.6.2). Never reuse or lower a number: the apps would not update.
3. Chad has said to release this version. A thread never releases on its own.
4. The how-to (`docs/index.html`) and its "What's new" list describe the change,
   and the Cavvy thread has been told so the Cavvy page can follow.

## Release

5. **Windows** - start the Release workflow on `main`:
   `gh api -X POST repos/chadjone/caprock-label-maker/actions/workflows/release.yml/dispatches -f ref=main`
   It tests, builds the installer on GitHub and creates the release `vX.Y.Z`.
6. **Mac** - on Chad's Mac (Remote Control session): build, sign, notarize and
   staple, install it on his Mac and let him try it. Upload the Mac files to the
   release only after Chad says "yes, upload X.Y.Z" - uploading offers it to every
   Mac copy.

## Back up (every release, no exceptions)

7. On Chad's Mac, from the project folder:

       python3 scripts/backup-release.py

   It copies every file of every release, the source code of each version and a
   whole-project bundle into Dropbox:
   **Chad and Cassie > Caprock Label Maker Backups**. It only adds; it never
   changes a saved version. It is safe to run as often as you like, and it also
   picks up anything an earlier run missed (for example Mac files uploaded later).
   Run it again after the Mac files are uploaded.
8. Open `LAST-RUN.txt` in that folder. It must say **Result: ALL OK**. If it does
   not, fix it before calling the release done.

   A cloud thread cannot reach Dropbox directly and Chad's Mac folders cannot
   reach GitHub, so if no Mac session is available: run the script in the cloud
   container with `--dest` pointing at a scratch folder, then copy the result
   into the Dropbox folder through the connected-folder tools.

## After (the live check)

9. The release page shows the new version as **Latest** with the Windows `.exe`,
   `latest.yml`, and (once uploaded) the Mac `.dmg`, `-mac.zip` and `latest-mac.yml` files.
10. One installed copy on each system (Chad's Mac, one Windows PC) picks up the
    update: click **Check for updates** at the bottom of the label list on the
    left, then **Restart to update**; the version shown there is the new number, the printer pill is green, and one test label prints.
11. Tell Chad in plain words what changed and what he will see.

## If the new version is bad

Go to `docs/RECOVERY.md`, "Roll back a bad version". Step 1 there (mark the
release as a pre-release) stops it spreading and takes one minute.

## Rules

- Never delete a release or a tag, and never replace the files of a version that
  is already out. Fix forward with a new number.
- Never build installers from a branch that is not `main`.
- Never upload an unsigned Mac build to a release: it cannot reach the printer
  and it breaks updating.
- Signing material (the Developer ID certificate, the notary profile) lives in
  Chad's Mac keychain only. It is never copied into the project, a chat or Dropbox.
