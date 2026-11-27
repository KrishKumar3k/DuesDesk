import type { Fact } from "./data";

export type Payment = { id: string; date: string; amount: number; utr: string; assigned: boolean };
export type InterestRow = {
  month: string;
  days: number;
  bankRate: number;
  annualRate: number;
  interest: number;
  runningTotal: number;
};
export const asOfDate = new Date(2026, 2, 12);
export const readAmount = (value: string) => Number(value.replace(/[₹,\s]/g, "")) || 0;
export const formatDate = (date: Date) =>
  date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
export const parseDate = (value: string) => {
  const [day, month, year] = value.split(" ");
  const date = new Date(
    Number(year),
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(
      month,
    ),
    Number(day),
  );
  return /^\d{2} [A-Z][a-z]{2} \d{4}$/.test(value) &&
    date.getDate() === Number(day) &&
    date.getFullYear() === Number(year) &&
    date.toLocaleString("en-GB", { month: "short" }) === month
    ? date
    : new Date(NaN);
};

export function calculateInterest(
  facts: Fact[],
  payments: Payment[],
  reviewed: Record<string, string>,
) {
  const terms = facts.find((fact) => fact.id === "terms");
  const delivery = facts.find((fact) => fact.id === "delivery");
  const amount = facts.find((fact) => fact.id === "amount");
  const days = Number.parseInt(terms?.value ?? "");
  const rows: InterestRow[] = [];
  const unavailable = (reason: string) => ({
    ready: false,
    dueDate: null,
    total: 0,
    rows,
    termsCapped: false,
    reason,
  });
  const ready = Boolean(
    terms?.confirmed &&
    delivery?.confirmed &&
    amount?.confirmed &&
    facts.filter((fact) => fact.critical).every((fact) => fact.confirmed && fact.value.trim()) &&
    /^\d+ days$/.test(terms.value) &&
    Number.isInteger(days) &&
    days > 0 &&
    days <= 365 &&
    (days <= 45 || reviewed.terms),
  );
  if (!ready)
    return unavailable(
      "What are the confirmed amount, delivery date and payment terms? Enter or confirm those facts before calculating a total.",
    );

  const termsCapped = days > 45;
  const dueDate = parseDate(delivery!.value);
  if (!Number.isFinite(dueDate.getTime()))
    return unavailable(
      "What delivery date is shown in the source? Enter a valid calendar date before calculating interest.",
    );
  if (dueDate > asOfDate)
    return unavailable(
      "Is the delivery date correct? It is after 12 Mar 2026, the calculation date of this prototype.",
    );
  dueDate.setDate(dueDate.getDate() + Math.min(days, 45));
  let balance = readAmount(amount!.value);
  if (!Number.isFinite(balance) || balance <= 0)
    return unavailable("What is the invoice amount? It must be greater than zero.");
  if (dueDate < new Date(2025, 11, 31))
    return unavailable(
      "Which bank rates apply to the earlier period? This illustrative rate table covers Jan–Mar 2026 only.",
    );
  const recorded = payments.filter((payment) => payment.assigned);
  if (
    recorded.some(
      (payment) =>
        !Number.isFinite(payment.amount) ||
        payment.amount <= 0 ||
        !Number.isFinite(parseDate(payment.date).getTime()) ||
        parseDate(payment.date) > asOfDate,
    )
  )
    return unavailable(
      "Which payment date or amount needs correction? Check the assigned bank entries before calculating a total.",
    );
  if (recorded.reduce((sum, payment) => sum + payment.amount, 0) > balance)
    return unavailable(
      "Which amount or payment assignment needs correction? Assigned payments exceed the recorded invoice amount.",
    );
  let compoundedInterest = 0;
  let currentMonth = "";
  let row: InterestRow | null = null;
  const assigned = payments
    .filter((payment) => payment.assigned)
    .map((payment) => ({ ...payment, timestamp: parseDate(payment.date).getTime() }));
  balance -= assigned
    .filter((payment) => payment.timestamp <= dueDate.getTime())
    .reduce((sum, payment) => sum + payment.amount, 0);
  const start = new Date(dueDate);
  start.setDate(start.getDate() + 1);
  for (const date = new Date(start); date <= asOfDate; date.setDate(date.getDate() + 1)) {
    const month = date.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
    if (month !== currentMonth) {
      if (row) {
        compoundedInterest += row.interest;
        row.runningTotal = compoundedInterest;
        rows.push(row);
      }
      currentMonth = month;
      row = { month, days: 0, bankRate: 6, annualRate: 18, interest: 0, runningTotal: 0 };
    }
    balance = Math.max(
      0,
      balance -
        assigned
          .filter((payment) => payment.timestamp === date.getTime())
          .reduce((sum, payment) => sum + payment.amount, 0),
    );
    if (row) {
      row.days++;
      row.interest += ((balance + compoundedInterest) * 0.18) / 365;
    }
  }
  if (row) {
    compoundedInterest += row.interest;
    row.runningTotal = compoundedInterest;
    rows.push(row);
  }
  return { ready: true, dueDate, total: compoundedInterest, rows, termsCapped, reason: null };
}
