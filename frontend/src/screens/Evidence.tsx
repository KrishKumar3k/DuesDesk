import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Banknote,
  CalendarDays,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  ClipboardCopy,
  Clock3,
  FileCheck2,
  FileText,
  HelpCircle,
  Info,
  Link2,
  ListChecks,
  Plus,
  ReceiptIndianRupee,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  UserRoundCheck,
  X,
} from "lucide-react";
import { useWorkspace } from "../workspace";
import {
  Badge,
  Button,
  Confidence,
  Drawer,
  EmptyState,
  Field,
  FlowFooter,
  Modal,
  Notice,
  PageHeading,
  SectionTitle,
  Select,
  SourceLink,
} from "../components/ui";
import { money, reviewQuestions } from "../data";
import { asOfDate, calculateInterest, formatDate, parseDate } from "../calculations";
import { getReviewQuestions } from "../case-session";
import { isApiEnabled } from "../api/client";
import { getCaseTimelineApi, type ApiTimelineEvent } from "../api/evidence";

export function Timeline() {
  const {
    navigate,
    facts,
    sampleMode,
    payments,
    reviewed,
    principal,
    allFactsConfirmed,
    currentCase,
  } = useWorkspace();
  const [apiEvents, setApiEvents] = useState<ApiTimelineEvent[] | null>(null);

  useEffect(() => {
    if (!isApiEnabled() || !currentCase) {
      setApiEvents(null);
      return;
    }
    getCaseTimelineApi(currentCase.id)
      .then(setApiEvents)
      .catch(() => setApiEvents(null));
  }, [currentCase]);
  const calculation = calculateInterest(facts, payments, reviewed);
  const fact = (id: string) => facts.find((item) => item.id === id)!;
  const received = payments
    .filter((payment) => payment.assigned)
    .reduce((sum, payment) => sum + payment.amount, 0);
  const rawEvents = [
    {
      date: "05 Jan 2026",
      title: "Purchase order issued",
      description: "Order MR/PO/2026/042 records the agreed goods and quantity.",
      source: "Purchase_order_MR_042.pdf",
      confidence: 99,
      confirmed: true,
      field: "date",
      gap: "7 days",
      icon: FileText,
    },
    {
      date: fact("date").value,
      title: "Invoice raised",
      description: `Invoice ${fact("number").value} · ${fact("amount").value}`,
      source: fact("date").source,
      confidence: fact("date").confidence,
      confirmed: fact("date").confirmed,
      field: "date",
      gap: "2 days",
      icon: ReceiptIndianRupee,
    },
    {
      date: fact("delivery").value,
      title: "Goods delivered",
      description: sampleMode
        ? "Delivery challan DC/2026/014 records receipt of 600 units."
        : "Delivery date recorded from the details you entered.",
      source: fact("delivery").source,
      confidence: fact("delivery").confidence,
      confirmed: fact("delivery").confirmed,
      field: "delivery",
      gap: "",
      icon: FileCheck2,
    },
    {
      date: calculation.dueDate ? formatDate(calculation.dueDate) : "Needs your review",
      title: "Payment due",
      description: calculation.ready
        ? `Based on delivery date + ${calculation.termsCapped ? "45 days (reviewed calculation cap)" : fact("terms").value}.`
        : "Confirm the delivery date and resolve the payment terms before a due date is calculated.",
      source: fact("terms").source,
      confidence: 88,
      confirmed: calculation.ready,
      field: "terms",
      gap: "",
      icon: CalendarDays,
    },
    ...payments
      .filter((payment) => payment.assigned)
      .sort((a, b) => parseDate(a.date).getTime() - parseDate(b.date).getTime())
      .map((payment) => ({
        date: payment.date,
        title: `Payment received · ${payment.date}`,
        description: `${money(payment.amount)} assigned to this invoice · reference ${payment.utr}`,
        source: ["payment-1", "payment-2", "payment-3"].includes(payment.id)
          ? "Bank_statement_March.pdf"
          : "",
        confidence: 98,
        confirmed: true,
        field: payment.utr,
        gap: "",
        icon: Banknote,
      })),
    {
      date: "12 Mar 2026",
      title: "Today",
      description: `${money(principal)} principal remains outstanding.`,
      source: "",
      confidence: 100,
      confirmed: true,
      field: "",
      gap: "",
      icon: Clock3,
    },
  ];
  const datedEvents = rawEvents.filter(
    (event) =>
      (event.title !== "Purchase order issued" || sampleMode) &&
      (event.title !== "Goods delivered" || event.date),
  );
  const events = datedEvents.map((event, index) => {
    const related =
      event.title === "Invoice raised"
        ? fact("date")
        : event.title === "Goods delivered"
          ? fact("delivery")
          : event.title === "Payment due"
            ? fact("terms")
            : undefined;
    const next = datedEvents[index + 1];
    const days = next
      ? Math.round((parseDate(next.date).getTime() - parseDate(event.date).getTime()) / 86400000)
      : NaN;
    return {
      ...event,
      page: related?.page ?? 1,
      manual: related?.origin === "manual",
      gap: Number.isFinite(days) && days >= 0 ? `${days} ${days === 1 ? "day" : "days"}` : "",
    };
  });
  if (apiEvents && apiEvents.length > 0) {
    return (
      <>
        <PageHeading
          title="The story, in order"
          description="A source-linked timeline derived from your uploaded documents."
        />
        <div className="timeline-layout">
          <section className="card timeline-card">
            <SectionTitle title="Case timeline" subtitle="Events ordered chronologically with source links." />
            <div className="timeline-events">
              {apiEvents.map((ev, index) => (
                <div className="timeline-event" key={`${ev.event_type}-${index}`}>
                  <div className="event-date">{ev.event_date}</div>
                  <div className={`event-node ${ev.confirmed ? "event-confirmed" : "event-pending"}`}>
                    <CalendarDays size={16} />
                  </div>
                  <div className="event-content">
                    <div className="event-title">
                      <h3>{ev.title}</h3>
                      <Badge tone={ev.confirmed ? "green" : "amber"}>
                        {ev.confirmed ? "Confirmed" : "Needs review"}
                      </Badge>
                    </div>
                    <p>{ev.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </>
    );
  }
  if (!fact("date").value || !fact("amount").value)
    return (
      <>
        <PageHeading
          title="The story, in order"
          description="A reliable timeline starts with dates and amounts you can confirm."
        />
        <EmptyState
          title="Let’s put the first facts in place."
          description="The invoice date and amount are not found in uploaded documents. Enter them from your original, or explore the labelled sample documents."
          action={
            <Button onClick={() => navigate("review")}>
              Review the facts
              <ArrowRight size={15} />
            </Button>
          }
        />
      </>
    );
  return (
    <>
      <PageHeading
        title="The story, in order"
        description="A source-linked timeline of what happened, and what still needs a closer look."
        actions={
          <Select aria-label="Invoice timeline">
            <option>Invoice {fact("number").value || "not yet recorded"}</option>
          </Select>
        }
      />
      <div className="summary-strip card">
        <div>
          <span>Invoice amount</span>
          <strong>{fact("amount").value}</strong>
        </div>
        <div>
          <span>Payments received</span>
          <strong className="text-green">{money(received)}</strong>
        </div>
        <div>
          <span>Principal outstanding</span>
          <strong>{principal < 0 ? "Needs your review" : money(principal)}</strong>
        </div>
        <div>
          <span>Days since payment due</span>
          <strong>
            {calculation.dueDate
              ? Math.max(
                  0,
                  Math.round((asOfDate.getTime() - calculation.dueDate.getTime()) / 86400000),
                )
              : "—"}
            <small>{calculation.dueDate ? "days" : "Awaiting confirmation"}</small>
          </strong>
        </div>
      </div>
      <div className="timeline-layout">
        <section className="card timeline-card">
          <SectionTitle
            title="Invoice timeline"
            subtitle="Dates from your documents, checked by you."
            right={
              <Badge tone={allFactsConfirmed ? "green" : "amber"} dot>
                {allFactsConfirmed ? "Facts confirmed" : "Review in progress"}
              </Badge>
            }
          />
          <div className="timeline-events">
            {events.map((event, index) => (
              <div
                className={`timeline-event ${index === events.length - 1 ? "timeline-today" : ""}`}
                key={`${event.title}-${index}`}
              >
                <div className="event-date">{event.date}</div>
                <div
                  className={`event-node ${event.confirmed ? "event-confirmed" : "event-pending"}`}
                >
                  <event.icon size={16} />
                </div>
                <div className="event-content">
                  <div className="event-title">
                    <h3>{event.title}</h3>
                    {event.confirmed ? (
                      <span className="confirmed-label">
                        <Check size={12} />
                        {event.source
                          ? "Confirmed"
                          : event.title === "Today"
                            ? "As of today"
                            : "Entered by you"}
                      </span>
                    ) : (
                      <Badge tone="amber">Needs review</Badge>
                    )}
                  </div>
                  <p>{event.description}</p>
                  {event.source && (
                    <div className="event-source">
                      <SourceLink
                        name={event.source}
                        page={event.page}
                        field={event.field}
                        label={event.source}
                      />
                      {event.manual ? (
                        <Badge>Entered by you</Badge>
                      ) : (
                        <Confidence value={event.confidence} confirmed={event.confirmed} />
                      )}
                    </div>
                  )}
                  {event.title === "Goods delivered" && (
                    <div className="timeline-gap-notice">
                      <CircleAlert size={15} />
                      <div>
                        <strong>Acceptance or objection record</strong>
                        <span>Not found in uploaded documents</span>
                        <button className="text-button" onClick={() => navigate("readiness")}>
                          See what’s missing
                          <ArrowRight size={12} />
                        </button>
                      </div>
                    </div>
                  )}
                  {event.gap && <div className="event-day-gap">{event.gap}</div>}
                </div>
              </div>
            ))}
          </div>
        </section>
        <aside>
          <div className="timeline-guide">
            <div className="round-feature-icon">
              <ListChecks size={25} strokeWidth={1.5} />
            </div>
            <h2>A timeline is only as clear as its sources.</h2>
            <p>
              Every event links to the document behind it. Missing dates stay visible — we never
              fill in the blanks.
            </p>
            <div className="timeline-legend">
              <span>
                <i className="legend-dot green" />
                Confirmed by you
              </span>
              <span>
                <i className="legend-dot amber" />
                Needs your review
              </span>
              <span>
                <i className="legend-dot neutral" />
                Not found in documents
              </span>
            </div>
          </div>
          <Notice tone="neutral">
            This timeline records the evidence you’ve provided. It does not establish liability or
            legal conclusions.
          </Notice>
        </aside>
      </div>
      <FlowFooter
        back={() => navigate("review")}
        next={() => navigate("readiness")}
        nextLabel="Check readiness"
      />
    </>
  );
}

export function Readiness() {
  const {
    navigate,
    reviewed,
    setReviewed,
    allReviewed,
    allFactsConfirmed,
    notify,
    facts,
    organisation,
    documents,
  } = useWorkspace();
  const questions = getReviewQuestions(facts, organisation.registration);
  const [question, setQuestion] = useState<(typeof reviewQuestions)[number] | null>(null);
  const [professionalNote, setProfessionalNote] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const complete = Object.keys(reviewed).length;
  const openQuestion = (item: (typeof reviewQuestions)[number]) => {
    setQuestion(item);
    setProfessionalNote(reviewed[item.id] ?? "");
    setAcknowledged(false);
  };
  const markUnavailable = (id: string) => {
    const item = questions.find((question) => question.id === id);
    if (item?.kind === "review") {
      openQuestion(item);
      setProfessionalNote(
        "Supporting material not available. Keep this uncertainty visible and recommend a professional check.",
      );
      return;
    }
    setReviewed((current) => ({
      ...current,
      [id]: "Not available — included as a limitation in the pack",
    }));
    notify("Recorded as not available. This limitation stays visible in the pack.");
  };
  const copyQuestion = async () => {
    if (!question) return;
    try {
      await navigator.clipboard.writeText(
        `DuesDesk evidence review\n\n${question.title}\n${question.question}\n\n${professionalNote}\n\nInformational evidence preparation only. Please advise on the question above.`,
      );
      notify("Question copied. You can share it with your professional.");
    } catch {
      notify("Please select and copy the question shown in this dialog.");
    }
  };
  const found = [
    {
      title: "Purchase order",
      type: "PO",
      file: "Purchase_order_MR_042.pdf",
      detail: "Order, goods and original terms",
      confidence: 99,
    },
    {
      title: "Invoice",
      type: "Invoice",
      file: "Invoice_SE_018.pdf",
      detail: "Invoice number, date and amount",
      confidence: 97,
    },
    {
      title: "Delivery challan",
      type: "Challan",
      file: "Delivery_challan_014.jpg",
      detail: "Delivery date and goods received",
      confidence: 94,
    },
    {
      title: "Bank record",
      type: "Bank entry",
      file: "Bank_statement_March.pdf",
      detail: "Partial payment and transaction reference",
      confidence: 98,
    },
  ].flatMap((item) => {
    const doc = documents.find(
      (doc) => doc.type === item.type && doc.status !== "Failed" && (doc.file || doc.sample),
    );
    return doc ? [{ ...item, file: doc.name, sample: Boolean(doc.sample) }] : [];
  });
  const missingTypes = ["PO", "Invoice", "Challan", "Bank entry"].filter(
    (type) => !found.some((item) => item.type === type),
  );
  return (
    <>
      <PageHeading
        title="Know where your evidence stands"
        description="What you have, what wasn’t found, and the questions worth taking to a professional."
        actions={
          <Badge tone={allReviewed && allFactsConfirmed ? "green" : "amber"} dot>
            {allReviewed && allFactsConfirmed
              ? "Ready for the next step"
              : "A few things to review"}
          </Badge>
        }
      />
      <div className="readiness-overview card">
        <div className="readiness-meter">
          <span>
            {found.length + complete}
            <small>/ 8</small>
          </span>
          <svg viewBox="0 0 72 72" aria-hidden="true">
            <circle cx="36" cy="36" r="31" />
            <circle
              cx="36"
              cy="36"
              r="31"
              style={{ strokeDasharray: `${((found.length + complete) / 8) * 195} 195` }}
            />
          </svg>
        </div>
        <div>
          <h2>
            {allReviewed
              ? "Every evidence question has a recorded next step."
              : "A strong start. A few gaps to make visible."}
          </h2>
          <p>
            {found.length} document types found · {4 - complete} review items to address
          </p>
        </div>
        <div className="readiness-explainer">
          <ShieldCheck size={17} />
          <span>
            Readiness is about evidence completeness,
            <br />
            not eligibility or chances of recovery.
          </span>
        </div>
      </div>
      <div className="readiness-columns">
        <section className="card evidence-found">
          <SectionTitle
            title="Found in your documents"
            subtitle="The building blocks already in place."
            right={
              <span className="section-status-icon">
                <Check size={17} />
              </span>
            }
          />
          {found.map((item) => (
            <div className="found-item" key={item.title}>
              <span className="found-check">
                <Check size={15} />
              </span>
              <div>
                <strong>{item.title}</strong>
                <p>{item.detail}</p>
                <div className="found-source">
                  <SourceLink name={item.file} field="all" />
                  {item.sample ? (
                    <Confidence value={item.confidence} />
                  ) : (
                    <Badge>Original file</Badge>
                  )}
                </div>
              </div>
              <Badge tone="green">Found</Badge>
            </div>
          ))}
          {missingTypes.length > 0 && (
            <div className="readiness-missing-types">
              <CircleAlert size={16} />
              <div>
                <strong>Not found in uploaded documents</strong>
                <p>{missingTypes.join(", ")}</p>
                <button className="text-button" onClick={() => navigate("upload")}>
                  Add a document
                  <Upload size={12} />
                </button>
              </div>
            </div>
          )}
        </section>
        <section className="card evidence-missing">
          <SectionTitle
            title="Not found in uploaded documents"
            subtitle="A gap in the files, not a conclusion that it doesn’t exist."
            right={<CircleAlert size={20} className="text-amber" />}
          />
          {questions
            .filter((item) => item.kind === "missing")
            .map((item) => (
              <div className="missing-item" key={item.id}>
                <div className="missing-title">
                  <CircleAlert size={16} />
                  <h3>{item.title}</h3>
                </div>
                <p>{item.question}</p>
                {reviewed[item.id] ? (
                  <div className="reviewed-item-note">
                    <Check size={14} />
                    <span>{reviewed[item.id]}</span>
                    <button
                      className="text-button"
                      onClick={() =>
                        setReviewed((current) => {
                          const next = { ...current };
                          delete next[item.id];
                          return next;
                        })
                      }
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <div className="review-item-actions">
                    <Button
                      variant="secondary"
                      onClick={() => navigate("upload")}
                      icon={<Upload size={13} />}
                    >
                      Upload
                    </Button>
                    <button className="text-button" onClick={() => markUnavailable(item.id)}>
                      Mark as not available
                    </button>
                    <button className="text-button subtle" onClick={() => openQuestion(item)}>
                      Ask a professional
                      <ArrowRight size={12} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          <div className="missing-bottom">
            <Info size={14} />
            Missing items are listed transparently in your pack.
          </div>
        </section>
      </div>
      <div className="review-section-heading">
        <div>
          <span className="eyebrow">NO SILENT ASSUMPTIONS</span>
          <h2>Needs your review</h2>
          <p>A plain question now is better than an assumption later.</p>
        </div>
        <Badge tone="amber">
          {questions.filter((item) => item.kind === "review" && !reviewed[item.id]).length} to
          review
        </Badge>
      </div>
      <div className="review-question-grid">
        {questions
          .filter((item) => item.kind === "review")
          .map((item) => (
            <section
              className={`card review-question-card ${reviewed[item.id] ? "question-addressed" : ""}`}
              key={item.id}
            >
              <div className="review-question-top">
                <span className={`question-icon ${reviewed[item.id] ? "question-icon-done" : ""}`}>
                  {reviewed[item.id] ? <Check size={19} /> : <HelpCircle size={20} />}
                </span>
                <Badge tone={reviewed[item.id] ? "green" : "amber"}>
                  {reviewed[item.id] ? "Reviewed · limitation noted" : "Needs your review"}
                </Badge>
              </div>
              <h3>{item.title}</h3>
              <p>{item.question}</p>
              <div className="question-source">
                {item.id === "udyam" ? (
                  <>
                    <div>
                      <span>
                        Registered:{" "}
                        <strong>
                          {organisation.registration
                            ? formatDate(new Date(`${organisation.registration}T12:00:00`))
                            : "Not provided"}
                        </strong>
                      </span>
                      <Badge>Entered by you</Badge>
                    </div>
                    <div>
                      <span>
                        Invoice: <strong>{facts.find((fact) => fact.id === "date")?.value}</strong>
                      </span>
                      {facts.find((fact) => fact.id === "date")?.origin === "manual" ? (
                        <Badge>Entered by you</Badge>
                      ) : (
                        <Confidence
                          value={facts.find((fact) => fact.id === "date")?.confidence ?? 0}
                        />
                      )}
                      {facts.find((fact) => fact.id === "date")?.source && (
                        <SourceLink
                          name={facts.find((fact) => fact.id === "date")!.source}
                          field="date"
                        />
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    {documents.some((doc) => doc.sample && doc.name.includes("email")) ? (
                      <div>
                        <span>
                          Email requests: <strong>60 days</strong>
                        </span>
                        <Confidence value={91} />
                        <SourceLink name="Payment_terms_email.png" field="terms" />
                      </div>
                    ) : (
                      <div>
                        <span>
                          Recorded term:{" "}
                          <strong>
                            {facts.find((fact) => fact.id === "terms")?.value ||
                              "Not found in uploaded documents"}
                          </strong>
                        </span>
                        <Badge>Entered by you</Badge>
                      </div>
                    )}
                    <p className="question-cap-note">
                      A 45-day calculation cap is used only after you acknowledge this review item.
                      No legal conclusion is made.
                    </p>
                  </>
                )}
              </div>
              {reviewed[item.id] ? (
                <div className="reviewed-item-note">
                  <Check size={14} />
                  <span>{reviewed[item.id]}</span>
                  <button className="text-button" onClick={() => openQuestion(item)}>
                    Edit note
                  </button>
                </div>
              ) : (
                <div className="review-item-actions">
                  <Button
                    variant="secondary"
                    onClick={() => navigate("upload")}
                    icon={<Upload size={13} />}
                  >
                    Upload
                  </Button>
                  <button className="text-button" onClick={() => markUnavailable(item.id)}>
                    Mark as not available
                  </button>
                  <Button
                    variant="secondary"
                    className="ask-professional-button"
                    onClick={() => openQuestion(item)}
                    icon={<UserRoundCheck size={14} />}
                  >
                    Ask a professional
                  </Button>
                </div>
              )}
            </section>
          ))}
      </div>
      {!allFactsConfirmed && (
        <Notice tone="amber" title="A few extracted facts still need confirmation">
          Your evidence questions can be reviewed now, but generation stays blocked until all
          critical facts are confirmed.{" "}
          <button className="text-button" onClick={() => navigate("review")}>
            Return to fact review
            <ArrowRight size={12} />
          </button>
        </Notice>
      )}
      <FlowFooter
        back={() => navigate("timeline")}
        next={() => navigate("payments")}
        nextLabel="Review payments & interest"
        note={`${complete} of 4 review items addressed`}
      />
      {question && (
        <Modal
          title="A question for your professional"
          subtitle="Record a clear next step, without turning uncertainty into a conclusion."
          onClose={() => setQuestion(null)}
        >
          <div className="professional-question">
            <Badge tone="amber">Needs professional review</Badge>
            <h3>{question.title}</h3>
            <p>{question.question}</p>
          </div>
          <Field label="Context or note" hint="Optional. Include any follow-up you plan to take.">
            <textarea
              value={professionalNote}
              onChange={(event) => setProfessionalNote(event.target.value)}
              placeholder="e.g. Please check the registration timing before any filing."
              rows={3}
            />
          </Field>
          <button className="text-button copy-question-button" onClick={copyQuestion}>
            <ClipboardCopy size={15} />
            Copy question to share
          </button>
          <label className="checkbox-label review-acknowledgement">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />
            <span>
              I have reviewed this question. Keep the uncertainty and the need for professional
              advice visible in my pack.
              {question.id === "terms" &&
                " For this illustration only, use a 45-day cap if my recorded term exceeds 45 days; a professional must verify whether it applies."}
            </span>
          </label>
          <Notice tone="neutral">
            Recording this review does not verify eligibility, confirm a legal position, or send a
            message to a professional.
          </Notice>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setQuestion(null)}>
              Cancel
            </Button>
            <Button
              disabled={!acknowledged}
              onClick={() => {
                setReviewed((current) => ({
                  ...current,
                  [question.id]:
                    professionalNote.trim() ||
                    "Reviewed — professional check recommended and noted in pack",
                }));
                setQuestion(null);
                notify("Review recorded. The uncertainty remains visible in your pack.");
              }}
            >
              Record as reviewed
              <Check size={15} />
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function Payments() {
  const { facts, payments, setPayments, principal, reviewed, navigate, notify } = useWorkspace();
  const [drawer, setDrawer] = useState(false);
  const [assignId, setAssignId] = useState<string | null>(null);
  const [target, setTarget] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [utr, setUtr] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const calculation = calculateInterest(facts, payments, reviewed);
  const assigned = payments.filter((payment) => payment.assigned);
  const unassigned = payments.filter((payment) => !payment.assigned);
  const selectedPayment = payments.find((payment) => payment.id === assignId);
  const invoiceAmount = facts.find((fact) => fact.id === "amount")!;
  const addPayment = (event: FormEvent) => {
    event.preventDefault();
    if (Number(amount) > principal) {
      setPaymentError(
        "This payment is more than the remaining principal. Check the amount before assigning it.",
      );
      return;
    }
    if (new Date(`${date}T12:00:00`) > asOfDate) {
      setPaymentError(
        "Use a payment date on or before 12 Mar 2026, the date of this sample workspace.",
      );
      return;
    }
    setPayments((current) => [
      ...current,
      {
        id: `payment-${Date.now()}`,
        date: formatDate(new Date(`${date}T12:00:00`)),
        amount: Number(amount),
        utr: utr.trim() || "Manually entered — no UTR provided",
        assigned: true,
      },
    ]);
    setAddOpen(false);
    setAmount("");
    setDate("");
    setUtr("");
    setPaymentError("");
    notify("Payment recorded. Principal and indicative interest have been recalculated.");
  };
  if (!invoiceAmount.value)
    return (
      <>
        <PageHeading
          title="A clear view of what’s outstanding"
          description="Start with the invoice amount, then assign payments and review the calculation."
        />
        <EmptyState
          title="An amount is needed before a calculation."
          description="The invoice amount is not found in uploaded documents. We won’t assume a starting balance."
          action={
            <Button onClick={() => navigate("review")}>
              Enter invoice facts
              <ArrowRight size={15} />
            </Button>
          }
        />
      </>
    );
  return (
    <>
      <PageHeading
        title="A clear view of what’s outstanding"
        description="Check payments first. Then review the assumptions behind the indicative interest."
        actions={
          <Button
            variant="secondary"
            onClick={() => setDrawer(true)}
            icon={<SlidersHorizontal size={15} />}
          >
            How this was calculated
          </Button>
        }
      />
      <section className="interest-summary">
        <div>
          <span>Remaining principal</span>
          <strong>{money(principal)}</strong>
          <small>
            After {money(assigned.reduce((sum, payment) => sum + payment.amount, 0))} in assigned
            payments
          </small>
        </div>
        <span className="interest-summary-plus">+</span>
        <div>
          <span>Indicative interest</span>
          <strong>{calculation.ready ? money(calculation.total) : "Awaiting review"}</strong>
          <small>
            {calculation.ready
              ? "Illustrative monthly-compounded calculation"
              : "Confirm critical facts to see the calculation"}
          </small>
        </div>
        <div className="interest-asof">
          <CalendarDays size={16} />
          <span>
            As of <strong>12 Mar 2026</strong>
          </span>
          <Badge>INR · Sample rates</Badge>
        </div>
      </section>
      {!calculation.ready && (
        <Notice tone="amber" title="Needs your review">
          {calculation.reason}{" "}
          <button className="text-button" onClick={() => navigate("review")}>
            Review the source facts
            <ArrowRight size={13} />
          </button>
        </Notice>
      )}
      {calculation.termsCapped && (
        <Notice tone="amber" title="The reviewed 45-day cap is applied">
          Your chosen term exceeds 45 days. This illustration uses the acknowledged 45-day cap; the
          agreed term and legal uncertainty are still listed in the pack.
        </Notice>
      )}
      <div className="payments-layout">
        <div className="payments-main">
          <section className="card invoice-payments">
            <SectionTitle
              title={`Invoice ${facts.find((fact) => fact.id === "number")?.value || "not yet recorded"}`}
              subtitle="Payments assigned to this invoice."
              right={
                <Badge
                  tone={
                    principal === 0 && assigned.length
                      ? "green"
                      : assigned.length
                        ? "amber"
                        : "neutral"
                  }
                >
                  {principal === 0 && assigned.length
                    ? "Paid in recorded payments"
                    : assigned.length
                      ? "Part paid"
                      : "No payments assigned"}
                </Badge>
              }
            />
            <div className="invoice-amount-row">
              <div>
                <span>Original invoice amount</span>
                <strong>{invoiceAmount.value}</strong>
              </div>
              <div>
                {invoiceAmount.origin === "manual" ? (
                  <Badge tone="green">Entered by you</Badge>
                ) : (
                  <Confidence
                    value={invoiceAmount.confidence}
                    confirmed={invoiceAmount.confirmed}
                  />
                )}
                {invoiceAmount.source ? (
                  <SourceLink name={invoiceAmount.source} field="amount" />
                ) : (
                  <Badge>No original attached</Badge>
                )}
              </div>
            </div>
            <div className="payment-subheading">
              <h3>
                Payments received <span>{assigned.length}</span>
              </h3>
              <button className="text-button" onClick={() => setAddOpen(true)}>
                <Plus size={14} />
                Add payment
              </button>
            </div>
            <div className="table-scroll">
              <table className="data-table payment-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Amount</th>
                    <th>UTR / Reference</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {assigned.map((payment) => (
                    <tr key={payment.id}>
                      <td>{payment.date}</td>
                      <td className="font-medium text-green">{money(payment.amount)}</td>
                      <td>
                        <span className="utr">{payment.utr}</span>
                        <div className="payment-source">
                          {["payment-1", "payment-2", "payment-3"].includes(payment.id) ? (
                            <>
                              <SourceLink name="Bank_statement_March.pdf" field={payment.utr} />
                              <Confidence value={98} confirmed />
                            </>
                          ) : (
                            <Badge>Entered by you · source not attached</Badge>
                          )}
                        </div>
                      </td>
                      <td>
                        <button
                          className="text-button subtle"
                          onClick={() => {
                            setPayments((current) =>
                              current.map((item) =>
                                item.id === payment.id ? { ...item, assigned: false } : item,
                              ),
                            );
                            notify("Payment moved to Unassigned.");
                          }}
                        >
                          Unassign
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="remaining-principal">
              <span>Remaining principal</span>
              <strong>{money(principal)}</strong>
            </div>
          </section>
          <section className="card interest-table-card">
            <SectionTitle
              title="Monthly interest breakdown"
              subtitle="3 × the sample bank rate, compounded at month-end."
              right={
                <button className="text-button" onClick={() => setDrawer(true)}>
                  <Info size={14} />
                  Methodology
                </button>
              }
            />
            <div className="table-scroll">
              <table className="data-table interest-table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th>Days</th>
                    <th>Bank rate</th>
                    <th>Annual rate</th>
                    <th>Interest</th>
                    <th>Running total</th>
                  </tr>
                </thead>
                <tbody>
                  {calculation.ready ? (
                    calculation.rows.length ? (
                      calculation.rows.map((row) => (
                        <tr key={row.month}>
                          <td className="font-medium">{row.month}</td>
                          <td>{row.days}</td>
                          <td>{row.bankRate.toFixed(2)}%</td>
                          <td>{row.annualRate.toFixed(2)}%</td>
                          <td>{money(row.interest)}</td>
                          <td className="font-medium">{money(row.runningTotal)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="no-interest">
                          No overdue days as of 12 Mar 2026.
                        </td>
                      </tr>
                    )
                  ) : (
                    ["Feb 2026", "Mar 2026"].map((month) => (
                      <tr key={month}>
                        <td>{month}</td>
                        <td>—</td>
                        <td>6.00%</td>
                        <td>18.00%</td>
                        <td className="muted">—</td>
                        <td className="muted">—</td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4}>Total indicative interest</td>
                    <td colSpan={2}>
                      {calculation.ready ? money(calculation.total) : "Awaiting review"}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="rate-version">
              <Info size={13} />
              <span>
                Rate table: <button onClick={() => setDrawer(true)}>DEMO-2026.03</button> ·
                Illustrative rates, not verified historical RBI rates.
              </span>
            </div>
          </section>
          <Notice tone="neutral" icon={<ShieldCheck size={18} />}>
            This is an indicative calculation, not a demand or legal determination. A professional
            should verify the applicable dates, rates and entitlement.
          </Notice>
        </div>
        <aside className="card unassigned-card">
          <SectionTitle
            title="Unassigned payments"
            subtitle="We couldn’t confidently match these transactions."
            right={<Badge tone="amber">{unassigned.length}</Badge>}
          />
          {unassigned.length ? (
            <>
              {unassigned.map((payment) => (
                <div className="unassigned-item" key={payment.id}>
                  <div className="unassigned-item-top">
                    <span className="bank-icon">
                      <Banknote size={18} />
                    </span>
                    <strong>{money(payment.amount)}</strong>
                    <Badge tone="amber">Unmatched</Badge>
                  </div>
                  <div className="unassigned-details">
                    <span>{payment.date}</span>
                    <code>{payment.utr}</code>
                  </div>
                  <div className="unassigned-source">
                    {["payment-1", "payment-2", "payment-3"].includes(payment.id) ? (
                      <>
                        <Confidence value={94} />
                        <SourceLink name="Bank_statement_March.pdf" field={payment.utr} />
                      </>
                    ) : (
                      <Badge>Entered by you · source not attached</Badge>
                    )}
                  </div>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setAssignId(payment.id);
                      setTarget("");
                    }}
                  >
                    Assign to invoice
                    <ArrowRight size={13} />
                  </Button>
                </div>
              ))}
              <div className="unassigned-note">
                <Info size={15} />
                Unassigned amounts do not reduce the principal or change interest.
              </div>
            </>
          ) : (
            <div className="unassigned-empty">
              <CheckCheck size={28} />
              <h3>All payments have a home.</h3>
              <p>Every bank entry is assigned to an invoice.</p>
            </div>
          )}
        </aside>
      </div>
      <FlowFooter
        back={() => navigate("readiness")}
        next={() => navigate("pack")}
        nextLabel="Preview evidence pack"
      />
      {drawer && (
        <Drawer title="How this was calculated" onClose={() => setDrawer(false)}>
          <Badge tone="teal">Transparent by design</Badge>
          <h3 className="drawer-section-title">The calculation, in plain English</h3>
          <p className="drawer-description">
            Interest starts the day after the reviewed payment due date. Assigned payments reduce
            principal from the beginning of their payment date.
          </p>
          <div className="formula-card">
            <span>Daily interest</span>
            <strong>
              (Outstanding principal + earlier months’ interest)
              <br />× annual rate ÷ 365
            </strong>
          </div>
          <div className="methodology-list">
            <div>
              <span>Starting amount</span>
              <strong>{invoiceAmount.value}</strong>
            </div>
            <div>
              <span>Payment due date</span>
              <strong>
                {calculation.dueDate ? formatDate(calculation.dueDate) : "Not confirmed"}
              </strong>
            </div>
            <div>
              <span>Annual interest rate</span>
              <strong>3 × 6.00% = 18.00%</strong>
            </div>
            <div>
              <span>Compounding</span>
              <strong>At each month-end</strong>
            </div>
            <div>
              <span>Day-count basis</span>
              <strong>Actual / 365</strong>
            </div>
            <div>
              <span>Calculation as of</span>
              <strong>12 Mar 2026</strong>
            </div>
            <div>
              <span>Rounding</span>
              <strong>Full precision; nearest paise displayed</strong>
            </div>
          </div>
          <h3 className="drawer-section-title">Rate-table version</h3>
          <div className="rate-version-card">
            <FileText size={21} />
            <div>
              <strong>DEMO-2026.03</strong>
              <span>Jan–Mar 2026 · 6.00% sample bank rate</span>
            </div>
            <Badge tone="amber">Sample</Badge>
          </div>
          <Notice tone="amber" title="Rates require professional verification">
            These are illustrative sample rates, not a verified historical RBI rate series. A real
            filing requires an authoritative, date-matched rate table.
          </Notice>
          <h3 className="drawer-section-title">Assumptions kept visible</h3>
          <ul className="assumptions-list">
            <li>Delivery date is used as the starting event for the agreed term.</li>
            <li>A 45-day term cap is applied only after its review item is acknowledged.</li>
            <li>Payments are allocated to principal, not interest, in this illustration.</li>
            <li>No charges, penalties, or recovery costs are added.</li>
          </ul>
          <Button variant="secondary" onClick={() => setDrawer(false)}>
            Back to payments
          </Button>
        </Drawer>
      )}
      {selectedPayment && (
        <Modal
          title="Assign this payment"
          subtitle="Choose the invoice this bank entry belongs to. We never match it silently."
          onClose={() => setAssignId(null)}
        >
          <div className="assign-payment-summary">
            <strong>{money(selectedPayment.amount)}</strong>
            <span>{selectedPayment.date}</span>
            <code>{selectedPayment.utr}</code>
          </div>
          <Field label="Assign to invoice" required>
            <Select value={target} onChange={(event) => setTarget(event.target.value)}>
              <option value="">Choose an invoice</option>
              <option value="SE/25-26/018">SE/25-26/018 · {money(principal)} remaining</option>
            </Select>
          </Field>
          <Notice tone="neutral">
            This changes the remaining principal and recalculates interest from the payment date.
          </Notice>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setAssignId(null)}>
              Cancel
            </Button>
            <Button
              disabled={!target || selectedPayment.amount > principal}
              onClick={() => {
                setPayments((current) =>
                  current.map((payment) =>
                    payment.id === assignId ? { ...payment, assigned: true } : payment,
                  ),
                );
                setAssignId(null);
                notify("Payment assigned. Principal and indicative interest updated.");
              }}
            >
              Confirm assignment
              <Check size={15} />
            </Button>
          </div>
        </Modal>
      )}
      {addOpen && (
        <Modal
          title="Record a payment"
          subtitle="Enter the details from the bank record, then assign it to this invoice."
          onClose={() => setAddOpen(false)}
        >
          <form onSubmit={addPayment}>
            <div className="form-stack">
              <Field label="Payment date" required>
                <input
                  type="date"
                  required
                  max="2026-03-12"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </Field>
              <Field label="Amount (INR)" required>
                <input
                  type="number"
                  min="1"
                  step=".01"
                  required
                  value={amount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    setPaymentError("");
                  }}
                  placeholder="e.g. 25000"
                />
              </Field>
              <Field
                label="UTR / Transaction reference"
                hint="If unavailable, this is explicitly recorded as a manual entry."
              >
                <input
                  value={utr}
                  onChange={(event) => setUtr(event.target.value)}
                  placeholder="Enter the bank reference"
                />
              </Field>
              {paymentError && (
                <div className="inline-error" role="alert">
                  {paymentError}
                </div>
              )}
            </div>
            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">
                Record & assign
                <Check size={15} />
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
