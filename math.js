/*
 * CarMath — pure auto-loan math. No DOM, no dependencies.
 * Works in the browser (window.CarMath) and in Node (require("./math.js")).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CarMath = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /** Loose number parser: accepts 43500, "43,500", "$43,500.50", "8.25%". */
  function num(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    const cleaned = String(value == null ? "" : value).replace(/[^0-9.\-]/g, "");
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  }

  function clamp0(n) {
    return n > 0 ? n : 0;
  }

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  /** Monthly payment on a fixed-rate installment loan. */
  function paymentFor(principal, annualRatePct, months) {
    const P = clamp0(num(principal));
    const n = Math.max(0, Math.round(num(months)));
    const apr = num(annualRatePct);
    if (!P || !n) return 0;
    if (apr <= 0) return P / n;
    const r = apr / 1200;
    return (P * r) / (1 - Math.pow(1 + r, -n));
  }

  /** Apr (as annual %, e.g. 6.5) that produces `payment` for `principal` over `months`. */
  function aprFromPayment(principal, months, payment) {
    const P = num(principal);
    const n = Math.max(0, Math.round(num(months)));
    const pay = num(payment);
    if (!(P > 0) || !(n > 0) || !(pay > 0)) return null;
    const total = pay * n;
    if (total < P - 0.005) return null; // payment never even covers principal
    if (Math.abs(total - P) <= 0.005) return 0;
    if (pay >= P) return 1200; // absurd, but bounded
    // Payment rises monotonically with the monthly rate: bisect on monthly rate.
    let lo = -0.0000001;
    let hi = 4; // 400%/mo — far past any real loan
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2;
      const r = mid;
      const p = r <= 1e-12 ? P / n : (P * r) / (1 - Math.pow(1 + r, -n));
      if (p > pay) hi = mid;
      else lo = mid;
    }
    return Math.max(0, (lo + hi) / 2) * 1200;
  }

  /**
   * Turn a vehicle's fields into a full deal at a given cash down / APR / term.
   * All inputs are in dollars (taxRate in percent).
   */
  function computeDeal(v, cashDownRaw, ratePct, months) {
    const cashDown = clamp0(num(cashDownRaw));
    const taxRate = Math.max(0, num(v.taxRate));
    const msrp = clamp0(num(v.msrp));
    // Cars store the negotiated selling price directly; discount off sticker is derived.
    const sellingPrice = clamp0(num(v.selling));
    const discount = Math.max(0, msrp - sellingPrice);
    const addOns = clamp0(num(v.addOns));
    const rebate = clamp0(num(v.rebate));
    const docFee = clamp0(num(v.docFee));
    const regFee = clamp0(num(v.regFee));
    const tradeValue = clamp0(num(v.tradeValue));
    const tradePayoff = clamp0(num(v.tradePayoff));
    const tradeEquity = Math.max(0, tradeValue - tradePayoff);
    const override = clamp0(num(v.amountFinanced));

    // Sales tax base: negotiated price + add-ons + doc fee.
    // If the rebate is taxable (e.g. Texas) it does NOT reduce the taxable amount;
    // if it isn't, the rebate comes off the taxable amount first. Trade-in allowance
    // reduces it where that's allowed.
    let taxableBase =
      sellingPrice +
      addOns +
      docFee -
      (v.taxRebate ? 0 : rebate) -
      (v.tradeReducesTax ? tradeValue : 0);
    taxableBase = Math.max(0, taxableBase);
    const tax = (taxableBase * taxRate) / 100;

    const govFees = docFee + regFee;
    const totalPrice = sellingPrice + addOns + govFees + tax; // everything before credits
    const totalCredits = rebate + tradeEquity + cashDown;

    let amountFinanced;
    let cashAtSigning;

    if (override > 0) {
      // "Amount financed at $0 down" taken straight from the dealer sheet.
      amountFinanced = Math.max(0, override - cashDown - tradeEquity);
      cashAtSigning = v.financeFees === false ? cashDown + govFees + tax : cashDown;
    } else if (v.financeFees === false) {
      // Taxes & fees paid up front instead of rolled into the loan.
      amountFinanced = Math.max(0, sellingPrice + addOns - rebate - tradeEquity - cashDown);
      cashAtSigning = cashDown + govFees + tax;
    } else {
      amountFinanced = Math.max(0, totalPrice - totalCredits);
      cashAtSigning = cashDown;
    }

    const n = Math.max(0, Math.round(num(months)));
    const monthly = paymentFor(amountFinanced, ratePct, n);
    const totalOfPayments = monthly * n;
    const financeCharge = Math.max(0, totalOfPayments - amountFinanced);
    const totalCost = totalOfPayments + cashAtSigning + tradeEquity;

    return {
      cashDown,
      msrp,
      discount,
      sellingPrice,
      addOns,
      rebate,
      docFee,
      regFee,
      tradeValue,
      tradePayoff,
      tradeEquity,
      taxRate,
      taxableBase,
      tax,
      govFees,
      totalPrice,
      totalCredits,
      amountFinanced,
      cashAtSigning,
      rate: num(ratePct),
      months: n,
      monthly,
      totalOfPayments,
      financeCharge,
      totalCost,
      usedOverride: override > 0,
    };
  }

  /**
   * Month-by-month amortization. `extraMonthly` goes to principal every month and
   * shortens the loan instead of changing the scheduled payment.
   */
  function amortize(principal, ratePct, months, extraMonthly) {
    const P = clamp0(num(principal));
    const n = Math.max(0, Math.round(num(months)));
    const extra = clamp0(num(extraMonthly));
    const base = paymentFor(P, ratePct, n);
    const r = num(ratePct) / 1200;
    const rows = [];
    if (!P || !n) {
      return { rows, months: 0, interest: 0, totalPaid: 0, basePayment: base, extra };
    }
    let balance = P;
    let interestTotal = 0;
    let paidTotal = 0;
    for (let m = 1; m <= 1200 && balance > 0.004; m++) {
      const interest = balance * r;
      let principalPart = base + extra - interest;
      if (principalPart <= 0) break; // payment doesn't cover interest — never pays off
      let pay = base + extra;
      if (principalPart >= balance) {
        principalPart = balance;
        pay = principalPart + interest;
      }
      balance -= principalPart;
      interestTotal += interest;
      paidTotal += pay;
      rows.push({
        month: m,
        payment: pay,
        interest,
        principal: principalPart,
        balance: Math.max(0, balance),
      });
    }
    return {
      rows,
      months: rows.length,
      interest: interestTotal,
      totalPaid: paidTotal,
      basePayment: base,
      extra,
    };
  }

  /** Pull the first two dollar amounts out of a quoted payment like "$677 - $695". */
  function parseQuote(text) {
    const hits = String(text == null ? "" : text).match(/\d[\d,]*(?:\.\d+)?/g) || [];
    const values = hits
      .map((s) => parseFloat(s.replace(/,/g, "")))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (!values.length) return null;
    const low = Math.min(values[0], values.length > 1 ? values[1] : values[0]);
    const high = values.length > 1 ? Math.max(values[0], values[1]) : values[0];
    return { low, high };
  }

  return {
    num,
    round2,
    paymentFor,
    aprFromPayment,
    computeDeal,
    amortize,
    parseQuote,
  };
});
