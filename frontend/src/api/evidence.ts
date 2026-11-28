import { apiFetch } from "./client";

export type ApiFact = {
  id: string;
  case_id: string;
  document_id: string;
  page_no: number;
  field: string;
  value_raw: string | null;
  value_norm: string | null;
  bbox: number[] | null;
  confidence: string | number;
  extractor: string;
  status: string;
};

export type ApiConflictSource = {
  fact_id: string;
  document_id: string;
  doc_type: string;
  page_no: number;
  value_raw: string | null;
  value_norm: string | null;
};

export type ApiConflict = {
  id: string;
  case_id: string;
  field: string;
  sources: ApiConflictSource[];
  status: string;
  resolved_value: string | null;
  resolution_note: string | null;
};

export type ApiTimelineEvent = {
  event_date: string;
  event_type: string;
  title: string;
  description: string;
  document_id: string | null;
  page_no: number;
  fact_id: string | null;
  confirmed: boolean;
};

export const listCaseFactsApi = (caseId: string) =>
  apiFetch<ApiFact[]>(`/cases/${caseId}/facts`);

export const confirmFactApi = (factId: string, valueRaw?: string) =>
  apiFetch<ApiFact>(`/facts/${factId}/confirm`, {
    method: "POST",
    body: JSON.stringify(valueRaw ? { value_raw: valueRaw } : {}),
  });

export const editFactApi = (factId: string, valueRaw: string) =>
  apiFetch<ApiFact>(`/facts/${factId}`, {
    method: "PATCH",
    body: JSON.stringify({ value_raw: valueRaw }),
  });

export const rejectFactApi = (factId: string) =>
  apiFetch<ApiFact>(`/facts/${factId}/reject`, {
    method: "POST",
  });

export const listConflictsApi = (caseId: string) =>
  apiFetch<ApiConflict[]>(`/cases/${caseId}/conflicts`);

export const resolveConflictApi = (
  conflictId: string,
  resolvedValue: string,
  resolutionNote?: string,
) =>
  apiFetch<ApiConflict>(`/conflicts/${conflictId}/resolve`, {
    method: "POST",
    body: JSON.stringify({
      resolved_value: resolvedValue,
      ...(resolutionNote ? { resolution_note: resolutionNote } : {}),
    }),
  });

export const getCaseTimelineApi = (caseId: string) =>
  apiFetch<ApiTimelineEvent[]>(`/cases/${caseId}/timeline`);

export const getPageImageUrlApi = (documentId: string, pageNo: number) =>
  apiFetch<{ url: string; page_no: number; expires_in: number }>(
    `/documents/${documentId}/pages/${pageNo}/image`,
  );
