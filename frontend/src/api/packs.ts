import { apiFetch } from "./client";

export type PreflightCheck = {
  key: string;
  title: string;
  passed: boolean;
  detail: string;
};

export type ApiPack = {
  id: string;
  case_id: string;
  version: number;
  sha256: string;
  manifest: Record<string, unknown>;
  rules_version: string;
  rate_table_version: string;
  generated_at: string;
};

export const preflightPackApi = (caseId: string) =>
  apiFetch<{ ready: boolean; checks: PreflightCheck[] }>(`/cases/${caseId}/packs/preflight`, {
    method: "POST",
  });

export const generatePackApi = (caseId: string) =>
  apiFetch<ApiPack>(`/cases/${caseId}/packs`, {
    method: "POST",
  });

export const getPackDownloadUrlApi = (packId: string) =>
  apiFetch<{ url: string; expires_in: number; sha256: string }>(`/packs/${packId}/download-url`);
