import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  FileText,
  Info,
  Link2,
  LockKeyhole,
  ShieldCheck,
  X,
} from "lucide-react";
import { useWorkspace } from "../workspace";
import { readAmount } from "../calculations";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  icon?: ReactNode;
};

export function Button({
  variant = "primary",
  icon,
  children,
  className = "",
  ...props
}: ButtonProps) {
  return (
    <button type="button" className={`button button-${variant} ${className}`} {...props}>
      {icon}
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = "neutral",
  dot = false,
}: {
  children: ReactNode;
  tone?: "neutral" | "green" | "amber" | "red" | "teal" | "blue";
  dot?: boolean;
}) {
  return (
    <span className={`badge badge-${tone}`}>
      {dot && <span className="badge-dot" />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "Ready" || status === "Confirmed"
      ? "green"
      : status === "Needs review"
        ? "amber"
        : status === "Failed"
          ? "red"
          : ["Scanning", "Classifying", "Extracting"].includes(status)
            ? "blue"
            : "neutral";
  return (
    <Badge tone={tone} dot>
      {status}
    </Badge>
  );
}

export function Confidence({ value, confirmed = false }: { value: number; confirmed?: boolean }) {
  return (
    <span
      className={`confidence ${confirmed ? "confidence-confirmed" : value < 80 ? "confidence-low" : ""}`}
    >
      {confirmed ? (
        <Check size={11} />
      ) : (
        <span className="confidence-bars">
          <i />
          <i />
          <i />
        </span>
      )}
      {value}% {value < 80 ? "Low" : "High"}
    </span>
  );
}

export function SourceLink({
  name,
  page = 1,
  field,
  label = "View source",
}: {
  name: string;
  page?: number;
  field?: string;
  label?: string;
}) {
  const { setSource } = useWorkspace();
  return (
    <button type="button" className="source-link" onClick={() => setSource({ name, page, field })}>
      <Link2 size={12} />
      {label}
      <span className="sr-only">
        : {name}, page {page}
      </span>
    </button>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="heading-actions">{actions}</div>}
    </div>
  );
}

export function Notice({
  title,
  children,
  tone = "teal",
  icon,
}: {
  title?: string;
  children: ReactNode;
  tone?: "teal" | "amber" | "neutral" | "red";
  icon?: ReactNode;
}) {
  return (
    <div className={`notice notice-${tone}`}>
      {icon ?? <Info size={18} />}
      <div>
        {title && <strong>{title}</strong>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function Modal({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
  className = "",
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={subtitle ? descriptionId : undefined}
      className={`modal ${wide ? "modal-wide" : ""} ${className}`}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
    >
      <header className="modal-header">
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p id={descriptionId}>{subtitle}</p>}
        </div>
        <button className="icon-button" aria-label="Close dialog" onClick={onClose}>
          <X size={20} />
        </button>
      </header>
      <div className="modal-content">{children}</div>
    </dialog>
  );
}

export function Drawer({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <Modal title={title} onClose={onClose} className="drawer">
      {children}
    </Modal>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <FileText size={30} strokeWidth={1.5} />
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function SectionTitle({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
  required = false,
  className = "",
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  required?: boolean;
  className?: string;
}) {
  return (
    <label className={`field ${className}`}>
      <span className="field-label">
        {label}
        {required && <span className="required"> *</span>}
      </span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Select({ children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="select-wrap">
      <select {...props}>{children}</select>
      <ChevronDown size={15} />
    </span>
  );
}

export function FlowFooter({
  back,
  next,
  nextLabel = "Continue",
  disabled = false,
  note,
}: {
  back?: () => void;
  next: () => void;
  nextLabel?: string;
  disabled?: boolean;
  note?: string;
}) {
  return (
    <div className="flow-footer">
      <div>
        {back && (
          <Button variant="secondary" onClick={back} icon={<ArrowLeft size={16} />}>
            Back
          </Button>
        )}
      </div>
      <div className="flow-footer-right">
        {note && <span>{note}</span>}
        <Button onClick={next} disabled={disabled}>
          {nextLabel}
          <ArrowRight size={16} />
        </Button>
      </div>
    </div>
  );
}

export function PrivacyLine({ compact = false }: { compact?: boolean }) {
  const { retention } = useWorkspace();
  return (
    <div className="privacy-line">
      <LockKeyhole size={13} />
      <span>
        {compact
          ? "Your documents stay private and in your control."
          : `Files are encrypted and auto-deleted after ${retention} days.`}
      </span>
    </div>
  );
}

export function DocumentPaper({
  field = "amount",
  name = "Invoice_SE_018.pdf",
  page = 1,
}: {
  field?: string;
  name?: string;
  page?: number;
}) {
  const { sourceFacts, documents } = useWorkspace();
  const sourceValue = (id: string, fallback: string) =>
    sourceFacts.find((fact) => fact.id === id)?.value || fallback;
  const buyer = sourceValue("buyer", "Meridian Retail Pvt. Ltd.");
  const gross = readAmount(sourceValue("amount", "₹3,45,000"));
  const amount = (value: number) =>
    new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      value,
    );
  const subtotal = gross / 1.18;
  const firstLine = gross === 345000 ? 250000 : subtotal * 0.85;
  const isPO = name.toLowerCase().includes("purchase") || name.toLowerCase().includes("order");
  const isChallan = name.toLowerCase().includes("challan");
  const isBank = name.toLowerCase().includes("bank");
  const isEmail = name.toLowerCase().includes("email") || name.toLowerCase().includes("whatsapp");
  const mark = (id: string, children: ReactNode, aliases: string[] = []) => (
    <span
      className={
        field === id || aliases.includes(field) || field === "all" ? "document-highlight" : ""
      }
    >
      {children}
    </span>
  );
  return (
    <div className="document-paper">
      <div className="paper-letterhead">
        <div className="paper-logo">
          SE
          <span />
        </div>
        <div>
          <strong>{mark("supplier", "SHARMA ENTERPRISES")}</strong>
          <small>Precision parts. Reliable partnerships.</small>
        </div>
      </div>
      <p className="paper-address">
        42, Okhla Industrial Area, Phase II
        <br />
        New Delhi, Delhi 110020
        <br />
        GSTIN: {mark("supplier-gstin", "07AABCS1428J1Z8")}
      </p>
      <div className="paper-rule" />
      <div className="paper-title-row">
        <h3>
          {isPO
            ? "PURCHASE ORDER"
            : isChallan
              ? "DELIVERY CHALLAN"
              : isBank
                ? "ACCOUNT STATEMENT"
                : isEmail
                  ? "PAYMENT CORRESPONDENCE"
                  : "TAX INVOICE"}
        </h3>
        <span>SAMPLE COPY</span>
      </div>
      <div className="paper-meta">
        <div>
          <small>{isPO ? "BUYER" : "BILL TO"}</small>
          <strong>{mark("buyer", buyer)}</strong>
          <span>
            Plot 18, Sector 63, Noida
            <br />
            Uttar Pradesh 201301
            <br />
            GSTIN: {mark("buyer-gstin", "09AALCM6821F1Z4")}
          </span>
        </div>
        <div className="paper-invoice-details">
          <span>
            {isPO ? "PO number" : isChallan ? "Challan no." : "Invoice no."}
            <b>
              {mark(
                "number",
                isPO
                  ? "MR/PO/2026/042"
                  : isChallan
                    ? "DC/2026/014"
                    : sourceValue("number", "SE/25-26/018"),
                isPO ? ["po-number"] : isChallan ? ["challan-number"] : [],
              )}
            </b>
          </span>
          <span>
            Date
            <b>
              {mark(
                isChallan ? "delivery" : "date",
                isPO
                  ? "05 Jan 2026"
                  : isChallan
                    ? sourceValue("delivery", "14 Jan 2026")
                    : sourceValue("date", "12 Jan 2026"),
                isPO ? ["po-date"] : [],
              )}
            </b>
          </span>
          <span>
            Reference<b>PO/2026/042</b>
          </span>
        </div>
      </div>
      {isEmail ? (
        <div className="paper-email">
          <strong>Subject: Payment schedule — January supply</strong>
          <p>Dear Anita,</p>
          <p>
            Thank you for the delivery. Further to our discussion, could the payment term be
            extended to {mark("terms", "60 days")}?
          </p>
          <p>Please confirm if this works for you.</p>
          <p>
            Regards,
            <br />
            Accounts team
          </p>
        </div>
      ) : isBank ? (
        <table className="paper-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Transaction</th>
              <th>Credit (INR)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{mark("payment-date", "05 Mar 2026")}</td>
              <td>{mark("utr", "HDFC000263450918")}</td>
              <td>{mark("amount", "1,00,000.00", ["payment-amount", "HDFC000263450918"])}</td>
            </tr>
            <tr>
              <td>08 Mar 2026</td>
              <td>ICIC000671289034</td>
              <td>{mark("ICIC000671289034", "25,000.00")}</td>
            </tr>
            <tr>
              <td>10 Mar 2026</td>
              <td>SBIN000823410672</td>
              <td>{mark("SBIN000823410672", "15,000.00")}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <>
          <table className="paper-table">
            <thead>
              <tr>
                <th>DESCRIPTION</th>
                <th>QTY</th>
                <th>AMOUNT</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  Precision steel components
                  <br />
                  <small>HSN: 7326 · Batch SC-2026-01</small>
                </td>
                <td>500</td>
                <td>{amount(firstLine)}</td>
              </tr>
              <tr>
                <td>
                  Machined mounting brackets
                  <br />
                  <small>HSN: 8302 · Batch MB-2026-01</small>
                </td>
                <td>100</td>
                <td>{amount(subtotal - firstLine)}</td>
              </tr>
            </tbody>
          </table>
          <div className="paper-totals">
            <span>
              Subtotal<b>{amount(subtotal)}</b>
            </span>
            <span>
              IGST @ 18%<b>{mark("tax", amount(gross - subtotal))}</b>
            </span>
            <span className="paper-total">
              <span>Total ({mark("currency", "INR")})</span>
              <b>{mark("amount", amount(gross))}</b>
            </span>
          </div>
          <div className="paper-words">
            {gross === 345000
              ? "Amount in words: Three lakh forty-five thousand rupees only."
              : `Total: INR ${amount(gross)}. Sample source document.`}
          </div>
          <div className="paper-terms">
            <strong>Terms & conditions</strong>
            <p>
              1. Payment is due within {mark("terms", isPO ? "30 days" : "45 days")} of delivery.
            </p>
            <p>2. Please quote the invoice number with your payment.</p>
            {isChallan && (
              <>
                <p>Goods received on {mark("delivery", sourceValue("delivery", "14 Jan 2026"))}.</p>
                <p>Total quantity: {mark("quantity", "600 units")}.</p>
              </>
            )}
          </div>
        </>
      )}
      <div className="paper-signature">
        <div className="signature-line">A. Sharma</div>
        <span>
          For Sharma Enterprises
          <br />
          Authorised signatory
        </span>
      </div>
      <div className="paper-bottom">
        Sample document for prototype purposes{" "}
        <span>
          Page {page} of {documents.find((doc) => doc.name === name)?.pages ?? (isPO ? 2 : 1)}
        </span>
      </div>
    </div>
  );
}

export function SourceModal() {
  const { source, setSource, documents } = useWorkspace();
  if (!source) return null;
  const doc = documents.find((item) => item.name === source.name);
  return (
    <Modal
      title="Original document"
      subtitle={`${source.name} · Page ${source.page ?? 1}`}
      onClose={() => setSource(null)}
      wide
      className="source-modal"
    >
      <div className="source-notice">
        {doc?.sample && <span className="highlight-key" />}
        {doc?.sample
          ? "Selected value highlighted in the sample source"
          : doc?.file
            ? "Full original file · unchanged"
            : "Original not attached"}
        <Badge tone="neutral">{doc?.sample ? "Sample source" : "Source view"}</Badge>
      </div>
      <div className="source-paper-wrap">
        {doc?.previewUrl ? (
          doc.mimeType?.startsWith("image/") ? (
            <img src={doc.previewUrl} alt={doc.name} className="uploaded-source-image" />
          ) : (
            <iframe
              title={doc.name}
              src={`${doc.previewUrl}#page=${source.page ?? 1}`}
              className="uploaded-source-frame"
            />
          )
        ) : doc?.sample ? (
          <DocumentPaper name={source.name} page={source.page} field={source.field} />
        ) : (
          <EmptyState
            title="Not found in uploaded documents"
            description="This reference has no attached original in the current case. No replacement document has been generated or guessed."
          />
        )}
      </div>
      <div className="modal-actions">
        <span className="muted small">
          <ShieldCheck size={14} /> Original documents are never edited.
        </span>
        <Button variant="secondary" onClick={() => setSource(null)}>
          Back to workspace
        </Button>
      </div>
    </Modal>
  );
}

export function Toast() {
  const { toast, setToast } = useWorkspace();
  if (!toast) return null;
  return (
    <div className="toast" role="status">
      <CheckCircle2 size={19} />
      <span>{toast}</span>
      <button
        className="icon-button"
        aria-label="Dismiss notification"
        onClick={() => setToast("")}
      >
        <X size={16} />
      </button>
    </div>
  );
}

export function DownloadLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button className="text-button" onClick={onClick}>
      <ArrowDownToLine size={15} />
      {children}
    </button>
  );
}
