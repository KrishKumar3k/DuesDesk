import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Expand,
  FileText,
  Link2,
  Minus,
  Pencil,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import { useWorkspace } from "../workspace";
import { DocumentViewer } from "../components/DocumentViewer";
import { isApiEnabled } from "../api/client";
import {
  getPageImageUrlApi,
  listCaseFactsApi,
  listConflictsApi,
  resolveConflictApi,
  type ApiConflict,
} from "../api/evidence";
import {
  Badge,
  Button,
  Confidence,
  DocumentPaper,
  Field,
  FlowFooter,
  Modal,
  Notice,
  PageHeading,
  SourceLink,
} from "../components/ui";
import { money, type Fact } from "../data";
import { parseDate } from "../calculations";

export function FactReview() {
  const {
    facts,
    documents,
    supportingFacts,
    sampleMode,
    loadSamples,
    confirmFact,
    rejectFact,
    setFacts,
    currentCase,
    confirmedCount,
    factCount,
    allFactsConfirmed,
    navigate,
    notify,
    setSource,
  } = useWorkspace();
  const [selectedId, setSelectedId] = useState("amount");
  const selected = facts.find((fact) => fact.id === selectedId) ?? facts[0];
  const selectedDocument = documents.find((doc) => doc.name === selected.source);
  const [page, setPage] = useState(selected.page);
  const [zoom, setZoom] = useState(100);
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState<Fact | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editError, setEditError] = useState("");
  const [conflictOpen, setConflictOpen] = useState(false);
  const [resolution, setResolution] = useState("");
  const [manualDays, setManualDays] = useState("");
  const [note, setNote] = useState("");
  const [apiConflicts, setApiConflicts] = useState<ApiConflict[]>([]);
  const [remotePageUrl, setRemotePageUrl] = useState<string | undefined>(undefined);
  const [selectedBbox, setSelectedBbox] = useState<number[] | null>(null);

  useEffect(() => {
    if (!isApiEnabled() || !currentCase) return;
    listCaseFactsApi(currentCase.id)
      .then((remote) => {
        if (!remote.length) return;
        setFacts(
          remote
            .filter((item) => item.status !== "rejected")
            .map((item) => ({
              id: item.id,
              label: item.field.replace(/_/g, " "),
              value: item.value_raw ?? "",
              source: documents.find((d) => d.id === item.document_id)?.name ?? item.document_id,
              page: item.page_no,
              confidence: Math.round(Number(item.confidence) * 100),
              group: item.extractor.toUpperCase(),
              confirmed: item.status === "confirmed" || item.status === "edited",
              critical: true,
              origin: item.extractor === "manual" ? "manual" : "extracted",
            })),
        );
      })
      .catch(() => {});
    listConflictsApi(currentCase.id)
      .then(setApiConflicts)
      .catch(() => {});
  }, [currentCase, documents, setFacts]);

  useEffect(() => {
    if (!isApiEnabled() || !selectedDocument) {
      setRemotePageUrl(undefined);
      return;
    }
    getPageImageUrlApi(selectedDocument.id, page)
      .then((res) => setRemotePageUrl(res.url))
      .catch(() => setRemotePageUrl(undefined));
  }, [selectedDocument, page]);
  const visibleFacts = facts.filter(
    (fact) => filter === "all" || (filter === "pending" ? !fact.confirmed : fact.confirmed),
  );
  const groups = [...new Set(visibleFacts.map((fact) => fact.group))];

  const selectFact = (fact: Fact) => {
    setSelectedId(fact.id);
    setPage(fact.page);
  };
  const edit = (fact: Fact) => {
    selectFact(fact);
    setEditing(fact);
    setEditError("");
    setEditValue(
      fact.confidence < 80 && !fact.confirmed
        ? ""
        : fact.id === "amount"
          ? fact.value.replace(/[₹,]/g, "")
          : fact.value,
    );
    if (
      ["date", "delivery"].includes(fact.id) &&
      fact.value &&
      (fact.confirmed || fact.confidence >= 80)
    ) {
      const date = parseDate(fact.value);
      setEditValue(
        Number.isFinite(date.getTime())
          ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
          : "",
      );
    }
    if (fact.id === "terms") setEditValue(fact.value ? String(Number.parseInt(fact.value)) : "");
  };
  const saveEdit = () => {
    if (!editing || !editValue.trim()) {
      setEditError("Please enter the value shown in the original document.");
      return;
    }
    let value = editValue.trim();
    if (editing.id === "amount") {
      const numeric = Number(value.replace(/[₹,\s]/g, ""));
      if (!Number.isFinite(numeric) || numeric <= 0) {
        setEditError("Enter a valid amount greater than zero.");
        return;
      }
      value = money(numeric);
    } else if (editing.id === "terms") {
      const days = Number(value);
      if (!Number.isInteger(days) || days < 1 || days > 365) {
        setEditError("Enter the payment term as a whole number of days, from 1 to 365.");
        return;
      }
      value = `${days} days`;
    } else if (editing.id === "date" || editing.id === "delivery") {
      const date = new Date(`${value}T12:00:00`);
      if (!Number.isFinite(date.getTime())) {
        setEditError("Enter the date shown in the source document.");
        return;
      }
      value = date.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    }
    confirmFact(editing.id, value);
    setEditing(null);
    notify(`${editing.label} confirmed with your entry.`);
  };
  const resolveConflict = () => {
    const days = resolution === "manual" ? manualDays : resolution;
    if (!days || Number(days) < 1 || Number(days) > 365) return;
    const evidence =
      resolution === "30"
        ? { source: "Purchase_order_MR_042.pdf", page: 2, confidence: 99, group: "Purchase order" }
        : resolution === "45"
          ? { source: "Invoice_SE_018.pdf", page: 1, confidence: 97, group: "Invoice" }
          : resolution === "60"
            ? { source: "Payment_terms_email.png", page: 1, confidence: 91, group: "Payment email" }
            : { source: "", page: 1, confidence: 0, group: "Manually entered" };
    if (isApiEnabled() && apiConflicts[0]) {
      resolveConflictApi(apiConflicts[0].id, `${days} days`, note.trim() || undefined).catch(() => {});
    }
    confirmFact("terms", `${days} days`, note.trim(), evidence);
    setConflictOpen(false);
    notify(
      `Payment terms recorded as ${days} days${note.trim() ? ", with your note" : ""}. Review any legal implications in Readiness.`,
    );
  };

  return (
    <>
      <PageHeading
        title="Let’s get the facts right"
        description="Check each detail against the original. Your confirmation makes the difference."
        actions={
          <Button variant="secondary" onClick={() => navigate("timeline")}>
            View timeline
            <ArrowRight size={15} />
          </Button>
        }
      />
      {!sampleMode && (
        <Notice tone="neutral" title="Your entries, not a guess">
          Automatic extraction is simulated in this prototype. Enter the details from your uploaded
          originals, or{" "}
          <button className="text-button" onClick={loadSamples}>
            use labelled sample documents
            <ArrowRight size={12} />
          </button>
          . Missing values stay visible until you enter them.
        </Notice>
      )}
      <div className="review-progress card">
        <div className="review-progress-icon">
          <CheckCheck size={22} />
        </div>
        <div className="review-progress-text">
          <strong>
            {confirmedCount} <span>of {factCount} facts confirmed</span>
          </strong>
          <p>
            {allFactsConfirmed
              ? "All critical facts are confirmed. Your timeline is ready."
              : `${factCount - confirmedCount} important details still need your attention.`}
          </p>
        </div>
        <div className="review-progress-bar">
          <span>{Math.round((confirmedCount / factCount) * 100)}%</span>
          <div className="progress-track">
            <span style={{ width: `${(confirmedCount / factCount) * 100}%` }} />
          </div>
        </div>
        <Badge tone={allFactsConfirmed ? "green" : "amber"} dot>
          {allFactsConfirmed ? "All checked" : "Review in progress"}
        </Badge>
      </div>
      <div className="review-split">
        <section className="card facts-panel">
          <div className="facts-tabs">
            <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>
              All facts<span>{factCount}</span>
            </button>
            <button
              className={filter === "pending" ? "active" : ""}
              onClick={() => setFilter("pending")}
            >
              Needs attention<span>{factCount - confirmedCount}</span>
            </button>
            <button
              className={filter === "confirmed" ? "active" : ""}
              onClick={() => {
                setFilter("confirmed");
                setExpanded(true);
              }}
            >
              Confirmed<span>{confirmedCount}</span>
            </button>
          </div>
          {groups.map((group) => (
            <div className="fact-group" key={group}>
              <div className="fact-group-heading">
                <span className="file-icon small-file-icon">
                  <FileText size={16} />
                </span>
                <div>
                  <strong>{group}</strong>
                  <small>{facts.find((fact) => fact.group === group)?.source}</small>
                </div>
                <ChevronDown size={15} />
              </div>
              {visibleFacts
                .filter((fact) => fact.group === group)
                .map((fact) => (
                  <div
                    key={fact.id}
                    className={`fact-row ${fact.confirmed ? "fact-confirmed" : fact.conflict ? "fact-conflict" : fact.confidence < 80 ? "fact-low" : ""} ${selectedId === fact.id ? "fact-selected" : ""}`}
                  >
                    <div className="fact-main">
                      <div>
                        <span className="fact-label">
                          {fact.label}
                          {fact.critical && (
                            <span className="critical-dot" title="Critical field" />
                          )}
                        </span>
                        <strong className={`fact-value ${!fact.value ? "fact-value-missing" : ""}`}>
                          {fact.value || "Not found in uploaded documents"}
                        </strong>
                      </div>
                      {fact.origin === "manual" && fact.confirmed ? (
                        <Badge tone="green">Entered by you</Badge>
                      ) : !fact.value ? (
                        <Badge tone="amber">Needs entry</Badge>
                      ) : (
                        <Confidence value={fact.confidence} confirmed={fact.confirmed} />
                      )}
                    </div>
                    {!fact.confirmed && fact.confidence < 80 && (
                      <p className="fact-message">
                        <CircleAlert size={13} />
                        {fact.value
                          ? `The scan is unclear. Please re-enter this ${fact.id === "amount" ? "amount" : "value"}.`
                          : "Enter this detail from your original. We won’t fill in a missing value."}
                      </p>
                    )}
                    {fact.conflict && (
                      <p className="fact-message conflict-message">
                        <CircleAlert size={13} />
                        Three documents show different payment terms.
                      </p>
                    )}
                    <div className="fact-row-bottom">
                      <button className="source-link" onClick={() => selectFact(fact)}>
                        <Link2 size={12} />
                        {fact.source ? "View source" : "Source not attached"}
                        <ChevronRight size={11} />
                      </button>
                      <div className="fact-actions">
                        {fact.confirmed ? (
                          <>
                            <span className="confirmed-label">
                              <Check size={13} />
                              Confirmed
                            </span>
                            <button
                              className="icon-button small-icon-button"
                              aria-label={`Edit ${fact.label}`}
                              onClick={() => edit(fact)}
                            >
                              <Pencil size={13} />
                            </button>
                          </>
                        ) : fact.conflict ? (
                          <Button
                            variant="secondary"
                            className="resolve-button"
                            onClick={() => {
                              selectFact(fact);
                              setConflictOpen(true);
                            }}
                          >
                            Resolve difference
                            <ArrowRight size={13} />
                          </Button>
                        ) : fact.confidence < 80 ? (
                          <Button
                            variant="secondary"
                            className="reentry-button"
                            onClick={() => edit(fact)}
                            icon={<Pencil size={12} />}
                          >
                            {fact.value ? "Re-enter" : "Enter"}{" "}
                            {fact.id === "amount"
                              ? "amount"
                              : ["date", "delivery"].includes(fact.id)
                                ? "date"
                                : "value"}
                          </Button>
                        ) : (
                          <>
                            <button className="fact-edit" onClick={() => edit(fact)}>
                              <Pencil size={12} />
                              Edit
                            </button>
                            <button
                              className="fact-edit"
                              aria-label={`Reject ${fact.label}`}
                              onClick={() => rejectFact(fact.id)}
                            >
                              <X size={12} />
                              Reject
                            </button>
                            <Button
                              variant="secondary"
                              className="confirm-button"
                              icon={<Check size={13} />}
                              onClick={() => {
                                confirmFact(fact.id);
                                selectFact(fact);
                              }}
                            >
                              Confirm
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          ))}
          {filter !== "pending" && supportingFacts.length > 0 && (
            <>
              <button className="earlier-facts-toggle" onClick={() => setExpanded(!expanded)}>
                <span>
                  <CheckCircleIcon />
                  {supportingFacts.length} previously confirmed facts
                </span>
                {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>
              {expanded && (
                <div className="earlier-facts">
                  {supportingFacts.map(({ id, label, value, source, confidence }) => (
                    <div key={id} className="earlier-fact">
                      <div>
                        <span>{label}</span>
                        <strong>{value}</strong>
                      </div>
                      <div>
                        <Confidence value={confidence} confirmed />
                        <SourceLink name={source} field={id} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {filter === "pending" && !visibleFacts.length && (
            <div className="facts-complete">
              <CheckCheck size={34} />
              <h3>Every important detail, checked.</h3>
              <p>You’re ready to see the story in order.</p>
              <Button onClick={() => navigate("timeline")}>
                View timeline
                <ArrowRight size={15} />
              </Button>
            </div>
          )}
        </section>
        <aside className="document-viewer card">
          <div className="viewer-title">
            <span>
              <FileText size={16} />
              <strong>Original document</strong>
            </span>
            <button
              className="icon-button"
              aria-label="Expand original document"
              disabled={!selected.source}
              onClick={() => setSource({ name: selected.source, page, field: selected.id })}
            >
              <Expand size={15} />
            </button>
          </div>
          <div className="viewer-toolbar">
            <span title={selected.source}>
              {selected.source || "No original attached to this entry"}
            </span>
            <span>
              {selectedDocument
                ? `Page ${page}${selectedDocument.pages ? ` of ${selectedDocument.pages}` : ""}`
                : "Manual entry"}
            </span>
          </div>
          <div className="viewer-canvas">
            <div className="viewer-paper-inner">
              <DocumentViewer
                imageUrl={
                  remotePageUrl ??
                  (selectedDocument?.mimeType?.startsWith("image/")
                    ? selectedDocument.previewUrl
                    : undefined)
                }
                alt={selectedDocument?.name ?? selected.source}
                bbox={selectedBbox}
                zoom={zoom}
                fallback={
                  selectedDocument?.sample ? (
                    <DocumentPaper name={selected.source} field={selected.id} page={page} />
                  ) : selectedDocument?.previewUrl ? (
                    <iframe
                      title={selectedDocument.name}
                      src={`${selectedDocument.previewUrl}#page=${page}`}
                      className="uploaded-source-frame"
                    />
                  ) : (
                    <div className="viewer-no-source">
                      <FileText size={32} />
                      <h3>Not found in uploaded documents</h3>
                      <p>
                        This entry has no attached original. Add a document or record the limitation
                        in your pack.
                      </p>
                      <Button variant="secondary" onClick={() => navigate("upload")}>
                        Add a document
                        <Plus size={14} />
                      </Button>
                    </div>
                  )
                }
              />
            </div>
          </div>
          <div className="viewer-bottom">
            <div className="page-thumbnails">
              {Array.from(
                { length: selectedDocument?.pages ?? (selectedDocument ? 1 : 0) },
                (_, index) => (
                  <button
                    className={page === index + 1 ? "thumbnail-active" : ""}
                    key={index}
                    aria-label={`View page ${index + 1}`}
                    onClick={() => setPage(index + 1)}
                  >
                    <span className="thumbnail-paper">
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                    <small>{index + 1}</small>
                  </button>
                ),
              )}
            </div>
            <div className="viewer-zoom">
              <button
                className="icon-button"
                aria-label="Zoom out"
                disabled={zoom <= 50}
                onClick={() => setZoom(zoom - 25)}
              >
                <Minus size={14} />
              </button>
              <span>{zoom}%</span>
              <button
                className="icon-button"
                aria-label="Zoom in"
                disabled={zoom >= 200}
                onClick={() => setZoom(zoom + 25)}
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
          <div className="viewer-hint">
            <span className="highlight-key" />
            {selectedDocument?.sample
              ? "Selected value is highlighted in the sample source."
              : selectedDocument
                ? "Full original. Manual entries have no automatic highlight."
                : "No source is invented for a missing or manual entry."}
          </div>
        </aside>
      </div>
      <FlowFooter
        back={() => navigate("upload")}
        next={() => navigate("timeline")}
        nextLabel="Continue to timeline"
        disabled={!allFactsConfirmed}
        note={
          allFactsConfirmed
            ? "All critical facts are confirmed"
            : "Confirm all critical facts to continue"
        }
      />

      {editing && (
        <Modal
          title={
            editing.id === "amount" && editing.confidence < 80 && !editing.confirmed
              ? "Re-enter the invoice amount"
              : `Edit ${editing.label.toLowerCase()}`
          }
          subtitle="Read the value from the original document, then enter it below."
          onClose={() => setEditing(null)}
        >
          <div className="form-stack">
            <Notice
              tone={editing.confidence < 80 ? "amber" : "neutral"}
              title={
                editing.confidence < 80
                  ? "This needs a fresh pair of eyes"
                  : "Your entry will replace the extracted value"
              }
            >
              {editing.confidence < 80
                ? "This field needs manual entry. A tick isn’t enough — type the value from the original."
                : "Your edit is recorded as a manual confirmation in the pack."}
            </Notice>
            <div className="edit-source-line">
              <FileText size={15} />
              <span>
                {editing.source} · Page {editing.page}
              </span>
              {editing.source ? (
                <SourceLink name={editing.source} field={editing.id} />
              ) : (
                <Badge>No original attached</Badge>
              )}
            </div>
            <Field
              label={editing.id === "amount" ? "Invoice amount (INR)" : editing.label}
              required
            >
              <input
                autoFocus
                type={
                  ["date", "delivery"].includes(editing.id)
                    ? "date"
                    : editing.id === "terms"
                      ? "number"
                      : "text"
                }
                min={editing.id === "terms" ? 1 : undefined}
                max={editing.id === "terms" ? 365 : undefined}
                inputMode={editing.id === "amount" ? "decimal" : undefined}
                value={editValue}
                placeholder={
                  editing.id === "amount"
                    ? "Enter the amount from the original"
                    : "Enter the correct value"
                }
                onChange={(event) => {
                  setEditValue(event.target.value);
                  setEditError("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") saveEdit();
                }}
              />
              {editError && (
                <span className="field-error" role="alert">
                  {editError}
                </span>
              )}
            </Field>
          </div>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={saveEdit} icon={<Check size={15} />}>
              Save & confirm
            </Button>
          </div>
        </Modal>
      )}
      {conflictOpen && (
        <Modal
          title="These documents disagree"
          subtitle="Payment terms are different across three sources. Nothing is chosen for you."
          onClose={() => setConflictOpen(false)}
          wide
        >
          <div className="conflict-question">
            Which payment term should the evidence pack record?
          </div>
          <div className="conflict-options">
            {[
              {
                value: "30",
                title: "Purchase order",
                file: "Purchase_order_MR_042.pdf",
                page: 2,
                confidence: 99,
                detail: "“Payment within 30 days of delivery.”",
                note: "Original order terms",
              },
              {
                value: "45",
                title: "Invoice",
                file: "Invoice_SE_018.pdf",
                page: 1,
                confidence: 97,
                detail: "“Payment is due within 45 days of delivery.”",
                note: "Invoice terms",
              },
              {
                value: "60",
                title: "Payment email",
                file: "Payment_terms_email.png",
                page: 1,
                confidence: 91,
                detail: "“Could the payment term be extended to 60 days?”",
                note: "Extension requested · agreement not found",
              },
            ].map((option) => (
              <label
                className={`conflict-option ${resolution === option.value ? "conflict-option-selected" : ""}`}
                key={option.value}
              >
                <input
                  type="radio"
                  name="payment-terms"
                  value={option.value}
                  checked={resolution === option.value}
                  onChange={() => setResolution(option.value)}
                />
                <div>
                  <div className="conflict-option-title">
                    <strong>{option.title}</strong>
                    <Confidence value={option.confidence} />
                  </div>
                  <blockquote>{option.detail}</blockquote>
                  <div className="conflict-option-footer">
                    <span>{option.note}</span>
                    <SourceLink name={option.file} page={option.page} field="terms" />
                  </div>
                </div>
                <span className="days-value">
                  {option.value}
                  <small>days</small>
                </span>
              </label>
            ))}
          </div>
          <label
            className={`manual-resolution ${resolution === "manual" ? "manual-resolution-selected" : ""}`}
          >
            <input
              type="radio"
              name="payment-terms"
              checked={resolution === "manual"}
              onChange={() => setResolution("manual")}
            />
            <span>Enter a different term</span>
            {resolution === "manual" && (
              <input
                aria-label="Custom payment term in days"
                autoFocus
                type="number"
                min="1"
                max="365"
                value={manualDays}
                onChange={(event) => setManualDays(event.target.value)}
                placeholder="Days"
              />
            )}
          </label>
          <Field
            label="Add a note"
            hint="Optional. This decision and your note will be included in the pack."
          >
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Why did you choose this term? Add any context here."
              rows={2}
            />
          </Field>
          <Notice tone="amber">
            Choosing a value records your decision. It does not determine which term is legally
            enforceable. Any legal uncertainty stays visible in Readiness.
          </Notice>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setConflictOpen(false)}>
              Decide later
            </Button>
            <Button
              disabled={
                !resolution ||
                (resolution === "manual" &&
                  (!manualDays || Number(manualDays) < 1 || Number(manualDays) > 365))
              }
              onClick={resolveConflict}
            >
              Record my choice
              <Check size={15} />
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

function CheckCircleIcon() {
  return (
    <span className="small-confirmed-circle">
      <Check size={10} />
    </span>
  );
}
