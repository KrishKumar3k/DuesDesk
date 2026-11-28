import { apiFetch, isApiEnabled } from "./client";
import type { DocumentType, UploadedDocument } from "../data";

export type ApiDocument = {
  id: string;
  case_id: string;
  doc_type: string;
  s3_key: string;
  mime: string;
  pages: number | null;
  state: string;
  failure_code: string | null;
};

const toApiDocType = (t: DocumentType): string =>
  t === "Bank entry" ? "bank" : t.toLowerCase();

const fromApiDocType = (t: string): DocumentType => {
  if (t === "po") return "PO";
  if (t === "invoice") return "Invoice";
  if (t === "challan") return "Challan";
  if (t === "chat") return "Chat";
  if (t === "bank") return "Bank entry";
  return "Other";
};

export const mapApiState = (state: string): UploadedDocument["status"] => {
  switch (state) {
    case "UPLOADED":
      return "Scanning";
    case "SCANNED":
      return "Classifying";
    case "CLASSIFIED":
      return "Extracting";
    case "EXTRACTED":
    case "NEEDS_REVIEW":
      return "Needs review";
    case "CONFIRMED":
      return "Uploaded";
    case "REJECTED":
    case "FAILED_RETRYABLE":
    case "FAILED_MANUAL":
      return "Failed";
    default:
      return "Uploaded";
  }
};

export async function uploadCaseDocument(
  caseId: string,
  file: Blob,
  filename: string,
  docType: DocumentType,
  mime: string,
): Promise<ApiDocument> {
  const presigned = await apiFetch<{
    document: ApiDocument;
    upload_url: string;
    fields: Record<string, string>;
  }>(`/cases/${caseId}/documents/upload-url`, {
    method: "POST",
    body: JSON.stringify({
      filename,
      mime,
      size_bytes: file.size,
      doc_type: toApiDocType(docType),
    }),
  });

  const targetUrl = presigned.upload_url.startsWith("http")
    ? presigned.upload_url
    : `${(import.meta.env.VITE_API_BASE_URL as string).replace(/\/$/, "")}${presigned.upload_url}`;

  if (presigned.upload_url.includes("/local-upload/")) {
    await apiFetch(`/documents/local-upload/${presigned.fields.key}`, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": mime },
    });
  } else {
    const form = new FormData();
    Object.entries(presigned.fields).forEach(([k, v]) => form.append(k, v));
    form.append("file", file);
    const uploadRes = await fetch(targetUrl, { method: "POST", body: form });
    if (!uploadRes.ok) throw new Error("Upload to quarantine failed.");
  }

  return apiFetch<ApiDocument>(`/documents/${presigned.document.id}/process`, {
    method: "POST",
  });
}

export const listCaseDocuments = (caseId: string) =>
  apiFetch<ApiDocument[]>(`/cases/${caseId}/documents`);

export const retryCaseDocument = (docId: string) =>
  apiFetch<ApiDocument>(`/documents/${docId}/retry`, { method: "POST" });

export const toUploadedDocument = (doc: ApiDocument, existing?: UploadedDocument): UploadedDocument => ({
  id: doc.id,
  name: existing?.name ?? doc.s3_key.split("/").pop() ?? "Document",
  size: existing?.size ?? "—",
  pages: doc.pages,
  type: fromApiDocType(doc.doc_type),
  status: mapApiState(doc.state),
  error: doc.failure_code ? `Processing issue (${doc.failure_code})` : undefined,
  previewUrl: existing?.previewUrl,
  mimeType: doc.mime,
  checked: true,
});

export { isApiEnabled };
