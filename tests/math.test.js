"use strict";
// Run with:  node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../math.js");

const approx = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || "value"}: expected ${expected} ± ${tol}, got ${actual}`);

const baseVehicle = (over) =>
  Object.assign(
    {
      msrp: 43500,
      selling: 42000,
      rebate: 1500,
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
    },
    over || {}
  );

test("paymentFor matches standard amortization examples", () => {
  approx(M.paymentFor(10000, 5, 60), 188.71, 0.02, "$10k / 5% / 60mo");
  approx(M.paymentFor(30000, 6.5, 72), 504.31, 0.02, "$30k / 6.5% / 72mo");
  approx(M.paymentFor(25000, 4, 48), 564.48, 0.02, "$25k / 4% / 48mo");
  approx(M.paymentFor(12000, 0, 48), 250, 0.001, "0% loan");
  assert.equal(M.paymentFor(0, 5, 60), 0);
  assert.equal(M.paymentFor(10000, 5, 0), 0);
});

test("percents longer than 60 months cost more per dollar than shorter ones", () => {
  const a = M.paymentFor(20000, 6, 48);
  const b = M.paymentFor(20000, 6, 60);
  const c = M.paymentFor(20000, 6, 72);
  assert.ok(a > b && b > c, "payment falls as term grows");
  assert.ok(a * 48 < b * 60 && b * 60 < c * 72, "total paid rises as term grows");
});

test("aprFromPayment inverts paymentFor", () => {
  for (const [apr, n] of [[0, 60], [3.9, 48], [5, 60], [6.5, 72], [9.5, 48], [17.25, 84]]) {
    const pay = M.paymentFor(31234.56, apr, n);
    approx(M.aprFromPayment(31234.56, n, pay), apr, 0.01, `APR round trip ${apr}% / ${n}mo`);
  }
});

test("aprFromPayment returns null when the payment cannot even cover principal", () => {
  assert.equal(M.aprFromPayment(30000, 60, 400), null);
  assert.equal(M.aprFromPayment(30000, 60, 0), null);
  assert.equal(M.aprFromPayment(0, 60, 500), null);
});

test("computeDeal builds amount financed, tax and totals", () => {
  const d = M.computeDeal(baseVehicle(), 0, 5, 60);
  assert.equal(d.sellingPrice, 42000);
  assert.equal(d.taxableBase, 42250); // 42,000 + 250 doc; taxable rebate does not lower the base
  approx(d.tax, 3485.625, 0.001);
  assert.equal(d.govFees, 550);
  approx(d.totalPrice, 46035.625, 0.001);
  approx(d.amountFinanced, 44535.625, 0.001); // price + fees + tax - 1,500 rebate
  assert.equal(d.cashAtSigning, 0);
  approx(d.monthly, M.paymentFor(44535.625, 5, 60), 1e-9);
  approx(d.financeCharge, d.monthly * 60 - d.amountFinanced, 1e-6);
  approx(d.totalCost, d.monthly * 60, 1e-6);
});

test("cash down reduces the amount financed dollar for dollar", () => {
  const v = baseVehicle();
  const a = M.computeDeal(v, 0, 5, 60);
  const b = M.computeDeal(v, 1000, 5, 60);
  const c = M.computeDeal(v, 5000, 5, 60);
  approx(a.amountFinanced - b.amountFinanced, 1000, 1e-9);
  approx(a.amountFinanced - c.amountFinanced, 5000, 1e-9);
  assert.equal(b.cashAtSigning, 1000);
  approx(b.totalCost, b.monthly * 60 + 1000, 1e-6);
  assert.ok(b.monthly < a.monthly);
});

test("taxes & fees can be paid at signing instead of financed", () => {
  const fin = M.computeDeal(baseVehicle(), 0, 5, 60);
  const up = M.computeDeal(baseVehicle({ financeFees: false }), 0, 5, 60);
  assert.equal(up.amountFinanced, 40500); // 42,000 - 1,500 rebate
  approx(up.cashAtSigning, 550 + 3485.625, 0.001);
  approx(up.totalCost, up.monthly * 60 + up.cashAtSigning, 1e-6);
  assert.ok(up.monthly < fin.monthly, "smaller loan -> smaller payment");
  assert.ok(up.totalCost < fin.totalCost, "borrowing less means less interest");
  approx(up.amountFinanced + up.cashAtSigning, fin.amountFinanced, 0.001); // same price, split differently
});

test("rebate taxability and trade-in tax credit toggles work", () => {
  const rebateNotTaxed = M.computeDeal(baseVehicle({ taxRebate: false }), 0, 5, 60);
  assert.equal(rebateNotTaxed.taxableBase, 40750); // 42,000 + 250 doc - 1,500 rebate
  assert.equal(rebateNotTaxed.taxableBase, M.computeDeal(baseVehicle(), 0, 5, 60).taxableBase - 1500);
  assert.ok(rebateNotTaxed.tax < M.computeDeal(baseVehicle(), 0, 5, 60).tax);

  const trade = M.computeDeal(baseVehicle({ tradeValue: 8000, tradePayoff: 3000 }), 0, 5, 60);
  assert.equal(trade.tradeEquity, 5000);
  assert.equal(trade.taxableBase, 34250); // 42,250 - 8,000 trade allowance
  approx(trade.amountFinanced, 42000 + 550 + 2825.625 - 1500 - 5000, 0.001);
  approx(trade.totalCost, trade.monthly * 60 + 5000, 1e-6); // trade equity counts toward cost

  const noTradeCredit = M.computeDeal(baseVehicle({ tradeValue: 8000, tradePayoff: 3000, tradeReducesTax: false }), 0, 5, 60);
  assert.ok(noTradeCredit.tax > trade.tax);
});

test("amount financed override replaces the computed figure", () => {
  const d = M.computeDeal(baseVehicle({ amountFinanced: 43000 }), 1000, 5, 60);
  assert.equal(d.usedOverride, true);
  approx(d.amountFinanced, 42000, 1e-9); // 43,000 - 1,000 down
  approx(d.monthly, M.paymentFor(42000, 5, 60), 1e-9);
});

test("amortize pays the loan off and total interest matches", () => {
  const P = 30000;
  const res = M.amortize(P, 6, 60, 0);
  assert.equal(res.rows.length, 60);
  assert.ok(res.rows[59].balance < 0.01);
  approx(res.interest, M.paymentFor(P, 6, 60) * 60 - P, 0.01);
  assert.equal(res.rows[0].interest, P * 0.005);
});

test("extra monthly payments shorten the loan and cut interest", () => {
  const base = M.amortize(30000, 6, 60, 0);
  const fast = M.amortize(30000, 6, 60, 150);
  assert.ok(fast.months < base.months, "fewer months");
  assert.ok(fast.interest < base.interest, "less interest");
  assert.ok(fast.months >= 18, "does not finish impossibly fast");
  approx(fast.totalPaid, fast.rows.reduce((s, r) => s + r.payment, 0), 0.01);
});

test("amortize handles empty loans and 0%", () => {
  assert.equal(M.amortize(0, 5, 60, 0).rows.length, 0);
  const zero = M.amortize(1200, 0, 12, 0);
  assert.equal(zero.rows.length, 12);
  approx(zero.interest, 0, 1e-9);
  approx(zero.rows[11].balance, 0, 1e-9);
});

test("parseQuote reads the payment ranges printed on the sheets", () => {
  assert.deepEqual(M.parseQuote("677 - 695"), { low: 677, high: 695 });
  assert.deepEqual(M.parseQuote("$1,234"), { low: 1234, high: 1234 });
  assert.deepEqual(M.parseQuote("695 - 677"), { low: 677, high: 695 });
  assert.equal(M.parseQuote(""), null);
  assert.equal(M.parseQuote("—"), null);
});

test("num parses sloppy input", () => {
  assert.equal(M.num("$43,500"), 43500);
  assert.equal(M.num("8.25%"), 8.25);
  assert.equal(M.num(" 1,000.50 "), 1000.5);
  assert.equal(M.num("abc"), 0);
  assert.equal(M.num(null), 0);
  assert.equal(M.num(-12), -12);
});
