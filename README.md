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
