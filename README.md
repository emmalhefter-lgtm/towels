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

## The routine

1. Box lands on the desk → phone → **+ New return**.
2. Photograph the sealed package. Open it. Photograph the return slip, then the
   towel in the box.
3. Type the Order ID and RMA off the slip (ASIN, title, label cost when you have them).
4. In Seller Central → **Manage seller fulfilled returns** → paste the order ID →
   read the reason the buyer picked → select it in **Why they returned it**, and
   set what you actually found in the box.
5. On the PC: **Download all photos (.zip)**, then Seller Central →
   **Safe-T claims → File a SAFE-T Claim** → Order ID → **Check Eligibility**.
6. Pick the highlighted dropdown reason, upload the box shot + item shot
   (Amazon allows 2 files), **Copy statement**, paste, submit.
7. Set the claim to **Filed**. Mark it **Reimbursed** or **Denied** when Amazon answers.

## Where the data lives

`data/claims.json` and `data/photos/` in this folder — plain files on your machine,
nothing in the cloud. Back that folder up and you keep every claim and every photo.
It is gitignored on purpose; order IDs and buyer comments don't belong in a repo.

## Tuning the wording

All the argument text lives in `public/narrative.js` — one entry per return reason
with the paragraph it produces. Change the wording there and every future claim
uses it. Add a reason by copying an entry and giving it a new `id`.
