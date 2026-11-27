import { jsPDF } from "jspdf";
import { PDFDocument } from "pdf-lib";
import {
  money,
  packDisclaimer,
  type Fact,
  type OriginalManifestEntry,
  type PackResult,
  type UploadedDocument,
} from "./data";
import { calculateInterest, formatDate, type Payment } from "./calculations";
import { getReviewQuestions } from "./case-session";
import { prepareOriginals, sha256 } from "./documents";

export type PackData = {
  buyer: string;
  caseId: string;
  organisation: string;
  organisationAddress: string;
  buyerAddress: string;
  udyam?: string;
  registration?: string;
  facts: Fact[];
  sourceFacts?: Fact[];
  payments: Payment[];
  reviewed: Record<string, string>;
  documents: UploadedDocument[];
  principal: number;
  generatedAt: string;
  version?: number;
  onProgress?: (message: string) => void;
};

const pdfText = (text: string) =>
  text
    .replace(/₹/g, "INR ")
    .replace(/[–—]/g, "-")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/×/g, "x")
    .replace(/·/g, "|");

function buildReport(data: PackData, manifest: OriginalManifestEntry[]) {
  const calculation = calculateInterest(data.facts, data.payments, data.reviewed);
  if (
    !calculation.ready ||
    !data.facts.length ||
    data.facts.some((fact) => !fact.confirmed || !fact.value.trim())
  ) {
    throw new Error(
      "Confirm all critical facts and review the calculation before generating a pack.",
    );
  }
  if (!["acceptance", "objection", "udyam", "terms"].every((id) => data.reviewed[id])) {
    throw new Error(
      "Address all open review items before generating a pack. Missing evidence may be recorded as unavailable; uncertainty must remain visible.",
    );
  }
  const fact = (id: string) =>
    data.facts.find((item) => item.id === id)?.value || "Not found in uploaded documents";
  const factLine = (id: string) => {
    const item = data.facts.find((value) => value.id === id);
    if (!item?.value) return "Not found in uploaded documents";
    const sourcePresent = data.documents.some(
      (doc) => doc.name === item.source && doc.status !== "Failed",
    );
    return `${item.label}: ${item.value}. ${item.origin === "manual" ? "Entered or re-entered by you" : `Extraction confidence: ${item.confidence}%`}. ${item.source && sourcePresent ? `Source: ${item.source}, page ${item.page}.` : item.source ? `Original not found in uploaded documents. Earlier reference: ${item.source}, page ${item.page}.` : "Source not attached."}`;
  };
  const reference = (entry: OriginalManifestEntry, index: number) => {
    const range = entry.firstPage
      ? `Report pages ${String(entry.firstPage).padStart(4, "0")}-${String(entry.lastPage).padStart(4, "0")}`
      : "No original pages";
    const kind =
      entry.kind === "original"
        ? "Original file embedded unchanged"
        : entry.kind === "sample"
          ? "Labelled sample reproduction"
          : entry.kind === "manual"
            ? "Manually entered record"
            : "Not included";
    return `E${String(index + 1).padStart(2, "0")} | ${entry.name} | ${kind} | ${range}${entry.reason ? `. ${entry.reason}` : ""}`;
  };
  const questions = getReviewQuestions(data.facts, data.registration ?? "");
  const sections = [
    {
      title: "Overview",
      lines: [
        `Case: ${data.caseId}`,
        `Buyer: ${data.buyer}`,
        `Prepared by: ${data.organisation}`,
        `Invoice: ${fact("number")}`,
        `Remaining principal: ${money(data.principal)}`,
        `Indicative interest: ${money(calculation.total)}`,
        "Calculation as of: 12 Mar 2026",
        `Generated: ${data.generatedAt}`,
        `Version: ${data.version ?? 1}.0`,
        "INTERACTIVE PROTOTYPE. Sample documents and illustrative rates are clearly identified. This is not suitable for filing or making a demand.",
        packDisclaimer,
      ],
    },
    {
      title: "Parties",
      lines: [
        `Supplier: ${data.organisation}`,
        `Registered address: ${data.organisationAddress}`,
        `Udyam number: ${data.udyam || "Not provided"}`,
        `Registration date: ${data.registration ? formatDate(new Date(`${data.registration}T12:00:00`)) : "Not provided"}`,
        `Buyer: ${data.buyer}`,
        `Buyer address: ${data.buyerAddress}`,
        factLine("buyer"),
        "Organisation details were entered by you and have not been independently verified.",
        "A professional should check registration timing, eligibility and any applicable statutory requirements.",
      ],
    },
    {
      title: "Invoice-wise principal and interest",
      lines: [
        factLine("number"),
        factLine("date"),
        factLine("amount"),
        ...data.payments
          .filter((item) => item.assigned)
          .map((item) => `Payment: ${item.date} | ${money(item.amount)} | UTR: ${item.utr}`),
        `Remaining principal: ${money(data.principal)}`,
        ...calculation.rows.map(
          (row) =>
            `${row.month}: ${row.days} days | Sample bank rate ${row.bankRate}% | Annual rate ${row.annualRate}% | Interest ${money(row.interest)} | Running interest ${money(row.runningTotal)}`,
        ),
        `Total indicative interest: ${money(calculation.total)}`,
        "Unassigned payments are excluded.",
      ],
    },
    {
      title: "Timeline",
      lines: [
        ...(data.documents.some((doc) => doc.sample && doc.type === "PO")
          ? [
              "05 Jan 2026 — Sample purchase order issued. Source: Purchase_order_MR_042.pdf, page 1.",
            ]
          : []),
        `${fact("date")} — Invoice raised.`,
        factLine("delivery"),
        "Written acceptance confirmation: Not found in uploaded documents.",
        `Payment due: ${calculation.dueDate ? formatDate(calculation.dueDate) : "Needs your review"}. Recorded payment term: ${fact("terms")}.`,
        ...data.payments
          .filter((item) => item.assigned)
          .map(
            (item) =>
              `${item.date} — Payment received: ${money(item.amount)}. Reference: ${item.utr}.`,
          ),
        `12 Mar 2026 — Principal outstanding: ${money(data.principal)}.`,
      ],
    },
    {
      title: "Evidence index",
      lines: manifest.length
        ? manifest.map(reference)
        : ["Not found in uploaded documents. This report contains manual entries only."],
    },
    {
      title: "Missing evidence and conflicts",
      lines: [
        "Written acceptance confirmation: Not found in uploaded documents.",
        "Resolution of buyer's objection: Not found in uploaded documents.",
        ...questions.map(
          (item) =>
            `${item.title}: ${item.question} Recorded next step: ${data.reviewed[item.id] || "Needs your review"}`,
        ),
        ...(data.documents.some((doc) => doc.sample)
          ? [
              `The sample PO records 30 days, the invoice 45 days, and an email requests 60 days. User recorded: ${fact("terms")}.`,
            ]
          : [`Recorded payment terms: ${fact("terms")}. No legal conclusion is made.`]),
        `User's decision note: ${data.facts.find((item) => item.id === "terms")?.note || "No note provided"}`,
        ...manifest
          .filter((entry) => entry.kind === "unavailable")
          .map((entry) => `Original not included: ${entry.name}. ${entry.reason}`),
      ],
    },
    {
      title: "Methodology",
      lines: [
        "Rate table: DEMO-2026.03. Bank rate 6.00% is illustrative, not a verified historical RBI rate.",
        "Annual rate: three times the sample bank rate (18.00%).",
        "Daily interest uses outstanding principal plus interest capitalised at earlier month-ends.",
        "Actual days / 365. Interest is capitalised at month-end.",
        "Assigned payments reduce principal from the start of their payment date.",
        "A 45-day term cap is applied only after the associated review is acknowledged.",
        "The delivery date is the starting event for the agreed term in this illustration.",
        "Full calculation precision is retained; amounts are displayed to the nearest paise.",
        "Original uploaded files are embedded byte-for-byte. PDF pages are copied; images have separate display copies. Sample reproductions are labelled.",
        "No penalties, legal fees, charges or recovery costs are added. A professional should verify dates, rates, eligibility, assumptions and entitlement.",
      ],
    },
    {
      title: "Original documents",
      lines: [
        "Original uploaded files are embedded unchanged as PDF attachments. Their PDF pages, or image display copies, follow this report.",
        "Sample documents are labelled reproductions, not independently supplied evidence. Unreadable files and unattached manual records remain explicit limitations.",
        ...manifest.flatMap((entry, index) => [
          reference(entry, index),
          ...(entry.hash ? [`Original SHA-256: ${entry.hash}`] : []),
        ]),
      ],
    },
  ];
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  let y = 68;
  const startPage = (sectionIndex: number, title: string, continued = false) => {
    if (pdf.getNumberOfPages() > 1 || sectionIndex > 0 || continued) pdf.addPage();
    pdf.setFillColor(22, 81, 73);
    pdf.rect(0, 0, 210, 4, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(17);
    pdf.setTextColor(22, 81, 73);
    pdf.text("DuesDesk.", 22, 22);
    pdf.setFontSize(8);
    pdf.setTextColor(100, 110, 107);
    pdf.text("EVIDENCE PREPARATION REPORT / PROTOTYPE", 22, 31);
    pdf.setDrawColor(218, 226, 222);
    pdf.line(22, 37, 188, 37);
    pdf.setFontSize(19);
    pdf.setTextColor(30, 45, 41);
    const heading = pdf.splitTextToSize(
      `${String(sectionIndex + 1).padStart(2, "0")}  ${title}${continued ? " (continued)" : ""}`,
      166,
    );
    pdf.text(heading, 22, 53);
    y = 63 + (heading.length - 1) * 8;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.5);
    pdf.setTextColor(65, 78, 73);
  };
  sections.forEach((section, index) => {
    startPage(index, section.title);
    section.lines.forEach((paragraph) => {
      const lines: string[] = pdf.splitTextToSize(pdfText(paragraph), 163);
      for (const line of lines) {
        if (y > 249) startPage(index, section.title, true);
        pdf.text(line, 22, y);
        y += 5;
      }
      y += 4;
    });
  });
  const pageCount = pdf.getNumberOfPages();
  for (let number = 1; number <= pageCount; number++) {
    pdf.setPage(number);
    pdf.setDrawColor(218, 226, 222);
    pdf.line(22, 266, 188, 266);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 110, 107);
    pdf.text(pdf.splitTextToSize(pdfText(packDisclaimer), 155), 22, 273);
    pdf.text(`Report ${number} / ${pageCount}`, 188, 287, { align: "right" });
  }
  pdf.setProperties({
    title: `DuesDesk - ${data.caseId} - Evidence pack v${data.version ?? 1}`,
    author: data.organisation,
    subject: "Informational evidence preparation. Not legal advice.",
  });
  return { bytes: pdf.output("arraybuffer"), pageCount };
}

export async function createPack(data: PackData): Promise<PackResult> {
  data.onProgress?.("Checking original files…");
  const prepared = await prepareOriginals(
    data.documents,
    data.sourceFacts ?? data.facts,
    data.onProgress,
  );
  let manifest = prepared.map((item) => item.entry);
  data.onProgress?.("Building the eight report sections…");
  let report = buildReport(data, manifest);
  for (let attempt = 0; attempt < 4; attempt++) {
    let nextPage = report.pageCount + 1;
    manifest = prepared.map((item) => {
      if (!item.display) return item.entry;
      const entry = {
        ...item.entry,
        firstPage: nextPage,
        lastPage: nextPage + item.entry.pages - 1,
      };
      nextPage += entry.pages;
      return entry;
    });
    const next = buildReport(data, manifest);
    const stable = next.pageCount === report.pageCount;
    report = next;
    if (stable) break;
    if (attempt === 3)
      throw new Error(
        "The source index could not be paginated. Please try a smaller group of documents.",
      );
  }
  data.onProgress?.("Appending originals without changing their files…");
  const merged = await PDFDocument.load(report.bytes, { updateMetadata: false });
  for (const [index, item] of prepared.entries()) {
    if (item.display) {
      const original = await PDFDocument.load(item.display, { updateMetadata: false });
      const pages = await merged.copyPages(original, original.getPageIndices());
      pages.forEach((page) => merged.addPage(page));
    }
    if (item.original)
      await merged.attach(
        item.original,
        `E${String(index + 1).padStart(2, "0")}_${item.entry.name}`,
        {
          mimeType: item.mime,
          description: `Original uploaded file. SHA-256: ${item.entry.hash}`,
        },
      );
  }
  data.onProgress?.("Verifying the PDF fingerprint…");
  const bytes = await merged.save();
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
    hash: await sha256(bytes),
    pageCount: merged.getPageCount(),
    manifest,
  };
}
