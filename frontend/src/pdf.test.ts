import assert from "node:assert/strict";
import test from "node:test";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { initialCases, type UploadedDocument } from "./data";
import { createSampleSession } from "./case-session";
import { inspectDocument, sha256 } from "./documents";
import { createPack, type PackData } from "./pdf";

function packData(documents?: UploadedDocument[]): PackData {
  const session = createSampleSession(initialCases[1]);
  return {
    buyer: initialCases[1].buyer,
    caseId: initialCases[1].id,
    organisation: "Sharma Enterprises",
    organisationAddress: "New Delhi",
    buyerAddress: "Noida",
    udyam: "UDYAM-DL-01-0123456",
    registration: "2026-01-18",
    facts: session.facts,
    sourceFacts: session.sourceFacts,
    payments: session.payments,
    reviewed: session.reviewed,
    documents: documents ?? session.documents,
    principal: 480000,
    generatedAt: "12 Mar 2026, 11:00 am",
    version: 3,
  };
}

async function originalPDF(pages = 2) {
  const doc = await PDFDocument.create();
  for (let index = 0; index < pages; index++) doc.addPage([321, 456]);
  doc.setTitle("Unchanged supplier original");
  const bytes = await doc.save();
  return { bytes, file: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }) };
}

function embeddedFiles(pdf: PDFDocument) {
  const names = pdf.catalog.lookup(PDFName.of("Names"), PDFDict);
  const tree = names.lookup(PDFName.of("EmbeddedFiles"), PDFDict);
  const list = tree.lookup(PDFName.of("Names"), PDFArray);
  const files: Uint8Array[] = [];
  for (let index = 1; index < list.size(); index += 2) {
    const spec = list.lookup(index, PDFDict);
    const stream = spec.lookup(PDFName.of("EF"), PDFDict).lookup(PDFName.of("F"));
    assert.ok(stream instanceof PDFRawStream);
    files.push(decodePDFRawStream(stream).decode());
  }
  return files;
}

test("uploaded PDF originals are appended with their geometry and embedded byte-for-byte", async () => {
  const original = await originalPDF();
  const doc: UploadedDocument = {
    id: "real-pdf",
    name: "Original_invoice.pdf",
    type: "Invoice",
    status: "Uploaded",
    pages: 2,
    size: "1 KB",
    file: original.file,
    mimeType: "application/pdf",
  };
  const result = await createPack(packData([doc]));
  const pdf = await PDFDocument.load(await result.blob.arrayBuffer());
  assert.equal(result.manifest[0].kind, "original");
  assert.equal(result.manifest[0].pages, 2);
  assert.equal(result.manifest[0].hash, await sha256(original.bytes));
  assert.equal(result.pageCount, pdf.getPageCount());
  const page = pdf.getPage(result.manifest[0].firstPage! - 1);
  assert.equal(page.getWidth(), 321);
  assert.equal(page.getHeight(), 456);
  const attachments = embeddedFiles(pdf);
  assert.equal(attachments.length, 1);
  assert.deepEqual(attachments[0], original.bytes);
  assert.match(pdf.getTitle()!, /v3/);
});

test("an unreadable file is listed as unavailable without blocking the other original", async () => {
  const original = await originalPDF(1);
  const good: UploadedDocument = {
    id: "good",
    name: "Good.pdf",
    type: "Invoice",
    status: "Uploaded",
    pages: 1,
    size: "1 KB",
    file: original.file,
  };
  const bad: UploadedDocument = {
    id: "bad",
    name: "Bad.pdf",
    type: "Other",
    status: "Uploaded",
    pages: null,
    size: "1 KB",
    file: new Blob(["not a PDF"]),
  };
  const result = await createPack(packData([good, bad]));
  assert.equal(result.manifest[0].kind, "original");
  assert.equal(result.manifest[1].kind, "unavailable");
  assert.match(result.manifest[1].reason!, /could not be opened/);
  assert.equal(embeddedFiles(await PDFDocument.load(await result.blob.arrayBuffer())).length, 1);
});

test("a PNG has a display page and an unchanged embedded original", async () => {
  const bytes = new Uint8Array(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const image: UploadedDocument = {
    id: "image",
    name: "Delivery.png",
    type: "Challan",
    status: "Uploaded",
    pages: 1,
    size: "1 KB",
    file: new Blob([bytes], { type: "image/png" }),
    mimeType: "image/png",
  };
  const result = await createPack(packData([image]));
  assert.equal(result.manifest[0].kind, "original");
  assert.equal(result.manifest[0].pages, 1);
  const pdf = await PDFDocument.load(await result.blob.arrayBuffer());
  assert.deepEqual(embeddedFiles(pdf)[0], bytes);
});

test("sample reproductions cannot be mistaken for uploaded originals", async () => {
  const data = packData();
  const result = await createPack(data);
  assert.equal(result.manifest.filter((entry) => entry.kind === "original").length, 0);
  assert.equal(result.manifest.filter((entry) => entry.kind === "sample").length, 6);
  assert.equal(result.manifest.filter((entry) => entry.kind === "unavailable").length, 1);
  assert.ok(result.pageCount > 8);
  const ranges = result.manifest.filter((entry) => entry.firstPage);
  for (let index = 1; index < ranges.length; index++)
    assert.equal(ranges[index].firstPage, ranges[index - 1].lastPage! + 1);
  assert.equal(ranges.at(-1)!.lastPage, result.pageCount);
});

test("the displayed SHA-256 identifies the final merged PDF, not an intermediate report", async () => {
  const result = await createPack(packData([]));
  assert.equal(result.blob.type, "application/pdf");
  assert.equal(result.hash.length, 64);
  assert.equal(result.hash, await sha256(await result.blob.arrayBuffer()));
});

test("PDF generation enforces confirmed facts and addressed review items", async () => {
  const data = packData([]);
  await assert.rejects(
    createPack({ ...data, facts: data.facts.map((fact) => ({ ...fact, confirmed: false })) }),
    /Confirm all critical facts/,
  );
  await assert.rejects(createPack({ ...data, reviewed: {} }), /Address all open review items/);
});

test("PDF page limits are verified, not guessed from the filename", async () => {
  const original = await originalPDF(51);
  const doc: UploadedDocument = {
    id: "long",
    name: "Long.pdf",
    type: "Other",
    status: "Uploaded",
    pages: null,
    size: "1 KB",
    file: original.file,
  };
  await assert.rejects(inspectDocument(doc), /51 pages.*limit is 50/);
  assert.equal(await inspectDocument({ ...doc, file: (await originalPDF(2)).file }), 2);
});

test("long source indexes paginate rather than overflowing or dropping records", async () => {
  const documents: UploadedDocument[] = Array.from({ length: 60 }, (_, index) => ({
    id: `manual-${index}`,
    name: `Manual_source_${String(index).padStart(2, "0")}`,
    type: "Other",
    status: "Uploaded",
    pages: null,
    size: "Manual",
  }));
  const result = await createPack(packData(documents));
  assert.equal(result.manifest.length, 60);
  assert.ok(result.manifest.every((entry) => entry.kind === "manual"));
  assert.ok(result.pageCount > 8);
});
