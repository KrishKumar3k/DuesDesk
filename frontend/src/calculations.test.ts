import assert from "node:assert/strict";
import test from "node:test";
import { initialCases, money } from "./data";
import { createSampleSession } from "./case-session";
import { calculateInterest, formatDate, parseDate } from "./calculations";

const readySession = () => {
  const session = createSampleSession(initialCases[0]);
  return {
    ...session,
    facts: session.facts.map((fact) => ({
      ...fact,
      confirmed: true,
      conflict: false,
      ...(fact.id === "terms" ? { value: "45 days" } : {}),
    })),
  };
};

test("a critical amount or date that is not confirmed blocks calculation", () => {
  const session = readySession();
  for (const id of ["amount", "date", "delivery", "terms"]) {
    const facts = session.facts.map((fact) =>
      fact.id === id ? { ...fact, confirmed: false } : fact,
    );
    assert.equal(calculateInterest(facts, session.payments, {}).ready, false, id);
  }
});

test("the 45-day calculation uses the delivery date and reduces interest on the payment date", () => {
  const session = readySession();
  const result = calculateInterest(session.facts, session.payments, {});
  assert.equal(result.ready, true);
  assert.equal(formatDate(result.dueDate!), "28 Feb 2026");
  assert.equal(result.rows[0].days, 12);
  const expected = ((345000 * 0.18) / 365) * 4 + ((245000 * 0.18) / 365) * 8;
  assert.ok(Math.abs(result.total - expected) < 1e-6);
});

test("a 30-day term compounds interest across February and March", () => {
  const session = readySession();
  const facts = session.facts.map((fact) =>
    fact.id === "terms" ? { ...fact, value: "30 days" } : fact,
  );
  const result = calculateInterest(facts, session.payments, {});
  assert.equal(result.rows.length, 2);
  assert.equal(result.rows[0].days, 15);
  const february = ((345000 * 0.18) / 365) * 15;
  const march = (((345000 + february) * 0.18) / 365) * 4 + (((245000 + february) * 0.18) / 365) * 8;
  assert.ok(Math.abs(result.total - february - march) < 1e-6);
});

test("a term over 45 days never silently receives a cap", () => {
  const session = readySession();
  const facts = session.facts.map((fact) =>
    fact.id === "terms" ? { ...fact, value: "60 days" } : fact,
  );
  assert.equal(calculateInterest(facts, session.payments, {}).ready, false);
  const result = calculateInterest(facts, session.payments, {
    terms: "Reviewed and illustration acknowledged",
  });
  assert.equal(result.ready, true);
  assert.equal(result.termsCapped, true);
  assert.equal(formatDate(result.dueDate!), "28 Feb 2026");
});

test("unassigned transactions do not reduce interest; explicit assignment does", () => {
  const session = readySession();
  const baseline = calculateInterest(session.facts, session.payments, {});
  const withNoUnassigned = calculateInterest(
    session.facts,
    session.payments.filter((payment) => payment.assigned),
    {},
  );
  assert.equal(baseline.total, withNoUnassigned.total);
  assert.ok(
    calculateInterest(
      session.facts,
      session.payments.map((payment) => ({ ...payment, assigned: true })),
      {},
    ).total < baseline.total,
  );
});

test("invalid dates, unsupported rate periods and over-assigned payments require review", () => {
  assert.ok(Number.isNaN(parseDate("31 Feb 2026").getTime()));
  assert.ok(Number.isNaN(parseDate("not a date").getTime()));
  const session = readySession();
  const old = session.facts.map((fact) =>
    fact.id === "delivery" ? { ...fact, value: "14 Jan 2025" } : fact,
  );
  assert.match(calculateInterest(old, session.payments, {}).reason!, /Which bank rates apply/);
  const tooMuch = session.payments.map((payment) => ({
    ...payment,
    amount: 500000,
    assigned: true,
  }));
  assert.match(calculateInterest(session.facts, tooMuch, {}).reason!, /Assigned payments exceed/);
});

test("malformed terms are not parsed as a usable guess", () => {
  const session = readySession();
  for (const value of ["30 days or 45 days", "30.5 days", "-1 days", "0 days", "999 days"]) {
    const facts = session.facts.map((fact) => (fact.id === "terms" ? { ...fact, value } : fact));
    assert.equal(
      calculateInterest(facts, session.payments, { terms: "Reviewed" }).ready,
      false,
      value,
    );
  }
});

test("INR formatting uses Indian grouping and retains paise", () => {
  assert.equal(money(1245000), "₹12,45,000");
  assert.equal(money(345000.75), "₹3,45,000.75");
});
