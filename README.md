# Caprock Label Maker

Desktop app (Mac and Windows) that designs and prints Caprock Rentals equipment
and safety labels straight to the LabelTac Pro X over the office network. No
printer driver is needed: the app draws each label itself and sends it to the
printer as TSPL over TCP (default `192.168.1.184:9100`).

## What is in the app

- **Unit number labels** (4" x 12" and 2" x 6"), one at a time, a pasted list, or a CSV.
- **Safety and information labels** built in: three warnings, solar panels face south, camera location 1 to 4.
- White or yellow tape, black lettering or reversed (tape-colored lettering on black), optional border.
- **Designer**: make your own label ("+ New label") or start from a built-in one ("Make my own version"). Designs are saved on that computer under *My labels* and can be saved to a file and opened on another computer.
- **Cavvy connection**: lets Cavvy (the Caprock Hub website) print through the app (see below).
- **Automatic updates** from this repository's releases.

## Adding a built-in label for everyone

Built-in labels live in `src/shared/templates.ts`. Add a template there, bump the
version in `package.json`, and publish a release. Every installed copy updates itself.
A design made in the app can be turned into a built-in: save it to a file from the
app and copy its `template` into that list (give it a plain id and a group).

## Spec data comes from Caprock Specs

Caprock Specs (github.com/chadjone/caprock-specs) is the one place a spec or the company's
contact details are written. Its full build writes `data/specs.json`; this app keeps a copy
in `src/shared/specs.json` (never edit it by hand). The phone / email / website in the
contact line on every unit number label come from it. After a change in Caprock Specs:

```
node scripts/sync-specs.mjs   # copies ../Caprock Specs/data/specs.json in
npm test                      # fails if the copy and Caprock Specs differ
```

then bump the version and publish a release. The equipment list below (picked by the last
two digits of a unit number) is fleet data, not a spec, so it stays here.

## Which labels go on which equipment

`src/shared/labelsets.ts` lists, for each kind of equipment (picked by the last two
digits of the unit number), which labels print and how many. Today each kind only
gets its unit number label. Add lines there as the sets are decided.

## Cavvy connection (print from Cavvy, the Caprock Hub)

Turn it on in the app under **Cavvy connection**. The app then listens on
`http://127.0.0.1:47801` on that computer only. Requests need the key shown in the
app, and web pages can only call it from the allowed websites
(`https://hub.caprock-rentals.com` by default). The Label Maker must be open.

| Request | What it does |
| --- | --- |
| `GET /v1/ping` | Is the app running. No key needed. |
| `GET /v1/status` | App version and whether the printer answers. |
| `GET /v1/templates` | Every label the app can print, and the equipment list. |
| `GET /v1/label-set?unit=100120` | What would print for that unit. |
| `POST /v1/print` | Print. |

Send the key as `Authorization: Bearer <key>` (or `X-Api-Key: <key>`).

```js
// every label for a unit; copies = how many full sets
await fetch('http://127.0.0.1:47801/v1/print', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY },
  body: JSON.stringify({ unit: '100120', copies: 1 }),
});

// or name the labels
body: JSON.stringify({
  unit: '100120',
  labels: [
    { template: 'unit-4x12', copies: 2 },
    { template: 'warning-electrical', reversed: false, border: false },
  ],
});
```

The answer is JSON: `{ ok, message, printed, labels }`. `200` printed, `400` bad
request, `401` wrong key, `403` website not allowed, `502` printer did not answer.

Browser note: Chrome, Edge and Firefox let an `https` page call `http://127.0.0.1`.
Safari may block it; use Chrome or Edge for printing from Cavvy.

## Working on the app

```
npm install
npm start          # run it
npm test           # unit tests
npm run typecheck
npm run pack:win   # Windows installer into release/
npm run pack:mac   # Mac build (on a Mac)
```

Electron + TypeScript, bundled with esbuild. `src/shared` holds the pure logic
(TSPL, Hub requests, label sets, templates), `src/main` the printer connection,
local Hub listener and updates, `src/renderer` the window, drawing and designer.

## Releasing

Push a tag like `v0.5.0` that matches `package.json`. The Release workflow builds
the Windows installer and, when the Mac signing secrets are set, the signed Mac
build, and publishes them. Installed apps pick the release up on their own.


## Added in 0.6

- **Three-dot menu** (top right): Trim the tape end, Help, and Cavvy connection. Cavvy connection is behind an
  admin PIN, made the first time it is opened on a computer. Only a salted hash is kept (`admin.json` in the
  app's data folder). A lost PIN is reset by deleting that file; the Claude key goes with it.
- **Claude key**: saved per computer in the admin area, encrypted with the operating system's keychain where
  available. It is never in the source or the installers. Used for Check a print and the Ask Claude button.
- **Check a print**: a photo of a printed label next to a ruler is measured by Claude; the app compares the blank
  space on each side with what the label should have and saves a correction for that one label
  (`calibration` in `settings.json`).
- **Trim before the first print**: one short blank piece is fed and cut before the first job after the app opens
  (Printer settings).
- **Designer**: center lines and snap guides (hold Alt to switch snapping off), all Caprock logos, your own
  pictures by button or drag and drop (stored inside the design as black artwork), a font list with the two
  Caprock fonts first, and border thickness. Border off prints edge to edge.
- **Caprock font**: the logo is set in Helvetica Neue Condensed Black. That face ships with macOS but cannot be
  redistributed, so on computers without it the app uses Roboto Condensed Black, which is bundled.
- **Label list** groups roll up and stay rolled up.
- **Help box** (top right): searchable built-in how-to (`src/renderer/help.ts`).
