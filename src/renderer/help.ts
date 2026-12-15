/** The built-in how-to. Shown in the help box and given to Claude as its source when someone asks a question. */
export interface HelpTopic { title: string; words: string; body: string }

export const HELP: HelpTopic[] = [
  {
    title: 'Print a unit number label',
    words: 'unit number print large small trailer skid mast light tower pole camera solar battery how start',
    body: '1. On the left, click Unit number, large (4 inch tape) or Unit number, small (2 inch tape).\n2. Type the unit number in the big box on the right.\n3. Check the preview in the middle. It is exactly what will print.\n4. Set Copies if you need more than one.\n5. Click PRINT.',
  },
  {
    title: 'Print many unit numbers at once (batch)',
    words: 'batch many list csv spreadsheet excel paste several numbers import',
    body: '1. Click a unit number label on the left.\n2. In Print a batch, type or paste one unit number per line. You can also click Import CSV and pick a sheet saved as CSV.\n3. Click Print batch. It shows how many labels and how much tape, then asks you to click again to confirm.',
  },
  {
    title: 'Print an extension cord label (Miscellaneous)',
    words: 'miscellaneous misc extension cord cords short 100 new rental shelf bin',
    body: '1. Open the Miscellaneous group on the left.\n2. Click the label: Short Extension Cords or 100\' Extension Cords, new or rental.\n3. Put 4" white tape in the printer and click PRINT. The label is 4" x 12".',
  },
  {
    title: 'Print a row letter for a rack (Rack labels)',
    words: 'rack racks row rows letter letters a b c aa bb square 2x2 4x4 location shelf shelving husky aisle bin location',
    body: 'Rack labels are squares with one big letter, to mark each rack or row (A, B, C, then AA, BB and so on). They print on the label printer.\n1. Open the Rack labels group on the left.\n2. Click Rack row letter, 2" for a 2" x 2" square on 2" tape, or Rack row letter, 4" for a 4" x 4" square on 4" tape.\n3. Type the letter, for example A or AA.\n4. Make sure the matching tape is in the printer and click PRINT.\nTo print many letters at once, use Print a batch and type one letter per line.',
  },
  {
    title: 'Print a card for a storage bin (Bin labels)',
    words: 'bin bins card cards cardstock full page sheet single one whole paper insert holder window storage box crate small medium large red yellow black inventory part number location stock shelf cut',
    body: 'Bin cards are paper cards that slide into the holder on the front of a storage bin. They print on a regular printer, not the label printer.\n1. Open the Bin labels group on the left and click the size that matches your bin: Small, Medium or Large. The picture on the right shows the bin, its measurements and the colors it comes in. The same card fits that size of bin in any color.\n2. Type what it is. Who makes it, the part or model number and the bin location (like A1) are optional.\n3. Load CARDSTOCK in the paper printer. Do not use regular paper: it is too thin and falls out of the holder.\n4. Click the printer button at the top and pick the paper printer, for example the HP.\n5. Choose One card or Full page, above the boxes you type in.\n   One card: click PRINT and a single card prints in the middle of the sheet.\n   Full page: the middle of the window shows the whole sheet with every card that fits (10 small, 8 medium or 6 large). Click a card on the sheet, then type its words. Click the next card and type that one. Copy to the empty spots puts the card you are on into every spot that is still empty. Clear this card empties one spot. Empty spots print blank. Click the red Print button. It says how many cards will print.\n6. Cut on the lines and slide the card into the holder. The cards share their edges, so one cut separates two cards.\nTo make many cards from a list, use Print a batch: one card per line, with a comma between what it is, who makes it, the part number and the bin location. Or paste those four columns from a sheet.\nThe bottom of every sheet has a line that must measure exactly 2 inches. If it does not, the printer is shrinking the page: set it to 100% or actual size, not fit to page.\nWhen you are done, click the printer button again and pick LabelTac Pro X to go back to label tape.',
  },
  {
    title: 'Print a safety or information label',
    words: 'warning safety electrical power line solar south camera location information yellow',
    body: '1. Open the Safety or Information group on the left and click the label.\n2. Check the tape color at the top matches the tape in the printer (warnings use yellow tape).\n3. Click PRINT.',
  },
  {
    title: 'Tape color and black background',
    words: 'tape color white yellow reverse reversed black background lettering inverted',
    body: 'Above the preview, pick White tape or Yellow tape to match what is loaded in the printer. This only changes the preview. Pick Black lettering for a normal label, or lettering on black for a black label with tape-colored letters.',
  },
  {
    title: 'Border on or off, and printing edge to edge',
    words: 'border edge bleed full white margin trim thickness line',
    body: 'Tick Border for a thin line around the label. Untick it and the label prints edge to edge, so a black-background label is black all the way out and needs no trimming. When you design your own label you can also choose how thick the border line is.',
  },
  {
    title: 'The printer says not reachable',
    words: 'printer not reachable offline red connection network wifi ready green cannot print error',
    body: 'The pill at the top shows LabelTac ready in green when the app can see the label printer.\n1. Make sure the label printer is switched on.\n2. Make sure this computer is on the office network (office Wi-Fi or cable). It does not work from home.\n3. Click the pill, then Check the printer again.\n4. On a Mac, the first time the app opens it asks to find devices on the local network. That has to be allowed: System Settings, Privacy and Security, Local Network, turn on Caprock Label Maker.\nIf it is still red, ask Chad.',
  },
  {
    title: 'Print on a regular paper printer instead',
    words: 'paper printer hp office regular airprint switch change choose different printer test page plain save tape',
    body: 'You can print any label on an ordinary office printer, on plain paper, at its real size. That is handy for checking a label without using label tape.\n1. Click the printer pill at the top (it says LabelTac ready).\n2. Pick the paper printer from the list. It lists the printers already added to this computer.\n3. Click PRINT. A label too long for the page is shrunk to fit, and the page says so.\n4. To go back to label tape, click the pill again and pick LabelTac Pro X.\nIf the paper printer is not in the list, add it to this computer first (on a Mac: System Settings, Printers and Scanners. On Windows: Settings, Bluetooth and devices, Printers and scanners), then look again.',
  },
  {
    title: 'A label came out off-center (Check a print)',
    words: 'off center margin crooked blank space photo picture ruler check calibrate fix alignment uneven',
    body: '1. Select the label on the left and print one.\n2. Lay it flat, right way up, with a ruler next to it.\n3. Take a photo from straight above. Get the photo onto this computer.\n4. Click Check a print at the top, then Choose a photo.\n5. Claude measures the blank space on each side and shows what it found.\n6. Click Fix this label. From then on that one label prints moved over by that amount. Print again to check.\nTo undo it, open Check a print and click Remove this label\'s correction.',
  },
  {
    title: 'Extra blank tape on the first label',
    words: 'first label extra tape long end trim cut uneven leading blank waste',
    body: 'The first label after the app opens can come out with extra blank tape on one end. The app trims the tape end before that first print, so both ends come out even. You will see a small blank piece get cut off first. That is normal. To trim by hand at any time, click Trim tape end at the top. The setting is in Printer settings, under the three dots at the top right.',
  },
  {
    title: 'Make your own label',
    words: 'design designer new label custom make create my labels edit own version copy',
    body: '1. Click + New label at the bottom left. Or select any label and click Make my own version to start from it.\n2. On the right, give it a name, pick the tape width and the length.\n3. Use Add to put on text, a unit number, a paragraph, a black bar, a Caprock logo or your own picture.\n4. Drag a piece to move it. Drag its red corner to resize it. Words grow to fill their box.\n5. Click Save label. It appears under My labels on this computer.',
  },
  {
    title: 'Line things up and center them in the designer',
    words: 'center centre align line up snap guide axis middle canva straight',
    body: 'The dashed blue lines mark the exact center of the label, left to right and top to bottom. As you drag a piece, it snaps to the center and to the edges and centers of the other pieces, and a bright pink line shows what it lined up with. Hold the Alt key (Option on a Mac) while dragging to turn snapping off. The Center buttons on the right center the selected piece for you. Arrow keys nudge it a little at a time.',
  },
  {
    title: 'Fonts',
    words: 'font typeface lettering text style caprock unit number helvetica montserrat choose',
    body: 'Click a piece of text in the designer and use the Font list. The two Caprock fonts are at the top: Caprock Rentals unit number font (the big numbers on unit labels) and Caprock font (the lettering in the Caprock logo). Below them are the fonts installed on this computer. A label made with a font from this computer may look different on a computer that does not have that font.',
  },
  {
    title: 'Add a logo or your own picture',
    words: 'logo picture photo image drag drop add emblem symbol icon upload',
    body: 'In the designer, use Add a Caprock logo or symbol to pick any of the Caprock logos or the warning symbols. To use your own picture, click Add your own picture, or drag the picture file from your computer onto the label. The printer only prints solid black, so pictures are turned into black and clear. Simple, bold artwork works best.',
  },
  {
    title: 'Share a label design with someone else',
    words: 'share send export import file save design open another computer team',
    body: 'Select one of My labels and click Save design to a file. Send that file to the other person. On their computer they click Open design at the bottom left and pick the file.',
  },
  {
    title: 'Hide or show groups of labels',
    words: 'group collapse roll up hide show list long fold',
    body: 'Click a group name in the list on the left (Unit numbers, Safety, Information, Miscellaneous, Rack labels, Bin labels, My labels) to roll it up or open it again. The app remembers which groups you closed.',
  },
  {
    title: 'Updates',
    words: 'update version new latest install restart upgrade',
    body: 'The app checks for a new version by itself. When one is ready, a Restart to update button appears at the bottom left. Click it and the app reopens on the new version. You can also click Check for updates there.',
  },
  {
    title: 'Cavvy connection and other admin settings',
    words: 'cavvy hub connection api key admin pin locked settings claude',
    body: 'Cavvy connection lets Cavvy print labels through this app. It is under the three dots at the top right and is locked with an admin PIN, because changing it can stop Cavvy from printing. It is for Chad and admins only. If you need something changed there, ask Chad.',
  },
];

export const helpText = () => HELP.map((t) => `## ${t.title}\n${t.body}`).join('\n\n');

/** Topics that match what was typed, best first. Empty search shows everything. */
export function searchHelp(q: string): HelpTopic[] {
  const terms = q.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  if (!terms.length) return HELP;
  const scored = HELP.map((t) => {
    const title = t.title.toLowerCase();
    const hay = `${t.words} ${t.body}`.toLowerCase();
    let score = 0;
    for (const w of terms) {
      const stem = w.length > 4 ? w.slice(0, -1) : w;
      if (title.includes(stem)) score += 3;
      if (hay.includes(stem)) score += 1;
    }
    return { t, score };
  }).filter((x) => x.score > 0);
  return scored.sort((a, b) => b.score - a.score).map((x) => x.t);
}
