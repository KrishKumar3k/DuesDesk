import { useState } from "react";
import {
  ArrowRight,
  Bell,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Files,
  FolderClosed,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  PackageOpen,
  PanelLeftClose,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { WorkspaceProvider, useWorkspace } from "./workspace";
import {
  Badge,
  Button,
  Drawer,
  EmptyState,
  Modal,
  SourceModal,
  StatusBadge,
  Toast,
} from "./components/ui";
import { Dashboard } from "./screens/Dashboard";
import { CaseDetails, UploadDocuments } from "./screens/Intake";
import { FactReview } from "./screens/FactReview";
import { Timeline, Readiness, Payments } from "./screens/Evidence";
import { Pack, SettingsPage } from "./screens/Output";
import { disclaimer, type Route } from "./data";

const steps: { label: string; route: Route; group: Route[] }[] = [
  { label: "Case details", route: "details", group: ["details"] },
  { label: "Upload", route: "upload", group: ["upload"] },
  { label: "Review facts", route: "review", group: ["review", "timeline"] },
  { label: "Readiness", route: "readiness", group: ["readiness", "payments"] },
  { label: "Pack", route: "pack", group: ["pack"] },
];

function Stepper() {
  const { route, navigate, currentCase, documents, allFactsConfirmed, allReviewed, generated } =
    useWorkspace();
  const activeIndex = steps.findIndex((step) => step.group.includes(route));
  const completed = [
    Boolean(currentCase),
    documents.some((doc) => doc.status !== "Failed"),
    allFactsConfirmed,
    allReviewed,
    generated,
  ];
  return (
    <nav className="stepper" aria-label="Case preparation steps">
      {steps.map((step, index) => (
        <button
          key={step.route}
          className={`step ${index === activeIndex ? "step-active" : completed[index] ? "step-complete" : ""}`}
          aria-current={index === activeIndex ? "step" : undefined}
          onClick={() => navigate(step.route)}
        >
          <span className="step-number">
            {index !== activeIndex && completed[index] ? (
              <Check size={14} strokeWidth={2.5} />
            ) : (
              index + 1
            )}
          </span>
          <span>{step.label}</span>
          {index < steps.length - 1 && <span className="step-connector" />}
        </button>
      ))}
    </nav>
  );
}

function AppShell() {
  const workspace = useWorkspace();
  const { route, navigate, currentCase, cases, dark, setDark, newCase } = workspace;
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const caseScreen = !["cases", "settings"].includes(route);
  const navigateTo = (next: Route) => {
    navigate(next);
    setSidebarOpen(false);
  };
  const nav = [
    {
      label: "Cases",
      icon: FolderClosed,
      route: "cases" as Route,
      active: !["upload", "pack", "settings"].includes(route),
      count: cases.length,
    },
    { label: "Documents", icon: Files, route: "upload" as Route, active: route === "upload" },
    { label: "Packs", icon: PackageOpen, route: "pack" as Route, active: route === "pack" },
  ];

  return (
    <div className="app-layout">
      {sidebarOpen && (
        <button
          className="sidebar-overlay"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <button className="brand" onClick={() => navigateTo("cases")} aria-label="DuesDesk home">
          <img src="/duesdesk-logo-transparent.png" alt="" />
        </button>
        <button
          className="sidebar-mobile-close icon-button"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        >
          <X size={20} />
        </button>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {nav.map((item) => (
            <button
              key={item.label}
              className={`nav-item ${item.active ? "nav-active" : ""}`}
              onClick={() => navigateTo(item.route)}
            >
              <item.icon size={19} strokeWidth={1.7} />
              <span>{item.label}</span>
              {item.count !== undefined && <span className="nav-count">{item.count}</span>}
            </button>
          ))}
        </nav>
        <div className="nav-divider" />
        <button
          className={`nav-item ${route === "settings" ? "nav-active" : ""}`}
          onClick={() => navigateTo("settings")}
        >
          <Settings size={19} strokeWidth={1.7} />
          <span>Settings</span>
        </button>
        <div className="sidebar-bottom">
          <div className="sidebar-guidance">
            <span className="guidance-icon">
              <ShieldCheck size={21} strokeWidth={1.6} />
            </span>
            <h3>A little more peace of mind.</h3>
            <p>
              Your documents are yours.
              <br />
              You decide what to share.
            </p>
            <button onClick={() => setPrivacyOpen(true)}>
              Our privacy promise
              <ArrowRight size={13} />
            </button>
          </div>
          <div className="theme-switch" aria-label="Colour theme">
            <button
              className={!dark ? "theme-selected" : ""}
              onClick={() => setDark(false)}
              aria-pressed={!dark}
            >
              <Sun size={15} />
              Light
            </button>
            <button
              className={dark ? "theme-selected" : ""}
              onClick={() => setDark(true)}
              aria-pressed={dark}
            >
              <Moon size={15} />
              Dark
            </button>
          </div>
          <button className="organisation-switch" onClick={() => navigateTo("settings")}>
            <span className="org-avatar">
              {workspace.organisation.name
                .split(" ")
                .map((word) => word[0])
                .slice(0, 2)
                .join("")}
            </span>
            <span>
              <strong>{workspace.organisation.name}</strong>
              <small>{workspace.organisation.category} enterprise</small>
            </span>
            <ChevronDown size={14} />
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={21} />
            </button>
            <span className="topbar-section-icon">
              <LayoutGrid size={17} strokeWidth={1.7} />
            </span>
            <button className="breadcrumb-root" onClick={() => navigate("cases")}>
              {route === "settings" ? "Workspace" : "Cases"}
            </button>
            <ChevronRight size={13} className="breadcrumb-chevron" />
            {caseScreen && currentCase ? (
              <details className="dropdown case-picker">
                <summary aria-label={`Switch case. Current buyer: ${currentCase.buyer}`}>
                  <span className="case-picker-title">
                    <strong>
                      Invoice evidence <span>{currentCase.id}</span>
                    </strong>
                    <small>{currentCase.buyer}</small>
                  </span>
                  <ChevronDown size={13} />
                </summary>
                <div className="dropdown-menu case-picker-menu">
                  <div className="case-picker-label">
                    SWITCH CASE<span>Saved in this session</span>
                  </div>
                  {cases.map((item) => (
                    <button
                      key={item.id}
                      className={item.id === currentCase.id ? "case-picker-current" : ""}
                      onClick={(event) => {
                        workspace.openCase(item, route);
                        event.currentTarget.closest("details")?.removeAttribute("open");
                      }}
                    >
                      <span className={`buyer-avatar avatar-${item.color}`}>{item.initials}</span>
                      <span>
                        <strong>{item.buyer}</strong>
                        <small>{item.id}</small>
                      </span>
                      {item.id === currentCase.id && <Check size={15} />}
                    </button>
                  ))}
                  <button className="case-picker-new" onClick={newCase}>
                    <Plus size={15} />
                    Create a new case
                  </button>
                </div>
              </details>
            ) : (
              <span className="breadcrumb-current">
                {route === "cases"
                  ? "Overview"
                  : route === "settings"
                    ? "Settings"
                    : (currentCase?.buyer ?? "New case")}
              </span>
            )}
            {caseScreen && currentCase && (
              <span className="topbar-case-status">
                <StatusBadge status={currentCase.status} />
              </span>
            )}
          </div>
          <div className="topbar-right">
            <span className="demo-label">
              <span />
              Demo workspace
            </span>
            <div className="topbar-divider" />
            <button
              className="icon-button help-button"
              aria-label="Help and getting started"
              onClick={() => setHelpOpen(true)}
            >
              <CircleHelp size={19} strokeWidth={1.7} />
            </button>
            <button
              className="icon-button notification-button"
              aria-label="Recent activity"
              onClick={() => setActivityOpen(true)}
            >
              <Bell size={19} strokeWidth={1.7} />
              <i />
            </button>
            <details className="user-dropdown dropdown">
              <summary aria-label="User menu">
                <span className="user-avatar">
                  {workspace.userName
                    .split(" ")
                    .map((word) => word[0])
                    .slice(0, 2)
                    .join("")}
                </span>
                <ChevronDown size={13} />
              </summary>
              <div className="dropdown-menu">
                <div className="menu-user">
                  <strong>{workspace.userName}</strong>
                  <small>Workspace owner</small>
                </div>
                <button
                  onClick={(event) => {
                    navigate("settings");
                    event.currentTarget.closest("details")?.removeAttribute("open");
                  }}
                >
                  <Settings size={15} />
                  Account settings
                </button>
                <button onClick={() => setDark(!dark)}>
                  {dark ? <Sun size={15} /> : <Moon size={15} />}
                  {dark ? "Use light theme" : "Use dark theme"}
                </button>
                <button onClick={() => setHelpOpen(true)}>
                  <BookOpen size={15} />
                  About this prototype
                </button>
              </div>
            </details>
          </div>
        </header>
        <main
          className={`page-content ${caseScreen ? "case-content" : ""} ${route === "review" ? "review-page-content" : ""}`}
        >
          {caseScreen && <Stepper />}
          {caseScreen && !currentCase && route !== "details" ? (
            <EmptyState
              title="Choose a case to continue"
              description="Each case keeps its own documents, confirmed facts, payments and pack versions. Select an existing case or create a new one."
              action={
                <div className="empty-state-actions">
                  <Button variant="secondary" onClick={() => navigate("cases")}>
                    View cases
                  </Button>
                  <Button onClick={newCase} icon={<Plus size={15} />}>
                    New case
                  </Button>
                </div>
              }
            />
          ) : (
            <div key={caseScreen ? (currentCase?.id ?? "new") : route} className="screen-container">
              {route === "cases" && <Dashboard onActivity={() => setActivityOpen(true)} />}
              {route === "details" && <CaseDetails />}
              {route === "upload" && <UploadDocuments />}
              {route === "review" && <FactReview />}
              {route === "timeline" && <Timeline />}
              {route === "readiness" && <Readiness />}
              {route === "payments" && <Payments />}
              {route === "pack" && <Pack />}
              {route === "settings" && <SettingsPage />}
            </div>
          )}
        </main>
        <footer className="app-footer">
          <span>
            <ShieldCheck size={13} />
            {disclaimer}
          </span>
          <span className="footer-right">
            Made for small businesses. Built around your evidence.
            <span className="footer-version">v1.0</span>
          </span>
        </footer>
      </div>
      <SourceModal />
      <Toast />
      {helpOpen && (
        <Modal
          title="A clearer path from documents to evidence."
          subtitle="DuesDesk brings the details together. You stay in control."
          onClose={() => setHelpOpen(false)}
        >
          <div className="help-steps">
            {[
              {
                icon: Files,
                title: "1. Bring your documents",
                text: "Add invoices, orders, delivery records, conversations and bank statements.",
              },
              {
                icon: Check,
                title: "2. Check every important fact",
                text: "Compare extracted details with their source. Re-enter uncertain amounts and resolve differences.",
              },
              {
                icon: PackageOpen,
                title: "3. Prepare an evidence pack",
                text: "Review what’s missing, check the calculation, and export a structured PDF.",
              },
            ].map((item) => (
              <div key={item.title}>
                <span>
                  <item.icon size={21} />
                </span>
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="notice notice-neutral">
            <Sparkles size={18} />
            <div>
              This is an interactive prototype with sample records. Changes last only for this
              session. Files are not sent to a server, and account security controls are
              demonstrations.
            </div>
          </div>
          <div className="modal-actions">
            <Button onClick={() => setHelpOpen(false)}>
              Got it
              <Check size={16} />
            </Button>
          </div>
        </Modal>
      )}
      {privacyOpen && (
        <Modal
          title="Your evidence. Your control."
          subtitle="A transparent approach to your documents."
          onClose={() => setPrivacyOpen(false)}
        >
          <div className="privacy-points">
            <p>
              <ShieldCheck size={20} />
              <span>
                <strong>Private by design</strong>In the production design, files are encrypted and
                access is limited to your workspace.
              </span>
            </p>
            <p>
              <Files size={20} />
              <span>
                <strong>A clear retention window</strong>Choose 7, 30 or 90 days in Settings. The
                current prototype does not store uploaded files on a server.
              </span>
            </p>
            <p>
              <LogOut size={20} />
              <span>
                <strong>You choose what leaves</strong>Review your pack before downloading or
                sharing it. We never contact the buyer.
              </span>
            </p>
          </div>
          <div className="modal-actions">
            <Button
              variant="secondary"
              onClick={() => {
                setPrivacyOpen(false);
                navigate("settings");
              }}
            >
              Manage data settings
              <ArrowRight size={16} />
            </Button>
          </div>
        </Modal>
      )}
      {activityOpen && (
        <Drawer title="Workspace activity" onClose={() => setActivityOpen(false)}>
          <p className="muted drawer-description">A simple record of what’s moving forward.</p>
          <div className="activity-day">TODAY · 12 MAR 2026</div>
          {[
            {
              icon: Check,
              title: "14 facts confirmed",
              text: "Meridian Retail Pvt. Ltd.",
              time: "10:42 am",
              color: "green",
            },
            {
              icon: PackageOpen,
              title: "Evidence pack is ready",
              text: "Sunrise Textiles · Version 1",
              time: "9:15 am",
              color: "teal",
            },
            {
              icon: Files,
              title: "3 documents added",
              text: "Meridian Retail Pvt. Ltd.",
              time: "9:02 am",
              color: "blue",
            },
          ].map((item, index) => (
            <div className="activity-item" key={item.title}>
              <span className={`activity-icon avatar-${item.color}`}>
                <item.icon size={17} />
              </span>
              <div>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
                <small>{item.time}</small>
                <button
                  className="text-button"
                  onClick={() => {
                    setActivityOpen(false);
                    workspace.openCase(
                      cases[index === 1 ? 1 : 0] ?? initialFallback,
                      index === 1 ? "pack" : "review",
                    );
                  }}
                >
                  Open case
                  <ArrowRight size={13} />
                </button>
              </div>
            </div>
          ))}
        </Drawer>
      )}
    </div>
  );
}

const initialFallback = {
  id: "DD-2026-001",
  buyer: "Meridian Retail Pvt. Ltd.",
  initials: "MR",
  color: "teal",
  invoices: 3,
  amount: 745000,
  status: "Needs review" as const,
  updated: "Today",
};

export default function App() {
  return (
    <WorkspaceProvider>
      <AppShell />
    </WorkspaceProvider>
  );
}
