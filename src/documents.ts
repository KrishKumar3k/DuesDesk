import type { Fact, OriginalManifestEntry, UploadedDocument } from "./data";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_PDF_PAGES = 50;

export function documentMime(name: string, supplied = "") {
  if (/\.pdf$/i.test(name)) return "application/pdf";
  if (/\.jpe?g$/i.test(name)) return "image/jpeg";
  if (/\.png$/i.test(name)) return "image/png";
  if (/\.webp$/i.test(name)) return "image/webp";
  return supplied;
}

export async function inspectDocument(doc: UploadedDocument) {
  if (!doc.file) return doc.pages;
  if (doc.file.size > MAX_FILE_BYTES)
    throw new Error("This file is over 20 MB. Please choose a smaller file.");
  if (documentMime(doc.name, doc.mimeType) !== "application/pdf") return 1;
  const { PDFDocument } = await import("pdf-lib");
  let pdf;
  try {
    pdf = await PDFDocument.load(await doc.file.arrayBuffer(), { updateMetadata: false });
  } catch {
    throw new Error(
      "This PDF could not be opened. It may be damaged or password-protected. Try an unlocked copy, or enter the details manually.",
    );
  }
  const pages = pdf.getPageCount();
  if (!pages) throw new Error("This PDF has no readable pages. Try another copy.");
  if (pages > MAX_PDF_PAGES)
    throw new Error(
      `This PDF has ${pages} pages. The limit is ${MAX_PDF_PAGES}; split it into smaller files and try again.`,
    );
  return pages;
}

export async function sha256(bytes: Uint8Array | ArrayBuffer) {
  const buffer = bytes instanceof Uint8Array ? new Uint8Array(bytes).buffer : bytes;
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

export type PreparedOriginal = {
  entry: OriginalManifestEntry;
  display?: Uint8Array;
  original?: Uint8Array;
  mime?: string;
};

async function webpToPng(file: Blob) {
  const image = await createImageBitmap(file);
  try {
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Image preview could not be created.");
      context.drawImage(image, 0, 0);
      return new Uint8Array(
        await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer(),
      );
    }
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image preview could not be created.");
    context.drawImage(image, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) =>
          value ? resolve(value) : reject(new Error("Image preview could not be created.")),
        "image/png",
      ),
    );
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    image.close();
  }
}

const ascii = (value: string) => value.replace(/₹/g, "INR ").replace(/[^\x20-\x7e]/g, "-");

async function sampleDocument(doc: UploadedDocument, facts: Fact[]) {
  const { PDFDocument, StandardFonts, rgb, degrees } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fact = (id: string) =>
    facts.find((value) => value.id === id)?.value || "Not found in uploaded documents";
  const isPO = doc.type === "PO",
    isBank = doc.type === "Bank entry";
  const isEmail = doc.name.includes("email") || doc.type === "Chat";
  const title = isPO
    ? "PURCHASE ORDER"
    : isBank
      ? "BANK RECORD"
      : isEmail
        ? "PAYMENT CORRESPONDENCE"
        : doc.type === "Challan"
          ? "DELIVERY CHALLAN"
          : "TAX INVOICE";
  for (let index = 0; index < (doc.pages ?? 1); index++) {
    const page = pdf.addPage([595.28, 841.89]);
    const ink = rgb(0.16, 0.29, 0.23),
      muted = rgb(0.38, 0.44, 0.4);
    page.drawText("DuesDesk / SAMPLE SOURCE", { x: 45, y: 790, size: 11, font: bold, color: ink });
    page.drawText(title, { x: 45, y: 740, size: 23, font: bold, color: ink });
    page.drawLine({
      start: { x: 45, y: 720 },
      end: { x: 550, y: 720 },
      thickness: 1,
      color: rgb(0.8, 0.85, 0.8),
    });
    const lines = isBank
      ? [
          "Account holder: Sharma Enterprises",
          "Sample statement period: March 2026",
          "",
          "05 Mar 2026 | HDFC000263450918 | Credit INR 1,00,000.00",
          "08 Mar 2026 | ICIC000671289034 | Credit INR 25,000.00",
          "10 Mar 2026 | SBIN000823410672 | Credit INR 15,000.00",
        ]
      : isEmail
        ? [
            `To: ${fact("buyer")}`,
            "Subject: Payment schedule - January supply",
            "",
            "Thank you for the delivery.",
            "Could the payment term be extended to 60 days?",
            "Please confirm if this works for you.",
            "",
            "Accounts team",
          ]
        : [
            "Supplier: Sharma Enterprises",
            `Buyer: ${fact("buyer")}`,
            `Supplier GSTIN: ${fact("supplier-gstin")}`,
            `Buyer GSTIN: ${fact("buyer-gstin")}`,
            `${isPO ? "PO number: MR/PO/2026/042" : doc.type === "Challan" ? `Challan number: ${fact("challan-number")}` : `Invoice number: ${fact("number")}`}`,
            `Date: ${isPO ? "05 Jan 2026" : doc.type === "Challan" ? fact("delivery") : fact("date")}`,
            `Invoice total: ${fact("amount")} | Currency: INR`,
            `Tax amount: ${fact("tax")}`,
            `Goods: ${fact("quantity")} of precision components and mounting brackets`,
            "",
            `Payment terms: ${isPO ? "30" : "45"} days from delivery.`,
            `Delivery date: ${fact("delivery")}`,
            "Reference: PO/2026/042",
          ];
    lines.forEach((line, row) =>
      page.drawText(ascii(line).slice(0, 105), {
        x: 45,
        y: 680 - row * 26,
        size: 11,
        font,
        color: muted,
      }),
    );
    page.drawText("SAMPLE", {
      x: 110,
      y: 270,
      size: 86,
      font: bold,
      rotate: degrees(30),
      color: rgb(0.9, 0.93, 0.88),
      opacity: 0.5,
    });
    page.drawText("Illustrative reproduction. Not an uploaded original or independent evidence.", {
      x: 45,
      y: 67,
      size: 8,
      font,
      color: muted,
    });
    page.drawText(`${ascii(doc.name)} | Page ${index + 1} of ${doc.pages ?? 1}`, {
      x: 45,
      y: 49,
      size: 8,
      font,
      color: muted,
    });
  }
  return pdf.save();
}

export async function prepareOriginals(
  documents: UploadedDocument[],
  sourceFacts: Fact[],
  onProgress?: (message: string) => void,
) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const prepared: PreparedOriginal[] = [];
  for (const [index, doc] of documents.entries()) {
    onProgress?.(`Preparing source ${index + 1} of ${documents.length}: ${doc.name}`);
    const entry: OriginalManifestEntry = {
      id: doc.id,
      name: doc.name,
      kind: "unavailable",
      pages: 0,
    };
    if (doc.status === "Failed") {
      prepared.push({
        entry: {
          ...entry,
          reason: doc.error || "File could not be read. It is not included in the originals.",
        },
      });
      continue;
    }
    if (doc.sample && !doc.file) {
      const display = await sampleDocument(doc, sourceFacts);
      prepared.push({ entry: { ...entry, kind: "sample", pages: doc.pages ?? 1 }, display });
      continue;
    }
    if (!doc.file) {
      prepared.push({
        entry: {
          ...entry,
          kind: doc.id.startsWith("manual-") ? "manual" : "unavailable",
          reason: "No original file was attached to this record.",
        },
      });
      continue;
    }
    try {
      const original = new Uint8Array(await doc.file.arrayBuffer());
      const mime = documentMime(doc.name, doc.mimeType);
      const hash = await sha256(original);
      if (mime === "application/pdf") {
        const pages = await inspectDocument(doc);
        prepared.push({
          entry: { ...entry, kind: "original", pages: pages!, hash },
          display: original,
          original,
          mime,
        });
      } else {
        const pdf = await PDFDocument.create();
        const imageBytes = mime === "image/webp" ? await webpToPng(doc.file) : original;
        const image =
          mime === "image/jpeg" ? await pdf.embedJpg(imageBytes) : await pdf.embedPng(imageBytes);
        const page = pdf.addPage([595.28, 841.89]);
        const font = await pdf.embedFont(StandardFonts.Helvetica);
        const scale = Math.min(505 / image.width, 700 / image.height);
        const width = image.width * scale,
          height = image.height * scale;
        page.drawImage(image, {
          x: (595.28 - width) / 2,
          y: 90 + (700 - height) / 2,
          width,
          height,
        });
        page.drawText(ascii(doc.name).slice(0, 100), {
          x: 45,
          y: 52,
          size: 9,
          font,
          color: rgb(0.3, 0.39, 0.32),
        });
        page.drawText("Display copy. The original file is embedded unchanged.", {
          x: 45,
          y: 36,
          size: 8,
          font,
          color: rgb(0.4, 0.46, 0.41),
        });
        prepared.push({
          entry: { ...entry, kind: "original", pages: 1, hash },
          display: await pdf.save(),
          original,
          mime,
        });
      }
    } catch (error) {
      prepared.push({
        entry: {
          ...entry,
          reason: error instanceof Error ? error.message : "The original file could not be opened.",
        },
      });
    }
  }
  return prepared;
}
