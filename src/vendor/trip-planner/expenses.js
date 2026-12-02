// Direct MIT subsystem copy; see third_party/SOURCES.md and trip-planner-MIT.txt.
/* ---------- expenses ---------- */
/* expenses: [{amount, currency, paidBy, split: [names]}]; rates: {CUR: units per 1 home currency}. Returns net balances in home currency. */
function toHome(amount, currency, rates, home) { if (!currency || currency === home) return amount; var r = rates[currency]; return r ? amount / r : NaN; }
function balances(expenses, people, rates, home) {
  var bal = {}; people.forEach(function (p) { bal[p] = 0; });
  expenses.forEach(function (e) {
    var amt = toHome(+e.amount, e.currency, rates, home), who = e.split && e.split.length ? e.split : people;
    if (isNaN(amt)) return;
    bal[e.paidBy] = (bal[e.paidBy] || 0) + amt;
    who.forEach(function (p) { bal[p] = (bal[p] || 0) - amt / who.length; });
  });
  Object.keys(bal).forEach(function (p) { bal[p] = Math.round(bal[p] * 100) / 100; });
  return bal;
}
/* Fewest-transfers settle-up: repeatedly match the largest debtor with the largest creditor. */
function settleUp(bal) {
  var cred = [], debt = [], out = [];
  Object.keys(bal).forEach(function (p) { if (bal[p] > 0.005) cred.push({ p: p, v: bal[p] }); else if (bal[p] < -0.005) debt.push({ p: p, v: -bal[p] }); });
  while (cred.length && debt.length) {
    cred.sort(function (a, b) { return b.v - a.v; }); debt.sort(function (a, b) { return b.v - a.v; });
    var c = cred[0], d = debt[0], x = Math.min(c.v, d.v);
    out.push({ from: d.p, to: c.p, amount: Math.round(x * 100) / 100 });
    c.v -= x; d.v -= x;
    if (c.v < 0.005) cred.shift(); if (d.v < 0.005) debt.shift();
  }
  return out;
}
function spendByCategory(expenses, rates, home) { var o = {}; expenses.forEach(function (e) { var v = toHome(+e.amount, e.currency, rates, home); if (!isNaN(v)) o[e.category || 'other'] = (o[e.category || 'other'] || 0) + v; }); return o; }


export {toHome,balances,settleUp,spendByCategory};
