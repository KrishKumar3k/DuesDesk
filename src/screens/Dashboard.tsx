import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock3,
  FileCheck2,
  FilePlus2,
  Files,
  FolderOpen,
  ListFilter,
  MoreHorizontal,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useWorkspace } from "../workspace";
import { Badge, Button, EmptyState, PageHeading, StatusBadge } from "../components/ui";
import { money, type CaseStatus } from "../data";

function EvidenceIllustration() {
  return (
    <div className="evidence-illustration" aria-hidden="true">
      <div className="illustration-orbit orbit-one" />
      <div className="illustration-orbit orbit-two" />
      <div className="mini-paper mini-paper-back">
        <span />
        <span />
        <span />
      </div>
      <div className="mini-paper mini-paper-front">
        <div className="mini-paper-heading">
          <i />
          <b />
        </div>
        <span />
        <span />
        <span className="short" />
        <div className="mini-paper-check">
          <Check size={13} />
        </div>
      </div>
      <div className="illustration-star star-one">+</div>
      <div className="illustration-star star-two">+</div>
    </div>
  );
}

export function Dashboard({ onActivity }: { onActivity: () => void }) {
  const { cases, newCase, openCase, navigate } = useWorkspace();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"All cases" | CaseStatus>("All cases");
  const [sort, setSort] = useState("updated");
  const [pageSize, setPageSize] = useState(6);
  const [page, setPage] = useState(1);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const total = cases.reduce((sum, item) => sum + item.amount, 0);
  const count = (status: CaseStatus) => cases.filter((item) => item.status === status).length;
  const filtered = useMemo(() => {
    const result = cases.filter(
      (item) =>
        (filter === "All cases" || item.status === filter) &&
        `${item.buyer} ${item.id}`.toLowerCase().includes(search.toLowerCase()),
    );
    if (sort === "amount") result.sort((a, b) => b.amount - a.amount);
    if (sort === "buyer") result.sort((a, b) => a.buyer.localeCompare(b.buyer));
    return result;
  }, [cases, search, filter, sort]);
  const visible = filtered.slice((page - 1) * pageSize, page * pageSize);
  const setStatus = (value: "All cases" | CaseStatus) => {
    setFilter(value);
    setPage(1);
  };

  return (
    <div className="dashboard">
      <PageHeading
        eyebrow="A LITTLE CLARITY GOES A LONG WAY"
        title="Your cases, at a glance"
        description="Bring your evidence together. Move forward with confidence."
        actions={
          <Button onClick={newCase} icon={<Plus size={18} />}>
            New case
          </Button>
        }
      />
      <div className="stats-grid">
        <div className="stat-card stat-primary">
          <div className="stat-label">
            Total outstanding
            <span className="stat-icon">
              <span className="rupee-icon">₹</span>
            </span>
          </div>
          <div className="stat-value">{money(total)}</div>
          <div className="stat-bottom">
            <span>Principal across all cases</span>
            <svg className="sparkline" viewBox="0 0 94 28" aria-hidden="true">
              <path
                d="M1 22 L14 22 L23 15 L35 18 L44 10 L56 13 L67 6 L78 9 L93 2"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path
                d="M1 22 L14 22 L23 15 L35 18 L44 10 L56 13 L67 6 L78 9 L93 2 L93 28 L1 28 Z"
                fill="currentColor"
                opacity=".06"
              />
            </svg>
          </div>
        </div>
        <button className="stat-card" onClick={() => setStatus("All cases")}>
          <div className="stat-label">
            Active cases
            <span className="stat-icon">
              <FolderOpen size={18} strokeWidth={1.6} />
            </span>
          </div>
          <div className="stat-value">{String(cases.length).padStart(2, "0")}</div>
          <div className="stat-bottom">
            <span>{cases.reduce((sum, item) => sum + item.invoices, 0)} invoices in one place</span>
            <ArrowUpRight size={16} />
          </div>
        </button>
        <button
          className={`stat-card ${filter === "Needs review" ? "stat-selected" : ""}`}
          onClick={() => setStatus("Needs review")}
        >
          <div className="stat-label">
            Needs your review
            <span className="stat-icon icon-amber">
              <Clock3 size={18} strokeWidth={1.7} />
            </span>
          </div>
          <div className="stat-value">
            {String(count("Needs review")).padStart(2, "0")}
            <span className="stat-value-note">cases</span>
          </div>
          <div className="stat-bottom">
            <span>
              <i className="status-dot amber" />A few details to check
            </span>
            <ArrowUpRight size={16} />
          </div>
        </button>
        <button
          className={`stat-card ${filter === "Ready" ? "stat-selected" : ""}`}
          onClick={() => setStatus("Ready")}
        >
          <div className="stat-label">
            Ready to export
            <span className="stat-icon icon-green">
              <FileCheck2 size={18} strokeWidth={1.7} />
            </span>
          </div>
          <div className="stat-value">
            {String(count("Ready")).padStart(2, "0")}
            <span className="stat-value-note">cases</span>
          </div>
          <div className="stat-bottom">
            <span>
              <i className="status-dot green" />
              Evidence packs good to go
            </span>
            <ArrowUpRight size={16} />
          </div>
        </button>
      </div>

      <section className="cases-card card">
        <div className="cases-card-top">
          <div className="case-tabs" role="tablist" aria-label="Filter cases">
            {(["All cases", "Needs review", "Ready", "Draft"] as const).map((tab) => (
              <button
                role="tab"
                aria-selected={filter === tab}
                className={filter === tab ? "tab-active" : ""}
                key={tab}
                onClick={() => setStatus(tab)}
              >
                {tab}
                <span>{tab === "All cases" ? cases.length : count(tab)}</span>
              </button>
            ))}
          </div>
          <button className="text-button activity-link" onClick={onActivity}>
            <Clock3 size={14} />
            View activity
          </button>
        </div>
        <div className="table-toolbar">
          <div className="search-field">
            <Search size={17} />
            <input
              ref={searchInput}
              aria-label="Search cases"
              placeholder="Search buyer name or case ID..."
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
            {search && (
              <button
                className="icon-button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
              >
                <X size={14} />
              </button>
            )}
            <kbd>⌘ K</kbd>
          </div>
          <div className="table-filters">
            <div className="filter-select">
              <ListFilter size={15} />
              <select
                aria-label="Filter by status"
                value={filter}
                onChange={(event) => setStatus(event.target.value as typeof filter)}
              >
                <option value="All cases">All statuses</option>
                <option>Needs review</option>
                <option>Ready</option>
                <option>Draft</option>
              </select>
              <ChevronDown size={13} />
            </div>
            <div className="sort-select">
              <span>Sort by:</span>
              <select
                aria-label="Sort cases"
                value={sort}
                onChange={(event) => setSort(event.target.value)}
              >
                <option value="updated">Last updated</option>
                <option value="amount">Outstanding amount</option>
                <option value="buyer">Buyer name</option>
              </select>
              <ChevronDown size={13} />
            </div>
          </div>
        </div>
        {visible.length ? (
          <>
            <div className="table-scroll">
              <table className="cases-table">
                <thead>
                  <tr>
                    <th className="buyer-th">Buyer / Case ID</th>
                    <th className="center-cell">Invoices</th>
                    <th className="amount-cell">Principal outstanding</th>
                    <th>Readiness</th>
                    <th>
                      Last updated
                      <ArrowDown size={12} />
                    </th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <button className="buyer-cell" onClick={() => openCase(item)}>
                          <span className={`buyer-avatar avatar-${item.color}`}>
                            {item.initials}
                          </span>
                          <span>
                            <strong>{item.buyer}</strong>
                            <small>{item.id}</small>
                          </span>
                        </button>
                      </td>
                      <td className="center-cell">
                        <span className="invoice-count">
                          {String(item.invoices).padStart(2, "0")}
                        </span>
                      </td>
                      <td className="amount-cell principal-cell">{money(item.amount)}</td>
                      <td>
                        <button
                          className="status-link"
                          onClick={() =>
                            openCase(
                              item,
                              item.status === "Draft"
                                ? "upload"
                                : item.status === "Ready"
                                  ? "pack"
                                  : "review",
                            )
                          }
                        >
                          <StatusBadge status={item.status} />
                        </button>
                      </td>
                      <td className="updated-cell">{item.updated}</td>
                      <td>
                        <details className="dropdown row-dropdown">
                          <summary className="icon-button" aria-label={`Actions for ${item.buyer}`}>
                            <MoreHorizontal size={19} />
                          </summary>
                          <div className="dropdown-menu">
                            <button onClick={() => openCase(item)}>
                              <FolderOpen size={15} />
                              Open case
                            </button>
                            <button onClick={() => openCase(item, "upload")}>
                              <Files size={15} />
                              View documents
                            </button>
                            <button onClick={() => openCase(item, "pack")}>
                              <ArrowDownToLine size={15} />
                              Preview pack
                            </button>
                          </div>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-pagination">
              <span>
                Showing{" "}
                <strong>
                  {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filtered.length)}
                </strong>{" "}
                of <strong>{filtered.length}</strong> cases
              </span>
              <div>
                <label className="rows-per-page">
                  Rows per page
                  <select
                    aria-label="Rows per page"
                    value={pageSize}
                    onChange={(event) => {
                      setPageSize(Number(event.target.value));
                      setPage(1);
                    }}
                  >
                    <option value="6">6</option>
                    <option value="10">10</option>
                    <option value="25">25</option>
                  </select>
                  <ChevronDown size={12} />
                </label>
                <button
                  className="pagination-arrow"
                  aria-label="Previous page"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button className="page-number" aria-label={`Page ${page}`}>
                  {page}
                </button>
                <button
                  className="pagination-arrow"
                  aria-label="Next page"
                  disabled={page * pageSize >= filtered.length}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <EmptyState
            title={
              cases.length ? "No cases found" : "A clear starting point for every unpaid invoice."
            }
            description={
              cases.length
                ? "Try a different buyer name, case ID or status."
                : "Create your first case, add your documents, and we’ll help you turn the details into an organised evidence pack."
            }
            action={
              cases.length ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearch("");
                    setStatus("All cases");
                  }}
                >
                  Clear filters
                </Button>
              ) : (
                <Button onClick={newCase} icon={<Plus size={17} />}>
                  Create your first case
                </Button>
              )
            }
          />
        )}
      </section>

      <div className="dashboard-bottom">
        <section className="getting-started-card">
          <EvidenceIllustration />
          <div>
            <span className="eyebrow">GOOD EVIDENCE STARTS HERE</span>
            <h2>A few documents. A clearer picture.</h2>
            <p>Invoices, purchase orders, delivery records — start with what you have.</p>
            <button className="text-button" onClick={() => navigate("upload")}>
              See what to upload
              <ArrowRight size={14} />
            </button>
          </div>
        </section>
        <section className="reassurance-card">
          <div className="reassurance-icon">
            <ShieldCheck size={23} strokeWidth={1.5} />
          </div>
          <div>
            <h3>Prepared, not promised.</h3>
            <p>We help you organise evidence, not offer legal advice or guarantee recovery.</p>
            <span>Clear facts. Informed next steps.</span>
          </div>
        </section>
      </div>
      <div className="workspace-note">
        <span className="status-dot green" />
        Your workspace is up to date<span className="workspace-note-divider">·</span>Last synced
        today at 10:42 am<Badge tone="neutral">Sample data</Badge>
      </div>
    </div>
  );
}
