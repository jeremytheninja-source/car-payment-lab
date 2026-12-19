"use strict";
// Run with:  node --test tests/import.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../import.js");

/* A real Ancira (Dealer Inspire) vehicle page, as visible text — the kind of thing
   you get from Select All → Copy on the listing. */
const ANCIra_TEXT = `Certified Pre-Owned 2026 Kia Sorento LX Sport Utility in San Antonio #UP5632 | Ancira Auto Group

10855 W I-10, San Antonio, TX US 78230

# Certified Pre-Owned 2026 Kia Sorento LX FWD Sport Utility

VIN: 5XYRG4JC8TG410577 Stock: UP5632

 (29) Photos

 Price $27,491 Doc Fee $225 Deputy Fee $10 Ancira Price $27,726

Disclaimer: Price excludes tax, title, license, registration, and VIT. VIT not applicable at Ancira Volkswagen of San Antonio.

## 2026 Kia Sorento LX • 6K mi

## Basic Info
- Engine: 2.5L I4
- Mileage: 5,922
- Location Ancira Kia
`;

const DEALER_HTML = `<!doctype html><html><head>
<title>2024 Kia Telluride SX for sale | Sample Motors</title>
<meta property="og:title" content="2024 Kia Telluride SX AWD">
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"Car","name":"2024 Kia Telluride SX AWD","brand":{"@type":"Brand","name":"Kia"},
 "offers":{"@type":"Offer","price":"47990","priceCurrency":"USD"},"msrp":52490}
</script>
</head><body>
<h1>2024 Kia Telluride SX AWD</h1>
<ul>
  <li>MSRP <span>$52,490</span></li>
  <li>Dealer Discount -$2,500</li>
  <li>Title &amp; Registration $410</li>
  <li>Doc Fee $299</li>
  <li>Manufacturer Rebate $2,000</li>
</ul>
<p>Price includes $2,000 manufacturer rebate.</p>
</body></html>`;

test("reads a pasted Ancira listing (text)", () => {
  const d = I.extractListing(ANCIra_TEXT);
  assert.equal(d.name, "2026 Kia Sorento LX Sport Utility");
  assert.equal(d.selling, 27491);
  assert.equal(d.docFee, 225);
  assert.equal(d.regFee, 10); // Deputy Fee
  assert.equal(d.msrp, 27491); // copied from selling because the page has no MSRP
  assert.ok(!d.found.includes("msrp"));
  assert.ok(d.found.includes("selling") && d.found.includes("docFee") && d.found.includes("regFee"));
  // "Ancira Price $27,726" (price + fees) must not overwrite the vehicle price
  assert.notEqual(d.selling, 27726);
});

test("reads a dealer page with JSON-LD and HTML labels", () => {
  const d = I.extractListing(DEALER_HTML);
  assert.equal(d.name, "2024 Kia Telluride SX AWD");
  assert.equal(d.msrp, 52490);
  assert.equal(d.discount, 2500);
  assert.equal(d.rebate, 2000);
  assert.equal(d.docFee, 299);
  assert.equal(d.regFee, 410);
  // 47,990 advertised price already includes the $2,000 rebate -> 49,990 before rebate
  assert.equal(d.selling, 49990);
  assert.equal(d.msrp - d.discount, d.selling);
  assert.ok(d.notes.some((n) => /includes rebates/i.test(n)));
});

test("derives selling price from MSRP minus discount", () => {
  const d = I.extractListing("MSRP $43,500  Dealer Discount -$1,500  8.25% sales tax");
  assert.equal(d.msrp, 43500);
  assert.equal(d.discount, 1500);
  assert.equal(d.selling, 42000);
  assert.equal(d.taxRate, 8.25);
  assert.ok(d.notes.some((n) => /MSRP minus/i.test(n)));
});

test("reads plain numbers without dollar signs", () => {
  const d = I.extractListing("2025 Kia Sportage LX\nPrice 27491\nDoc Fee 225\nRebate 1500");
  assert.equal(d.selling, 27491);
  assert.equal(d.docFee, 225);
  assert.equal(d.rebate, 1500);
});

test("ignores monthly payments and totals", () => {
  const d = I.extractListing(
    "Est. Monthly Payment $512/mo · Total Price $31,000 · Out the door $33,250 · Price $28,900 · Doc Fee $225"
  );
  assert.equal(d.selling, 28900);
  assert.equal(d.docFee, 225);
});

test("plain text with nothing useful returns empty fields, not garbage", () => {
  const d = I.extractListing("Welcome to our dealership. Call us today at 210-417-4797!");
  assert.deepEqual(d.found, []);
  assert.equal(d.selling, null);
  assert.equal(d.name, null);
});

test("cleanName tidies listing titles", () => {
  assert.equal(I.cleanName("Certified Pre-Owned 2026 Kia Sorento LX Sport Utility in San Antonio #UP5632 | Ancira Auto Group"), "2026 Kia Sorento LX Sport Utility");
  assert.equal(I.cleanName("Used 2023 Honda CR-V EX — Miami Motors"), "2023 Honda CR-V EX");
  assert.equal(I.cleanName("2024 Kia Telluride SX AWD"), "2024 Kia Telluride SX AWD");
});

test("findUrl accepts links, bare domains and share text", () => {
  assert.equal(I.findUrl("https://www.ancira.com/inventory/certified-used-2026-kia-sorento-lx/"), "https://www.ancira.com/inventory/certified-used-2026-kia-sorento-lx/");
  assert.equal(I.findUrl("www.ancira.com/inventory/abc/"), "https://www.ancira.com/inventory/abc/");
  assert.equal(I.findUrl("Check this one out: https://www.cars.com/vehicledetail/abc-123?x=1."), "https://www.cars.com/vehicledetail/abc-123?x=1");
  assert.equal(I.findUrl("Price $27,491 Doc Fee $225"), null);
  assert.equal(I.findUrl("hello there"), null);
});

test("htmlToText drops scripts and keeps line breaks", () => {
  const t = I.htmlToText("<div>Hello <b>world</b></div><script>var x = '$99,999';</script><p>Price&nbsp;$1,000</p>");
  assert.ok(t.includes("Hello world"));
  assert.ok(t.includes("Price $1,000"));
  assert.ok(!t.includes("99,999"));
});

/* ── importFromUrl fetch chain (with a stubbed fetch) ─────────────────── */

function withStubFetch(stub, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = stub;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      globalThis.fetch = real;
    });
}

test("importFromUrl accepts the first route that returns usable prices", async () => {
  const calls = [];
  await withStubFetch(
    async (url) => {
      calls.push(String(url));
      if (String(url) === "https://good-dealer.test/car/123") return new Response(DEALER_HTML, { status: 200 });
      throw new TypeError("Failed to fetch");
    },
    async () => {
      const res = await I.importFromUrl("https://good-dealer.test/car/123", { timeoutMs: 400 });
      assert.equal(res.via, "direct");
      assert.equal(res.data.selling, 49990);
      assert.equal(res.data.name, "2024 Kia Telluride SX AWD");
    }
  );
  assert.ok(calls.includes("https://good-dealer.test/car/123"));
});

test("importFromUrl falls back to a proxy route when direct + earlier routes fail", async () => {
  await withStubFetch(
    async (url) => {
      const s = String(url);
      if (s.indexOf("api.allorigins.win/raw") >= 0) return new Response(DEALER_HTML, { status: 200 });
      throw new TypeError("Failed to fetch");
    },
    async () => {
      const res = await I.importFromUrl("https://hard-dealer.test/car", { timeoutMs: 400 });
      assert.equal(res.via, "allorigins");
      assert.equal(res.data.selling, 49990);
    }
  );
});

test("importFromUrl reads microlink metadata when that is all a site gives up", async () => {
  await withStubFetch(
    async (url) => {
      const s = String(url);
      if (s.indexOf("api.microlink.io") >= 0) {
        return new Response(
          JSON.stringify({
            status: "success",
            data: { title: "2023 Kia Sportage LX for sale", description: "Price $26,900. Doc Fee $225." },
          }),
          { status: 200 }
        );
      }
      throw new TypeError("Failed to fetch");
    },
    async () => {
      const res = await I.importFromUrl("https://meta-only-dealer.test/vdp", { timeoutMs: 400 });
      assert.equal(res.via, "microlink");
      assert.equal(res.data.selling, 26900);
      assert.equal(res.data.docFee, 225);
    }
  );
});

test("importFromUrl rejects with code no-data when every route is blocked or empty", async () => {
  const started = Date.now();
  await withStubFetch(
    async (url) => {
      if (String(url).indexOf("blocked-dealer.test") >= 0) return new Response("<html><title>Just a moment…</title></html>", { status: 200 });
      throw new TypeError("Failed to fetch");
    },
    async () => {
      await assert.rejects(
        () => I.importFromUrl("https://blocked-dealer.test/vdp", { timeoutMs: 300 }),
        (e) => e.code === "no-data"
      );
    }
  );
  assert.ok(Date.now() - started < 5000, "two waves of fast failures settle quickly");
});

test("importFromUrl aborts hanging requests on the timeout and still rejects", async () => {
  await withStubFetch(
    (url, opts) =>
      new Promise((resolve, reject) => {
        if (opts && opts.signal) opts.signal.addEventListener("abort", () => reject(new Error("aborted")));
      }),
    async () => {
      await assert.rejects(
        () => I.importFromUrl("https://hangs-forever.test/vdp", { timeoutMs: 150 }),
        (e) => e.code === "no-data"
      );
    }
  );
});
