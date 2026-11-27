import {
  initialCases,
  initialDocuments,
  initialFacts,
  money,
  reviewQuestions,
  type Case,
  type Fact,
  type GeneratedPack,
  type UploadedDocument,
} from "./data";
import { parseDate, readAmount, type Payment } from "./calculations";

export type CaseSession = {
  documents: UploadedDocument[];
  facts: Fact[];
  sourceFacts: Fact[];
  supportingFacts: Fact[];
  payments: Payment[];
  reviewed: Record<string, string>;
  pack: GeneratedPack | null;
  packVersion: number;
  revision: number;
  sampleMode: boolean;
  otherPrincipal: number;
};

const supportingValues = [
  ["po-number", "PO number", "MR/PO/2026/042", "Purchase_order_MR_042.pdf", 99],
  ["po-date", "PO date", "05 Jan 2026", "Purchase_order_MR_042.pdf", 98],
  ["supplier", "Supplier name", "Sharma Enterprises", "Invoice_SE_018.pdf", 99],
  ["supplier-gstin", "Supplier GSTIN", "07AABCS1428J1Z8", "Invoice_SE_018.pdf", 99],
  ["buyer-gstin", "Buyer GSTIN", "09AALCM6821F1Z4", "Invoice_SE_018.pdf", 96],
  ["currency", "Invoice currency", "INR", "Invoice_SE_018.pdf", 100],
  ["tax", "Tax amount", "₹52,627.12", "Invoice_SE_018.pdf", 97],
  ["challan-number", "Challan number", "DC/2026/014", "Delivery_challan_014.jpg", 98],
  ["quantity", "Delivery quantity", "600 units", "Delivery_challan_014.jpg", 94],
  ["utr", "Payment reference", "HDFC000263450918", "Bank_statement_March.pdf", 98],
  ["payment-date", "Payment date", "05 Mar 2026", "Bank_statement_March.pdf", 98],
  ["payment-amount", "Payment amount", "₹1,00,000", "Bank_statement_March.pdf", 97],
] as const;

export function createEmptySession(buyer = ""): CaseSession {
  return {
    documents: [],
    facts: initialFacts.map((fact) => ({
      ...fact,
      value: fact.id === "buyer" ? buyer : "",
      confirmed: fact.id === "buyer" && Boolean(buyer),
      confidence: 0,
      source: "",
      conflict: false,
      origin: "manual",
    })),
    sourceFacts: [],
    supportingFacts: [],
    payments: [],
    reviewed: {},
    pack: null,
    packVersion: 0,
    revision: 0,
    sampleMode: false,
    otherPrincipal: 0,
  };
}

export function createSampleSession(item: Case): CaseSession {
  const isPrimary = item.id === initialCases[0].id;
  const invoiceAmount = isPrimary || item.amount <= 0 ? 345000 : item.amount + 100000;
  const ready = item.status === "Ready";
  const facts: Fact[] = initialFacts.map((fact) => ({
    ...fact,
    value:
      fact.id === "buyer"
        ? item.buyer
        : fact.id === "amount"
          ? money(invoiceAmount)
          : ready && fact.id === "terms"
            ? "45 days"
            : fact.value,
    origin: "extracted",
    ...(ready ? { confirmed: true, conflict: false } : {}),
    ...(ready && fact.id === "terms"
      ? { source: "Invoice_SE_018.pdf", page: 1, confidence: 97, group: "Invoice" }
      : {}),
  }));
  const supportingFacts: Fact[] = supportingValues.map(
    ([id, label, value, source, confidence]) => ({
      id,
      label,
      value: id === "tax" ? money((invoiceAmount * 18) / 118) : value,
      source,
      confidence,
      confirmed: true,
      page: 1,
      group: "Previously confirmed",
      origin: "extracted",
    }),
  );
  return {
    ...createEmptySession(item.buyer),
    documents: initialDocuments.map((doc) => ({
      ...doc,
      ...(ready && doc.status === "Extracting" ? { status: "Uploaded" as const } : {}),
    })),
    facts,
    sourceFacts: [...facts, ...supportingFacts].map((fact) => ({ ...fact })),
    supportingFacts,
    payments: [
      {
        id: "payment-1",
        date: "05 Mar 2026",
        amount: 100000,
        utr: "HDFC000263450918",
        assigned: true,
      },
      {
        id: "payment-2",
        date: "08 Mar 2026",
        amount: 25000,
        utr: "ICIC000671289034",
        assigned: false,
      },
      {
        id: "payment-3",
        date: "10 Mar 2026",
        amount: 15000,
        utr: "SBIN000823410672",
        assigned: false,
      },
    ],
    reviewed: ready
      ? {
          acceptance: "Not available — noted in pack",
          objection: "Not available — noted in pack",
          udyam: "Reviewed — professional check noted",
          terms: "Reviewed — calculation assumptions acknowledged",
        }
      : {},
    sampleMode: true,
    otherPrincipal: isPrimary ? 500000 : 0,
  };
}

export function createInitialSessions() {
  return Object.fromEntries(
    initialCases.map((item) => [
      item.id,
      item.status === "Draft" ? createEmptySession(item.buyer) : createSampleSession(item),
    ]),
  );
}

export function reviseSession(session: CaseSession, patch: Partial<CaseSession>): CaseSession {
  const reviewed = { ...(patch.reviewed ?? session.reviewed) };
  if (patch.facts) {
    for (const id of ["date", "terms"]) {
      const previous = session.facts.find((fact) => fact.id === id);
      const next = patch.facts.find((fact) => fact.id === id);
      if (previous?.value !== next?.value) delete reviewed[id === "date" ? "udyam" : "terms"];
    }
  }
  return { ...session, ...patch, reviewed, pack: null, revision: session.revision + 1 };
}

export function getFactProgress(session: CaseSession) {
  const all = [...session.facts, ...session.supportingFacts];
  const confirmed = all.filter((fact) => fact.confirmed && Boolean(fact.value.trim())).length;
  return { confirmed, total: all.length, complete: all.length > 0 && confirmed === all.length };
}

export function getPrincipal(session: Pick<CaseSession, "facts" | "payments">) {
  const amount = readAmount(session.facts.find((fact) => fact.id === "amount")?.value ?? "");
  return (
    amount -
    session.payments
      .filter((payment) => payment.assigned)
      .reduce((sum, payment) => sum + payment.amount, 0)
  );
}

export function getReviewQuestions(facts: Fact[], registration: string) {
  const invoiceDate = parseDate(facts.find((fact) => fact.id === "date")?.value ?? "");
  const registered = registration ? new Date(`${registration}T00:00:00`) : new Date(NaN);
  const terms = facts.find((fact) => fact.id === "terms");
  return reviewQuestions.map((item) => {
    if (item.id === "udyam") {
      const question =
        !Number.isFinite(registered.getTime()) || !Number.isFinite(invoiceDate.getTime())
          ? "What are the Udyam registration and invoice dates? A professional should check the registration timing once both dates are available."
          : registered > invoiceDate
            ? item.question
            : "Does the registration cover this supply? The date is not after the invoice date, but a professional should still check the relevant eligibility details.";
      return { ...item, question };
    }
    if (item.id === "terms" && terms?.confirmed) {
      return {
        ...item,
        question:
          Number.parseInt(terms.value) > 45
            ? `You recorded ${terms.value}. Should this illustration use a 45-day cap? A professional should check the agreement and the applicable limit.`
            : `You recorded ${terms.value}. Are the delivery date, agreed term and starting event correct? A professional should verify the basis of the interest illustration.`,
      };
    }
    return item;
  });
}

export function saveSessionPack(session: CaseSession, pack: GeneratedPack, revision: number) {
  return session.revision === revision ? { ...session, pack, packVersion: pack.version } : session;
}
