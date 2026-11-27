import assert from "node:assert/strict";
import test from "node:test";
import { initialCases, type GeneratedPack } from "./data";
import {
  createEmptySession,
  createInitialSessions,
  createSampleSession,
  getFactProgress,
  getPrincipal,
  getReviewQuestions,
  reviseSession,
  saveSessionPack,
} from "./case-session";

const samplePack = (version = 1): GeneratedPack => ({
  blob: new Blob(["sample"], { type: "application/pdf" }),
  hash: "a".repeat(64),
  manifest: [],
  pageCount: 8,
  version,
  generatedAt: "12 Mar 2026",
});

test("the primary sample starts at 14 of 18, with a low-confidence amount and a conflict", () => {
  const session = createSampleSession(initialCases[0]);
  assert.deepEqual(getFactProgress(session), { confirmed: 14, total: 18, complete: false });
  assert.equal(session.facts.find((fact) => fact.id === "amount")?.confidence, 62);
  assert.equal(session.facts.find((fact) => fact.id === "terms")?.conflict, true);
});

test("a new case contains no invented invoice facts, sources, payments or prior confirmations", () => {
  const session = createEmptySession("My buyer");
  assert.equal(session.documents.length, 0);
  assert.equal(session.payments.length, 0);
  assert.equal(session.supportingFacts.length, 0);
  assert.ok(
    session.facts
      .filter((fact) => fact.id !== "buyer")
      .every((fact) => !fact.value && !fact.confirmed && !fact.source),
  );
  assert.deepEqual(getFactProgress(session), { confirmed: 1, total: 6, complete: false });
});

test("choosing sample documents in a new case starts with an unpaid sample invoice", () => {
  const session = createSampleSession({
    ...initialCases[0],
    id: "DD-2026-007",
    buyer: "My buyer",
    amount: 0,
    invoices: 0,
    status: "Draft",
  });
  assert.equal(getPrincipal(session), 245000);
  assert.equal(session.sourceFacts.find((fact) => fact.id === "buyer")?.value, "My buyer");
  assert.deepEqual(getFactProgress(session), { confirmed: 14, total: 18, complete: false });
});

test("case records retain independent documents, confirmations, payments and packs", () => {
  const sessions = createInitialSessions();
  const first = initialCases[0].id,
    second = initialCases[1].id;
  const untouched = sessions[second];
  const revised = reviseSession(sessions[first], {
    facts: sessions[first].facts.map((fact) =>
      fact.id === "amount"
        ? { ...fact, confirmed: true, value: "₹3,40,000", origin: "manual" }
        : fact,
    ),
    documents: sessions[first].documents.filter((doc) => doc.id !== "doc-6"),
    payments: sessions[first].payments.map((payment) => ({ ...payment, assigned: true })),
  });
  sessions[first] = saveSessionPack(revised, samplePack(), revised.revision);
  assert.equal(sessions[second], untouched);
  assert.equal(sessions[first].facts.find((fact) => fact.id === "amount")?.value, "₹3,40,000");
  assert.equal(sessions[first].pack?.version, 1);
  assert.equal(sessions[first].payments.filter((payment) => payment.assigned).length, 3);
  assert.equal(sessions[second].payments.filter((payment) => payment.assigned).length, 1);
  assert.equal(sessions[second].pack, null);
});

test("manual corrections do not rewrite a sample original", () => {
  const session = createSampleSession(initialCases[0]);
  const updated = reviseSession(session, {
    facts: session.facts.map((fact) =>
      fact.id === "amount" ? { ...fact, value: "₹3,00,000", confirmed: true } : fact,
    ),
  });
  assert.equal(updated.sourceFacts.find((fact) => fact.id === "amount")?.value, "₹3,45,000");
  assert.equal(session.facts.find((fact) => fact.id === "amount")?.value, "₹3,45,000");
});

test("date and term changes reopen the relevant review without erasing unrelated notes", () => {
  const session = createSampleSession(initialCases[1]);
  const updated = reviseSession(session, {
    facts: session.facts.map((fact) =>
      fact.id === "date"
        ? { ...fact, value: "13 Jan 2026" }
        : fact.id === "terms"
          ? { ...fact, value: "60 days" }
          : fact,
    ),
  });
  assert.equal(updated.reviewed.udyam, undefined);
  assert.equal(updated.reviewed.terms, undefined);
  assert.equal(updated.reviewed.acceptance, session.reviewed.acceptance);
  assert.equal(updated.reviewed.objection, session.reviewed.objection);
});

test("data changes invalidate a pack but retain version history", () => {
  const session = createSampleSession(initialCases[1]);
  const generated = saveSessionPack(session, samplePack(2), session.revision);
  const updated = reviseSession(generated, { payments: [] });
  assert.equal(updated.pack, null);
  assert.equal(updated.packVersion, 2);
  assert.equal(saveSessionPack(updated, samplePack(3), session.revision), updated);
  assert.equal(saveSessionPack(updated, samplePack(3), updated.revision).packVersion, 3);
});

test("readiness does not claim a registration date is after an equal or later invoice date", () => {
  const session = createSampleSession(initialCases[0]);
  const question = (registration: string) =>
    getReviewQuestions(session.facts, registration).find((item) => item.id === "udyam")!.question;
  assert.match(question("2026-01-18"), /registration date is after/);
  assert.doesNotMatch(question("2026-01-12"), /registration date is after/);
  assert.doesNotMatch(question("2025-11-01"), /registration date is after/);
  assert.match(question(""), /once both dates are available/);
});

test("the selected term, not an old email request, is used in the review question", () => {
  const session = createSampleSession(initialCases[1]);
  assert.match(
    getReviewQuestions(session.facts, "2026-01-18").find((item) => item.id === "terms")!.question,
    /recorded 45 days/,
  );
  const facts = session.facts.map((fact) =>
    fact.id === "terms" ? { ...fact, value: "60 days" } : fact,
  );
  assert.match(
    getReviewQuestions(facts, "2026-01-18").find((item) => item.id === "terms")!.question,
    /Should this illustration use a 45-day cap/,
  );
});

test("other sample cases have invoice balances consistent with their dashboard totals", () => {
  for (const item of initialCases.filter((item) => item.status !== "Draft")) {
    const session = createSampleSession(item);
    assert.equal(getPrincipal(session) + session.otherPrincipal, item.amount);
  }
});
