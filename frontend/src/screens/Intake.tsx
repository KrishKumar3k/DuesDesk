import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import {
  ArrowRight,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  CircleAlert,
  CloudUpload,
  FileCheck2,
  FileImage,
  FilePlus2,
  FileText,
  FolderOpen,
  Info,
  LoaderCircle,
  LockKeyhole,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useWorkspace } from "../workspace";
import {
  Badge,
  Button,
  Field,
  FlowFooter,
  Modal,
  Notice,
  PageHeading,
  PrivacyLine,
  SectionTitle,
  Select,
  SourceLink,
  StatusBadge,
} from "../components/ui";
import { money, type DocumentType, type UploadedDocument } from "../data";
import { documentMime, inspectDocument } from "../documents";
import { formatDate } from "../calculations";
import {
  isApiEnabled,
  listCaseDocuments,
  retryCaseDocument,
  toUploadedDocument,
  uploadCaseDocument,
} from "../api/documents";

export function CaseDetails() {
  const {
    currentCase,
    organisation,
    setOrganisation,
    createCase,
    setCases,
    buyerDetails,
    setBuyerDetails,
    navigate,
    notify,
  } = useWorkspace();
  const [buyer, setBuyer] = useState(currentCase?.buyer ?? "");
  const [gstin, setGstin] = useState(
    currentCase ? (buyerDetails[currentCase.id]?.gstin ?? "") : "",
  );
  const [address, setAddress] = useState(
    currentCase ? (buyerDetails[currentCase.id]?.address ?? "") : "",
  );
  const [udyam, setUdyam] = useState(organisation.udyam);
  const [category, setCategory] = useState(organisation.category);
  const [registration, setRegistration] = useState(organisation.registration);
  const [registeredAddress, setRegisteredAddress] = useState(organisation.address);
  const [certificate, setCertificate] = useState("");
  const certificateInput = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!buyer.trim()) return;
    setOrganisation((current) => ({
      ...current,
      udyam,
      category,
      registration,
      address: registeredAddress,
    }));
    if (currentCase) {
      setBuyerDetails((current) => ({ ...current, [currentCase.id]: { gstin, address } }));
      setCases((current) =>
        current.map((item) =>
          item.id === currentCase.id ? { ...item, buyer: buyer.trim() } : item,
        ),
      );
      navigate("upload");
      notify("Case details saved for this session.");
    } else {
      createCase(buyer.trim(), gstin, address);
    }
  };
  return (
    <>
      <PageHeading
        eyebrow={currentCase?.id ?? "A FRESH START"}
        title={currentCase ? "The details behind your case" : "Let’s set up your case"}
        description="Start with the buyer and your business. You can update these details later."
      />
      <form onSubmit={submit}>
        <div className="intake-layout">
          <div className="form-stack">
            <section className="card form-card">
              <SectionTitle
                title="Buyer details"
                subtitle="The business named on your invoice."
                right={
                  <span className="section-icon">
                    <Building2 size={20} />
                  </span>
                }
              />
              <div className="form-grid">
                <Field label="Buyer name" required className="span-2">
                  <input
                    required
                    pattern=".*\S.*"
                    autoComplete="organization"
                    placeholder="e.g. Meridian Retail Pvt. Ltd."
                    value={buyer}
                    onChange={(event) => setBuyer(event.target.value)}
                  />
                </Field>
                <Field
                  label="GSTIN"
                  hint="15-character GST identification number, if available."
                  className="span-2"
                >
                  <input
                    placeholder="e.g. 09AALCM6821F1Z4"
                    value={gstin}
                    pattern="[0-9A-Z]{15}"
                    maxLength={15}
                    onChange={(event) => setGstin(event.target.value.toUpperCase())}
                  />
                </Field>
                <Field label="Buyer address" className="span-2">
                  <textarea
                    rows={3}
                    placeholder="Street address, city, state and PIN code"
                    value={address}
                    onChange={(event) => setAddress(event.target.value)}
                  />
                </Field>
              </div>
            </section>
            <section className="card form-card">
              <SectionTitle
                title="Your Udyam details"
                subtitle="Use the details on your registration certificate."
                right={<Badge tone="teal">Your business</Badge>}
              />
              <div className="form-grid">
                <Field label="Udyam or Udyam Assist number" className="span-2">
                  <input
                    placeholder="UDYAM-XX-00-0000000"
                    value={udyam}
                    onChange={(event) => setUdyam(event.target.value.toUpperCase())}
                  />
                </Field>
                <Field label="Enterprise category">
                  <Select value={category} onChange={(event) => setCategory(event.target.value)}>
                    <option>Micro</option>
                    <option>Small</option>
                  </Select>
                </Field>
                <Field label="Registration date">
                  <input
                    type="date"
                    value={registration}
                    onChange={(event) => setRegistration(event.target.value)}
                  />
                </Field>
                <Field label="Registered address" className="span-2">
                  <textarea
                    rows={3}
                    value={registeredAddress}
                    onChange={(event) => setRegisteredAddress(event.target.value)}
                  />
                </Field>
              </div>
              <label className="field-label certificate-label">
                Registration certificate <span>Optional</span>
              </label>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                hidden
                ref={certificateInput}
                onChange={(event) => setCertificate(event.target.files?.[0]?.name ?? "")}
              />
              <button
                type="button"
                className="certificate-upload"
                onClick={() => certificateInput.current?.click()}
              >
                {certificate ? <FileCheck2 size={24} /> : <CloudUpload size={24} />}
                <span>
                  <strong>{certificate || "Add your Udyam certificate"}</strong>
                  <small>
                    {certificate
                      ? "Selected for this session · Click to replace"
                      : "PDF, JPG or PNG · Up to 20 MB"}
                  </small>
                </span>
                <Plus size={17} />
              </button>
              <Notice title="A detail worth checking" tone="amber">
                We don’t verify eligibility. We flag details a professional should check, such as
                registration date versus supply date.
              </Notice>
            </section>
          </div>
          <aside className="intake-aside">
            <div className="setup-guide">
              <div className="guide-folder">
                <FolderOpen size={30} strokeWidth={1.4} />
                <span>
                  <Check size={12} />
                </span>
              </div>
              <h2>A place for the whole story.</h2>
              <p>One case keeps a buyer’s invoices, documents and evidence together.</p>
              <div className="setup-guide-step">
                <span>1</span>
                <div>
                  <strong>Add the details</strong>
                  <p>Tell us who’s involved.</p>
                </div>
              </div>
              <div className="setup-guide-step">
                <span>2</span>
                <div>
                  <strong>Bring your documents</strong>
                  <p>Start with whatever you have.</p>
                </div>
              </div>
              <div className="setup-guide-step">
                <span>3</span>
                <div>
                  <strong>Check, then prepare</strong>
                  <p>You confirm the facts before anything goes into your pack.</p>
                </div>
              </div>
            </div>
            <div className="aside-note">
              <ShieldCheck size={19} />
              <p>We never contact the buyer or share your documents on your behalf.</p>
            </div>
          </aside>
        </div>
        <div className="flow-footer">
          <Button type="button" variant="secondary" onClick={() => navigate("cases")}>
            Cancel
          </Button>
          <div className="flow-footer-right">
            <span>Required fields are marked with *</span>
            <Button type="submit">
              {currentCase ? "Save & continue" : "Create case"}
              <ArrowRight size={16} />
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}

const types: DocumentType[] = ["PO", "Invoice", "Challan", "Chat", "Bank entry", "Other"];

export function UploadDocuments() {
  const { documents, setDocuments, currentCase, navigate, notify, loadSamples, setFacts } =
    useWorkspace();
  const [dragging, setDragging] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualAmount, setManualAmount] = useState("");
  const [manualDate, setManualDate] = useState("");
  const [manualDelivery, setManualDelivery] = useState("");
  const [manualTerms, setManualTerms] = useState("");
  const [manualSource, setManualSource] = useState("");
  const [manualPage, setManualPage] = useState(1);
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const successful = documents.filter((doc) => doc.status !== "Failed").length;
  const failed = documents.filter((doc) => doc.status === "Failed").length;

  useEffect(() => {
    if (isApiEnabled() && currentCase) {
      const hasInFlight = documents.some((doc) =>
        ["Scanning", "Classifying", "Extracting"].includes(doc.status),
      );
      if (!hasInFlight) return;
      const timer = setInterval(() => {
        listCaseDocuments(currentCase.id)
          .then((remote) => {
            setDocuments((current) =>
              remote.map((item) =>
                toUploadedDocument(
                  item,
                  current.find((d) => d.id === item.id),
                ),
              ),
            );
          })
          .catch(() => {});
      }, 1500);
      return () => clearInterval(timer);
    }

    if (!documents.some((doc) => ["Scanning", "Classifying", "Extracting"].includes(doc.status)))
      return;
    const timer = setTimeout(
      () =>
        setDocuments((current) =>
          current.map((doc) => {
            if (doc.file && !doc.checked) return doc;
            if (doc.status === "Scanning") return { ...doc, status: "Classifying" };
            if (doc.status === "Classifying") return { ...doc, status: "Extracting" };
            if (doc.status === "Extracting")
              return { ...doc, status: doc.previewUrl ? "Uploaded" : "Needs review" };
            return doc;
          }),
        ),
      1400,
    );
    return () => clearTimeout(timer);
  }, [documents, setDocuments, currentCase]);

  const updateStatus = (id: string, status: UploadedDocument["status"]) =>
    setDocuments((current) => current.map((doc) => (doc.id === id ? { ...doc, status } : doc)));
  const addFiles = (files: FileList | File[]) => {
    setError("");
    const accepted: UploadedDocument[] = [];
    for (const file of Array.from(files)) {
      if (!/\.(pdf|jpg|jpeg|png|webp)$/i.test(file.name)) {
        setError(`${file.name}: please choose a PDF, JPG, PNG or WebP file.`);
        continue;
      }
      if (file.size > 20 * 1024 * 1024) {
        setError(`${file.name} is over 20 MB. Please use a smaller file.`);
        continue;
      }
      accepted.push({
        id: `file-${crypto.randomUUID()}`,
        name: file.name,
        size:
          file.size >= 1024 * 1024
            ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
            : `${Math.max(1, Math.round(file.size / 1024))} KB`,
        pages: /\.pdf$/i.test(file.name) ? null : 1,
        type: /invoice/i.test(file.name)
          ? "Invoice"
          : /order|po_/i.test(file.name)
            ? "PO"
            : /challan/i.test(file.name)
              ? "Challan"
              : /bank/i.test(file.name)
                ? "Bank entry"
                : "Other",
        status: "Scanning",
        previewUrl: URL.createObjectURL(file),
        mimeType: documentMime(file.name, file.type),
        file,
        checked: false,
      });
    }
    if (accepted.length) {
      setDocuments((current) => [...current, ...accepted]);
      if (isApiEnabled() && currentCase) {
        accepted.forEach((doc) => {
          if (!doc.file) return;
          uploadCaseDocument(
            currentCase.id,
            doc.file,
            doc.name,
            doc.type,
            doc.mimeType ?? "application/pdf",
          )
            .then((remote) =>
              setDocuments((current) =>
                current.map((item) => (item.id === doc.id ? toUploadedDocument(remote, item) : item)),
              ),
            )
            .catch((err) =>
              setDocuments((current) =>
                current.map((item) =>
                  item.id === doc.id
                    ? {
                        ...item,
                        status: "Failed",
                        checked: true,
                        error: err instanceof Error ? err.message : "Upload failed.",
                      }
                    : item,
                ),
              ),
            );
        });
        notify(`${accepted.length} ${accepted.length === 1 ? "file" : "files"} uploaded for processing.`);
        return;
      }
      accepted.forEach((doc) => {
        inspectDocument(doc)
          .then((pages) =>
            setDocuments((current) =>
              current.map((item) =>
                item.id === doc.id ? { ...item, pages, checked: true } : item,
              ),
            ),
          )
          .catch((error) =>
            setDocuments((current) =>
              current.map((item) =>
                item.id === doc.id
                  ? {
                      ...item,
                      status: "Failed",
                      checked: true,
                      error:
                        error instanceof Error ? error.message : "This file could not be read.",
                    }
                  : item,
              ),
            ),
          );
      });
      notify(
        `${accepted.length} ${accepted.length === 1 ? "file added" : "files added"} to this session. Sample facts are used for the review demo.`,
      );
    }
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  };
  const retry = (id: string) => {
    const doc = documents.find((item) => item.id === id);
    if (!doc) return;
    setDocuments((current) =>
      current.map((item) =>
        item.id === id
          ? { ...item, status: "Scanning", error: undefined, checked: !item.file }
          : item,
      ),
    );
    if (isApiEnabled()) {
      retryCaseDocument(id)
        .then((remote) =>
          setDocuments((current) =>
            current.map((item) => (item.id === id ? toUploadedDocument(remote, item) : item)),
          ),
        )
        .catch((err) =>
          setDocuments((current) =>
            current.map((item) =>
              item.id === id
                ? {
                    ...item,
                    status: "Failed",
                    checked: true,
                    error: err instanceof Error ? err.message : "Retry failed.",
                  }
                : item,
            ),
          ),
        );
      notify("Retrying document processing. Your other documents are unaffected.");
      return;
    }
    if (doc.file)
      inspectDocument(doc)
        .then((pages) =>
          setDocuments((current) =>
            current.map((item) => (item.id === id ? { ...item, pages, checked: true } : item)),
          ),
        )
        .catch((error) =>
          setDocuments((current) =>
            current.map((item) =>
              item.id === id
                ? {
                    ...item,
                    status: "Failed",
                    checked: true,
                    error: error instanceof Error ? error.message : "This file could not be read.",
                  }
                : item,
            ),
          ),
        );
    notify("Retrying the sample file. Your other documents are unaffected.");
  };
  const addManual = (event: FormEvent) => {
    event.preventDefault();
    const attached = documents.find((doc) => doc.id === manualSource);
    if (!attached)
      setDocuments((current) => [
        ...current,
        {
          id: `manual-${crypto.randomUUID()}`,
          name: `Manual entry — ${manualName}`,
          size: "Manual",
          pages: null,
          type: "Invoice",
          status: "Uploaded",
        },
      ]);
    const entered: Record<string, string> = {
      number: manualName.trim(),
      amount: money(Number(manualAmount)),
      ...(manualDate ? { date: formatDate(new Date(`${manualDate}T12:00:00`)) } : {}),
      ...(manualDelivery ? { delivery: formatDate(new Date(`${manualDelivery}T12:00:00`)) } : {}),
      ...(manualTerms ? { terms: `${Number(manualTerms)} days` } : {}),
    };
    setFacts((current) =>
      current.map((fact) =>
        entered[fact.id]
          ? {
              ...fact,
              value: entered[fact.id],
              confirmed: true,
              conflict: false,
              origin: "manual",
              source: attached?.name ?? "",
              page: attached ? manualPage : 1,
            }
          : fact,
      ),
    );
    setManualOpen(false);
    setManualName("");
    setManualAmount("");
    setManualDate("");
    setManualDelivery("");
    setManualTerms("");
    setManualSource("");
    setManualPage(1);
    notify("Manual invoice details added and marked as entered by you.");
  };

  return (
    <>
      <PageHeading
        eyebrow={currentCase?.id ?? "YOUR DOCUMENTS"}
        title="Bring your documents together"
        description="Messy scans, phone photos, or a neat PDF. Start with what you have."
        actions={
          <Button variant="secondary" onClick={loadSamples} icon={<FolderOpen size={16} />}>
            Use sample documents
          </Button>
        }
      />
      <div className="upload-layout">
        <div className="upload-main">
          <section
            className={`dropzone ${dragging ? "dropzone-active" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <div className="upload-cloud">
              <CloudUpload size={29} strokeWidth={1.5} />
            </div>
            <h2>
              {dragging ? "Drop them here. We’ll take it from here." : "Drop your documents here"}
            </h2>
            <p>or choose files from your device</p>
            <div className="upload-actions">
              <Button onClick={() => inputRef.current?.click()} icon={<Plus size={16} />}>
                Browse files
              </Button>
              <Button
                className="take-photo"
                variant="secondary"
                onClick={() => cameraRef.current?.click()}
                icon={<Camera size={17} />}
              >
                Take photo
              </Button>
            </div>
            <span className="upload-limits">
              PDF, JPG, PNG or WebP · 20 MB per file · Up to 50 pages per PDF
            </span>
            <input
              ref={inputRef}
              hidden
              multiple
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              onChange={(event) => {
                if (event.target.files) addFiles(event.target.files);
                event.target.value = "";
              }}
            />
            <input
              ref={cameraRef}
              hidden
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(event) => {
                if (event.target.files) addFiles(event.target.files);
              }}
            />
          </section>
          <PrivacyLine />
          <div className="prototype-note">
            <Info size={12} />
            Prototype: selected files stay in this browser session and are not analysed.
          </div>
          {error && (
            <div className="inline-error" role="alert">
              <CircleAlert size={16} />
              {error}
              <button
                className="icon-button"
                onClick={() => setError("")}
                aria-label="Dismiss error"
              >
                <X size={15} />
              </button>
            </div>
          )}
          <section className="card documents-card">
            <SectionTitle
              title={`Your documents${documents.length ? ` (${documents.length})` : ""}`}
              subtitle={
                documents.length
                  ? "Check the document type. You can change it if needed."
                  : "Your files will appear here, ready to organise."
              }
              right={
                <button className="text-button" onClick={() => setManualOpen(true)}>
                  <FilePlus2 size={15} />
                  Enter manually
                </button>
              }
            />
            {documents.length ? (
              <div className="document-list">
                {documents.map((doc) => (
                  <div
                    className={`document-item ${doc.status === "Failed" ? "document-item-failed" : ""}`}
                    key={doc.id}
                  >
                    <div className="document-item-row">
                      <span
                        className={`file-icon ${doc.status === "Failed" ? "file-icon-error" : doc.mimeType?.startsWith("image/") || /\.(jpg|png)$/i.test(doc.name) ? "file-icon-image" : ""}`}
                      >
                        {/\.(jpg|png)$/i.test(doc.name) ? (
                          <FileImage size={21} strokeWidth={1.5} />
                        ) : (
                          <FileText size={21} strokeWidth={1.5} />
                        )}
                      </span>
                      <div className="file-info">
                        <strong title={doc.name}>{doc.name}</strong>
                        <span>
                          {doc.size}
                          <i />
                          {doc.previewUrl
                            ? "Page count not checked"
                            : `${doc.pages} ${doc.pages === 1 ? "page" : "pages"}`}
                        </span>
                      </div>
                      <span className="document-type-select">
                        <select
                          aria-label={`Document type for ${doc.name}`}
                          value={doc.type}
                          onChange={(event) =>
                            setDocuments((current) =>
                              current.map((item) =>
                                item.id === doc.id
                                  ? { ...item, type: event.target.value as DocumentType }
                                  : item,
                              ),
                            )
                          }
                        >
                          {types.map((type) => (
                            <option key={type}>{type}</option>
                          ))}
                        </select>
                      </span>
                      <div className="file-status">
                        {["Scanning", "Classifying", "Extracting"].includes(doc.status) && (
                          <LoaderCircle size={13} className="spin" />
                        )}
                        <StatusBadge status={doc.status} />
                      </div>
                      <button
                        className="icon-button delete-file"
                        aria-label={`Remove ${doc.name}`}
                        onClick={() => {
                          if (doc.previewUrl) URL.revokeObjectURL(doc.previewUrl);
                          setDocuments((current) => current.filter((item) => item.id !== doc.id));
                        }}
                      >
                        <X size={15} />
                      </button>
                    </div>
                    {doc.status === "Failed" ? (
                      <div className="failed-file-message">
                        <span>
                          <CircleAlert size={13} />
                          {doc.error ||
                            "We couldn’t read this file. Your other files are unaffected."}
                        </span>
                        <button onClick={() => retry(doc.id)}>
                          <RefreshCw size={12} />
                          Retry
                        </button>
                        <button onClick={() => setManualOpen(true)}>Enter manually</button>
                      </div>
                    ) : (
                      <div className="file-source-row">
                        <SourceLink name={doc.name} field="all" label="Preview document" />
                        {doc.status === "Needs review" && (
                          <span>Some details need a closer look.</span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="documents-empty">
                <FilesIllustration />
                <h3>A home for every piece of evidence.</h3>
                <p>Add your documents above, or use the samples to explore the review process.</p>
                <button className="text-button" onClick={loadSamples}>
                  Try sample documents
                  <ArrowRight size={14} />
                </button>
              </div>
            )}
          </section>
          {failed > 0 && (
            <Notice
              tone="amber"
              title={
                failed === 1 ? "One file needs another try" : `${failed} files need another try`
              }
            >
              That won’t hold you up. Continue with your other {successful} documents, or retry the
              file whenever you’re ready.
            </Notice>
          )}
        </div>
        <aside className="upload-aside">
          <div className="card upload-guide">
            <div className="guide-icon">
              <FilesIllustration small />
            </div>
            <h2>
              Small pieces.
              <br />A more complete picture.
            </h2>
            <p>These documents help connect the dots. It’s okay if you don’t have them all.</p>
            <ul>
              {[
                { type: "Purchase orders", detail: "What was agreed" },
                { type: "Invoices", detail: "What was billed" },
                { type: "Delivery challans", detail: "What was delivered" },
                { type: "Chats & emails", detail: "What was discussed" },
                { type: "Bank records", detail: "What was paid" },
              ].map((item, index) => (
                <li key={item.type}>
                  <span className="guide-list-check">{index + 1}</span>
                  <div>
                    <strong>{item.type}</strong>
                    <small>{item.detail}</small>
                  </div>
                </li>
              ))}
            </ul>
            <div className="guide-bottom-note">
              <ShieldCheck size={16} />
              Original files are always kept unchanged.
            </div>
          </div>
          <div className="aside-note">
            <Info size={18} />
            <p>No document is treated as the truth until you confirm its facts.</p>
          </div>
        </aside>
      </div>
      <FlowFooter
        back={() => navigate("details")}
        next={() => navigate("review")}
        nextLabel="Review extracted facts"
        disabled={!successful}
        note={
          successful ? `${successful} documents available to review` : "Add a document to continue"
        }
      />
      {manualOpen && (
        <Modal
          title="Enter invoice details manually"
          subtitle="Use the original invoice. These values will be marked as entered by you."
          onClose={() => setManualOpen(false)}
        >
          <form onSubmit={addManual}>
            <div className="form-stack">
              <Field label="Invoice number" required>
                <input
                  required
                  placeholder="e.g. SE/25-26/018"
                  value={manualName}
                  onChange={(event) => setManualName(event.target.value)}
                />
              </Field>
              <Field
                label="Invoice amount (INR)"
                required
                hint="Re-enter the full amount from the original invoice."
              >
                <input
                  required
                  type="number"
                  min="1"
                  step=".01"
                  placeholder="345000"
                  value={manualAmount}
                  onChange={(event) => setManualAmount(event.target.value)}
                />
              </Field>
              <div className="form-grid">
                <Field label="Invoice date" hint="Optional now; you must enter it before export.">
                  <input
                    type="date"
                    value={manualDate}
                    onChange={(event) => setManualDate(event.target.value)}
                  />
                </Field>
                <Field label="Delivery date" hint="Use the date recorded in the original.">
                  <input
                    type="date"
                    value={manualDelivery}
                    onChange={(event) => setManualDelivery(event.target.value)}
                  />
                </Field>
                <Field
                  label="Payment term (days)"
                  className="span-2"
                  hint="Leave blank if the sources disagree. Do not choose a term you cannot confirm."
                >
                  <input
                    type="number"
                    min="1"
                    max="365"
                    step="1"
                    value={manualTerms}
                    onChange={(event) => setManualTerms(event.target.value)}
                    placeholder="e.g. 30"
                  />
                </Field>
                <Field
                  label="Original document"
                  className="span-2"
                  hint="If no original is attached, that limitation stays in your pack."
                >
                  <Select
                    value={manualSource}
                    onChange={(event) => {
                      setManualSource(event.target.value);
                      setManualPage(1);
                    }}
                  >
                    <option value="">No original attached</option>
                    {documents
                      .filter((doc) => doc.status !== "Failed" && (doc.file || doc.sample))
                      .map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.name}
                        </option>
                      ))}
                  </Select>
                </Field>
                {manualSource && (
                  <Field label="Source page">
                    <input
                      type="number"
                      required
                      min="1"
                      max={documents.find((doc) => doc.id === manualSource)?.pages ?? 50}
                      value={manualPage}
                      onChange={(event) => setManualPage(Number(event.target.value))}
                    />
                  </Field>
                )}
              </div>
              <Notice tone="neutral">
                Manual entries are included in the evidence index with a note that they were entered
                by you, not extracted.
              </Notice>
            </div>
            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={() => setManualOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">
                Save details
                <Check size={16} />
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function FilesIllustration({ small = false }: { small?: boolean }) {
  return (
    <div
      className={`files-line-illustration ${small ? "files-line-small" : ""}`}
      aria-hidden="true"
    >
      <FileText size={small ? 31 : 39} strokeWidth={1.1} />
      <span>
        <Check size={small ? 10 : 13} />
      </span>
    </div>
  );
}
