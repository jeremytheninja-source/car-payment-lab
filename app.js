/*
 * Car Payment Lab — iPhone-first UI. Plain ES2015+, no build step, no dependencies.
 * All loan math lives in math.js (window.CarMath).
 *
 * Tabs:   Compare (monthly payment per car × cash down), Cars (add / edit), Sheets (dealer sheet check)
 * Sheets: bottom modals for car editor, payment detail, table settings
 */
(function () {
  "use strict";

  var M = window.CarMath;
  var NI = window.NomadikImport;
  var STORAGE_KEY = "nomadik-auto:v2";
  var LEGACY_KEY = "car-payment-lab:v2";
  var SHEET_DOWNS = [0, 4000, 8000];
  var SHEET_TERMS = [48, 72];
  var MAX_DOWN_ROWS = 40;
  var TONES = 6;
  var NUM_FIELDS = ["msrp", "selling", "rebate", "addOns", "docFee", "regFee", "taxRate", "tradeValue", "tradePayoff", "amountFinanced", "rate"];
  var BOOL_FIELDS = ["taxRebate", "tradeReducesTax", "financeFees", "verified"];

  /* ───────────────────────────── tiny helpers ───────────────────────────── */

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }
  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtMoney(n, cents) {
    var v = Number.isFinite(n) ? n : 0;
    if (!cents) v = Math.round(v);
    var sign = v < 0 ? "-" : "";
    var abs = Math.abs(v).toLocaleString("en-US", {
      minimumFractionDigits: cents ? 2 : 0,
      maximumFractionDigits: cents ? 2 : 0,
    });
    return sign + "$" + abs;
  }
  function fmtPct(n) {
    var r = Math.round((Number.isFinite(n) ? n : 0) * 1000) / 1000;
    var s = Number.isInteger(r) ? String(r) : String(r).replace(/0+$/, "").replace(/\.$/, "");
    return s + "%";
  }
  function round2(n) {
    return Math.round(n * 100) / 100;
  }
  function inputDisplay(val, kind) {
    var n = Number.isFinite(val) ? val : 0;
    if (kind === "percent") return String(Math.round(n * 1000) / 1000);
    var r = Math.round(n * 100) / 100;
    return r.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  function clampRate(v) {
    var n = M.num(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(n, 40);
  }
  function uid() {
    return "c" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
  }
  function cleanNumList(list, min, max, round) {
    var out = [];
    if (!Array.isArray(list)) return out;
    list.forEach(function (x) {
      var n = M.num(x);
      if (round) n = Math.round(n);
      if (!Number.isFinite(n) || n < min || n > max) return;
      if (out.indexOf(n) === -1) out.push(n);
    });
    return out.sort(function (a, b) {
      return a - b;
    });
  }

  /* ───────────────────────────── state ───────────────────────────── */

  function blankSheet(rate) {
    return {
      rate48: rate,
      rate72: rate,
      quote: { "0|48": "", "0|72": "", "4000|48": "", "4000|72": "", "8000|48": "", "8000|72": "" },
    };
  }

  function blankCar(name, overrides) {
    var c = {
      id: uid(),
      name: name || "",
      msrp: 0,
      selling: 0,
      rebate: 0,
      addOns: 0,
      docFee: 250,
      regFee: 300,
      taxRate: 8.25,
      taxRebate: true,
      tradeReducesTax: true,
      tradeValue: 0,
      tradePayoff: 0,
      financeFees: true,
      amountFinanced: 0,
      rate: 5,
      verified: true,
      sheet: blankSheet(5),
    };
    return Object.assign(c, overrides || {});
  }

  function defaultState() {
    var a = blankCar("Kia Ancira — sheet 1", {
      id: "c1",
      msrp: 43500,
      selling: 42000,
      rebate: 1500,
      rate: 4,
      verified: false,
    });
    a.sheet = { rate48: 4, rate72: 6.5, quote: blankSheet(4).quote };

    var b = blankCar("Kia Ancira — sheet 2", {
      id: "c2",
      msrp: 46200,
      selling: 45200,
      rebate: 1000,
      addOns: 500,
      rate: 9.5,
      verified: false,
    });
    b.sheet = { rate48: 9.5, rate72: 8.5, quote: blankSheet(9.5).quote };

    return {
      v: 2,
      cars: [a, b],
      compare: {
        term: 72,
        rateMode: "shared", // "shared" | "perCar"
        sharedRate: 5,
        terms: [48, 60, 72],
        presetRates: [4, 5, 6.5, 8.5, 9.5],
        downStart: 0,
        downEnd: 5000,
        downStep: 1000,
      },
      sheetCarId: "c1",
    };
  }

  function carFromRaw(raw, index) {
    var c = blankCar("Car " + (index + 1));
    if (!raw || typeof raw !== "object") return c;
    if (typeof raw.id === "string" && raw.id) c.id = raw.id.slice(0, 40);
    if (typeof raw.name === "string") c.name = raw.name.slice(0, 80);
    NUM_FIELDS.forEach(function (f) {
      c[f] = Math.max(0, M.num(raw[f]));
      if (f === "rate" || f === "taxRate") c[f] = Math.min(c[f], 40);
    });
    BOOL_FIELDS.forEach(function (f) {
      c[f] = !!raw[f];
    });
    var rs = raw.sheet && typeof raw.sheet === "object" ? raw.sheet : {};
    c.sheet = blankSheet(c.rate);
    c.sheet.rate48 = Math.max(0, Math.min(40, M.num(rs.rate48)));
    c.sheet.rate72 = Math.max(0, Math.min(40, M.num(rs.rate72)));
    if (rs.quote && typeof rs.quote === "object") {
      SHEET_DOWNS.forEach(function (d) {
        SHEET_TERMS.forEach(function (t) {
          var k = d + "|" + t;
          if (typeof rs.quote[k] === "string") c.sheet.quote[k] = rs.quote[k].slice(0, 40);
        });
      });
    }
    return c;
  }

  function mergeState(raw) {
    var out = defaultState();
    if (!raw || typeof raw !== "object" || raw.v !== 2) return out;

    if (Array.isArray(raw.cars) && raw.cars.length) {
      var seen = {};
      var cars = raw.cars.slice(0, 24).map(carFromRaw);
      cars.forEach(function (c) {
        if (seen[c.id]) c.id = uid();
        seen[c.id] = true;
      });
      out.cars = cars;
    }

    var rc = raw.compare && typeof raw.compare === "object" ? raw.compare : {};
    var cg = out.compare;
    if (rc.rateMode === "shared" || rc.rateMode === "perCar") cg.rateMode = rc.rateMode;
    if (rc.sharedRate != null) cg.sharedRate = clampRate(rc.sharedRate);
    var terms = cleanNumList(rc.terms, 1, 120, true);
    if (terms.length) cg.terms = terms;
    if (Array.isArray(rc.presetRates)) cg.presetRates = cleanNumList(rc.presetRates, 0, 40, false);
    var t = Math.round(M.num(rc.term));
    if (t) cg.term = t;
    if (cg.terms.indexOf(cg.term) === -1) cg.term = cg.terms.indexOf(72) >= 0 ? 72 : cg.terms[0];
    if (rc.downStart != null) cg.downStart = Math.max(0, Math.round(M.num(rc.downStart)));
    if (rc.downEnd != null) cg.downEnd = Math.max(cg.downStart, Math.round(M.num(rc.downEnd)));
    if (M.num(rc.downStep) >= 1) cg.downStep = Math.round(M.num(rc.downStep));

    if (typeof raw.sheetCarId === "string" && out.cars.some(function (c) { return c.id === raw.sheetCarId; })) {
      out.sheetCarId = raw.sheetCarId;
    } else if (out.cars[0]) {
      out.sheetCarId = out.cars[0].id;
    }
    return out;
  }

  function loadState() {
    var m = /[#?&]s=([^&]+)/.exec(location.hash || "") || /[?&]s=([^&]+)/.exec(location.search || "");
    if (m) {
      try {
        var b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
        var fromLink = mergeState(JSON.parse(decodeURIComponent(escape(atob(b64)))));
        if (fromLink) return fromLink;
      } catch (e) {}
    }
    try {
      var saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
      if (saved) return mergeState(JSON.parse(saved));
    } catch (e) {}
    return defaultState();
  }

  var state = loadState();
  var ui = {};
  var currentTab = "compare";
  var sheetState = null; // { kind: "car"|"cell"|"settings", ... }
  var lastFocus = null;
  var bannerDismissed = false;
  var urlTimer = null;
  var importJob = 0;

  /* ───────────────────────────── derived data ───────────────────────────── */

  function uid1(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return i;
    return -1;
  }
  function carIndex(id) {
    return uid1(state.cars, id);
  }
  function carById(id) {
    var i = carIndex(id);
    return i >= 0 ? state.cars[i] : null;
  }
  function badgeFor(id) {
    var i = carIndex(id);
    return i >= 0 && i < 26 ? String.fromCharCode(65 + i) : "•";
  }
  function toneFor(id) {
    var i = carIndex(id);
    return "tone-" + ((i < 0 ? 0 : i) % TONES);
  }
  function rateFor(car) {
    return state.compare.rateMode === "shared" ? state.compare.sharedRate : M.num(car.rate);
  }
  function downs() {
    var cg = state.compare;
    var start = Math.max(0, Math.round(cg.downStart));
    var end = Math.max(start, Math.round(cg.downEnd));
    var step = Math.max(1, Math.round(cg.downStep));
    var out = [];
    for (var d = start; d <= end + 1e-6 && out.length < MAX_DOWN_ROWS; d += step) out.push(Math.round(d));
    return out;
  }
  function compareSubText() {
    var cg = state.compare;
    return (
      cg.term + " months · " +
      (cg.rateMode === "shared" ? fmtPct(cg.sharedRate) + " APR for every car" : "APR set per car") +
      " · swipe cash down →"
    );
  }

  /* ───────────────────────────── persistence ───────────────────────────── */

  function encodeState() {
    var b64 = btoa(unescape(encodeURIComponent(JSON.stringify(state))));
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function shareUrl() {
    return location.href.split("#")[0] + "#s=" + encodeState();
  }
  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
    clearTimeout(urlTimer);
    urlTimer = setTimeout(function () {
      try {
        history.replaceState(null, "", shareUrl());
      } catch (e) {}
    }, 300);
  }

  function toast(msg) {
    if (!ui.toast) return;
    ui.toast.textContent = msg;
    ui.toast.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      ui.toast.hidden = true;
    }, 2300);
  }

  /* ───────────────────────────── render hub ───────────────────────────── */

  function renderPanels() {
    renderCompare();
    renderCars();
    renderSheets();
  }
  function renderAll() {
    renderPanels();
    renderSheet();
  }
  function commit() {
    persist();
    renderAll();
  }

  /* ───────────────────────────── Compare ───────────────────────────── */

  function syncAprChips() {
    var cg = state.compare;
    $$("[data-apr]", ui.aprChips).forEach(function (b) {
      b.setAttribute("aria-pressed", String(Math.abs(M.num(b.dataset.apr) - cg.sharedRate) < 1e-9));
    });
  }

  function renderCompare() {
    var cg = state.compare;

    ui.termChips.innerHTML = cg.terms
      .map(function (t) {
        return '<button type="button" class="seg-btn" data-term="' + t + '" aria-pressed="' + (t === cg.term) + '">' + t + "</button>";
      })
      .join("");

    $$("[data-mode]", ui.rateMode).forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.mode === cg.rateMode));
    });

    ui.sharedBox.hidden = cg.rateMode !== "shared";
    ui.aprChips.innerHTML = cg.presetRates
      .map(function (r) {
        return (
          '<button type="button" class="chip" data-apr="' + r + '" aria-pressed="' +
          (Math.abs(r - cg.sharedRate) < 1e-9) + '">' + fmtPct(r) + "</button>"
        );
      })
      .join("");
    if (document.activeElement !== ui.sharedApr) ui.sharedApr.value = inputDisplay(cg.sharedRate, "percent");

    ui.rateHint.textContent =
      cg.rateMode === "shared"
        ? "Tap an APR to apply it to every car, or type your own."
        : "Type an APR next to each car in the table.";

    ui.compareSub.textContent = compareSubText();
    renderCompareTable();
  }

  function renderCompareTable() {
    var cg = state.compare;
    var cars = state.cars;
    var rows = downs();

    if (!cars.length) {
      ui.compareTable.innerHTML = '<p class="empty">No cars yet — add one in the Cars tab.</p>';
      ui.compareLegend.textContent = "";
      return;
    }
    if (!rows.length) {
      ui.compareTable.innerHTML = '<p class="empty">Set a cash-down range in the table settings.</p>';
      ui.compareLegend.textContent = "";
      return;
    }

    var pays = cars.map(function (car) {
      return rows.map(function (d) {
        return M.computeDeal(car, d, rateFor(car), cg.term).monthly;
      });
    });
    var mins = rows.map(function (d, j) {
      return Math.min.apply(null, pays.map(function (row) { return row[j]; }));
    });

    var head =
      '<tr><th class="corner" scope="col">Car ↓ / down →</th>' +
      rows.map(function (d) { return '<th scope="col">' + fmtMoney(d) + "</th>"; }).join("") +
      "</tr>";

    var body = cars
      .map(function (car, i) {
        var name = car.name || "Car " + (i + 1);
        var headCell =
          '<button type="button" class="car-link" data-edit-car="' + car.id + '" aria-label="Edit ' + esc(name) + '">' +
          '<span class="dot ' + toneFor(car.id) + '">' + badgeFor(car.id) + "</span>" +
          '<span class="car-name">' + esc(name) + "</span></button>";
        if (cg.rateMode === "perCar") {
          headCell +=
            '<label class="row-apr"><span>APR</span><span class="inp"><input data-car-rate="' + car.id +
            '" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="' + esc(inputDisplay(car.rate, "percent")) +
            '" aria-label="APR for ' + esc(name) + '"><span class="suf">%</span></span></label>';
        }
        var tds = rows
          .map(function (d, j) {
            var v = pays[i][j];
            var low = cars.length > 1 && Math.abs(v - mins[j]) < 0.005;
            return (
              '<td><button type="button" class="pay' + (low ? " low" : "") + '" data-car="' + car.id + '" data-down="' + d +
              '" data-pay="' + v.toFixed(2) + '" aria-label="' + esc(name) + ", " + fmtMoney(d) + " down, " + cg.term +
              " months: " + fmtMoney(v) + ' per month">' + fmtMoney(v) + "</button></td>"
            );
          })
          .join("");
        return '<tr data-car="' + car.id + '"><th scope="row">' + headCell + "</th>" + tds + "</tr>";
      })
      .join("");

    ui.compareTable.innerHTML =
      '<div class="table-x" tabindex="0" role="region" aria-label="Monthly payments by car and cash down; scrolls sideways">' +
      '<table class="pay-table"><thead>' + head + "</thead><tbody>" + body + "</tbody></table></div>";

    var legend = "";
    if (cars.length > 1) legend += "Highlighted = lowest payment in that column. ";
    legend += "Tap a payment for the breakdown, or a car’s name to edit it.";
    if (cars.some(function (c) { return !c.verified; })) {
      legend += " Example numbers are placeholders — check them in Cars.";
    }
    ui.compareLegend.textContent = legend;
  }

  /** Recompute every payment cell in place (keeps focus in APR inputs). */
  function refreshCompareNumbers() {
    var cg = state.compare;
    var cars = state.cars;
    var rows = downs();
    if (!rows.length) return;
    ui.compareSub.textContent = compareSubText();
    var pays = cars.map(function (car) {
      return rows.map(function (d) {
        return M.computeDeal(car, d, rateFor(car), cg.term).monthly;
      });
    });
    var mins = rows.map(function (d, j) {
      return Math.min.apply(null, pays.map(function (row) { return row[j]; }));
    });
    cars.forEach(function (car, i) {
      var tr = ui.compareTable.querySelector('tr[data-car="' + car.id + '"]');
      if (!tr) return;
      rows.forEach(function (d, j) {
        var btn = tr.querySelector('button.pay[data-down="' + d + '"]');
        if (!btn) return;
        var v = pays[i][j];
        btn.dataset.pay = v.toFixed(2);
        btn.textContent = fmtMoney(v);
        btn.classList.toggle("low", cars.length > 1 && Math.abs(v - mins[j]) < 0.005);
      });
    });
  }

  /* ───────────────────────────── Cars tab ───────────────────────────── */

  function renderCars() {
    var unverified = state.cars.filter(function (c) { return !c.verified; });

    ui.banner.hidden = bannerDismissed || !unverified.length;
    if (!ui.banner.hidden) {
      ui.banner.innerHTML =
        "<strong>Heads up:</strong> the dealer-sheet photos came through as tiny thumbnails, so their small print couldn’t be read. " +
        "The dollar amounts on the example cars are <strong>placeholders</strong> — open each car, type in the numbers from your paper sheet, then tick “Checked against the paper sheet”." +
        '<button type="button" class="banner-x" data-banner-dismiss aria-label="Hide this note">✕</button>';
    }
    var dot = $(".tab-dot", ui.tabbar ? ui.tabbar.querySelector('[data-tab="cars"]') : null);
    if (dot) dot.classList.toggle("on", unverified.length > 0);

    ui.carsList.innerHTML = state.cars
      .map(function (car, i) {
        var name = car.name || "Car " + (i + 1);
        var cg = state.compare;
        var deal0 = M.computeDeal(car, 0, rateFor(car), cg.term);
        var sticker = car.msrp > 0 ? fmtMoney(car.msrp) : "—";
        return (
          '<article class="car-card"><button type="button" class="car-card-main" data-edit-car="' + car.id + '" aria-label="Edit ' + esc(name) + '">' +
          '<span class="dot ' + toneFor(car.id) + '">' + badgeFor(car.id) + "</span>" +
          '<span class="car-card-info">' +
          '<span class="car-card-name">' + esc(name) + "</span>" +
          '<span class="car-card-sub">Selling ' + fmtMoney(deal0.sellingPrice) + (deal0.rebate ? " · " + fmtMoney(deal0.rebate) + " rebate" : "") + "</span>" +
          '<span class="car-card-sub">Sticker ' + sticker + " · est. tax " + fmtMoney(deal0.tax) + "</span>" +
          '<span class="car-card-tags">' +
          '<span class="pill">' + cg.term + " mo @ " + fmtPct(rateFor(car)) + ": " + fmtMoney(deal0.monthly) + "/mo</span>" +
          (car.verified ? '<span class="pill ok">Checked vs. sheet</span>' : '<span class="pill warn">Check vs. sheet</span>') +
          "</span></span>" +
          '<span class="chev" aria-hidden="true">›</span></button></article>'
        );
      })
      .join("");
  }

  /* ───────────────────────────── Sheets tab ───────────────────────────── */

  function renderSheets() {
    if (!state.cars.length) {
      ui.sheetPicker.innerHTML = "";
      ui.sheetOut.innerHTML = '<p class="empty">Add a car first.</p>';
      return;
    }
    if (carIndex(state.sheetCarId) === -1) state.sheetCarId = state.cars[0].id;

    ui.sheetPicker.innerHTML = state.cars
      .map(function (car, i) {
        var on = car.id === state.sheetCarId;
        return (
          '<button type="button" class="chip chip-car" data-sheet-car="' + car.id + '" aria-pressed="' + on + '">' +
          '<span class="dot ' + toneFor(car.id) + '">' + badgeFor(car.id) + "</span>" + esc(car.name || "Car " + (i + 1)) + "</button>"
        );
      })
      .join("");

    var car = carById(state.sheetCarId);
    ui.sheetOut.innerHTML = sheetCardHtml(car);
    updateSheetChecks();
  }

  function sheetCardHtml(car) {
    var sh = car.sheet;
    var rows = SHEET_DOWNS.map(function (down) {
      return (
        '<tr><th scope="row">' + fmtMoney(down) + "</th>" +
        SHEET_TERMS.map(function (term) {
          var key = down + "|" + term;
          return (
            '<td><input class="quote" type="text" autocomplete="off" spellcheck="false" enterkeyhint="done" data-quote-down="' + down + '" data-quote-term="' + term +
            '" value="' + esc(sh.quote[key] || "") + '" placeholder="e.g. 677 - 695" aria-label="' + esc(car.name || "Car") + ", " + fmtMoney(down) +
            " down, " + term + ' months: payment range printed on the sheet">' +
            '<p class="qcheck" id="q-' + down + "-" + term + '"></p></td>'
          );
        }).join("") +
        "</tr>"
      );
    }).join("");

    return (
      '<div class="sheet-rates">' +
      '<label class="rate-pick">APR written · 48 mo<span class="inp inp-slim"><input data-rate-col="48" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="' +
      esc(inputDisplay(sh.rate48, "percent")) + '" aria-label="APR written on the sheet for 48 months"><span class="suf">%</span></span></label>' +
      '<label class="rate-pick">APR written · 72 mo<span class="inp inp-slim"><input data-rate-col="72" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="' +
      esc(inputDisplay(sh.rate72, "percent")) + '" aria-label="APR written on the sheet for 72 months"><span class="suf">%</span></span></label>' +
      "</div>" +
      '<table class="quote-table"><thead><tr><th scope="col">Cash down</th><th scope="col">48 months</th><th scope="col">72 months</th></tr></thead><tbody>' +
      rows +
      "</tbody></table>" +
      '<p class="hint sheet-footnote">Those two APRs are my best read of the handwriting on the photos — correct them against the paper sheet. Leave a payment blank if the sheet doesn’t list it.</p>'
    );
  }

  function updateSheetChecks() {
    var car = carById(state.sheetCarId);
    if (!car) return;
    var sh = car.sheet;
    SHEET_DOWNS.forEach(function (down) {
      SHEET_TERMS.forEach(function (term) {
        var el = document.getElementById("q-" + down + "-" + term);
        if (!el) return;
        var sheetRate = term === 48 ? sh.rate48 : sh.rate72;
        var deal = M.computeDeal(car, down, sheetRate, term);
        var ours = fmtMoney(deal.monthly, true);
        var q = M.parseQuote(sh.quote[down + "|" + term]);
        if (!q) {
          el.className = "qcheck";
          el.innerHTML = "Our math at " + fmtPct(sheetRate) + ": <b>" + ours + "/mo</b>";
          return;
        }
        var aprLow = M.aprFromPayment(deal.amountFinanced, term, q.low);
        var aprHigh = M.aprFromPayment(deal.amountFinanced, term, q.high);
        if (aprLow == null) {
          el.className = "qcheck bad";
          el.innerHTML = "Our math: <b>" + ours + "/mo</b> · " + fmtMoney(q.low) + " doesn’t even cover the amount financed";
          return;
        }
        var cls = "ok";
        var tag = "≈ the rate written";
        if (aprHigh < sheetRate - 0.25) {
          cls = "good";
          tag = "better than the rate written";
        } else if (aprLow > sheetRate + 0.25) {
          cls = "bad";
          tag = "costs more than the rate written";
        }
        var implied =
          Math.abs(aprHigh - aprLow) < 0.005
            ? fmtPct(round2(aprLow))
            : fmtPct(round2(aprLow)) + "–" + fmtPct(round2(aprHigh));
        var theirs = Math.abs(q.high - q.low) < 0.005 ? fmtMoney(q.low) : fmtMoney(q.low) + "–" + fmtMoney(q.high);
        el.className = "qcheck " + cls;
        el.innerHTML =
          "Our math: <b>" + ours + "/mo</b> · their " + theirs + " implies <b>" + implied + ' APR</b> <span class="vtag">' + tag + "</span>";
      });
    });
  }

  /* ───────────────────────────── bottom sheet plumbing ───────────────────────────── */

  function openSheet(next) {
    clearTimeout(closeSheet._t);
    sheetState = next;
    lastFocus = document.activeElement;
    ui.sheet.hidden = false;
    ui.sheet.classList.remove("open");
    document.body.classList.add("sheet-open");
    renderSheet();
    ui.sheetBody.scrollTop = 0;
    requestAnimationFrame(function () {
      ui.sheet.classList.add("open");
    });
    try {
      ui.sheetPanel.focus({ preventScroll: true });
    } catch (e) {}
  }

  function closeSheet() {
    if (!sheetState) return;
    sheetState = null;
    ui.sheet.classList.remove("open");
    document.body.classList.remove("sheet-open");
    clearTimeout(closeSheet._t);
    closeSheet._t = setTimeout(function () {
      if (!sheetState) ui.sheet.hidden = true;
    }, 220);
    renderAll();
    persist();
    if (lastFocus && document.contains(lastFocus)) {
      try {
        lastFocus.focus({ preventScroll: true });
      } catch (e) {}
    }
  }

  function renderSheet() {
    if (!sheetState) return;
    if (sheetState.kind === "car") renderCarEditor();
    else if (sheetState.kind === "cell") renderCellSheet();
    else if (sheetState.kind === "settings") renderSettingsSheet();
  }

  /* ───────────────────────────── car editor ───────────────────────────── */

  function openCarEditor(carId, opts) {
    opts = opts || {};
    var existing = carId ? carById(carId) : null;
    var draft;
    if (existing) {
      draft = JSON.parse(JSON.stringify(existing));
    } else {
      var template = state.cars[state.cars.length - 1];
      draft = blankCar("", {
        docFee: template ? template.docFee : 250,
        regFee: template ? template.regFee : 300,
        taxRate: template ? template.taxRate : 8.25,
        taxRebate: template ? template.taxRebate : true,
        tradeReducesTax: template ? template.tradeReducesTax : true,
        financeFees: template ? template.financeFees : true,
        rate: state.compare.sharedRate,
        verified: true,
        sheet: blankSheet(state.compare.sharedRate),
      });
    }
    openSheet({ kind: "car", mode: existing ? "edit" : "add", carId: existing ? existing.id : null, draft: draft });
    if (opts.focusImport) {
      var ta = document.getElementById("import-input");
      if (ta) ta.focus();
    }
  }

  /* ───────────────────────────── import from a dealer link ───────────────────────────── */

  var IMPORT_NAME_KEYS = ["selling", "msrp", "rebate", "addOns", "docFee", "regFee", "tradeValue", "taxRate"];

  function importNote(kind, html) {
    var el = document.getElementById("import-result");
    if (el) {
      el.className = "import-result " + kind;
      el.innerHTML = html;
      el.hidden = false;
    }
    if (sheetState && sheetState.kind === "car") {
      sheetState.importNote = html;
      sheetState.importClass = kind;
    }
  }

  function importBusy(on) {
    var btn = ui.sheetBody.querySelector("[data-import-go]");
    if (!btn) return;
    btn.disabled = !!on;
    btn.textContent = on ? "Reading…" : "Fetch & fill";
  }

  function importBlockedMessage(err) {
    var blocked = err && err.code === "no-data";
    var head = blocked
      ? "Couldn’t pull prices from that link — big dealer sites usually block robots."
      : "Couldn’t reach that link (it timed out or is protected).";
    return (
      head +
      '<br><span class="import-tip">Open the listing in your browser, copy the page text (long-press → Select All → Copy), and paste it here instead — that always works.</span>'
    );
  }

  function runImportFromEditor() {
    if (!sheetState || sheetState.kind !== "car") return;
    var input = document.getElementById("import-input");
    if (!input) return;
    var raw = String(input.value || "").trim();
    var st = sheetState;

    if (!raw) {
      importNote("warn", "Paste a dealer listing link first — or paste the text of the listing page.");
      input.focus();
      return;
    }

    var job = ++importJob;

    // Pasted page text (contains dollar amounts) → parse it right here, no network needed.
    if (/\$\s?\d[\d,]{2,}/.test(raw)) {
      var parsed = NI.extractListing(raw);
      if (NI.scoreOf(parsed).total === 0) {
        importNote("warn", importBlockedMessage({ code: "no-data" }));
        return;
      }
      applyImport(st, parsed, null);
      return;
    }

    var url = NI.findUrl(raw);
    if (!url) {
      importNote("warn", "That doesn’t look like a link or a page with prices. Paste the listing’s link — or copy the text of the listing page and paste it here.");
      input.focus();
      return;
    }

    importBusy(true);
    importNote("busy", '<span class="spin"></span>Reading the listing…');

    NI.importFromUrl(url).then(
      function (res) {
        if (job !== importJob || sheetState !== st) return;
        importBusy(false);
        applyImport(st, res.data, url);
      },
      function (err) {
        if (job !== importJob || sheetState !== st) return;
        importBusy(false);
        importNote("warn", importBlockedMessage(err));
      }
    );
  }

  function applyImport(st, data, url) {
    var d = st.draft;
    var assigned = [];

    if (data.name) d.name = String(data.name).slice(0, 60);

    IMPORT_NAME_KEYS.forEach(function (key) {
      if (data[key] == null) return;
      d[key] = data[key];
      // MSRP that was only copied from the selling price is mentioned in the notes instead
      if (key === "msrp" && data.found.indexOf("msrp") === -1) return;
      if (key === "taxRate") assigned.push("tax rate <b>" + fmtPct(data[key]) + "</b>");
      else {
        var label = { selling: "selling", msrp: "MSRP", rebate: "rebate", addOns: "add-ons", docFee: "doc fee", regFee: "title &amp; reg", tradeValue: "trade-in" }[key];
        assigned.push(label + " <b>" + fmtMoney(data[key]) + "</b>");
      }
    });

    var wanted = [
      ["selling", "selling price"],
      ["msrp", "MSRP"],
      ["rebate", "rebate"],
      ["docFee", "doc fee"],
      ["regFee", "title & reg"],
      ["taxRate", "tax rate"],
    ];
    var missing = wanted
      .filter(function (w) {
        if (w[0] === "msrp") return data.found.indexOf("msrp") === -1;
        return data[w[0]] == null;
      })
      .map(function (w) { return w[1]; });

    var host = "";
    if (url) {
      try {
        host = new URL(url).hostname.replace(/^www\./, "");
      } catch (e) {
        host = "";
      }
    }

    var lines = [];
    lines.push("Filled from " + (host ? "<b>" + esc(host) + "</b>" : "the page text"));
    if (assigned.length) lines.push(assigned.join(" · "));
    if (missing.length) lines.push('<span class="import-tip">Not found: ' + esc(missing.join(", ")) + " — check or add those below.</span>");
    if (data.notes && data.notes.length) lines.push('<span class="import-tip">' + esc(data.notes.join(" ")) + "</span>");
    lines.push('<span class="import-tip">Review the numbers against the listing before saving.</span>');

    st.importNote = lines.join("<br>");
    st.importClass = "ok";
    renderCarEditor();
    ui.sheetBody.scrollTop = 0;
  }

  function fieldHtml(key, label, kind, value, opts) {
    opts = opts || {};
    if (kind === "check") {
      return (
        '<label class="check field-wide"><input type="checkbox" data-edit="' + key + '"' + (value ? " checked" : "") +
        "><span>" + esc(label) + "</span></label>"
      );
    }
    var pre = kind === "money" ? '<span class="pre">$</span>' : "";
    var suf = kind === "percent" ? '<span class="suf">%</span>' : "";
    var shown = kind === "text" ? String(value == null ? "" : value) : inputDisplay(value, kind === "percent" ? "percent" : "money");
    var attrs = kind === "text" ? 'type="text" spellcheck="false" autocomplete="off"' : 'inputmode="decimal" autocomplete="off" enterkeyhint="done"';
    return (
      '<label class="field' + (opts.wide ? " field-wide" : "") + '">' +
      '<span class="flabel">' + esc(label) + "</span>" +
      '<span class="inp">' + pre + '<input data-edit="' + key + '" data-kind="' + kind + '" ' + attrs +
      ' value="' + esc(shown) + '"' + (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : "") + ">" + suf + "</span>" +
      (opts.hint ? '<span class="fhint">' + esc(opts.hint) + "</span>" : "") +
      "</label>"
    );
  }

  function renderCarEditor() {
    var st = sheetState;
    var d = st.draft;
    var isAdd = st.mode === "add";

    ui.sheetKicker.textContent = isAdd ? "New car" : "Edit car";
    ui.sheetTitle.textContent = d.name || (isAdd ? "Add a car" : "Car details");

    var importBox =
      '<div class="import-box">' +
      '<p class="box-label">Fill from a dealer link</p>' +
      '<textarea id="import-input" class="import-input" rows="2" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste the listing link — or open the listing, copy the page text and paste it here"></textarea>' +
      '<div class="import-actions"><button type="button" class="btn btn-primary btn-small" data-import-go>Fetch &amp; fill</button>' +
      '<span class="hint">Most dealer sites work by link. If a site blocks robots, paste its page text instead.</span></div>' +
      '<div id="import-result" class="import-result' + (st.importClass ? " " + st.importClass : "") + '"' + (st.importNote ? "" : " hidden") + ">" + (st.importNote || "") + "</div>" +
      "</div>";

    ui.sheetBody.innerHTML =
      importBox +
      '<fieldset class="fgroup"><div class="fgrid">' +
      fieldHtml("name", "Name (for you)", "text", d.name, { wide: true, placeholder: "e.g. 2025 Sorento LX — Ancira" }) +
      "</div></fieldset>" +
      '<fieldset class="fgroup"><legend>Price</legend><div class="fgrid">' +
      fieldHtml("msrp", "MSRP / sticker price", "money", d.msrp) +
      fieldHtml("selling", "Selling price", "money", d.selling) +
      fieldHtml("rebate", "Manufacturer rebate", "money", d.rebate) +
      fieldHtml("addOns", "Dealer add-ons", "money", d.addOns) +
      '<p class="calc-line field-wide" id="edit-off"></p>' +
      "</div></fieldset>" +
      '<fieldset class="fgroup"><legend>Taxes &amp; fees</legend><div class="fgrid">' +
      fieldHtml("docFee", "Doc fee", "money", d.docFee) +
      fieldHtml("regFee", "Title & registration", "money", d.regFee) +
      fieldHtml("taxRate", "Sales tax rate", "percent", d.taxRate) +
      fieldHtml("taxRebate", "Rebate is taxed", "check", d.taxRebate) +
      fieldHtml("tradeReducesTax", "Trade-in lowers taxable amount", "check", d.tradeReducesTax) +
      "</div></fieldset>" +
      '<fieldset class="fgroup"><legend>Trade-in &amp; loan</legend><div class="fgrid">' +
      fieldHtml("tradeValue", "Trade-in value", "money", d.tradeValue) +
      fieldHtml("tradePayoff", "Trade-in payoff (still owed)", "money", d.tradePayoff) +
      fieldHtml("amountFinanced", "Amount financed at $0 down (optional)", "money", d.amountFinanced, {
        wide: true,
        hint: "Leave 0 to calculate it. Or copy “Amount Financed” from the sheet so the math matches the dealer’s.",
      }) +
      fieldHtml("financeFees", "Finance taxes & fees (roll into the loan)", "check", d.financeFees) +
      "</div></fieldset>" +
      '<fieldset class="fgroup"><div class="fgrid">' +
      fieldHtml("verified", "Checked against the paper sheet", "check", d.verified) +
      "</div></fieldset>" +
      '<p class="edit-preview" id="edit-preview"></p>';

    if (isAdd) {
      ui.sheetFoot.innerHTML =
        '<span></span><span class="foot-right"><button type="button" class="btn btn-quiet" data-editor-cancel>Cancel</button>' +
        '<button type="button" class="btn btn-primary" data-editor-save>Add car</button></span>';
    } else {
      var lastOne = state.cars.length <= 1;
      ui.sheetFoot.innerHTML =
        '<button type="button" class="btn btn-danger-ghost" data-editor-delete' + (lastOne ? " disabled" : "") + ">Delete</button>" +
        '<span class="foot-right"><button type="button" class="btn btn-quiet" data-editor-cancel>Cancel</button>' +
        '<button type="button" class="btn btn-primary" data-editor-save>Save</button></span>';
    }
    ui.sheetFoot.hidden = false;
    updateEditorPreview();
  }

  function updateEditorPreview() {
    if (!sheetState || sheetState.kind !== "car") return;
    var d = sheetState.draft;
    ui.sheetTitle.textContent = d.name || (sheetState.mode === "add" ? "Add a car" : "Car details");

    var off = document.getElementById("edit-off");
    if (off) {
      if (d.msrp > 0 && d.selling > 0) {
        var diff = d.msrp - d.selling;
        off.textContent =
          Math.abs(diff) < 1 ? "Selling at sticker" : diff > 0 ? fmtMoney(diff) + " off sticker" : fmtMoney(-diff) + " above sticker";
      } else if (d.selling > 0) {
        off.textContent = "Selling price " + fmtMoney(d.selling);
      } else if (d.msrp > 0) {
        off.textContent = "No selling price yet — we’ll use the sticker price.";
      } else {
        off.textContent = "";
      }
    }

    var deal = M.computeDeal(d, 0, 0, 12);
    var prev = document.getElementById("edit-preview");
    if (prev) {
      prev.innerHTML =
        "Selling <b>" + fmtMoney(deal.sellingPrice) + "</b> · est. tax <b>" + fmtMoney(deal.tax) + "</b> · fees <b>" + fmtMoney(deal.govFees) +
        "</b><br>Amount financed at $0 down <b>" + fmtMoney(deal.amountFinanced) + "</b>" +
        (deal.usedOverride ? " <em>(sheet override)</em>" : "");
    }
  }

  function saveCarEditor() {
    var st = sheetState;
    if (!st || st.kind !== "car") return;
    var d = st.draft;
    d.msrp = Math.max(0, M.num(d.msrp));
    d.selling = Math.max(0, M.num(d.selling));
    if (d.msrp <= 0 && d.selling <= 0) {
      toast("Add at least the sticker price or the selling price");
      var f = ui.sheetBody.querySelector('[data-edit="msrp"]');
      if (f) f.focus();
      return;
    }
    if (d.msrp > 0 && d.selling <= 0) d.selling = d.msrp;
    if (d.msrp <= 0 && d.selling > 0) d.msrp = d.selling;

    var name = (d.name || "").trim();
    if (!name) {
      var idx = st.mode === "add" ? state.cars.length : carIndex(d.id);
      name = "Car " + String.fromCharCode(65 + Math.min(25, Math.max(0, idx)));
    }
    d.name = name.slice(0, 60);

    if (st.mode === "add") {
      if (carIndex(d.id) === -1) state.cars.push(d);
    } else {
      var i = carIndex(d.id);
      if (i >= 0) state.cars[i] = d;
      else state.cars.push(d);
    }

    closeSheet(); // re-renders & persists

    if (st.mode === "add") {
      showTab("compare");
      toast("Added — “" + d.name + "” is in the compare table");
    } else {
      toast("Saved");
    }
  }

  function deleteCarFromEditor() {
    var st = sheetState;
    if (!st || st.kind !== "car" || st.mode !== "edit") return;
    if (state.cars.length <= 1) {
      toast("Keep at least one car");
      return;
    }
    var name = st.draft.name || "this car";
    if (!window.confirm("Delete “" + name + "”?")) return;
    state.cars = state.cars.filter(function (c) {
      return c.id !== st.draft.id;
    });
    if (state.sheetCarId === st.draft.id) state.sheetCarId = state.cars[0] ? state.cars[0].id : null;
    closeSheet();
    toast("Deleted “" + name + "”");
  }

  /* ───────────────────────────── payment detail ───────────────────────────── */

  function openCellSheet(carId, down) {
    var car = carById(carId);
    if (!car) return;
    openSheet({
      kind: "cell",
      carId: carId,
      down: down,
      term: state.compare.term,
      rate: rateFor(car),
      extra: 0,
      quote: "",
    });
  }

  function factHtml(label, value) {
    return "<div><dt>" + label + "</dt><dd>" + value + "</dd></div>";
  }

  function breakdownTableHtml(car, d) {
    var rows = [
      ["MSRP / sticker", fmtMoney(d.msrp, true)],
      ["− Dealer discount", fmtMoney(-d.discount, true)],
      ["+ Dealer add-ons", fmtMoney(d.addOns, true)],
      ["+ Doc fee", fmtMoney(d.docFee, true)],
      ["+ Title & registration", fmtMoney(d.regFee, true)],
      ["+ Sales tax", fmtMoney(d.tax, true), fmtPct(d.taxRate) + " of " + fmtMoney(d.taxableBase)],
      ["= Price with tax & fees", fmtMoney(d.totalPrice, true), null, "row-total"],
      ["− Manufacturer rebate", fmtMoney(-d.rebate, true)],
      ["− Trade equity", fmtMoney(-d.tradeEquity, true)],
      ["− Cash down", fmtMoney(-d.cashDown, true)],
      ["= Amount financed", fmtMoney(d.amountFinanced, true), null, "row-total"],
      ["Cash due at signing", fmtMoney(d.cashAtSigning, true)],
      ["Monthly payment × months", fmtMoney(d.monthly, true) + " × " + d.months],
      ["Total interest", fmtMoney(d.financeCharge, true)],
      ["Total cost (payments + down + trade)", fmtMoney(d.totalCost, true), null, "row-total"],
    ];
    var html = '<table class="btable"><tbody>';
    rows.forEach(function (r) {
      html +=
        '<tr class="' + (r[3] || "") + '"><th scope="row">' + r[0] + "</th><td>" + r[1] +
        (r[2] ? '<span class="sub">' + r[2] + "</span>" : "") + "</td></tr>";
    });
    html += "</tbody></table>";
    if (d.usedOverride) {
      html += '<p class="btable-notes">Amount financed comes from the sheet’s override (minus this payment’s cash down and trade equity).</p>';
    }
    if (car.financeFees === false) {
      html += '<p class="btable-notes">Taxes and fees are paid at signing, so they aren’t part of the amount financed.</p>';
    }
    return html;
  }

  function amortTableHtml(d, extra) {
    var res = M.amortize(d.amountFinanced, d.rate, d.months, extra);
    if (!res.rows.length) return '<p class="hint">Nothing to amortize yet — add this car’s price first.</p>';
    var rows = res.rows
      .map(function (r) {
        return (
          "<tr><td>" + r.month + "</td><td>" + fmtMoney(r.payment, true) + "</td><td>" + fmtMoney(r.interest, true) +
          "</td><td>" + fmtMoney(r.principal, true) + "</td><td>" + fmtMoney(r.balance, true) + "</td></tr>"
        );
      })
      .join("");
    return (
      '<p class="amort-sum">' + res.months + " payment" + (res.months === 1 ? "" : "s") + " · " + fmtMoney(res.interest, true) +
      " total interest · scheduled " + fmtMoney(res.basePayment, true) + "/mo" +
      (res.extra ? " + " + fmtMoney(res.extra, true) + " extra" : "") + "</p>" +
      '<div class="amort-scroll"><table class="amort-table"><thead><tr><th>Mo</th><th>Payment</th><th>Interest</th><th>Principal</th><th>Balance</th></tr></thead><tbody>' +
      rows + "</tbody></table></div>"
    );
  }

  function renderCellSheet() {
    var st = sheetState;
    var car = carById(st.carId);
    if (!car) {
      closeSheet();
      return;
    }
    var d = M.computeDeal(car, st.down, st.rate, st.term);
    var name = car.name || "Car";

    ui.sheetKicker.textContent = name;
    ui.sheetTitle.textContent = fmtMoney(st.down) + " down · " + st.term + " months · " + fmtPct(st.rate) + " APR";

    var others = "";
    if (state.cars.length > 1) {
      var rows = downs();
      if (rows.indexOf(st.down) === -1) rows = rows.concat([st.down]);
      others = state.cars
        .map(function (c) {
          var dd = M.computeDeal(c, st.down, rateFor(c), st.term);
          var cur = c.id === car.id;
          var diff = dd.monthly - d.monthly;
          var diffTxt = cur ? "this car" : Math.abs(diff) < 0.5 ? "same" : (diff > 0 ? "+" : "−") + fmtMoney(Math.abs(diff)) + "/mo";
          return (
            '<div class="other-row' + (cur ? " current" : "") + '"><span class="dot ' + toneFor(c.id) + '">' + badgeFor(c.id) +
            '</span><span class="o-name">' + esc(c.name || "Car") + '</span><span class="o-pay">' + fmtMoney(dd.monthly) +
            '</span><span class="o-diff">' + diffTxt + "</span></div>"
          );
        })
        .join("");
    }

    ui.sheetBody.innerHTML =
      '<div class="pay-hero"><p class="pay-hero-amt">' + fmtMoney(d.monthly, true) + '<span class="per">/mo</span></p>' +
      '<p class="pay-hero-sub">' + st.term + " months at " + fmtPct(st.rate) + " APR" + (st.down ? " · " + fmtMoney(st.down) + " cash down" : "") + "</p></div>" +
      (others ? '<div class="others">' + others + "</div>" : "") +
      '<dl class="facts">' +
      factHtml("Amount financed", fmtMoney(d.amountFinanced, true)) +
      factHtml("Total interest", fmtMoney(d.financeCharge, true)) +
      factHtml("Cash due at signing", fmtMoney(d.cashAtSigning, true)) +
      factHtml("Total cost", fmtMoney(d.totalCost, true)) +
      "</dl>" +
      '<div class="box"><p class="box-label">Pay a little extra each month</p>' +
      '<div class="box-row"><span class="inp"><span class="pre">$</span><input id="cell-extra" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="0" value="' +
      (st.extra > 0 ? st.extra : "") + '" aria-label="Extra monthly payment"></span></div>' +
      '<div class="box-res" id="cell-extra-res"></div></div>' +
      '<div class="box"><p class="box-label">What is the dealer quoting per month?</p>' +
      '<div class="box-row"><span class="inp"><span class="pre">$</span><input id="cell-quote" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="quoted $/mo" value="' +
      esc(st.quote || "") + '" aria-label="Dealer quoted monthly payment"></span><span class="apr-res" id="cell-apr"></span></div>' +
      '<p class="hint">We work backwards from their payment to the APR they are charging for this term and down payment.</p></div>' +
      '<details class="more" open><summary>Where the numbers come from</summary>' + breakdownTableHtml(car, d) + "</details>" +
      '<details class="more"><summary>Amortization</summary><div id="cell-amort">' + amortTableHtml(d, st.extra) + "</div></details>";

    ui.sheetFoot.innerHTML = '<span></span><span class="foot-right"><button type="button" class="btn btn-primary" data-sheet-close>Done</button></span>';
    ui.sheetFoot.hidden = false;
    updateCellResults();
  }

  function updateCellResults() {
    var st = sheetState;
    if (!st || st.kind !== "cell") return;
    var car = carById(st.carId);
    if (!car) return;
    var d = M.computeDeal(car, st.down, st.rate, st.term);

    var resEl = document.getElementById("cell-extra-res");
    if (resEl) {
      if (st.extra > 0) {
        if (!(d.amountFinanced > 0)) {
          resEl.innerHTML = "<p>No loan amount yet.</p>";
        } else {
          var base = M.amortize(d.amountFinanced, d.rate, d.months, 0);
          var fast = M.amortize(d.amountFinanced, d.rate, d.months, st.extra);
          var saved = Math.max(0, base.interest - fast.interest);
          var fewer = Math.max(0, base.months - fast.months);
          resEl.innerHTML = "<p>Paid off in <b>" + fast.months + " months</b> (" + fewer + " fewer), saving <b>" + fmtMoney(saved, true) + "</b> in interest.</p>";
        }
      } else {
        resEl.innerHTML = '<p class="hint">Leave at 0 for the scheduled payoff. Type an amount to see how much time and interest it saves.</p>';
      }
    }

    var aprEl = document.getElementById("cell-apr");
    if (aprEl) {
      var q = M.num(st.quote);
      if (!(q > 0)) {
        aprEl.textContent = "";
        aprEl.className = "apr-res";
      } else {
        var apr = M.aprFromPayment(d.amountFinanced, st.term, q);
        if (apr == null) {
          aprEl.textContent = "doesn’t cover the loan";
          aprEl.className = "apr-res bad";
        } else {
          aprEl.textContent = "→ " + fmtPct(round2(apr)) + " APR";
          aprEl.className = "apr-res " + (apr > st.rate + 0.25 ? "bad" : "good");
        }
      }
    }

    var amortEl = document.getElementById("cell-amort");
    if (amortEl) amortEl.innerHTML = amortTableHtml(d, st.extra);
  }

  /* ───────────────────────────── table settings ───────────────────────────── */

  function openSettingsSheet() {
    openSheet({ kind: "settings" });
  }

  function chipEditHtml(label, value, type) {
    return (
      '<span class="chip-edit"><span>' + esc(label) + '</span><button type="button" data-remove-type="' + type +
      '" data-value="' + esc(String(value)) + '" aria-label="Remove ' + esc(label) + '">×</button></span>'
    );
  }

  function renderSettingsSheet() {
    var cg = state.compare;
    ui.sheetKicker.textContent = "Compare table";
    ui.sheetTitle.textContent = "Table settings";

    ui.sheetBody.innerHTML =
      '<div class="set-block"><p class="set-label">Loan terms (months)</p><div class="chips" id="set-terms">' +
      cg.terms.map(function (t) { return chipEditHtml(t, t, "term"); }).join("") +
      '</div><div class="add-row"><span class="inp inp-slim"><input id="set-term-add" inputmode="numeric" autocomplete="off" enterkeyhint="done" placeholder="84" aria-label="Add a loan term in months"><span class="suf">mo</span></span>' +
      '<button type="button" class="btn btn-small" data-add-term>Add</button></div></div>' +
      '<div class="set-block"><p class="set-label">Quick APR buttons</p><div class="chips" id="set-rates">' +
      cg.presetRates.map(function (r) { return chipEditHtml(fmtPct(r), r, "rate"); }).join("") +
      '</div><div class="add-row"><span class="inp inp-slim"><input id="set-rate-add" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="7.25" aria-label="Add a quick APR in percent"><span class="suf">%</span></span>' +
      '<button type="button" class="btn btn-small" data-add-rate>Add</button></div></div>' +
      '<div class="set-block"><p class="set-label">Cash down columns</p><div class="down-grid">' +
      '<label class="field"><span class="flabel">From</span><span class="inp"><span class="pre">$</span><input id="set-down-start" inputmode="numeric" autocomplete="off" value="' + esc(inputDisplay(cg.downStart)) + '"></span></label>' +
      '<label class="field"><span class="flabel">To</span><span class="inp"><span class="pre">$</span><input id="set-down-end" inputmode="numeric" autocomplete="off" value="' + esc(inputDisplay(cg.downEnd)) + '"></span></label>' +
      '<label class="field"><span class="flabel">Step</span><span class="inp"><span class="pre">$</span><input id="set-down-step" inputmode="numeric" autocomplete="off" value="' + esc(inputDisplay(cg.downStep)) + '"></span></label>' +
      '</div><p class="hint" id="set-down-note"></p></div>';

    ui.sheetFoot.innerHTML = '<span></span><span class="foot-right"><button type="button" class="btn btn-primary" data-sheet-close>Done</button></span>';
    ui.sheetFoot.hidden = false;
    updateSettingsNote();
  }

  function updateSettingsNote() {
    var el = document.getElementById("set-down-note");
    if (!el) return;
    var rows = downs();
    el.textContent = rows.length
      ? rows.length + " column" + (rows.length > 1 ? "s" : "") + ": " + rows.map(function (d) { return fmtMoney(d); }).join(" · ")
      : "Enter a cash-down range.";
  }

  function settingsChanged() {
    persist();
    renderPanels();
    renderSettingsSheet();
  }

  /* ───────────────────────────── tabs ───────────────────────────── */

  function showTab(name) {
    if (["compare", "cars", "sheets"].indexOf(name) === -1) name = "compare";
    currentTab = name;
    ["compare", "cars", "sheets"].forEach(function (t) {
      document.getElementById("view-" + t).hidden = t !== name;
    });
    $$(".tab", ui.tabbar).forEach(function (b) {
      b.setAttribute("aria-selected", String(b.dataset.tab === name));
    });
    window.scrollTo(0, 0);
  }

  /* ───────────────────────────── tools ───────────────────────────── */

  function copyShareLink() {
    persist();
    var url = shareUrl();
    var done = function () {
      toast("Link copied — it carries every number on this page");
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, function () {
        window.prompt("Copy this link", url);
      });
    } else {
      window.prompt("Copy this link", url);
    }
  }

  function resetAll() {
    if (!window.confirm("Reset everything — cars, rates, terms — back to the starting example?")) return;
    state = defaultState();
    sheetState = null;
    ui.sheet.hidden = true;
    ui.sheet.classList.remove("open");
    document.body.classList.remove("sheet-open");
    bannerDismissed = false;
    commit();
    showTab("compare");
    toast("Reset to the starting example");
  }

  /* ───────────────────────────── events ───────────────────────────── */

  function bindEvents() {
    // bottom tab bar
    ui.tabbar.addEventListener("click", function (e) {
      var b = e.target.closest("[data-tab]");
      if (b) showTab(b.dataset.tab);
    });

    // header "add" button
    ui.heroAdd.addEventListener("click", function () {
      openCarEditor(null);
    });

    // ── Compare controls
    ui.termChips.addEventListener("click", function (e) {
      var b = e.target.closest("[data-term]");
      if (!b) return;
      state.compare.term = Math.round(M.num(b.dataset.term));
      renderCompare();
      persist();
    });
    ui.rateMode.addEventListener("click", function (e) {
      var b = e.target.closest("[data-mode]");
      if (!b) return;
      state.compare.rateMode = b.dataset.mode === "perCar" ? "perCar" : "shared";
      // When switching to per-car for the first time, seed empty rates with the shared rate.
      renderCompare();
      persist();
    });
    ui.aprChips.addEventListener("click", function (e) {
      var b = e.target.closest("[data-apr]");
      if (!b) return;
      state.compare.sharedRate = clampRate(b.dataset.apr);
      if (document.activeElement !== ui.sharedApr) ui.sharedApr.value = inputDisplay(state.compare.sharedRate, "percent");
      syncAprChips();
      refreshCompareNumbers();
      renderCars();
      persist();
    });
    ui.sharedApr.addEventListener("input", function () {
      state.compare.sharedRate = clampRate(ui.sharedApr.value);
      syncAprChips();
      refreshCompareNumbers();
      renderCars();
      persist();
    });
    ui.sharedApr.addEventListener("change", function () {
      ui.sharedApr.value = inputDisplay(state.compare.sharedRate, "percent");
    });

    // ── Compare table
    ui.compareTable.addEventListener("click", function (e) {
      var pay = e.target.closest("button.pay");
      if (pay) {
        openCellSheet(pay.dataset.car, M.num(pay.dataset.down));
        return;
      }
      var edit = e.target.closest("[data-edit-car]");
      if (edit) openCarEditor(edit.dataset.editCar);
    });
    ui.compareTable.addEventListener("input", function (e) {
      var el = e.target.closest("[data-car-rate]");
      if (!el) return;
      var car = carById(el.dataset.carRate);
      if (!car) return;
      car.rate = clampRate(el.value);
      refreshCompareNumbers();
      renderCars();
      persist();
    });
    ui.compareTable.addEventListener("focusout", function (e) {
      var el = e.target.closest ? e.target.closest("[data-car-rate]") : null;
      if (!el) return;
      var car = carById(el.dataset.carRate);
      if (car) el.value = inputDisplay(car.rate, "percent");
    });
    ui.tableSettingsBtn.addEventListener("click", openSettingsSheet);

    // ── Cars tab
    ui.carsList.addEventListener("click", function (e) {
      var b = e.target.closest("[data-edit-car]");
      if (b) openCarEditor(b.dataset.editCar);
    });
    ui.addCarBtn.addEventListener("click", function () {
      openCarEditor(null);
    });
    ui.btnImport.addEventListener("click", function () {
      openCarEditor(null, { focusImport: true });
    });
    ui.banner.addEventListener("click", function (e) {
      if (e.target.closest("[data-banner-dismiss]")) {
        bannerDismissed = true;
        renderCars();
      }
    });
    ui.btnShare.addEventListener("click", copyShareLink);
    ui.btnPrint.addEventListener("click", function () {
      window.print();
    });
    ui.btnReset.addEventListener("click", resetAll);

    // ── Sheets tab
    ui.sheetPicker.addEventListener("click", function (e) {
      var b = e.target.closest("[data-sheet-car]");
      if (!b) return;
      state.sheetCarId = b.dataset.sheetCar;
      renderSheets();
      persist();
    });
    ui.sheetOut.addEventListener("input", function (e) {
      var car = carById(state.sheetCarId);
      if (!car) return;
      var q = e.target.closest("[data-quote-down]");
      if (q) {
        car.sheet.quote[q.dataset.quoteDown + "|" + q.dataset.quoteTerm] = q.value;
        updateSheetChecks();
        persist();
        return;
      }
      var r = e.target.closest("[data-rate-col]");
      if (r) {
        if (r.dataset.rateCol === "48") car.sheet.rate48 = clampRate(r.value);
        else car.sheet.rate72 = clampRate(r.value);
        updateSheetChecks();
        persist();
      }
    });
    ui.sheetOut.addEventListener("focusout", function (e) {
      var car = carById(state.sheetCarId);
      var r = e.target.closest ? e.target.closest("[data-rate-col]") : null;
      if (!car || !r) return;
      r.value = inputDisplay(r.dataset.rateCol === "48" ? car.sheet.rate48 : car.sheet.rate72, "percent");
    });

    // ── bottom sheet
    ui.sheet.addEventListener("click", function (e) {
      if (e.target.closest("[data-sheet-close]")) closeSheet();
    });

    ui.sheetBody.addEventListener("input", function (e) {
      if (!sheetState) return;
      var st = sheetState;
      if (st.kind === "car") {
        var el = e.target.closest("[data-edit]");
        if (!el) return;
        var key = el.dataset.edit;
        if (el.type === "checkbox") st.draft[key] = el.checked;
        else if (key === "name") st.draft.name = el.value;
        else if (key === "taxRate") st.draft[key] = clampRate(el.value);
        else st.draft[key] = Math.max(0, M.num(el.value));
        updateEditorPreview();
      } else if (st.kind === "cell") {
        if (e.target.id === "cell-extra") {
          st.extra = Math.max(0, M.num(e.target.value));
          updateCellResults();
        } else if (e.target.id === "cell-quote") {
          st.quote = e.target.value;
          updateCellResults();
        }
      } else if (st.kind === "settings") {
        if (e.target.id === "set-down-start" || e.target.id === "set-down-end" || e.target.id === "set-down-step") {
          readSettingsDownInputs();
          updateSettingsNote();
          renderCompare();
          renderCars();
          persist();
        }
      }
    });

    ui.sheetBody.addEventListener("focusout", function (e) {
      if (!sheetState) return;
      if (sheetState.kind === "car") {
        var el = e.target.closest ? e.target.closest("input[data-kind]") : null;
        if (!el) return;
        var key = el.dataset.edit;
        var kind = el.dataset.kind;
        if (kind === "money" || kind === "percent") {
          el.value = inputDisplay(sheetState.draft[key], kind === "percent" ? "percent" : "money");
        }
      }
    });

    ui.sheetBody.addEventListener("click", function (e) {
      if (!sheetState) return;
      if (sheetState.kind === "car") {
        if (e.target.closest("[data-import-go]")) runImportFromEditor();
        return;
      }
      if (sheetState.kind !== "settings") return;
      var rm = e.target.closest("[data-remove-type]");
      if (rm) {
        var type = rm.dataset.removeType;
        var val = M.num(rm.dataset.value);
        var cg = state.compare;
        if (type === "term") {
          if (cg.terms.length <= 1) {
            toast("Keep at least one loan term");
            return;
          }
          cg.terms = cg.terms.filter(function (t) { return t !== val; });
          if (!cg.terms.length) cg.terms = [72];
          if (cg.terms.indexOf(cg.term) === -1) cg.term = cg.terms.indexOf(72) >= 0 ? 72 : cg.terms[0];
        } else {
          cg.presetRates = cg.presetRates.filter(function (r) { return r !== val; });
        }
        settingsChanged();
        return;
      }
      if (e.target.closest("[data-add-term]")) {
        var ti = document.getElementById("set-term-add");
        var tv = Math.round(M.num(ti.value));
        if (!(tv >= 1 && tv <= 120)) {
          toast("Enter a term between 1 and 120 months");
          ti.focus();
          return;
        }
        var t = state.compare;
        if (t.terms.indexOf(tv) === -1) t.terms.push(tv);
        t.terms.sort(function (a, b) { return a - b; });
        settingsChanged();
        return;
      }
      if (e.target.closest("[data-add-rate]")) {
        var ri = document.getElementById("set-rate-add");
        if (!ri.value.trim()) {
          ri.focus();
          return;
        }
        var rv = Math.round(clampRate(ri.value) * 1000) / 1000;
        var c = state.compare;
        if (c.presetRates.indexOf(rv) === -1) c.presetRates.push(rv);
        c.presetRates.sort(function (a, b) { return a - b; });
        settingsChanged();
      }
    });

    ui.sheetBody.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      if (sheetState && sheetState.kind === "car" && e.target && e.target.id === "import-input" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        runImportFromEditor();
        return;
      }
      if (!sheetState || sheetState.kind !== "settings") return;
      if (e.target.id === "set-term-add") {
        e.preventDefault();
        var btnT = ui.sheetBody.querySelector("[data-add-term]");
        if (btnT) btnT.click();
      } else if (e.target.id === "set-rate-add") {
        e.preventDefault();
        var btnR = ui.sheetBody.querySelector("[data-add-rate]");
        if (btnR) btnR.click();
      }
    });

    ui.sheetFoot.addEventListener("click", function (e) {
      if (!sheetState || sheetState.kind !== "car") return;
      if (e.target.closest("[data-editor-cancel]")) closeSheet();
      else if (e.target.closest("[data-editor-save]")) saveCarEditor();
      else if (e.target.closest("[data-editor-delete]")) deleteCarFromEditor();
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && sheetState) closeSheet();
    });
  }

  function readSettingsDownInputs() {
    var cg = state.compare;
    var s = Math.max(0, Math.round(M.num(document.getElementById("set-down-start").value)));
    var e = Math.max(0, Math.round(M.num(document.getElementById("set-down-end").value)));
    var st = Math.max(1, Math.round(M.num(document.getElementById("set-down-step").value)));
    if (e < s) e = s;
    cg.downStart = s;
    cg.downEnd = e;
    cg.downStep = st;
  }

  /* ───────────────────────────── boot ───────────────────────────── */

  function cacheEls() {
    ui.heroAdd = $("#btn-top-add");
    ui.tabbar = $(".tabbar");
    ui.termChips = $("#term-chips");
    ui.rateMode = $("#rate-mode");
    ui.sharedBox = $("#shared-rate-box");
    ui.aprChips = $("#apr-chips");
    ui.sharedApr = $("#shared-apr");
    ui.rateHint = $("#rate-hint");
    ui.compareSub = $("#compare-sub");
    ui.compareTable = $("#compare-table");
    ui.compareLegend = $("#compare-legend");
    ui.tableSettingsBtn = $("#btn-table-settings");
    ui.banner = $("#banner");
    ui.carsList = $("#cars-list");
    ui.addCarBtn = $("#btn-add-car");
    ui.btnImport = $("#btn-import-car");
    ui.btnShare = $("#btn-share");
    ui.btnPrint = $("#btn-print");
    ui.btnReset = $("#btn-reset");
    ui.sheetPicker = $("#sheet-car-picker");
    ui.sheetOut = $("#sheet-out");
    ui.sheet = $("#sheet");
    ui.sheetPanel = $(".sheet-panel", ui.sheet);
    ui.sheetKicker = $("#sheet-kicker");
    ui.sheetTitle = $("#sheet-title");
    ui.sheetBody = $("#sheet-body");
    ui.sheetFoot = $("#sheet-foot");
    ui.toast = $("#toast");
  }

  function init() {
    cacheEls();
    bindEvents();
    renderAll();
    showTab("compare");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
