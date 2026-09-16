# Returns Desk — Amazon SAFE-T claim workbench

Built for the TowelsOutlet return pile. Replaces the whole
photo → email yourself → download on the PC → re-upload → write an essay routine
with: shoot on the phone, the photos land on the office computer, the statement
is already written, paste and submit.

## What it does

- **Phone camera straight into the claim.** Three guided shots (sealed package,
  return slip, towel in the box) upload to the office machine over Wi-Fi. No more
  emailing pictures to `towelsdan@gmail.com` and downloading them again.
- **Picks the SAFE-T dropdown option for you.** Buyer-faulted by default, and it
  switches to *I received damaged/ used item*, *different item/ empty box* or
  *missing parts/ incorrect quantity* when you log what was actually in the box.
- **Writes the claim statement.** Pick the reason the buyer chose and it builds the
  full rebuttal: what they claimed, why it isn't our fault or is the carrier's,
  the condition of the goods, the photo evidence list, and the reimbursement ask.
  Edit it if you want — it stops auto-rewriting once you touch it.
- **Scans barcodes instead of you typing them.** Point the phone at the tracking
  barcode, the RMA barcode on the return slip, the order ID or the ASIN — it
  works out which box the number belongs in and drops it there. Every one of
  those fields also has a copy button, so on the PC it's one click to grab the
  number and paste it into Seller Central.
- **One-click download of the photos** as a zip, named by order ID, ready to
  drag into Amazon's upload box.
- **Tracks every claim** — draft / ready / filed / reimbursed / denied, plus what
  you recovered this month.

## Run it

On the office computer (needs Node 18+):

```
npm start
```

It prints two addresses:

```
On this computer : http://localhost:4870
On your phone    : http://192.168.x.x:4870
```

Open the first one on the PC. Open the second one on the phone (same Wi-Fi) and
bookmark it / add it to the home screen. Windows: double-click `start.bat`.

If the phone can't reach it, it's Windows Firewall — allow Node on private
networks the first time it asks.

## Scanning barcodes

Tap **▣ Scan a barcode** in *Order details*, or the small **▣** next to any of
Order ID / RMA / ASIN / tracking to force the result into that one box.

It reads Code 128, Code 39, ITF, Codabar, QR and Data Matrix — everything
Amazon and the carriers put on a label — and routes by shape:

| What it reads | Where it lands |
| --- | --- |
| `114-8997835-2374668` | Order ID |
| `1Z9X4A870398271465` | Return tracking ID |
| 20–22 digit USPS / 12–15 digit FedEx | Return tracking ID |
| `DTyg5Sl3RRMA` | RMA / Return ID |
| `B079YVC2N1` | ASIN |

Anything it can't place gets copied to the clipboard instead, so it's never lost.

**Two ways it can scan, and why:** browsers only let a page open the camera on a
"secure" connection. A plain `http://192.168.x.x` address is not one, so on that
address the scanner goes straight to **📷 Snap the barcode** — you take one photo
of the barcode and it reads the number off the picture. Same result, one extra tap.

To get the live viewfinder (hold it over the barcode, it beeps, done), run this
once on the office computer:

```
npm run cert
```

Then restart with `npm start` and use the **https** address it prints on the phone.
The phone will warn that the certificate isn't trusted — that's expected, you made
that certificate yourself on your own machine. Tap **Advanced → continue**, once.
If your Wi-Fi hands out a different IP later, run `npm run cert` again.

The old `http://` address keeps working the whole time, so nothing breaks.

## The routine

1. Box lands on the desk → phone → **+ New return**.
2. Photograph the sealed package. **Scan the carrier barcode on it** — that's the
   return tracking ID. Open the box. Photograph the return slip, then the towel.
3. **Scan the barcode on the return slip** for the RMA, and the order ID barcode.
   Fill in title and label cost by hand.
4. In Seller Central → **Manage seller fulfilled returns** → paste the order ID →
   read the reason the buyer picked → select it in **Why they returned it**, and
   set what you actually found in the box.
5. On the PC: **Download all photos (.zip)**, then Seller Central →
   **Safe-T claims → File a SAFE-T Claim** → Order ID → **Check Eligibility**.
6. Pick the highlighted dropdown reason, upload the box shot + item shot
   (Amazon allows 2 files), **Copy statement**, paste, submit.
7. Set the claim to **Filed**. Mark it **Reimbursed** or **Denied** when Amazon answers.

## Where the data lives

`data/claims.json`, `data/photos/` and the https certificate in this folder — plain files on your machine,
nothing in the cloud. Back that folder up and you keep every claim and every photo.
It is gitignored on purpose; order IDs and buyer comments don't belong in a repo.

## Tuning what gets recognised

`public/scan.js` holds `classify()` — the rules deciding which field a scanned
code belongs to. Add a carrier or change a pattern there.

## Tuning the wording

All the argument text lives in `public/narrative.js` — one entry per return reason
with the paragraph it produces. Change the wording there and every future claim
uses it. Add a reason by copying an entry and giving it a new `id`.
