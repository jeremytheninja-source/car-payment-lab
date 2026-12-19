# Nomadik Auto

A phone-first web app for comparing car deals calmly while you're sitting in the finance office — from the folks at **Nomadik Yoga**. Rebuilt from two Kia Ancira "Purchase (Monthly)" worksheets, designed for an iPhone (iOS 18+, safe-area aware, works from the Home Screen) with a light-blue and silver "yoga" palette.

## What it does

Three tabs along the bottom, like a native iOS app:

### Compare
- **Loan term** — tap 48, 60 or 72 months (72 is the default).
- **Interest rate** — choose *Same for all cars* (tap a quick APR or type one) or *Set per car* (an APR field appears under each car in the table).
- **The table, simplified**: one row per car, one column per cash-down amount ($0 → $5,000 in $1,000 steps by default), and each cell is **only the monthly payment**. The lowest payment in each column is tinted. Swipe the table sideways for the rest of the down payments.
- **Tap any payment** for a bottom sheet with: that car's payment vs the other cars at the same term/down payment, amount financed, total interest, cash due at signing, total cost, an "extra $X/month" payoff shortcut, a reverse-APR field (“the dealer quoted $900 — what rate is that?”), the line-by-line build-up, and the amortization schedule.
- **Tap a car's name** (or the ⚙ button for the table settings) to jump straight to editing, or to add/remove loan terms, quick APR buttons and the cash-down range.

### Cars
- One card per car showing selling price, rebate, sticker, estimated tax and its current payment.
- **＋ Add a car** opens the full editor: name, MSRP, selling price, manufacturer rebate, dealer add-ons, doc fee, title & registration, sales tax rate, "rebate is taxed", "trade-in lowers taxable amount", trade-in value & payoff, an optional *amount financed at $0 down* override (copy it straight from the dealer's sheet), "finance taxes & fees", and "checked against the paper sheet". The editor previews the numbers live (money off sticker, estimated tax, amount financed).
- **🔗 Import from link** — paste a dealer listing link and Nomadik Auto tries to fetch the page and pull out what it can (name, MSRP, selling price, rebate, discount, doc fee, title & reg, trade-in, tax rate) and fills the editor for you to check before saving.
  - Big dealer sites (Dealer Inspire, Cars.com, CarGurus…) block robots and cross-site fetches, so if the link route fails the app tells you to **paste the page text instead**: open the listing, long-press → Select All → Copy, paste it in the same box. Text parsing happens right on the phone — no network needed — and reads lines like `Price $27,491  Doc Fee $225  Rebate $1,500`.
  - If the listing says its price *includes* a rebate, the rebate is added back into the selling price so the math lands on the advertised number (and tax comes out right in Texas).
  - The importer also reads JSON-LD (`schema.org/Car`, `Offer.price`, `msrp`) and meta tags when they're present.
- Edit or delete any car; there's always at least one.
- Share & tools: **Copy share link** (every number and setting is encoded in the URL), **Print / PDF**, **Reset**.

### Sheets (dealer sheet check)
- Pick a car, then type what its printed sheet says: the APR handwritten for 48 and 72 months, and the payment range printed for each cell of the original 3 × 2 grid ($0 / $4,000 / $8,000 down × 48 / 72 months).
- Under every cell the app shows its own math for that car at the sheet's rate **and the APR the dealer's quoted payment actually implies** — flagged if it's worse or better than the rate written on the sheet.

## iPhone notes

- `viewport-fit=cover` + `env(safe-area-inset-*)` for the notch / Dynamic Island and home indicator; the tab bar is fixed with a translucent blur.
- 44 pt minimum touch targets, 16 px+ inputs (no iOS focus zoom), no hover-only UI, bottom sheets instead of side drawers.
- `manifest.webmanifest`, `apple-touch-icon` and `apple-mobile-web-app-*` meta tags: **Share → Add to Home Screen** gives it an app icon and full-screen window.
- Light only (`color-scheme: light`) so the light-blue/silver theme is what you get even if the phone is in dark mode.
- Everything is static: no fonts or CDNs; the only network calls are the optional import fetch when you paste a dealer link.

> **About the source photos:** the two images of the dealer sheets supplied were 180 × 240 thumbnails, so the small print (MSRP, fees, tax, printed payments) couldn't be read. The example cars therefore ship with clearly-flagged **placeholder dollar amounts**, a note in the Cars tab, and a dot on the Cars tab until you tick "Checked against the paper sheet". What *was* legible and is transcribed: the table layout ($0 / $4,000 / $8,000 down × 48 / 72 months) and the handwritten APRs (best read: Sheet 1 — 4% and 6.5%; Sheet 2 — 9.5% and 8.5%).

## Files

| File | What it is |
|---|---|
| `index.html` | The app shell: header, three tab panels, tab bar, bottom-sheet root. |
| `styles.css` | Light-blue/silver theme, phone-first layout, safe areas, print styles. |
| `app.js` | State, tabs, rendering, bottom sheets (car editor + importer, payment detail, table settings), share links. |
| `math.js` | Pure loan math (`CarMath`): payment, amortization, reverse APR, tax/fee build-up, quote range parsing. |
| `import.js` | Listing importer (`NomadikImport`): HTML/text price extraction, JSON-LD + meta reading, and the CORS-safe fetch chain (direct → microlink metadata → allorigins → codetabs → corsproxy, two parallel waves). |
| `tests/math.test.js`, `tests/import.test.js` | 28 unit tests (loan math + importer, including a stubbed network). |
| `manifest.webmanifest`, `icon-180.png`, `icon-192.png`, `icon-512.png` | Home-screen install metadata and zen-stone icons. |
| `deploy.sh` | Optional one-command GitHub Pages publish. |

## Run locally

```bash
cd nomadik-auto
python3 -m http.server 8000     # → http://localhost:8000  (or just open index.html)
node --test tests/*.test.js     # all tests
```

## Publish to GitHub Pages

**Option A — helper script** (uses the [GitHub CLI](https://cli.github.com/) if installed and signed in):

```bash
./deploy.sh <your-github-username> nomadik-auto
```

**Option B — plain git:**

```bash
git remote add origin https://github.com/<your-github-username>/nomadik-auto.git
git push -u origin main
```

Then on GitHub: **Settings → Pages → Source: Deploy from a branch → Branch `main`, folder `/ (root)` → Save.** After a minute:

```
https://<your-github-username>.github.io/nomadik-auto/
```

Open that on the iPhone, tap **Share → Add to Home Screen**, and it launches full-screen with the zen-stone icon.

## The math (and assumptions)

- **Monthly payment** = `P × r ÷ (1 − (1 + r)^−n)` with `P` = amount financed, `r = APR ÷ 1200`, `n` = months. A 0% loan divides `P` by `n`.
- **Selling price** is entered directly (the negotiated price); the discount off sticker is shown alongside it.
- **Sales tax** is charged on `selling price + dealer add-ons + doc fee`, minus the trade-in value when "trade-in lowers taxable amount" is on. If **"Rebate is taxed"** is on (Texas: tax is computed on the price *before* the manufacturer rebate), the rebate does **not** reduce the taxable amount; if it's off, the rebate comes off the taxable amount first.
- **Amount financed** = `selling price + add-ons + doc fee + title/registration + sales tax − rebate − trade equity − cash down` when taxes and fees are financed. Untick "Finance taxes & fees" to pay those at signing instead.
- **Amount financed override**: enter the sheet's printed "Amount Financed" as the figure *at $0 down*; the app then subtracts each column's cash down (and trade equity) from that, so payments line up with the dealer's sheet.
- **Total interest** = `payment × months − amount financed`. **Total cost** = `payment × months + cash due at signing + trade equity`.
- **Reverse APR**: bisection on the monthly rate until the computed payment equals the quoted payment; if the quote totals less than the amount financed there is no APR and the app says so.
- **Amortization**: standard monthly interest on the remaining balance; extra payments go straight to principal and shorten the loan.
- Not included: maintenance, insurance, fuel, repairs, late fees, rate changes. A calculator, not a credit offer.

## Privacy

Everything runs in the browser. No analytics, cookies or tracking; inputs are stored only in this browser's `localStorage` and in the URL when you copy a share link. The only outbound request is an optional dealer-link import, sent from your phone to the public read-only services listed in `import.js`; pasting page text sends nothing at all.
