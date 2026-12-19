# Car Payment Lab

A single-page, no-dependency calculator for comparing two car deals side by side while you're sitting in the finance office.

Built from two Kia Ancira "Purchase (Monthly)" worksheets: each sheet prints a small grid of **monthly payments** for three cash-down amounts ($0 / $4,000 / $8,000) at two loan terms (48 / 72 months), plus a column of price, fee and "amount financed" figures. This app recreates that table, then lets you take it apart:

- **Two vehicles in one table.** Every cell shows Vehicle A on top and Vehicle B below — or switch to A only, B only, or compare interest / total cost instead of payment.
- **Any rate, any term, any down payment.** Type in interest rates (4%, 5%, 6.5%, 8.5%, 9.5%…), loan terms (48 / 60 / 72 / add 84…), and a down-payment range (default $0 → $5,000 in $1,000 steps).
- **“60 months at 5%?”** One-glance panel: pick a term, a rate and a down payment and see both cars side by side with the monthly difference and the lifetime difference.
- **Your own numbers.** MSRP, dealer discount, manufacturer rebate, dealer add-ons, doc fee, title/registration, sales tax rate (with Texas-style rebate & trade-in tax rules), trade-in value and payoff, and an optional "amount financed at $0 down" override copied straight from the sheet.
- **Tap any number** for the full breakdown: line-by-line build-up of the amount financed, total interest, total cost, amortization schedule, an "extra $X/month" payoff shortcut, and a reverse-APR solver ("the dealer quoted $900/month — what rate is that, really?").
- **Dealer sheet check.** Type the payment range printed on each sheet in the recreated 3×2 grid and the app tells you what APR that quote implies versus the APR written on the sheet.
- **Share by link.** Every input (and the down payment grid settings) is encoded in the URL, so you can text the exact scenario to someone. Nothing is sent to a server; state lives in the link and in this browser's `localStorage`.
- **Print / PDF friendly**, phone friendly, works offline after the first load.

> **Heads up about the source photos:** the two images supplied were 180 × 240 thumbnails, so the small print (MSRP, fees, tax, the printed payments) could not be read reliably. The app therefore ships with clearly-flagged **placeholder dollar amounts** and a banner reminding you to type in the numbers from the paper sheets (then tick "Checked vs. paper sheet"). What *was* legible from the photos and is transcribed: the table layout ($0 / $4,000 / $8,000 down × 48 / 72 months) and the handwritten APRs (best read: Sheet A 4% and 6.5%; Sheet B 9.5% and 8.5%).

## Files

| File | What it is |
|---|---|
| `index.html` | Page structure. Open this file to run the app. |
| `styles.css` | All styling — light + dark via `prefers-color-scheme`, responsive, print styles. |
| `app.js` | UI, state, URL sharing, rendering. Plain ES2015+, no build step. |
| `math.js` | Pure loan math (`CarMath`): payment, amortization, reverse-APR, tax/fee build-up, quote parsing. Works in the browser and in Node. |
| `tests/math.test.js` | Unit tests for `math.js` (`node --test tests/math.test.js`). |
| `deploy.sh` | Optional helper to publish to GitHub Pages. |

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
cd car-payment-lab
python3 -m http.server 8000   # → http://localhost:8000
```

Run the math tests:

```bash
node --test tests/math.test.js
```

## Publish to GitHub Pages

GitHub Pages serves static files straight from a repo branch — no build, no Actions needed.

**Option A — one command (uses the [GitHub CLI](https://cli.github.com/) if installed and signed in):**

```bash
cd ~/Documents/car-payment-lab
./deploy.sh <your-github-username> car-payment-lab
```

**Option B — plain git:**

```bash
cd ~/Documents/car-payment-lab
git remote add origin https://github.com/<your-github-username>/car-payment-lab.git
git push -u origin main
```

Then, on GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder `/ (root)` → Save.**

After a minute or so the app is live at:

```
https://<your-github-username>.github.io/car-payment-lab/
```

Send that URL to your friend — it works on a phone, and each scenario she dials in can be shared as a link.

## The math (and its assumptions)

- **Monthly payment** = `P × r ÷ (1 − (1 + r)^−n)` where `P` is the amount financed, `r = APR ÷ 1200` is the monthly rate and `n` is the term in months. A 0% loan divides `P` by `n`.
- **Sales tax** is charged on `selling price + dealer add-ons + doc fee`
  `+ rebate` (if "Rebate is taxed" is on — Texas taxes manufacturer rebates)
  `− trade-in value` (if "Trade-in lowers taxable amount" is on).
- **Amount financed** = `selling price + add-ons + doc fee + title/registration + sales tax − rebate − trade equity − cash down`, when taxes and fees are financed. Untick **"Finance taxes & fees"** to pay those at signing instead (the payment drops; the up-front cash rises).
- **Amount financed override**: if the sheet prints its own "Amount Financed" line, enter it as *Amount financed at $0 down* and the app uses that figure (minus each row's cash down and trade equity) so the payments line up with the dealer's.
- **Total interest** = `payment × months − amount financed`.
- **Total cost** = `payment × months + cash due at signing + trade equity`.
- **Reverse APR** (sheet check & drawer): bisection on the monthly rate until the computed payment equals the quoted payment. If the quoted payment totals less than the amount financed, no APR exists and the app says so.
- **Amortization**: ordinary monthly interest on the remaining balance; an extra payment goes straight to principal and shortens the loan.
- Not included: maintenance, insurance, fuel, repairs, late fees, or rate changes. This is a calculator, not a credit offer.

## Privacy

Everything runs in the browser. No analytics, no cookies, no network requests, no data leaves the page. Your inputs are saved only in `localStorage` and in the URL if you use **Copy share link**.
