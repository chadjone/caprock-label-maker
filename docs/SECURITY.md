# Security: how the Label Maker is kept safe

Reviewed 2026-12-10 (version 0.6.1). Update this page whenever one of the things
it describes changes.

## The short answer to "can someone get into Cavvy or QuickBooks through this?"

No. The Label Maker has **no connection to QuickBooks at all**, and it holds **no
password, key or sign-in for Cavvy**, Dropbox, email or any other Caprock system.
There is nothing inside the app or its installers for a stranger to find, because
nothing secret is in them: the whole project is public on purpose.

The traffic only runs one way that matters: **Cavvy can ask the app to print a
label. The app cannot ask Cavvy for anything.** A stranger who downloads the app
gets a label designer that looks for a printer on their own network.

## What a stranger could reach, and what stops them

| Thing | What it could be used for | What protects it |
|---|---|---|
| The public source code and installers | Reading how the app works | Nothing secret is in them. The Safety check scans every pull request for keys and passwords. History was scanned on 2026-12-10: clean. |
| The Cavvy connection (the app's local print door) | Printing labels on our printer | Off until an admin turns it on. Listens on that one computer only, so nothing on the network or internet can reach it. Needs a long random key made on that computer. Only answers the allowed website (https only). Can only print or list labels, at most 600 per request. |
| Auto-update | Pushing a fake update to every computer | Updates come only from this project's GitHub releases over a secure connection. Mac updates must be signed by Caprock's Apple Developer ID or the Mac refuses them. See "Open items" for Windows. |
| The Label Maker's Claude door on Cavvy (photo check, ask a question) | Using Caprock's Claude allowance | See "The Claude connection" below. It can return measurements or a help answer. It cannot read or change anything in Cavvy. |
| The admin PIN in the app | Opening the Cavvy connection settings on a shared computer | Keeps a curious co-worker out. It is a lock on a screen, not protection against someone who already controls that computer. |

## How each part works

**Cavvy connection (local print door)** - `src/main/hub.ts`, `src/shared/hubapi.ts`
- Bound to `127.0.0.1`. Requests whose `Host` is not this computer are refused
  (stops a web page tricking the browser into reaching it).
- Every request except "are you running" needs the key, compared in constant time.
- A web page may only call it from an allowed address, https only. Add addresses
  in the app, never in code, and never add a wildcard.
- Request size, labels per request, copies per label and labels in total are all
  capped. Values are checked against a short list of allowed characters, and
  labels go to the printer as pictures, so text cannot become a printer command.
- The key is made on each computer, kept in that computer's app data
  (`hub.json`), shown only while the admin area is open and never logged.
  **When the Cavvy side is built**, the key a person pastes into Cavvy must be
  kept for that person's browser only. It must not be saved where other users or
  a public page can read it.

**The window** - `src/main/main.ts`, `src/renderer/index.html`
- No Node access in the window, context isolation on, sandboxed, a
  Content-Security-Policy that only runs the app's own script, navigation and
  new windows blocked, every permission refused except listing installed fonts.
- The main process offers the window a fixed list of narrow functions
  (`src/preload/preload.ts`). Imported design files are cleaned field by field.

**Updates and signing** - `src/main/updates.ts`, `.github/workflows/release.yml`
- Windows installers are built on GitHub from `main`. The workflow can only
  write to the project in the two build jobs, and the tools it uses are pinned
  to exact versions.
- Mac builds are signed and notarized on Chad's Mac. The certificate never
  leaves his keychain.
- The app never installs anything from a file, a link or any other address.

**The Claude connection**
- Decision (Chad, 2026-12-10): Cavvy holds the Claude key on its server. No
  Claude key is built into the app, and once the app is switched over, none is
  kept on anyone's computer either.
- Until that switch ships, version 0.6.x lets an admin paste a key into one
  computer. It is kept encrypted by the operating system on that computer and is
  never sent anywhere but to Anthropic. After the switch, remove that key box
  and the saved keys (`admin.json`: `aiKey`, `aiKeyPlain`).
- The Cavvy door as built on 2026-12-10 (Caprock-Quote-Tool pull request 19; not
  live until Chad merges and deploys it). Cavvy's own records are the source of
  truth:
  1. Two jobs only: photo check and ask a question. The instructions to Claude
     and the help text are on the server. A question is cut at 600 letters, and
     help text or instructions sent by a caller are ignored.
  2. Limits: 60 photo checks and 200 questions a day, a photo under about 6 MB
     that must be a real JPEG, and the Label Maker's **own $15 a month limit**,
     checked before Cavvy's shared limit, so misuse of this door cannot switch
     off Cavvy's own AI features. Cavvy's count prices each call a little low for
     the model this door uses, so the hard stop for real money is the spending
     limit set in the Anthropic console.
  3. It loads no Cavvy sign-in or customer data, stores no photo, logs nothing
     typed, and takes no model or answer length from the caller.
  4. **No team code, by Chad's decision (2026-12-10: "Not now, keep it
     no-setup").** The header the app sends is a plain name, not a secret, so a
     stranger with the public app could use the door up to the limits above and
     no further. If misuse ever shows on Cavvy's Admin > AI page, the next step
     is a code typed once into each computer by an admin.

## Rules for anyone changing the app

- Never put a key, password, token, certificate or internal address that matters
  into this project, a test, a screenshot or a how-to. (The printer's office
  address `192.168.1.184` is fine: it only works inside the office.)
- Never give the app a Cavvy sign-in, a database connection or a "run this"
  request. If a feature seems to need one, stop and ask Chad.
- Never widen the local print door (other computers, more kinds of request)
  without a new review written up here.
- New outside connection = a line in this document saying what it is, what it
  can reach, and what limits it.
- Keep `npm audit --omit=dev` clean. The Safety check fails on a high-severity
  hole in anything that ships inside the app.

## Open items (found 2026-12-10, not yet done)

1. **Windows installers are not signed.** Windows shows a "Windows protected
   your PC" warning on install, and Windows cannot tell a real Caprock update
   from a fake one. What protects updates today is the GitHub account. Fix: a
   Windows code-signing certificate (Chad's decision; it costs money each year).
2. **The GitHub account is the key to every computer.** Whoever can publish a
   release here can put a program on every Label Maker computer. Chad's GitHub
   account needs two-step sign-in, and `main` should be protected so changes
   only arrive by pull request with a green check.
3. **Harden the packaged app** (for the build thread to do and test on a real
   Mac and PC before a release): switch off Electron's "run as Node", Node
   options and inspect switches and require the app to load only from its own
   package (Electron "fuses"); drop the Mac entitlements
   `disable-library-validation` and `allow-unsigned-executable-memory` if the
   app runs without them; ignore the self-test switch in an installed copy.
4. **Finish the Claude switch** as described above, then remove the per-computer
   key box.
