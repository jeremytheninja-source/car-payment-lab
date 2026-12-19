/*
 * Car Payment Lab — UI layer. Plain ES2015+, no build step, no dependencies.
 * All math lives in math.js (window.CarMath).
 */
(function () {
  "use strict";

  var M = window.CarMath;
  var STORAGE_KEY = "car-payment-lab:v1";
  var SHEET_DOWNS = [0, 4000, 8000];
  var SHEET_TERMS = [48, 72];
  var MAX_DOWN_ROWS = 40;

  /* ───────────────────────────── defaults ───────────────────────────── */

  function blankVehicle(name, overrides) {
    var v = {
      name: name,
      msrp: 0,
      discount: 0,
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
      verified: false,
    };
    return Object.assign(v, overrides || {});
  }

  function blankQuotes() {
    var q = {};
    SHEET_DOWNS.forEach(function (d) {
      SHEET_TERMS.forEach(function (t) {
        q[d + "|" + t] = "";
      });
    });
    return q;
  }

  function defaultState() {
    return {
      v: 1,
      vehicles: {
        A: blankVehicle("Vehicle A — Ancira sheet 1", { msrp: 43500, discount: 1500, rebate: 1500 }),
        B: blankVehicle("Vehicle B — Ancira sheet 2", { msrp: 46200, discount: 1000, rebate: 1000, addOns: 500 }),
      },
      grid: {
        terms: [48, 60, 72],
        termsOff: [],
        rates: [4, 5, 6.5, 8.5, 9.5],
        ratesOff: [],
        downStart: 0,
        downEnd: 5000,
        downStep: 1000,
        metric: "payment",
        view: "compare",
        budget: "",
      },
      spot: { term: 60, rate: 5, down: 0 },
      sheets: {
        A: { rate48: 4, rate72: 6.5, quote: blankQuotes() },
        B: { rate48: 9.5, rate72: 8.5, quote: blankQuotes() },
      },
    };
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

  function mergeState(raw) {
    var out = defaultState();
    if (!raw || typeof raw !== "object") return out;

    ["A", "B"].forEach(function (k) {
      var rv = raw.vehicles && raw.vehicles[k];
      if (!rv || typeof rv !== "object") return;
      var tv = out.vehicles[k];
      Object.keys(tv).forEach(function (f) {
        if (f === "name") {
          if (typeof rv.name === "string") tv.name = rv.name;
        } else if (typeof tv[f] === "boolean") {
          tv[f] = !!rv[f];
        } else {
          tv[f] = Math.max(0, M.num(rv[f]));
        }
      });
    });

    var rg = raw.grid;
    if (rg && typeof rg === "object") {
      var g = out.grid;
      g.terms = cleanNumList(rg.terms, 1, 144, true);
      g.termsOff = cleanNumList(rg.termsOff, 1, 144, true);
      g.rates = cleanNumList(rg.rates, 0, 40, false);
      g.ratesOff = cleanNumList(rg.ratesOff, 0, 40, false);
      if (Number.isFinite(M.num(rg.downStart))) g.downStart = Math.max(0, Math.round(M.num(rg.downStart)));
      if (Number.isFinite(M.num(rg.downEnd))) g.downEnd = Math.max(g.downStart, Math.round(M.num(rg.downEnd)));
      if (M.num(rg.downStep) >= 1) g.downStep = Math.round(M.num(rg.downStep));
      if (["payment", "financeCharge", "totalCost", "amountFinanced"].indexOf(rg.metric) >= 0) g.metric = rg.metric;
      if (["compare", "A", "B"].indexOf(rg.view) >= 0) g.view = rg.view;
      g.budget = rg.budget === "" || rg.budget == null ? "" : Math.max(0, M.num(rg.budget));
    }

    var rs = raw.spot;
    if (rs && typeof rs === "object") {
      out.spot.term = Math.round(M.num(rs.term)) || out.spot.term;
      out.spot.rate = M.num(rs.rate);
      out.spot.down = Math.max(0, M.num(rs.down));
    }

    var rsh = raw.sheets;
    if (rsh && typeof rsh === "object") {
      ["A", "B"].forEach(function (k) {
        var src = rsh[k];
        if (!src || typeof src !== "object") return;
        out.sheets[k].rate48 = Math.max(0, M.num(src.rate48));
        out.sheets[k].rate72 = Math.max(0, M.num(src.rate72));
        if (src.quote && typeof src.quote === "object") {
          Object.keys(out.sheets[k].quote).forEach(function (key) {
            if (typeof src.quote[key] === "string") out.sheets[k].quote[key] = src.quote[key].slice(0, 40);
          });
        }
      });
    }
    return out;
  }

  /* ───────────────────────────── utilities ───────────────────────────── */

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

  function encodeState(st) {
    var json = JSON.stringify(st);
    var b64 = btoa(unescape(encodeURIComponent(json)));
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeState(str) {
    try {
      var b64 = str.replace(/-/g, "+").replace(/_/g, "/");
      var json = decodeURIComponent(escape(atob(b64)));
      return mergeState(JSON.parse(json));
    } catch (e) {
      return null;
    }
  }

  function loadState() {
    // 1) link hash, 2) this browser's saved copy, 3) defaults
    var m = /[#?&]s=([^&]+)/.exec(location.hash || "") || /[?&]s=([^&]+)/.exec(location.search || "");
    if (m) {
      var fromLink = decodeState(m[1]);
      if (fromLink) return fromLink;
    }
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return mergeState(JSON.parse(saved));
    } catch (e) {}
    return defaultState();
  }

  /* ───────────────────────────── app state ───────────────────────────── */

  var state = loadState();
  var ui = {};
  var drawerState = null; // { down, term, rate, extra, quotes }
  var openCellEl = null;
  var lastFocus = null;
  var urlTimer = null;
  var closeTimer = null;
  var bannerDismissed = false;

  function activeTerms() {
    return state.grid.terms.filter(function (t) {
      return state.grid.termsOff.indexOf(t) === -1;
    });
  }
  function activeRates() {
    return state.grid.rates.filter(function (r) {
      return state.grid.ratesOff.indexOf(r) === -1;
    });
  }
  function downList() {
    var g = state.grid;
    var start = Math.max(0, Math.round(g.downStart));
    var end = Math.max(start, Math.round(g.downEnd));
    var step = Math.max(1, Math.round(g.downStep));
    var out = [];
    for (var d = start; d <= end + 1e-6 && out.length < MAX_DOWN_ROWS; d += step) out.push(Math.round(d));
    return out;
  }
  function metricValue(d, metric) {
    switch (metric) {
      case "financeCharge":
        return d.financeCharge;
      case "totalCost":
        return d.totalCost;
      case "amountFinanced":
        return d.amountFinanced;
      default:
        return d.monthly;
    }
  }

  var METRIC_LABEL = {
    payment: "Monthly payment",
    financeCharge: "Total interest paid",
    totalCost: "Total cost (down + payments)",
    amountFinanced: "Amount financed",
  };

  /* ───────────────────────────── persistence ───────────────────────────── */

  function shareUrl() {
    return location.href.split("#")[0] + "#s=" + encodeState(state);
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

  /** Save + redraw everything that depends on state. */
  function commit() {
    persist();
    renderOutputs();
  }

  function toast(msg) {
    if (!ui.toast) return;
    ui.toast.textContent = msg;
    ui.toast.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      ui.toast.hidden = true;
    }, 2200);
  }

  /* ───────────────────────────── Step 1: vehicle inputs ───────────────────────────── */

  var VEHICLE_FIELDS = [
    {
      group: "Price",
      fields: [
        { key: "msrp", label: "MSRP / sticker price", kind: "money" },
        { key: "discount", label: "Dealer discount off sticker", kind: "money" },
        { key: "rebate", label: "Manufacturer rebate", kind: "money" },
        { key: "addOns", label: "Dealer add-ons (tint, protection…)", kind: "money" },
      ],
    },
    {
      group: "Taxes & fees",
      fields: [
        { key: "docFee", label: "Doc fee", kind: "money" },
        { key: "regFee", label: "Title, registration & other fees", kind: "money" },
        { key: "taxRate", label: "Sales tax rate", kind: "percent" },
        { key: "taxRebate", label: "Rebate is taxed", kind: "check" },
        { key: "tradeReducesTax", label: "Trade-in lowers taxable amount", kind: "check" },
      ],
    },
    {
      group: "Trade-in & loan",
      fields: [
        { key: "tradeValue", label: "Trade-in value", kind: "money" },
        { key: "tradePayoff", label: "Trade-in payoff (what you still owe)", kind: "money" },
        {
          key: "amountFinanced",
          label: "Amount financed at $0 down (override)",
          kind: "money",
          hint: "0 = calculate it. Or copy “Amount Financed” from the sheet.",
        },
        { key: "financeFees", label: "Finance taxes & fees (roll into loan)", kind: "check" },
      ],
    },
  ];

  function fieldHtml(v, f) {
    if (f.kind === "check") {
      return (
        '<label class="check field-wide"><input type="checkbox" data-key="' +
        f.key +
        '"' +
        (v[f.key] ? " checked" : "") +
        "><span>" +
        esc(f.label) +
        "</span></label>"
      );
    }
    var pre = f.kind === "money" ? '<span class="pre">$</span>' : "";
    var suf = f.kind === "percent" ? '<span class="suf">%</span>' : "";
    return (
      '<label class="field"><span class="flabel">' +
      esc(f.label) +
      '</span><span class="inp">' +
      pre +
      '<input data-key="' +
      f.key +
      '" data-kind="' +
      f.kind +
      '" inputmode="decimal" autocomplete="off" spellcheck="false" value="' +
      esc(inputDisplay(v[f.key], f.kind)) +
      '">' +
      suf +
      "</span>" +
      (f.hint ? '<span class="fhint">' + esc(f.hint) + "</span>" : "") +
      "</label>"
    );
  }

  function vehicleCardHtml(v, key) {
    var groups = VEHICLE_FIELDS.map(function (g) {
      return (
        '<fieldset class="fgroup"><legend>' +
        esc(g.group) +
        '</legend><div class="fgrid">' +
        g.fields.map(function (f) {
          return fieldHtml(v, f);
        }).join("") +
        "</div></fieldset>"
      );
    }).join("");
    return (
      '<article class="veh veh-' +
      key.toLowerCase() +
      '" data-veh="' +
      key +
      '">' +
      '<header class="veh-head">' +
      '<span class="veh-badge" aria-hidden="true">' +
      key +
      "</span>" +
      '<input class="veh-name" data-key="name" type="text" autocomplete="off" spellcheck="false" value="' +
      esc(v.name) +
      '" aria-label="Name for vehicle ' +
      key +
      '">' +
      '<label class="verified"><input type="checkbox" data-key="verified"' +
      (v.verified ? " checked" : "") +
      "><span>Checked vs. paper sheet</span></label>" +
      "</header>" +
      groups +
      '<p class="veh-sum" id="sum-' +
      key +
      '"></p>' +
      "</article>"
    );
  }

  function buildVehicleInputs() {
    ui.vehicles.innerHTML = vehicleCardHtml(state.vehicles.A, "A") + vehicleCardHtml(state.vehicles.B, "B");
  }

  function updateSummaries() {
    ["A", "B"].forEach(function (k) {
      var el = document.getElementById("sum-" + k);
      if (!el) return;
      var d = M.computeDeal(state.vehicles[k], 0, 0, 12);
      el.innerHTML =
        "<span>Sticker <b>" + fmtMoney(d.msrp) + "</b></span>" +
        "<span>Selling price <b>" + fmtMoney(d.sellingPrice) + "</b></span>" +
        "<span>Est. tax <b>" + fmtMoney(d.tax) + "</b></span>" +
        "<span>Fees <b>" + fmtMoney(d.govFees) + "</b></span>" +
        "<span>Amount financed at $0 down <b>" + fmtMoney(d.amountFinanced) + "</b>" +
        (d.usedOverride ? ' <em class="pill-note">sheet override</em>' : "") +
        "</span>";
    });
  }

  /* ───────────────────────────── banner ───────────────────────────── */

  function renderBanner() {
    if (bannerDismissed) {
      ui.banner.hidden = true;
      return;
    }
    var unverified = ["A", "B"].filter(function (k) {
      return !state.vehicles[k].verified;
    });
    if (!unverified.length) {
      ui.banner.hidden = true;
      ui.banner.innerHTML = "";
      return;
    }
    ui.banner.hidden = false;
    ui.banner.innerHTML =
      "<strong>Heads up:</strong> the photos of the sheets are only 180 × 240 pixels, so their small print couldn’t be read. " +
      "The dollar amounts for " +
      unverified
        .map(function (k) {
          return "Vehicle " + k;
        })
        .join(" and ") +
      " are <strong>placeholders</strong> — type in the numbers from your paper sheets in Step 1, then tick “Checked vs. paper sheet”." +
      '<button type="button" class="banner-x" id="banner-dismiss" aria-label="Hide this note">✕</button>';
  }

  /* ───────────────────────────── Step 2: spotlight ───────────────────────────── */

  function fillSelect(sel, items) {
    sel.innerHTML = items
      .map(function (it) {
        return '<option value="' + esc(String(it.value)) + '">' + esc(it.label) + "</option>";
      })
      .join("");
    sel.disabled = items.length === 0;
  }

  function syncSpotPicks() {
    var terms = state.grid.terms;
    var rates = state.grid.rates;
    var downs = downList();

    fillSelect(ui.spotTerm, terms.map(function (t) {
      return { value: t, label: t + " months" };
    }));
    fillSelect(ui.spotRate, rates.map(function (r) {
      return { value: r, label: fmtPct(r) + " APR" };
    }));
    fillSelect(ui.spotDown, downs.map(function (d) {
      return { value: d, label: fmtMoney(d) };
    }));

    if (terms.indexOf(state.spot.term) === -1 && terms.length) {
      state.spot.term = terms.indexOf(60) >= 0 ? 60 : terms[0];
    }
    if (rates.indexOf(state.spot.rate) === -1 && rates.length) {
      state.spot.rate = rates.indexOf(5) >= 0 ? 5 : rates[0];
    }
    if (downs.indexOf(state.spot.down) === -1 && downs.length) state.spot.down = downs[0];

    if (terms.length) ui.spotTerm.value = String(state.spot.term);
    if (rates.length) ui.spotRate.value = String(state.spot.rate);
    if (downs.length) ui.spotDown.value = String(state.spot.down);
  }

  function spotCardHtml(key, name, d, term, rate, down) {
    return (
      '<article class="spot-card spot-' +
      key.toLowerCase() +
      '">' +
      '<header class="spot-head"><span class="veh-badge" aria-hidden="true">' +
      key +
      "</span><h3>" +
      esc(name || "Vehicle " + key) +
      "</h3></header>" +
      '<p class="spot-pay">' +
      fmtMoney(d.monthly, true) +
      '<span class="per">/mo</span></p>' +
      '<p class="spot-sub">' +
      term +
      " months · " +
      fmtPct(rate) +
      " APR · " +
      fmtMoney(down) +
      " cash down</p>" +
      '<dl class="facts">' +
      "<div><dt>Amount financed</dt><dd>" + fmtMoney(d.amountFinanced) + "</dd></div>" +
      "<div><dt>Total interest</dt><dd>" + fmtMoney(d.financeCharge) + "</dd></div>" +
      "<div><dt>Cash due at signing</dt><dd>" + fmtMoney(d.cashAtSigning) + "</dd></div>" +
      "<div><dt>Total cost</dt><dd>" + fmtMoney(d.totalCost) + "</dd></div>" +
      "</dl>" +
      "</article>"
    );
  }

  function renderSpot() {
    var spot = state.spot;
    if (!state.grid.terms.length || !state.grid.rates.length || !downList().length) {
      ui.spotCards.innerHTML = '<p class="empty">Add a loan term, an interest rate and a down payment range to see the side-by-side.</p>';
      ui.spotVerdict.innerHTML = "";
      return;
    }
    var a = M.computeDeal(state.vehicles.A, spot.down, spot.rate, spot.term);
    var b = M.computeDeal(state.vehicles.B, spot.down, spot.rate, spot.term);
    ui.spotCards.innerHTML =
      spotCardHtml("A", state.vehicles.A.name, a, spot.term, spot.rate, spot.down) +
      spotCardHtml("B", state.vehicles.B.name, b, spot.term, spot.rate, spot.down);

    var dPay = b.monthly - a.monthly;
    var dTotal = b.totalCost - a.totalCost;
    var msg;
    if (Math.abs(dPay) < 0.5 && Math.abs(dTotal) < 1) {
      msg = "Dead even at this term, rate and down payment.";
    } else {
      var cheaperMonth = dPay < 0 ? "B" : "A"; // dPay = B - A
      var cheaperTotal = dTotal < 0 ? "B" : "A";
      if (cheaperMonth === cheaperTotal) {
        msg = "<b>Vehicle " + cheaperMonth + "</b> costs " + fmtMoney(Math.abs(dPay), true) +
          " less per month here — " + fmtMoney(Math.abs(dTotal)) + " less in total.";
      } else {
        msg = "<b>Vehicle " + cheaperMonth + "</b> is " + fmtMoney(Math.abs(dPay), true) +
          " cheaper per month, but <b>Vehicle " + cheaperTotal + "</b> costs " +
          fmtMoney(Math.abs(dTotal)) + " less overall.";
      }
    }
    ui.spotVerdict.innerHTML = msg;
  }

  /* ───────────────────────────── Step 3: grid ───────────────────────────── */

  function renderChips() {
    ui.termChips.innerHTML = state.grid.terms
      .map(function (t) {
        var on = state.grid.termsOff.indexOf(t) === -1;
        return (
          '<span class="chip' + (on ? " on" : " off") + '">' +
          '<button type="button" class="chip-label" data-term-toggle="' + t + '" aria-pressed="' + on + '">' + t + " mo</button>" +
          '<button type="button" class="chip-x" data-term-remove="' + t + '" aria-label="Remove ' + t + ' month term">×</button>' +
          "</span>"
        );
      })
      .join("");
    ui.rateChips.innerHTML = state.grid.rates
      .map(function (r) {
        var on = state.grid.ratesOff.indexOf(r) === -1;
        return (
          '<span class="chip' + (on ? " on" : " off") + '">' +
          '<button type="button" class="chip-label" data-rate-toggle="' + r + '" aria-pressed="' + on + '">' + fmtPct(r) + "</button>" +
          '<button type="button" class="chip-x" data-rate-remove="' + r + '" aria-label="Remove ' + esc(fmtPct(r)) + ' rate">×</button>' +
          "</span>"
        );
      })
      .join("");
  }

  function cellLineHtml(k, v, metric, budget) {
    var cls = "";
    if (metric === "payment" && budget > 0) cls = v <= budget ? " within" : " over";
    return '<span class="line line-' + k + '"><i class="tag" aria-hidden="true">' + k.toUpperCase() + '</i><b class="' + cls.trim() + '">' + fmtMoney(v) + "</b></span>";
  }

  function renderGrid() {
    var g = state.grid;
    var terms = activeTerms();
    var rates = activeRates();
    var downs = downList();
    var budget = g.budget === "" ? 0 : M.num(g.budget);

    if (downs.length) {
      ui.downNote.textContent = downs.length + " row" + (downs.length > 1 ? "s" : "") + ": " + downs.map(function (d) { return fmtMoney(d); }).join(" · ");
    } else {
      ui.downNote.textContent = "Enter a down payment range.";
    }

    if (!terms.length || !rates.length || !downs.length) {
      var why = !state.grid.terms.length
        ? "Add a loan term below."
        : !terms.length
        ? "All the loan terms are hidden — tap a term chip to show it again."
        : !state.grid.rates.length
        ? "Add an interest rate below."
        : !rates.length
        ? "All the interest rates are hidden — tap a rate chip to show it again."
        : "Set a down payment range.";
      ui.gridOut.innerHTML = '<p class="empty">' + why + "</p>";
      ui.gridLegend.textContent = "";
      return;
    }

    var showA = g.view !== "B";
    var showB = g.view !== "A";
    var metric = g.metric;

    var headTop = terms
      .map(function (t) {
        return '<th class="term-head" colspan="' + rates.length + '">' + t + " months</th>";
      })
      .join("");
    var headSub = terms
      .map(function (t) {
        return rates
          .map(function (r) {
            return '<th class="rate-head" scope="col">' + fmtPct(r) + "</th>";
          })
          .join("");
      })
      .join("");

    var body = downs
      .map(function (down) {
        var cells = terms
          .map(function (term) {
            return rates
              .map(function (rate) {
                var a = M.computeDeal(state.vehicles.A, down, rate, term);
                var b = M.computeDeal(state.vehicles.B, down, rate, term);
                var va = metricValue(a, metric);
                var vb = metricValue(b, metric);
                var lines = [];
                var aria = fmtMoney(down) + " down, " + term + " months at " + fmtPct(rate) + ": ";
                if (showA) lines.push(cellLineHtml("a", va, metric, budget));
                if (showB) lines.push(cellLineHtml("b", vb, metric, budget));
                aria += showA ? "A " + fmtMoney(va) : "";
                aria += showA && showB ? ", " : "";
                aria += showB ? "B " + fmtMoney(vb) : "";
                return (
                  '<td class="gcell"><button type="button" class="cell' + (showA && showB ? " is-compare" : "") +
                  '" data-down="' + down + '" data-term="' + term + '" data-rate="' + rate +
                  '" aria-label="' + esc(aria) + '">' + lines.join("") + "</button></td>"
                );
              })
              .join("");
          })
          .join("");
        return '<tr><th scope="row" class="down-head">' + fmtMoney(down) + "</th>" + cells + "</tr>";
      })
      .join("");

    ui.gridOut.innerHTML =
      '<div class="table-scroll" tabindex="0" role="region" aria-label="Payment comparison table, scrolls horizontally">' +
      '<table class="grid-table"><thead><tr><th rowspan="2" class="corner" scope="col">Cash down</th>' + headTop + "</tr><tr>" + headSub + "</tr></thead>" +
      "<tbody>" + body + "</tbody></table></div>";

    var legend = "<span><b>Showing:</b> " + esc(METRIC_LABEL[metric]) + ". Each cell lists <b>Vehicle A</b> on top and <b>Vehicle B</b> below. Tap any cell for the full breakdown.</span>";
    if (metric === "payment" && budget > 0) {
      legend += "<span><b>Budget:</b> green = at or under " + fmtMoney(budget) + "/mo; grey = over.</span>";
    }
    if (terms.length * rates.length > 4) {
      legend += "<span><b>Tip:</b> the table scrolls sideways — swipe or shift-scroll for more columns, or hide a term below.</span>";
    }
    ui.gridLegend.innerHTML = legend;
  }

  /* ───────────────────────────── Step 4: dealer sheet check ───────────────────────────── */

  function sheetCardHtml(key) {
    var sh = state.sheets[key];
    var rows = SHEET_DOWNS.map(function (down) {
      return (
        "<tr><th scope=\"row\">" + fmtMoney(down) + "</th>" +
        SHEET_TERMS.map(function (term) {
          var cellKey = down + "|" + term;
          return (
            "<td>" +
            '<input class="quote" type="text" autocomplete="off" spellcheck="false" data-sheet="' + key + '" data-down="' + down + '" data-term="' + term + '" value="' +
            esc(sh.quote[cellKey] || "") +
            '" placeholder="printed: e.g. 677 - 695" aria-label="Sheet ' + key + ', ' + fmtMoney(down) + ' down, ' + term + ' months: payment range printed on the sheet">' +
            '<p class="qcheck" id="chk-' + key + "-" + down + "-" + term + '"></p>' +
            "</td>"
          );
        }).join("") +
        "</tr>"
      );
    }).join("");

    return (
      '<article class="sheet-card sheet-' + key.toLowerCase() + '">' +
      '<header class="sheet-head">' +
      '<div class="sheet-title"><span class="veh-badge" aria-hidden="true">' + key + "</span><h3>Sheet " + key + " — “Purchase (Monthly)”</h3></div>" +
      '<div class="sheet-rates">' +
      '<label class="rate-pick">APR written for 48 mo<span class="inp inp-slim"><input data-sheet-rate="' + key + '" data-col="48" inputmode="decimal" autocomplete="off" value="' + esc(inputDisplay(sh.rate48, "percent")) + '" aria-label="APR written on sheet ' + key + ' for 48 months"><span class="suf">%</span></span></label>' +
      '<label class="rate-pick">APR written for 72 mo<span class="inp inp-slim"><input data-sheet-rate="' + key + '" data-col="72" inputmode="decimal" autocomplete="off" value="' + esc(inputDisplay(sh.rate72, "percent")) + '" aria-label="APR written on sheet ' + key + ' for 72 months"><span class="suf">%</span></span></label>' +
      "</div>" +
      "</header>" +
      '<table class="sheet-table"><thead><tr><th scope="col">Cash down</th><th scope="col">48 months</th><th scope="col">72 months</th></tr></thead><tbody>' +
      rows +
      "</tbody></table>" +
      '<p class="hint">Those two APRs are my best read of the handwriting on the photos — correct them against the paper sheets.</p>' +
      "</article>"
    );
  }

  function buildSheetInputs() {
    ui.sheets.innerHTML = sheetCardHtml("A") + sheetCardHtml("B");
  }

  function updateSheetChecks() {
    ["A", "B"].forEach(function (key) {
      var sh = state.sheets[key];
      var v = state.vehicles[key];
      SHEET_DOWNS.forEach(function (down) {
        SHEET_TERMS.forEach(function (term) {
          var el = document.getElementById("chk-" + key + "-" + down + "-" + term);
          if (!el) return;
          var rate = term === 48 ? sh.rate48 : sh.rate72;
          var deal = M.computeDeal(v, down, rate, term);
          var ours = fmtMoney(deal.monthly, true);
          var q = M.parseQuote(sh.quote[down + "|" + term]);

          if (!q) {
            el.className = "qcheck";
            el.innerHTML = "Our math at " + fmtPct(rate) + ": <b>" + ours + "/mo</b>";
            return;
          }
          var aprLow = M.aprFromPayment(deal.amountFinanced, term, q.low);
          var aprHigh = M.aprFromPayment(deal.amountFinanced, term, q.high);
          if (aprLow == null) {
            el.className = "qcheck bad";
            el.innerHTML = "Our math: <b>" + ours + "/mo</b> · their " + fmtMoney(q.low) + " doesn’t even cover the amount financed";
            return;
          }
          var cls = "ok";
          var tag = "≈ the rate written";
          if (aprHigh < rate - 0.25) {
            cls = "good";
            tag = "better than the rate written";
          } else if (aprLow > rate + 0.25) {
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
            "Our math: <b>" + ours + "/mo</b> · their " + theirs + " implies <b>" + implied + " APR</b> <span class=\"vtag\">" + tag + "</span>";
        });
      });
    });
  }

  /* ───────────────────────────── detail drawer ───────────────────────────── */

  function drawerKeys() {
    return state.grid.view === "compare" ? ["A", "B"] : [state.grid.view];
  }

  function openDrawer(down, term, rate, cellEl) {
    clearTimeout(closeTimer);
    drawerState = { down: down, term: term, rate: rate, extra: 0, quotes: {} };
    if (openCellEl) openCellEl.classList.remove("is-open");
    openCellEl = cellEl || null;
    if (openCellEl) openCellEl.classList.add("is-open");
    lastFocus = document.activeElement;
    ui.drawer.hidden = false;
    ui.drawer.classList.remove("open");
    document.body.classList.add("no-scroll");
    renderDrawer();
    requestAnimationFrame(function () {
      ui.drawer.classList.add("open");
    });
    var panel = $(".drawer-panel", ui.drawer);
    try {
      panel.focus({ preventScroll: true });
    } catch (e) {}
  }

  function closeDrawer() {
    if (!drawerState) return;
    drawerState = null;
    if (openCellEl) {
      openCellEl.classList.remove("is-open");
      openCellEl = null;
    }
    ui.drawer.classList.remove("open");
    document.body.classList.remove("no-scroll");
    clearTimeout(closeTimer);
    closeTimer = setTimeout(function () {
      if (!drawerState) ui.drawer.hidden = true;
    }, 160);
    if (lastFocus && document.contains(lastFocus)) {
      try {
        lastFocus.focus({ preventScroll: true });
      } catch (e) {}
    }
  }

  function breakdownTableHtml(keys, deals) {
    var rows = [
      ["MSRP / sticker", function (d) { return fmtMoney(d.msrp, true); }],
      ["− Dealer discount", function (d) { return fmtMoney(-d.discount, true); }],
      ["+ Dealer add-ons", function (d) { return fmtMoney(d.addOns, true); }],
      ["+ Doc fee", function (d) { return fmtMoney(d.docFee, true); }],
      ["+ Title, registration & other fees", function (d) { return fmtMoney(d.regFee, true); }],
      ["+ Sales tax", function (d) { return fmtMoney(d.tax, true); }, function (d) { return fmtPct(d.taxRate) + " of " + fmtMoney(d.taxableBase); }],
      ["= Price with tax & fees", function (d) { return fmtMoney(d.totalPrice, true); }],
      ["− Manufacturer rebate", function (d) { return fmtMoney(-d.rebate, true); }],
      ["− Trade equity", function (d) { return fmtMoney(-d.tradeEquity, true); }],
      ["− Cash down", function (d) { return fmtMoney(-d.cashDown, true); }],
      ["= Amount financed", function (d) { return fmtMoney(d.amountFinanced, true); }, null, "row-total"],
      ["Cash due at signing", function (d) { return fmtMoney(d.cashAtSigning, true); }],
      ["Monthly payment × months", function (d) { return fmtMoney(d.monthly, true) + " × " + d.months; }],
      ["Total interest", function (d) { return fmtMoney(d.financeCharge, true); }],
      ["Total cost (payments + down + trade)", function (d) { return fmtMoney(d.totalCost, true); }, null, "row-total"],
    ];
    var html =
      '<table class="btable"><thead><tr><th></th>' +
      keys.map(function (k) { return '<th scope="col" class="col-' + k.toLowerCase() + '">Vehicle ' + k + "</th>"; }).join("") +
      "</tr></thead><tbody>";
    rows.forEach(function (r) {
      html += '<tr class="' + (r[3] || "") + '"><th scope="row">' + r[0] + "</th>";
      keys.forEach(function (k) {
        var d = deals[k];
        html += "<td>" + r[1](d) + (r[2] ? '<span class="sub">' + r[2](d) + "</span>" : "") + "</td>";
      });
      html += "</tr>";
    });
    html += "</tbody></table>";

    var notes = [];
    keys.forEach(function (k) {
      var d = deals[k];
      if (d.usedOverride) {
        notes.push("Vehicle " + k + ": amount financed comes from the sheet’s override (minus this cell’s cash down and trade equity).");
      }
      if (state.vehicles[k].financeFees === false) {
        notes.push("Vehicle " + k + ": taxes and fees are paid at signing, so they aren’t part of the amount financed.");
      }
    });
    if (notes.length) {
      html += '<ul class="btable-notes">' + notes.map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("") + "</ul>";
    }
    return html;
  }

  function amortTableHtml(d) {
    var extra = drawerState.extra || 0;
    var res = M.amortize(d.amountFinanced, d.rate, d.months, extra);
    if (!res.rows.length) return '<p class="hint">Nothing to amortize yet — fill in the vehicle’s price in Step 1.</p>';
    var rows = res.rows
      .map(function (r) {
        return (
          "<tr><td>" + r.month + "</td><td>" + fmtMoney(r.payment, true) + "</td><td>" + fmtMoney(r.interest, true) +
          "</td><td>" + fmtMoney(r.principal, true) + "</td><td>" + fmtMoney(r.balance, true) + "</td></tr>"
        );
      })
      .join("");
    return (
      '<p class="amort-sum">' +
      res.months + " payment" + (res.months === 1 ? "" : "s") + " · " + fmtMoney(res.interest, true) + " total interest · scheduled " +
      fmtMoney(res.basePayment, true) + "/mo" +
      (res.extra ? " + " + fmtMoney(res.extra, true) + " extra" : "") +
      "</p>" +
      '<div class="table-scroll amort-scroll"><table class="amort-table"><thead><tr><th>Mo</th><th>Payment</th><th>Interest</th><th>Principal</th><th>Balance</th></tr></thead><tbody>' +
      rows +
      "</tbody></table></div>"
    );
  }

  function renderDrawer() {
    if (!drawerState) return;
    var keys = drawerKeys();
    var deals = {};
    keys.forEach(function (k) {
      deals[k] = M.computeDeal(state.vehicles[k], drawerState.down, drawerState.rate, drawerState.term);
    });

    ui.drawerTitle.textContent =
      fmtMoney(drawerState.down) + " down · " + drawerState.term + " months · " + fmtPct(drawerState.rate) + " APR";

    var tiles =
      '<div class="tiles">' +
      keys
        .map(function (k) {
          var d = deals[k];
          return (
            '<article class="tile tile-' + k.toLowerCase() + '">' +
            '<header><span class="veh-badge" aria-hidden="true">' + k + "</span><h3>" + esc(state.vehicles[k].name || "Vehicle " + k) + "</h3></header>" +
            '<p class="tile-pay">' + fmtMoney(d.monthly, true) + '<span class="per">/mo</span></p>' +
            '<dl class="facts">' +
            "<div><dt>Amount financed</dt><dd>" + fmtMoney(d.amountFinanced, true) + "</dd></div>" +
            "<div><dt>Total interest</dt><dd>" + fmtMoney(d.financeCharge, true) + "</dd></div>" +
            "<div><dt>Cash due at signing</dt><dd>" + fmtMoney(d.cashAtSigning, true) + "</dd></div>" +
            "<div><dt>Total cost</dt><dd>" + fmtMoney(d.totalCost, true) + "</dd></div>" +
            "</dl></article>"
          );
        })
        .join("") +
      "</div>";

    var extraBox =
      '<div class="drawer-box">' +
      '<label class="box-label" for="d-extra">Pay a little extra every month</label>' +
      '<div class="inp inp-slim"><span class="pre">$</span><input id="d-extra" inputmode="decimal" autocomplete="off" value="' +
      (drawerState.extra > 0 ? drawerState.extra : "") +
      '" placeholder="0"></div>' +
      '<div id="d-extra-res" class="box-res"></div>' +
      "</div>";

    var quoteBox =
      '<div class="drawer-box">' +
      '<p class="box-label">What is the dealer quoting you per month?</p>' +
      '<div class="quote-grid">' +
      keys
        .map(function (k) {
          return (
            '<label class="quote-field"><span class="qk">Vehicle ' + k + "</span>" +
            '<span class="inp inp-slim"><span class="pre">$</span><input data-drawer-quote="' + k + '" inputmode="decimal" autocomplete="off" value="' +
            esc(drawerState.quotes[k] || "") + '" placeholder="quoted $/mo" aria-label="Monthly payment quoted for vehicle ' + k + '"></span>' +
            '<span class="apr-res" id="d-apr-' + k + '"></span></label>'
          );
        })
        .join("") +
      "</div>" +
      '<p class="hint">We work backwards from their payment to the APR they’re charging on this exact term, rate and down payment.</p>' +
      "</div>";

    var breakdown =
      '<details class="drawer-det" open><summary>Where the numbers come from</summary>' + breakdownTableHtml(keys, deals) + "</details>";

    var amort = keys
      .map(function (k) {
        return (
          '<details class="drawer-det"><summary>Amortization — Vehicle ' + k + '</summary><div id="d-amort-' + k + '" class="amort">' +
          amortTableHtml(deals[k]) +
          "</div></details>"
        );
      })
      .join("");

    ui.drawerBody.innerHTML = tiles + extraBox + quoteBox + breakdown + amort;
    updateDrawerResults();
  }

  function updateDrawerResults() {
    if (!drawerState) return;
    var keys = drawerKeys();
    var deals = {};
    keys.forEach(function (k) {
      deals[k] = M.computeDeal(state.vehicles[k], drawerState.down, drawerState.rate, drawerState.term);
    });
    var extra = drawerState.extra || 0;

    var resEl = $("#d-extra-res");
    if (resEl) {
      if (extra > 0) {
        resEl.innerHTML = keys
          .map(function (k) {
            var d = deals[k];
            if (!(d.amountFinanced > 0)) return "<p><b>" + k + ":</b> no loan amount yet.</p>";
            var base = M.amortize(d.amountFinanced, d.rate, d.months, 0);
            var fast = M.amortize(d.amountFinanced, d.rate, d.months, extra);
            var saved = Math.max(0, base.interest - fast.interest);
            var fewer = Math.max(0, base.months - fast.months);
            return (
              "<p><b>" + k + ":</b> paid off in " + fast.months + " months (" + fewer + " fewer), saving <b>" +
              fmtMoney(saved, true) + "</b> in interest.</p>"
            );
          })
          .join("");
      } else {
        resEl.innerHTML = '<p class="hint">Leave at 0 for the scheduled payoff. Type an amount to see how much time and interest it saves.</p>';
      }
    }

    keys.forEach(function (k) {
      var el = document.getElementById("d-amort-" + k);
      if (el) el.innerHTML = amortTableHtml(deals[k]);

      var aprEl = document.getElementById("d-apr-" + k);
      if (aprEl) {
        var q = M.num(drawerState.quotes[k]);
        if (!(q > 0)) {
          aprEl.textContent = "";
          aprEl.className = "apr-res";
        } else {
          var apr = M.aprFromPayment(deals[k].amountFinanced, drawerState.term, q);
          if (apr == null) {
            aprEl.textContent = "doesn’t cover the loan";
            aprEl.className = "apr-res bad";
          } else {
            aprEl.textContent = "→ " + fmtPct(round2(apr)) + " APR";
            aprEl.className = "apr-res " + (apr > drawerState.rate + 0.25 ? "bad" : "good");
          }
        }
      }
    });
  }

  /* ───────────────────────────── rendering hub ───────────────────────────── */

  function renderOutputs() {
    renderChips();
    renderBanner();
    updateSummaries();
    syncSpotPicks();
    renderSpot();
    renderGrid();
    updateSheetChecks();
    if (drawerState) renderDrawer();
  }

  function syncGridControls() {
    ui.gMetric.value = state.grid.metric;
    ui.gView.value = state.grid.view;
    ui.gBudget.value = state.grid.budget === "" ? "" : state.grid.budget;
    ui.gDownStart.value = inputDisplay(state.grid.downStart, "money");
    ui.gDownEnd.value = inputDisplay(state.grid.downEnd, "money");
    ui.gDownStep.value = inputDisplay(state.grid.downStep, "money");
  }

  /* ───────────────────────────── events ───────────────────────────── */

  function bindEvents() {
    // Step 1 — vehicle inputs
    ui.vehicles.addEventListener("input", function (e) {
      var el = e.target.closest("[data-key]");
      if (!el) return;
      var card = el.closest("[data-veh]");
      if (!card) return;
      var v = state.vehicles[card.dataset.veh];
      var field = el.dataset.key;
      if (field === "name") v.name = el.value;
      else if (el.type === "checkbox") v[field] = el.checked;
      else v[field] = Math.max(0, M.num(el.value));
      commit();
    });
    ui.vehicles.addEventListener("focusout", function (e) {
      var el = e.target.closest ? e.target.closest("input[data-kind]") : null;
      if (!el) return;
      var card = el.closest("[data-veh]");
      var v = state.vehicles[card.dataset.veh];
      el.value = inputDisplay(v[el.dataset.key], el.dataset.kind);
    });

    // banner dismissal
    ui.banner.addEventListener("click", function (e) {
      if (e.target && e.target.id === "banner-dismiss") {
        bannerDismissed = true;
        ui.banner.hidden = true;
      }
    });

    // Step 2 — spotlight pickers
    ui.spotTerm.addEventListener("change", function () {
      state.spot.term = Math.round(M.num(ui.spotTerm.value));
      commit();
    });
    ui.spotRate.addEventListener("change", function () {
      state.spot.rate = M.num(ui.spotRate.value);
      commit();
    });
    ui.spotDown.addEventListener("change", function () {
      state.spot.down = M.num(ui.spotDown.value);
      commit();
    });

    // Step 3 — grid controls
    ui.gMetric.addEventListener("change", function () {
      state.grid.metric = ui.gMetric.value;
      commit();
    });
    ui.gView.addEventListener("change", function () {
      state.grid.view = ui.gView.value;
      commit();
    });
    ui.gBudget.addEventListener("input", function () {
      var raw = ui.gBudget.value.trim();
      state.grid.budget = raw === "" ? "" : Math.max(0, M.num(raw));
      commit();
    });
    ui.gBudget.addEventListener("focusout", function () {
      ui.gBudget.value = state.grid.budget === "" ? "" : inputDisplay(state.grid.budget, "money");
    });

    function readDownInputs() {
      var start = Math.max(0, Math.round(M.num(ui.gDownStart.value)));
      var end = Math.max(0, Math.round(M.num(ui.gDownEnd.value)));
      var step = Math.max(1, Math.round(M.num(ui.gDownStep.value)));
      if (end < start) end = start;
      state.grid.downStart = start;
      state.grid.downEnd = end;
      state.grid.downStep = step;
    }
    [ui.gDownStart, ui.gDownEnd, ui.gDownStep].forEach(function (el) {
      el.addEventListener("input", function () {
        readDownInputs();
        commit();
      });
      el.addEventListener("change", function () {
        readDownInputs();
        ui.gDownStart.value = inputDisplay(state.grid.downStart, "money");
        ui.gDownEnd.value = inputDisplay(state.grid.downEnd, "money");
        ui.gDownStep.value = inputDisplay(state.grid.downStep, "money");
        commit();
      });
    });

    // term chips
    ui.termChips.addEventListener("click", function (e) {
      var t = e.target.closest("[data-term-toggle]");
      var x = e.target.closest("[data-term-remove]");
      if (t) {
        var val = Math.round(M.num(t.dataset.termToggle));
        var i = state.grid.termsOff.indexOf(val);
        if (i >= 0) state.grid.termsOff.splice(i, 1);
        else state.grid.termsOff.push(val);
        commit();
      } else if (x) {
        var rem = Math.round(M.num(x.dataset.termRemove));
        state.grid.terms = state.grid.terms.filter(function (v) { return v !== rem; });
        state.grid.termsOff = state.grid.termsOff.filter(function (v) { return v !== rem; });
        commit();
      }
    });
    ui.rateChips.addEventListener("click", function (e) {
      var t = e.target.closest("[data-rate-toggle]");
      var x = e.target.closest("[data-rate-remove]");
      if (t) {
        var val = M.num(t.dataset.rateToggle);
        var i = state.grid.ratesOff.indexOf(val);
        if (i >= 0) state.grid.ratesOff.splice(i, 1);
        else state.grid.ratesOff.push(val);
        commit();
      } else if (x) {
        var rem = M.num(x.dataset.rateRemove);
        state.grid.rates = state.grid.rates.filter(function (v) { return v !== rem; });
        state.grid.ratesOff = state.grid.ratesOff.filter(function (v) { return v !== rem; });
        commit();
      }
    });

    function addTerm() {
      var v = Math.round(M.num(ui.termAdd.value));
      if (!(v >= 1 && v <= 144)) {
        toast("Enter a term between 1 and 144 months");
        ui.termAdd.focus();
        return;
      }
      if (state.grid.terms.indexOf(v) === -1) state.grid.terms.push(v);
      state.grid.terms.sort(function (a, b) { return a - b; });
      state.grid.termsOff = state.grid.termsOff.filter(function (x) { return x !== v; });
      ui.termAdd.value = "";
      commit();
    }
    function addRate() {
      var raw = ui.rateAdd.value.trim();
      if (raw === "") {
        ui.rateAdd.focus();
        return;
      }
      var v = Math.round(M.num(raw) * 1000) / 1000;
      if (!(v >= 0 && v <= 40)) {
        toast("Enter an APR between 0% and 40%");
        ui.rateAdd.focus();
        return;
      }
      if (state.grid.rates.indexOf(v) === -1) state.grid.rates.push(v);
      state.grid.rates.sort(function (a, b) { return a - b; });
      state.grid.ratesOff = state.grid.ratesOff.filter(function (x) { return x !== v; });
      ui.rateAdd.value = "";
      commit();
    }
    ui.btnTermAdd.addEventListener("click", addTerm);
    ui.btnRateAdd.addEventListener("click", addRate);
    ui.termAdd.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); addTerm(); }
    });
    ui.rateAdd.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); addRate(); }
    });

    // grid cell → drawer
    ui.gridOut.addEventListener("click", function (e) {
      var cell = e.target.closest("button.cell");
      if (!cell) return;
      openDrawer(M.num(cell.dataset.down), Math.round(M.num(cell.dataset.term)), M.num(cell.dataset.rate), cell);
    });

    // Step 4 — sheet inputs
    ui.sheets.addEventListener("input", function (e) {
      var rateEl = e.target.closest("[data-sheet-rate]");
      if (rateEl) {
        var key = rateEl.dataset.sheetRate;
        var col = rateEl.dataset.col === "48" ? "rate48" : "rate72";
        state.sheets[key][col] = Math.max(0, M.num(rateEl.value));
        commit();
        return;
      }
      var q = e.target.closest("input.quote");
      if (q) {
        var sk = q.dataset.sheet;
        state.sheets[sk].quote[q.dataset.down + "|" + q.dataset.term] = q.value;
        commit();
      }
    });

    // drawer
    ui.drawer.addEventListener("click", function (e) {
      if (e.target.closest("[data-drawer-close]")) closeDrawer();
    });
    ui.drawerBody.addEventListener("input", function (e) {
      if (!drawerState) return;
      if (e.target.id === "d-extra") {
        drawerState.extra = Math.max(0, M.num(e.target.value));
        updateDrawerResults();
      } else if (e.target.matches("[data-drawer-quote]")) {
        drawerState.quotes[e.target.dataset.drawerQuote] = e.target.value;
        updateDrawerResults();
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && drawerState) closeDrawer();
    });

    // top bar
    ui.btnPrint.addEventListener("click", function () {
      window.print();
    });
    ui.btnShare.addEventListener("click", copyShareLink);
    ui.btnReset.addEventListener("click", resetAll);
  }

  function copyShareLink() {
    persist();
    var url = shareUrl();
    var done = function () {
      toast("Link copied — it contains every number on this page");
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
    if (!window.confirm("Reset every number, rate, term and note back to the starting example?")) return;
    state = defaultState();
    buildVehicleInputs();
    buildSheetInputs();
    syncGridControls();
    renderChips();
    commit();
    toast("Reset to the starting example");
  }

  /* ───────────────────────────── boot ───────────────────────────── */

  function cacheEls() {
    ui.banner = $("#banner");
    ui.vehicles = $("#vehicles");
    ui.spotTerm = $("#spot-term");
    ui.spotRate = $("#spot-rate");
    ui.spotDown = $("#spot-down");
    ui.spotCards = $("#spot-cards");
    ui.spotVerdict = $("#spot-verdict");
    ui.gMetric = $("#g-metric");
    ui.gView = $("#g-view");
    ui.gBudget = $("#g-budget");
    ui.downNote = $("#g-down-note");
    ui.gDownStart = $("#g-down-start");
    ui.gDownEnd = $("#g-down-end");
    ui.gDownStep = $("#g-down-step");
    ui.termChips = $("#term-chips");
    ui.rateChips = $("#rate-chips");
    ui.termAdd = $("#term-add");
    ui.rateAdd = $("#rate-add");
    ui.btnTermAdd = $("#btn-term-add");
    ui.btnRateAdd = $("#btn-rate-add");
    ui.gridOut = $("#grid-out");
    ui.gridLegend = $("#grid-legend");
    ui.sheets = $("#sheets");
    ui.drawer = $("#drawer");
    ui.drawerTitle = $("#drawer-title");
    ui.drawerBody = $("#drawer-body");
    ui.toast = $("#toast");
    ui.btnShare = $("#btn-share");
    ui.btnPrint = $("#btn-print");
    ui.btnReset = $("#btn-reset");
  }

  function init() {
    cacheEls();
    buildVehicleInputs();
    buildSheetInputs();
    syncGridControls();
    renderChips();
    bindEvents();
    renderOutputs();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
