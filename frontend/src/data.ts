export type Route =
  | "cases"
  | "details"
  | "upload"
  | "review"
  | "timeline"
  | "readiness"
  | "payments"
  | "pack"
  | "settings";

export type CaseStatus = "Needs review" | "Ready" | "Draft";
export type Case = {
  id: string;
  buyer: string;
  initials: string;
  color: string;
  invoices: number;
  amount: number;
  status: CaseStatus;
  updated: string;
};

export const initialCases: Case[] = [
  {
    id: "DD-2026-001",
    buyer: "Meridian Retail Pvt. Ltd.",
    initials: "MR",
    color: "teal",
    invoices: 3,
    amount: 745000,
    status: "Needs review",
    updated: "Today, 10:42 am",
  },
  {
    id: "DD-2026-002",
    buyer: "Sunrise Textiles",
    initials: "ST",
    color: "blue",
    invoices: 2,
    amount: 480000,
    status: "Ready",
    updated: "Today, 9:15 am",
  },
  {
    id: "DD-2026-003",
    buyer: "Horizon Packaging",
    initials: "HP",
    color: "purple",
    invoices: 1,
    amount: 232500,
    status: "Draft",
    updated: "Yesterday",
  },
  {
    id: "DD-2026-004",
    buyer: "Blueleaf Interiors",
    initials: "BI",
    color: "sand",
    invoices: 2,
    amount: 185000,
    status: "Needs review",
    updated: "10 Mar 2026",
  },
  {
    id: "DD-2026-005",
    buyer: "Kavya Foods & Beverages",
    initials: "KF",
    color: "rose",
    invoices: 1,
    amount: 150000,
    status: "Ready",
    updated: "09 Mar 2026",
  },
  {
    id: "DD-2026-006",
    buyer: "Nexa Engineering Works",
    initials: "NE",
    color: "slate",
    invoices: 1,
    amount: 80000,
    status: "Needs review",
    updated: "08 Mar 2026",
  },
];

export type DocumentType = "PO" | "Invoice" | "Challan" | "Chat" | "Bank entry" | "Other";
export type FileStatus =
  | "Uploaded"
  | "Scanning"
  | "Classifying"
  | "Extracting"
  | "Needs review"
  | "Failed";
export type UploadedDocument = {
  id: string;
  name: string;
  size: string;
  pages: number | null;
  type: DocumentType;
  status: FileStatus;
  previewUrl?: string;
  mimeType?: string;
  file?: Blob;
  sample?: boolean;
  checked?: boolean;
  error?: string;
};

export const initialDocuments: UploadedDocument[] = [
  {
    id: "doc-1",
    sample: true,
    name: "Purchase_order_MR_042.pdf",
    size: "284 KB",
    pages: 2,
    type: "PO",
    status: "Uploaded",
  },
  {
    id: "doc-2",
    sample: true,
    name: "Invoice_SE_018.pdf",
    size: "196 KB",
    pages: 1,
    type: "Invoice",
    status: "Needs review",
  },
  {
    id: "doc-3",
    sample: true,
    name: "Delivery_challan_014.jpg",
    size: "1.2 MB",
    pages: 1,
    type: "Challan",
    status: "Uploaded",
  },
  {
    id: "doc-4",
    sample: true,
    name: "WhatsApp_conversation.pdf",
    size: "824 KB",
    pages: 3,
    type: "Chat",
    status: "Extracting",
  },
  {
    id: "doc-5",
    sample: true,
    name: "Bank_statement_March.pdf",
    size: "2.4 MB",
    pages: 4,
    type: "Bank entry",
    status: "Uploaded",
  },
  {
    id: "doc-6",
    sample: true,
    name: "Delivery_photo_blurred.jpg",
    size: "412 KB",
    pages: 1,
    type: "Other",
    status: "Failed",
  },
  {
    id: "doc-7",
    sample: true,
    name: "Payment_terms_email.png",
    size: "268 KB",
    pages: 1,
    type: "Other",
    status: "Uploaded",
  },
];

export type Fact = {
  id: string;
  label: string;
  value: string;
  confidence: number;
  confirmed: boolean;
  critical?: boolean;
  conflict?: boolean;
  note?: string;
  origin?: "extracted" | "manual";
  source: string;
  page: number;
  group: string;
};

export const initialFacts: Fact[] = [
  {
    id: "number",
    label: "Invoice number",
    value: "SE/25-26/018",
    confidence: 99,
    confirmed: true,
    source: "Invoice_SE_018.pdf",
    page: 1,
    group: "Invoice",
  },
  {
    id: "date",
    label: "Invoice date",
    value: "12 Jan 2026",
    confidence: 97,
    confirmed: false,
    critical: true,
    source: "Invoice_SE_018.pdf",
    page: 1,
    group: "Invoice",
  },
  {
    id: "amount",
    label: "Invoice amount",
    value: "₹3,45,000",
    confidence: 62,
    confirmed: false,
    critical: true,
    source: "Invoice_SE_018.pdf",
    page: 1,
    group: "Invoice",
  },
  {
    id: "buyer",
    label: "Buyer name",
    value: "Meridian Retail Pvt. Ltd.",
    confidence: 98,
    confirmed: true,
    source: "Invoice_SE_018.pdf",
    page: 1,
    group: "Invoice",
  },
  {
    id: "delivery",
    label: "Delivery date",
    value: "14 Jan 2026",
    confidence: 94,
    confirmed: false,
    critical: true,
    source: "Delivery_challan_014.jpg",
    page: 1,
    group: "Delivery challan",
  },
  {
    id: "terms",
    label: "Payment terms",
    value: "30 days / 45 days / 60 days",
    confidence: 88,
    confirmed: false,
    critical: true,
    conflict: true,
    source: "Purchase_order_MR_042.pdf",
    page: 2,
    group: "Purchase order",
  },
];

export type Source = { name: string; page?: number; field?: string };
export const money = (amount: number) =>
  `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(amount)}`;
export const disclaimer = "Informational evidence-preparation tool. Not legal advice.";
export const packDisclaimer =
  "This document is an informational evidence-preparation report. It does not constitute legal advice or guarantee recovery of any amount.";

export type OriginalManifestEntry = {
  id: string;
  name: string;
  kind: "original" | "sample" | "manual" | "unavailable";
  pages: number;
  firstPage?: number;
  lastPage?: number;
  hash?: string;
  reason?: string;
};

export type PackResult = {
  blob: Blob;
  hash: string;
  pageCount: number;
  manifest: OriginalManifestEntry[];
};

export type GeneratedPack = PackResult & {
  version: number;
  generatedAt: string;
};
export const reviewQuestions = [
  {
    id: "acceptance",
    title: "Written acceptance confirmation",
    question: "Do you have a written acknowledgement that the goods were accepted?",
    kind: "missing",
  },
  {
    id: "objection",
    title: "Resolution of buyer’s objection",
    question: "Is there a document recording how the delivery query was resolved?",
    kind: "missing",
  },
  {
    id: "udyam",
    title: "Udyam registration timing",
    question:
      "Your Udyam registration date is after the invoice date. A professional should check whether this matters.",
    kind: "review",
  },
  {
    id: "terms",
    title: "Payment terms and the 45-day limit",
    question:
      "An email mentions 60 days. Is that the agreed term? A professional should check the 45-day limit used in the illustrative calculation.",
    kind: "review",
  },
];
