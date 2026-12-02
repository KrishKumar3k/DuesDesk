import { useState, type FormEvent } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  ClipboardCopy,
  Download,
  FileCheck2,
  FileText,
  Fingerprint,
  KeyRound,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  Mail,
  PackageCheck,
  Plus,
  ScanLine,
  Settings2,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { useWorkspace } from "../workspace";
import {
  Badge,
  Button,
  Confidence,
  Field,
  FlowFooter,
  Modal,
  Notice,
  PageHeading,
  SectionTitle,
  Select,
  SourceLink,
} from "../components/ui";
import { money, packDisclaimer } from "../data";
import { calculateInterest } from "../calculations";
import { isApiEnabled } from "../api/client";
import { generatePackApi, getPackDownloadUrlApi } from "../api/packs";

const packSections = [
  { title: "Overview", subtitle: "The case at a glance" },
  { title: "Parties", subtitle: "Supplier and buyer details" },
  { title: "Principal & interest", subtitle: "Invoice-wise calculation" },
  { title: "Timeline", subtitle: "Events in order" },
  { title: "Evidence index", subtitle: "Every source, referenced" },
  { title: "Missing evidence & conflicts", subtitle: "Limitations kept visible" },
  { title: "Methodology", subtitle: "Assumptions and rate version" },
  { title: "Original documents", subtitle: "Unchanged source records" },
];

export function Pack() {
  const workspace = useWorkspace();
  const {
    currentCase,
    organisation,
    facts,
    payments,
    reviewed,
    documents,
    principal,
    allFactsConfirmed,
    allReviewed,
    confirmedCount,
    factCount,
    navigate,
    generated,
    generatedAt,
    packHash,
    packBlob,
    pack,
    packVersion,
    revision,
    savePack,
    sourceFacts,
    notify,
  } = workspace;
  const [section, setSection] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [generationProgress, setGenerationProgress] = useState("");
  const [error, setError] = useState("");
  const calculation = calculateInterest(facts, payments, reviewed);
  const canGenerate = Boolean(currentCase && allFactsConfirmed && allReviewed && calculation.ready);
  const displayVersion = pack?.version ?? packVersion + 1;
  const originalCount =
    pack?.manifest.filter((entry) => entry.kind === "original").length ??
    documents.filter((doc) => doc.file && doc.status !== "Failed").length;
  const checks = [
    {
      title: "All critical facts confirmed",
      detail: `${confirmedCount} of ${factCount} facts confirmed`,
      done: allFactsConfirmed,
      route: "review" as const,
    },
    {
      title: "No open review items",
      detail: `${Object.keys(reviewed).length} of 4 items addressed`,
      done: allReviewed,
      route: "readiness" as const,
    },
    {
      title: "Rates and calculation basis available",
      detail: calculation.ready
        ? "DEMO-2026.03 · illustrative rates"
        : "Confirm the inputs in Payments & interest",
      done: calculation.ready,
      route: "payments" as const,
    },
  ];
  const generate = async () => {
    if (!canGenerate) return;
    setGenerating(true);
    setGenerationProgress("Running server preflight and building PDF pack…");
    setError("");
    try {
      const timestamp = new Date().toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
      if (!isApiEnabled() || !currentCase) {
        throw new Error(
          "Server-side PDF pack generation requires an active backend connection (VITE_USE_MOCK=false).",
        );
      }
      const created = await generatePackApi(currentCase.id);
      const dl = await getPackDownloadUrlApi(created.id);
      const base = (import.meta.env.VITE_API_BASE_URL as string).replace(/\/$/, "");
      const fileUrl = dl.url.startsWith("http") ? dl.url : `${base}${dl.url}`;
      const pdfResp = await fetch(fileUrl);
      if (!pdfResp.ok) throw new Error("Failed to download generated pack.");
      const blob = await pdfResp.blob();
      if (
        !savePack(
          {
            blob,
            hash: created.sha256,
            manifest: [],
            pageCount: 1,
            version: created.version,
            generatedAt: timestamp,
          },
          revision,
        )
      ) {
        setError(
          "The case changed while the PDF was being prepared. Review the updated facts and generate a fresh pack.",
        );
        return;
      }
      notify(`Evidence pack v${created.version} generated on server and ready to download.`);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "The PDF could not be generated. Your confirmed facts are unchanged. Please try again.",
      );
    } finally {
      setGenerating(false);
    }
  };
  const download = () => {
    if (!packBlob) return;
    const url = URL.createObjectURL(packBlob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `DuesDesk_${currentCase?.id ?? "sample"}_v${pack?.version ?? 1}.pdf`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(
      "PDF downloaded. Uploaded originals are embedded unchanged; please also keep your own copies.",
    );
  };
  const copyHash = async () => {
    try {
      await navigator.clipboard.writeText(packHash);
      notify("SHA-256 hash copied.");
    } catch {
      notify("Select the hash shown below to copy it manually.");
    }
  };
  return (
    <>
      <PageHeading
        title="Your evidence, brought together"
        description="A structured, source-linked report. Review the preview before you generate your pack."
        actions={
          <Badge tone={generated ? "green" : "neutral"} dot>
            {generated
              ? `Pack generated · v${displayVersion}.0`
              : `Draft pack · v${displayVersion}.0`}
          </Badge>
        }
      />
      <section className={`card preflight-card ${canGenerate ? "preflight-complete" : ""}`}>
        <SectionTitle
          title={
            canGenerate
              ? "All checks complete. You’re ready."
              : "One last check before you generate"
          }
          subtitle="Every check must be complete. No uncertainty is silently filled in."
          right={
            <Badge tone={canGenerate ? "green" : "amber"}>
              {checks.filter((check) => check.done).length} of 3 complete
            </Badge>
          }
        />
        <div className="preflight-checks">
          {checks.map((check) => (
            <button
              className={`preflight-check ${check.done ? "preflight-done" : ""}`}
              key={check.title}
              onClick={() => navigate(check.route)}
            >
              <span className="preflight-check-icon">
                {check.done ? <Check size={17} /> : <CircleAlert size={18} />}
              </span>
              <span>
                <strong>{check.title}</strong>
                <small>{check.detail}</small>
              </span>
              {!check.done && <ArrowRight size={15} />}
            </button>
          ))}
        </div>
      </section>
      {generated && (
        <div className="generated-banner">
          <span className="generated-icon">
            <PackageCheck size={26} />
          </span>
          <div>
            <h2>Your pack is ready. Take the next step informed.</h2>
            <p>
              Version {displayVersion}.0 · Generated {generatedAt} · 8 sections · {pack?.pageCount}{" "}
              pages · {originalCount} original {originalCount === 1 ? "file" : "files"}
              {pack?.manifest.some((entry) => entry.kind === "sample") &&
                ` · ${pack.manifest.filter((entry) => entry.kind === "sample").length} labelled sample copies`}
            </p>
          </div>
          <Button onClick={download} icon={<Download size={17} />}>
            Download PDF
          </Button>
        </div>
      )}
      <div className="pack-preview-layout card">
        <aside className="pack-contents">
          <div className="pack-contents-title">
            <FileText size={17} />
            <strong>Inside your pack</strong>
            <Badge>8</Badge>
          </div>
          <nav aria-label="PDF sections">
            {packSections.map((item, index) => (
              <button
                key={item.title}
                className={section === index ? "pack-section-active" : ""}
                onClick={() => setSection(index)}
              >
                <span className="pack-section-number">{String(index + 1).padStart(2, "0")}</span>
                <span>
                  <strong>{item.title}</strong>
                  <small>{item.subtitle}</small>
                </span>
                {section === index && <ChevronRight size={15} />}
              </button>
            ))}
          </nav>
          <div className="pack-contents-bottom">
            <ShieldCheck size={17} />
            <p>
              Confirmed facts.
              <br />
              Visible limitations.
              <br />
              No promises of recovery.
            </p>
          </div>
        </aside>
        <section className="pack-document-view">
          <div className="pack-preview-toolbar">
            <span>
              <span className="status-dot green" />
              LIVE PREVIEW
            </span>
            <span>
              Section {section + 1} of 8<span className="toolbar-divider" />
              A4 portrait
            </span>
          </div>
          <div className="pack-sheet">
            <div className="pack-sheet-header">
              <span className="pdf-brand">
                DuesDesk<span>.</span>
              </span>
              <span>EVIDENCE PREPARATION REPORT</span>
            </div>
            <div className="pdf-sample-label">SAMPLE PACK · NOT FOR FILING</div>
            <span className="pdf-section-label">
              SECTION {String(section + 1).padStart(2, "0")}
            </span>
            <h2>
              {section === 0
                ? "A clearer record.\nAn informed next step."
                : packSections[section].title}
            </h2>
            <p className="pdf-intro">
              {section === 0
                ? "An organised summary of documents, confirmed facts and outstanding evidence for your review."
                : packSections[section].subtitle + ", recorded transparently for review."}
            </p>
            {section === 0 && (
              <>
                <div className="pdf-case-block">
                  <span>CASE REFERENCE</span>
                  <strong>{currentCase?.id ?? "DD-2026-001"}</strong>
                  <div className="pdf-case-parties">
                    <div>
                      <small>PREPARED FOR</small>
                      <b>{organisation.name}</b>
                    </div>
                    <ArrowRight size={17} />
                    <div>
                      <small>BUYER</small>
                      <b>{currentCase?.buyer ?? "Meridian Retail Pvt. Ltd."}</b>
                    </div>
                  </div>
                </div>
                <div className="pdf-totals">
                  <div>
                    <span>Principal outstanding</span>
                    <strong>{money(principal)}</strong>
                  </div>
                  <div>
                    <span>Indicative interest</span>
                    <strong>
                      {calculation.ready ? money(calculation.total) : "Pending confirmation"}
                    </strong>
                  </div>
                </div>
                <div className="pdf-summary-box">
                  <ListChecks size={19} />
                  <div>
                    <strong>The full picture, including the gaps.</strong>
                    <p>
                      This report includes confirmed facts, a timeline, source references, and any
                      missing evidence or review limitations.
                    </p>
                  </div>
                </div>
              </>
            )}
            {section === 1 && (
              <div className="pdf-body-content">
                <h3>Supplier</h3>
                <strong>{organisation.name}</strong>
                <p>{organisation.address}</p>
                <p>
                  Udyam: {organisation.udyam}
                  <br />
                  Category: {organisation.category} enterprise
                </p>
                <h3>Buyer</h3>
                <strong>{currentCase?.buyer}</strong>
                <p>
                  {workspace.buyerDetails[currentCase?.id ?? ""]?.address || "Address not provided"}
                </p>
                <div className="pdf-summary-box">
                  Organisation details are entered by you and have not been independently verified.
                </div>
              </div>
            )}
            {section === 2 && (
              <div className="pdf-body-content">
                <h3>
                  Invoice {facts.find((fact) => fact.id === "number")?.value || "not yet recorded"}
                </h3>
                <table className="pdf-simple-table">
                  <tbody>
                    <tr>
                      <td>Invoice amount</td>
                      <td>{facts.find((fact) => fact.id === "amount")?.value}</td>
                    </tr>
                    <tr>
                      <td>Assigned payments</td>
                      <td>
                        {money(
                          payments
                            .filter((payment) => payment.assigned)
                            .reduce((sum, payment) => sum + payment.amount, 0),
                        )}
                      </td>
                    </tr>
                    <tr>
                      <td>Remaining principal</td>
                      <td>{money(principal)}</td>
                    </tr>
                    <tr>
                      <td>Indicative interest</td>
                      <td>{calculation.ready ? money(calculation.total) : "Awaiting review"}</td>
                    </tr>
                  </tbody>
                </table>
                <p>
                  Calculation as of 12 Mar 2026. Rate-table version: DEMO-2026.03. Rates are
                  illustrative, not verified historical RBI rates.
                </p>
              </div>
            )}
            {section === 3 && (
              <div className="pdf-body-content pdf-timeline">
                {[
                  ["05 Jan 2026", "Purchase order issued"],
                  [facts.find((fact) => fact.id === "date")?.value ?? "", "Invoice raised"],
                  [facts.find((fact) => fact.id === "delivery")?.value ?? "", "Delivery recorded"],
                  ...payments
                    .filter((payment) => payment.assigned)
                    .map((payment) => [
                      payment.date,
                      `Payment received · ${money(payment.amount)}`,
                    ]),
                  ["12 Mar 2026", "Calculation as of today"],
                ].map(([date, title]) => (
                  <div key={title}>
                    <span />
                    <small>{date}</small>
                    <strong>{title}</strong>
                  </div>
                ))}
              </div>
            )}
            {(section === 4 || section === 7) && (
              <div className="pdf-body-content">
                <div className="pdf-source-index">
                  {documents.map((doc, index) => (
                    <div key={doc.id}>
                      <span>E{String(index + 1).padStart(2, "0")}</span>
                      <div>
                        <strong>{doc.name}</strong>
                        <small>
                          {doc.type} ·{" "}
                          {doc.pages ? `${doc.pages} page(s)` : "Page count not checked"} ·{" "}
                          {doc.status}
                        </small>
                        {section === 7 && (
                          <small className="pdf-original-status">
                            {pack?.manifest.find((entry) => entry.id === doc.id)?.firstPage
                              ? `${doc.sample ? "Labelled sample copy" : "Original embedded"} · PDF pages ${pack.manifest.find((entry) => entry.id === doc.id)?.firstPage}–${pack.manifest.find((entry) => entry.id === doc.id)?.lastPage}`
                              : doc.status === "Failed"
                                ? "Not included · limitation recorded"
                                : doc.sample
                                  ? "Sample reproduction · not independent evidence"
                                  : doc.file
                                    ? "Original file will be embedded unchanged"
                                    : "Manual entry · no original attached"}
                          </small>
                        )}
                        {(doc.file || doc.sample) && doc.status !== "Failed" && (
                          <SourceLink name={doc.name} label="Preview source" field="all" />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {section === 7 && (
                  <div className="pdf-summary-box">
                    Uploaded originals are embedded unchanged, with PDF pages or image display
                    copies appended to the report. Readers with an Attachments panel can also open
                    the exact source files. Sample reproductions and unreadable files are clearly
                    identified.
                  </div>
                )}
              </div>
            )}
            {section === 5 && (
              <div className="pdf-body-content">
                <h3>Not found in uploaded documents</h3>
                <ul>
                  <li>Written acceptance confirmation</li>
                  <li>Resolution of the buyer’s objection</li>
                </ul>
                <h3>Conflicts and legal uncertainty</h3>
                <p>
                  Payment terms differ across the PO, invoice and email. The user’s recorded choice
                  is {facts.find((fact) => fact.id === "terms")?.value}.
                </p>
                {facts.find((fact) => fact.id === "terms")?.note && (
                  <p className="pdf-review-note">
                    Decision note: {facts.find((fact) => fact.id === "terms")?.note}
                  </p>
                )}
                <p>
                  Udyam registration timing requires professional review. No conclusion about
                  eligibility has been made.
                </p>
                {Object.entries(reviewed).map(([key, note]) => (
                  <p className="pdf-review-note" key={key}>
                    <strong>{key}:</strong> {note}
                  </p>
                ))}
              </div>
            )}
            {section === 6 && (
              <div className="pdf-body-content">
                <h3>Transparent assumptions</h3>
                <ul>
                  <li>Actual days / 365, with monthly compounding.</li>
                  <li>Annual rate is three times the sample bank rate.</li>
                  <li>Payments reduce principal from their payment date.</li>
                  <li>Any 45-day cap requires explicit acknowledgement.</li>
                  <li>No penalties, legal fees or recovery costs added.</li>
                </ul>
                <h3>Rate table: DEMO-2026.03</h3>
                <p>
                  Sample bank rate 6.00%; illustrative annual rate 18.00%. Professional verification
                  is required before using real-world calculations.
                </p>
              </div>
            )}
            <div className="pdf-bottom-disclaimer">{packDisclaimer}</div>
            <div className="pdf-sheet-footer">
              <span>Private & confidential · {currentCase?.id ?? "DD-2026-001"}</span>
              <span>{String(section + 1).padStart(2, "0")} / 08</span>
            </div>
          </div>
        </section>
      </div>
      {generated && (
        <section className="card pack-integrity">
          <Fingerprint size={23} />
          <div>
            <h3>A fingerprint for this exact PDF</h3>
            <p>SHA-256 verifies that the downloaded file has not changed.</p>
            <code>{packHash}</code>
          </div>
          <button className="icon-button" onClick={copyHash} aria-label="Copy SHA-256 hash">
            <ClipboardCopy size={17} />
          </button>
        </section>
      )}
      {error && (
        <div role="alert" className="inline-error">
          {error}
        </div>
      )}
      {generating && (
        <div className="generation-progress" role="status" aria-live="polite">
          <LoaderCircle size={17} className="spin" />
          <span>{generationProgress}</span>
          <small>Your original files stay unchanged.</small>
        </div>
      )}
      <div className="pack-generation-footer">
        <div>
          <ShieldCheck size={19} />
          <p>{packDisclaimer}</p>
        </div>
        {generated ? (
          <Button onClick={download} icon={<ArrowDownToLine size={17} />}>
            Download PDF
          </Button>
        ) : (
          <Button
            onClick={generate}
            disabled={!canGenerate || generating}
            icon={
              generating ? <LoaderCircle size={17} className="spin" /> : <PackageCheck size={17} />
            }
          >
            {generating ? "Preparing your pack…" : "Generate pack"}
          </Button>
        )}
      </div>
      {!canGenerate && (
        <p className="generation-blocked-note">
          <LockKeyhole size={13} />
          Complete the preflight checks above to unlock generation.
        </p>
      )}
      <p className="prototype-pack-note">
        Session-only prototype · illustrative rates · {originalCount} uploaded{" "}
        {originalCount === 1 ? "original" : "originals"} · sample reproductions are labelled, never
        presented as independent evidence.
      </p>
    </>
  );
}

function DemoQR() {
  const finder = (r: number, c: number) =>
    ((r < 7 && c < 7) || (r < 7 && c > 13) || (r > 13 && c < 7)) &&
    (r % 14 === 0 ||
      r % 14 === 6 ||
      c % 14 === 0 ||
      c % 14 === 6 ||
      (r % 14 >= 2 && r % 14 <= 4 && c % 14 >= 2 && c % 14 <= 4));
  return (
    <svg
      className="demo-qr"
      viewBox="-2 -2 25 25"
      aria-label="Demonstration QR pattern, not an active authentication code"
      role="img"
    >
      <rect x="-2" y="-2" width="25" height="25" fill="white" />
      {Array.from({ length: 21 }, (_, r) =>
        Array.from({ length: 21 }, (_, c) =>
          finder(r, c) ||
          (!((r < 8 && c < 8) || (r < 8 && c > 12) || (r > 12 && c < 8)) &&
            (r * 31 + c * 17) % 7 < 3) ? (
            <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#173e38" />
          ) : null,
        ),
      )}
    </svg>
  );
}

export function SettingsPage() {
  const {
    organisation,
    setOrganisation,
    retention,
    setRetention,
    notify,
    dark,
    setDark,
    resetData,
    userName,
    setUserName,
    mfaEnabled,
    setMfaEnabled,
  } = useWorkspace();
  const [draft, setDraft] = useState(organisation);
  const [tab, setTab] = useState("General");
  const [name, setName] = useState(userName);
  const [mfaOpen, setMfaOpen] = useState(false);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const save = (event: FormEvent) => {
    event.preventDefault();
    setOrganisation(draft);
    setUserName(name);
    notify("Workspace settings saved for this session.");
  };
  return (
    <>
      <PageHeading
        title="Your workspace, your way"
        description="The details, privacy choices and security behind your business."
      />
      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        {["General", "Security", "Data & privacy"].map((item) => (
          <button
            role="tab"
            aria-selected={tab === item}
            className={tab === item ? "active" : ""}
            key={item}
            onClick={() => setTab(item)}
          >
            {item}
          </button>
        ))}
      </div>
      <Notice tone="neutral">
        This is a prototype workspace. Settings last for this session; MFA is a demonstration and
        does not secure a real account.
      </Notice>
      {tab === "General" && (
        <form onSubmit={save}>
          <div className="settings-grid">
            <div className="form-stack">
              <section className="card form-card">
                <SectionTitle
                  title="Account details"
                  subtitle="How you appear in your workspace."
                  right={<UserRound size={20} className="muted" />}
                />
                <div className="settings-profile">
                  <span className="profile-avatar">AS</span>
                  <div>
                    <strong>{name}</strong>
                    <small>Workspace owner</small>
                  </div>
                  <Badge tone="teal">Owner</Badge>
                </div>
                <div className="form-grid">
                  <Field label="Full name" required className="span-2">
                    <input
                      required
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </Field>
                  <Field label="Email address" required className="span-2">
                    <input
                      required
                      type="email"
                      value={draft.email}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, email: event.target.value }))
                      }
                    />
                  </Field>
                  <Field label="Phone number" className="span-2">
                    <input
                      type="tel"
                      value={draft.phone}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, phone: event.target.value }))
                      }
                    />
                  </Field>
                </div>
              </section>
              <section className="card form-card">
                <SectionTitle
                  title="Organisation"
                  subtitle="Your business details, as they appear in the pack."
                  right={<Building2 size={20} className="muted" />}
                />
                <div className="form-stack">
                  <Field label="Organisation name" required>
                    <input
                      required
                      value={draft.name}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, name: event.target.value }))
                      }
                    />
                  </Field>
                  <Field label="Registered address">
                    <textarea
                      rows={3}
                      value={draft.address}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, address: event.target.value }))
                      }
                    />
                  </Field>
                </div>
              </section>
            </div>
            <div className="form-stack">
              <section className="card form-card">
                <SectionTitle
                  title="Your Udyam details"
                  subtitle="Keep your registration information close at hand."
                  right={<ShieldCheck size={20} className="muted" />}
                />
                <div className="form-stack">
                  <Field label="Udyam or Udyam Assist number">
                    <input
                      value={draft.udyam}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, udyam: event.target.value }))
                      }
                    />
                  </Field>
                  <Field label="Enterprise category">
                    <Select
                      value={draft.category}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, category: event.target.value }))
                      }
                    >
                      <option>Micro</option>
                      <option>Small</option>
                    </Select>
                  </Field>
                  <Field label="Registration date">
                    <input
                      type="date"
                      value={draft.registration}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, registration: event.target.value }))
                      }
                    />
                  </Field>
                </div>
                <Notice tone="amber">
                  We don’t verify eligibility. A professional should check registration timing and
                  other relevant requirements.
                </Notice>
              </section>
              <section className="card form-card appearance-card">
                <SectionTitle title="Appearance" subtitle="A comfortable view, day or night." />
                <div className="appearance-options">
                  <button
                    type="button"
                    className={!dark ? "appearance-active" : ""}
                    onClick={() => setDark(false)}
                  >
                    <span className="theme-preview theme-preview-light">
                      <i />
                      <i />
                      <i />
                    </span>
                    <strong>Light</strong>
                    {!dark && <Check size={14} />}
                  </button>
                  <button
                    type="button"
                    className={dark ? "appearance-active" : ""}
                    onClick={() => setDark(true)}
                  >
                    <span className="theme-preview theme-preview-dark">
                      <i />
                      <i />
                      <i />
                    </span>
                    <strong>Dark</strong>
                    {dark && <Check size={14} />}
                  </button>
                </div>
              </section>
            </div>
          </div>
          <div className="flow-footer">
            <span className="muted small">
              <LockKeyhole size={14} />
              Your details are only used in your workspace.
            </span>
            <Button type="submit">
              Save changes
              <Check size={16} />
            </Button>
          </div>
        </form>
      )}
      {tab === "Security" && (
        <section className="card form-card security-card">
          <SectionTitle
            title="Two-step verification"
            subtitle="An extra layer of protection for your evidence."
            right={
              <Badge tone={mfaEnabled ? "green" : "amber"}>
                {mfaEnabled ? "Demo enabled" : "Not set up"}
              </Badge>
            }
          />
          <div className="mfa-description">
            <span className="mfa-icon">
              <Smartphone size={32} strokeWidth={1.4} />
              <ShieldCheck size={20} />
            </span>
            <div>
              <h2>A password is one step. Make it two.</h2>
              <p>
                Use an authenticator app to generate a one-time code when you sign in. In this
                prototype, you can explore the setup without connecting a real authenticator.
              </p>
              <Button
                variant={mfaEnabled ? "secondary" : "primary"}
                onClick={() => {
                  if (mfaEnabled) {
                    setMfaEnabled(false);
                    notify("Demonstration MFA turned off.");
                  } else {
                    setCode("");
                    setCodeError("");
                    setMfaOpen(true);
                  }
                }}
                icon={<KeyRound size={16} />}
              >
                {mfaEnabled ? "Turn off demo MFA" : "Set up two-step verification"}
              </Button>
            </div>
          </div>
          <Notice tone="neutral">
            No real authentication is enabled in this prototype. Never enter a real security code or
            account secret here.
          </Notice>
        </section>
      )}
      {tab === "Data & privacy" && (
        <div className="form-stack">
          <section className="card form-card data-settings-card">
            <SectionTitle
              title="Document retention"
              subtitle="Choose how long documents should be retained in the production design."
              right={<CalendarDays size={21} className="muted" />}
            />
            <Field label="Auto-delete documents after">
              <Select
                value={retention}
                onChange={(event) => {
                  setRetention(event.target.value);
                  notify(
                    `Retention preference set to ${event.target.value} days for this session.`,
                  );
                }}
              >
                <option value="7">7 days</option>
                <option value="30">30 days (recommended)</option>
                <option value="90">90 days</option>
              </Select>
            </Field>
            <Notice tone="teal" icon={<LockKeyhole size={18} />}>
              Your selected retention window will appear throughout the app. In this prototype,
              files remain only in the current browser session and are not uploaded to a server.
            </Notice>
          </section>
          <section className="card form-card delete-data-card">
            <SectionTitle
              title="Delete my data"
              subtitle="Clear the current workspace. You’re always in control."
              right={<Trash2 size={20} className="text-red" />}
            />
            <p>
              This removes cases, document references, payment assignments and review progress from
              this session. Download anything you need first.
            </p>
            <Button
              variant="danger"
              onClick={() => {
                setDeleteText("");
                setDeleteOpen(true);
              }}
              icon={<Trash2 size={15} />}
            >
              Delete my data
            </Button>
          </section>
        </div>
      )}
      {mfaOpen && (
        <Modal
          title="Set up two-step verification"
          subtitle="A safe demonstration of authenticator setup."
          onClose={() => setMfaOpen(false)}
        >
          <div className="mfa-setup-step">
            <span>1</span>
            <div>
              <h3>Open your authenticator app</h3>
              <p>
                The production flow would let you scan a secure QR code. This pattern is a visual
                demo only.
              </p>
            </div>
          </div>
          <div className="qr-container">
            <DemoQR />
            <div>
              <Badge tone="amber">Demo only</Badge>
              <strong>DUES DESK DEMO 2026</strong>
              <small>Not an active account secret.</small>
            </div>
          </div>
          <div className="mfa-setup-step">
            <span>2</span>
            <div>
              <h3>Try the verification step</h3>
              <p>
                Use the sample code <strong>123456</strong>. Don’t use a real one-time code.
              </p>
            </div>
          </div>
          <Field label="6-digit demonstration code">
            <input
              className="mfa-code"
              autoComplete="off"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, ""));
                setCodeError("");
              }}
              placeholder="000000"
            />
            {codeError && (
              <span className="field-error" role="alert">
                {codeError}
              </span>
            )}
          </Field>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setMfaOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={code.length !== 6}
              onClick={() => {
                if (code !== "123456") {
                  setCodeError("For this demonstration, enter 123456.");
                  return;
                }
                setMfaEnabled(true);
                setMfaOpen(false);
                notify("MFA setup demonstration complete. Real account security is not enabled.");
              }}
            >
              Verify demo code
              <ShieldCheck size={15} />
            </Button>
          </div>
        </Modal>
      )}
      {deleteOpen && (
        <Modal
          title="Clear this workspace?"
          subtitle="This cannot be undone within the current session."
          onClose={() => setDeleteOpen(false)}
        >
          <Notice tone="red" icon={<Trash2 size={18} />}>
            Cases, documents, payment assignments and review progress will be cleared. This
            prototype has no server data to delete.
          </Notice>
          <Field label="Type DELETE to confirm">
            <input
              value={deleteText}
              onChange={(event) => setDeleteText(event.target.value)}
              placeholder="DELETE"
              autoComplete="off"
            />
          </Field>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              Keep my data
            </Button>
            <Button
              variant="danger"
              disabled={deleteText !== "DELETE"}
              onClick={() => {
                setDeleteOpen(false);
                resetData();
              }}
            >
              Delete workspace data
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
