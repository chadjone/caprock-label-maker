# Caprock Label Maker

A desktop program (Windows for most of the team, Mac for Chad and Cassie) that
designs and prints every label in the Caprock Rentals shop on the LabelTac Pro X.
Electron, plain TypeScript, esbuild. `README.md` explains how the code is laid out.

Owner: Chad Jones. **Not a developer.** Explain in plain language, describe a
change as what he will see, and give very literal step-by-step instructions for
anything he must do himself.

**This project is PUBLIC.** Anyone can read every file and download every
installer. Write nothing here that should not be read by a stranger.

## Safety rules (Chad, 2026-12-10) - these apply to every session

1. **Every change goes on its own branch with a pull request. Never push straight to `main`.**
2. **Only one pull request merges into `main` at a time, and only after its GitHub
   "Safety check" is green.**
3. **Threads never deploy.** For Cavvy (Caprock-Quote-Tool) Chad presses Deploy HEAD
   Commit in cPanel after green is confirmed. For this app, publishing a release is
   the deploy: it updates every installed copy, so a release goes out only when Chad
   has said to release that version (see `docs/RELEASING.md`).
4. **Back up before each deploy and check after.** Here: the backup step and the
   after-release check in `docs/RELEASING.md` are part of every release. A release
   is not "done" until both pass.
5. **Never commit API keys, passwords or other secrets.** Flag any found in files
   Chad supplies. `scripts/check-secrets.mjs` runs in the Safety check and fails
   the pull request if one slips in.
6. **Any change to live customer data through the Cavvy by Caprock connector needs
   Chad's OK first.**
7. **Never add or change anything in Cavvy (Caprock-Quote-Tool) without first
   telling Chad where it goes, what he would paste and how it works, and getting
   his OK.**

## The three documents - read the one that fits before you act

| Document | Read it before |
|---|---|
| `docs/RELEASING.md` | publishing a version, or changing how versions are built |
| `docs/RECOVERY.md` | rolling back, or rebuilding the project from the backups |
| `docs/SECURITY.md` | touching the Cavvy connection, the Claude connection, updates, signing, or anything that stores a key |

Documentation is part of the change: when behaviour changes, update the document
that describes it (and the how-to in `docs/index.html`, which Cavvy's Label Maker
page copies) in the same pull request.

## Rules that keep the app safe - do not break these

- **The app holds no way into Cavvy, QuickBooks, Dropbox, email or any other Caprock
  system, and must never get one.** No Cavvy password, session, machine key or
  database access, ever. Cavvy may ask the app to print; the app never asks Cavvy
  for data. The one thing the app may call on Cavvy is the Label Maker's own small
  Claude door, which gives back measurements or a help answer and nothing else.
- **No secret is ever built into the app or its installers.** Anything in the code
  is public. A value that must stay private lives on a server (Cavvy) or is typed
  into one computer by an admin and stays on that computer.
- **The Cavvy connection listens on this computer only** (`127.0.0.1`), needs the
  key, and only answers the allowed websites (https only). Never bind it to the
  network, never add a request that does more than print or describe labels, never
  log or return the key.
- **Everything arriving from outside is checked before use**: print requests
  (`src/shared/hubapi.ts`), imported designs (`src/shared/validate.ts`). Labels are
  sent to the printer as pictures, so text can never become a printer command.
- **The window never loads a web page**, never runs scripts from anywhere but the
  app, and never gets Node access (`contextIsolation`, no `nodeIntegration`, the
  Content-Security-Policy in `index.html`). New features talk to the main process
  through `preload.ts` with one narrow function each.
- **Updates come only from this project's GitHub releases.** Never point the
  updater anywhere else and never add a way to install code from a file or a link.
- **Templates, logos and fonts are built into the app** and ship through updates.
  No shared library folder.

## Working style

- Small, targeted changes. `npm run typecheck` and `npm test` before every push;
  add a test for every rule you add.
- Another thread may be working in this project at the same time. Fetch `main`
  before starting, keep pull requests small, and say in the thread what you changed.
- Mac builds are signed and notarized on Chad's Mac (Developer ID, Team J38MRBUYJD,
  notary profile `caprock-notary`). Never ask for passwords or keys in chat.

## Spec data comes from Caprock Specs (2026-12-10)

The contact line on every label (phone / email / website) is read from
`src/shared/specs.json`, a copy of Caprock Specs' `data/specs.json`. Never edit that
copy or type the contact line in by hand: change it in Caprock Specs, then run
`node scripts/sync-specs.mjs` here. The file holds only public facts (no prices).
