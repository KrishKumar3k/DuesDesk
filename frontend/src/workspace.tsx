import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  initialCases,
  type Case,
  type Fact,
  type GeneratedPack,
  type Route,
  type Source,
  type UploadedDocument,
} from "./data";
import {
  createEmptySession,
  createInitialSessions,
  createSampleSession,
  getFactProgress,
  getPrincipal,
  reviseSession,
  saveSessionPack,
  type CaseSession,
} from "./case-session";
import { calculateInterest, type Payment } from "./calculations";
import { isApiEnabled } from "./api/client";
import { confirmFactApi, editFactApi, rejectFactApi } from "./api/evidence";

type Organisation = {
  name: string;
  email: string;
  phone: string;
  udyam: string;
  category: string;
  registration: string;
  address: string;
};
type BuyerDetails = Record<string, { gstin: string; address: string }>;
const routes: Route[] = [
  "cases",
  "details",
  "upload",
  "review",
  "timeline",
  "readiness",
  "payments",
  "pack",
  "settings",
];
const getRoute = (): Route => {
  const value = window.location.hash.replace(/^#\/?/, "") as Route;
  return routes.includes(value) ? value : "cases";
};
const applyState = <T,>(action: SetStateAction<T>, previous: T): T =>
  typeof action === "function" ? (action as (value: T) => T)(previous) : action;

function useWorkspaceState() {
  const apiMode = isApiEnabled();
  const [route, setRoute] = useState<Route>(getRoute);
  const [caseRecords, setCases] = useState<Case[]>(() => (apiMode ? [] : initialCases));
  const [currentCaseId, setCurrentCaseId] = useState<string | null>(() =>
    apiMode ? null : initialCases[0].id,
  );
  const [sessions, setSessions] = useState<Record<string, CaseSession>>(() =>
    apiMode ? {} : createInitialSessions(),
  );
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const detached = useMemo(() => createEmptySession(), []);
  const session = sessions[currentCaseId ?? ""] ?? detached;
  const {
    documents,
    facts,
    sourceFacts,
    supportingFacts,
    payments,
    reviewed,
    pack,
    packVersion,
    revision,
    sampleMode,
  } = session;
  const [source, setSource] = useState<Source | null>(null);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dark, setDark] = useState(false);
  const [userName, setUserName] = useState("Anita Sharma");
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [retention, setRetention] = useState("30");
  const [buyerDetails, setBuyerDetails] = useState<BuyerDetails>(
    Object.fromEntries(
      initialCases.map((item) => [
        item.id,
        {
          gstin: "09AALCM6821F1Z4",
          address: "Plot 18, Sector 63, Noida, Uttar Pradesh 201301",
        },
      ]),
    ),
  );
  const [organisation, setOrganisation] = useState<Organisation>({
    name: "Sharma Enterprises",
    email: "anita@sharmaenterprises.in",
    phone: "+91 98100 24580",
    udyam: "UDYAM-DL-01-0123456",
    category: "Micro",
    registration: "2026-01-18",
    address: "42, Okhla Industrial Area, Phase II, New Delhi, Delhi 110020",
  });
  const previousOrganisation = useRef(organisation);
  const previousBuyers = useRef(buyerDetails);
  const previousCases = useRef(caseRecords);
  const progress = getFactProgress(session);
  const confirmedCount = progress.confirmed;
  const factCount = progress.total;
  const allFactsConfirmed = progress.complete;
  const allReviewed = ["acceptance", "objection", "udyam", "terms"].every((id) =>
    Boolean(reviewed[id]),
  );
  const principal = getPrincipal(session);
  const cases = caseRecords.map((item) => {
    const own = sessions[item.id];
    if (!own) return item;
    const complete =
      getFactProgress(own).complete &&
      ["acceptance", "objection", "udyam", "terms"].every((id) => Boolean(own.reviewed[id])) &&
      calculateInterest(own.facts, own.payments, own.reviewed).ready;
    const hasAmount = own.facts.some((fact) => fact.id === "amount" && fact.value);
    return {
      ...item,
      status: (complete
        ? "Ready"
        : own.documents.length
          ? "Needs review"
          : "Draft") as Case["status"],
      amount: hasAmount ? Math.max(0, getPrincipal(own) + own.otherPrincipal) : item.amount,
      invoices: Math.max(
        item.invoices,
        own.facts.some((fact) => fact.id === "number" && fact.value) ? 1 : 0,
      ),
      updated: own.revision ? "Just now" : item.updated,
    };
  });
  const currentCase = cases.find((item) => item.id === currentCaseId) ?? null;

  const updateSession = useCallback(
    (update: (previous: CaseSession) => CaseSession) => {
      if (!currentCaseId) return;
      setSessions((current) => {
        const previous = current[currentCaseId];
        if (!previous) return current;
        const next = update(previous);
        return next === previous ? current : { ...current, [currentCaseId]: next };
      });
    },
    [currentCaseId],
  );
  const setDocuments = useCallback(
    (action: SetStateAction<UploadedDocument[]>) => {
      updateSession((current) =>
        reviseSession(current, { documents: applyState(action, current.documents) }),
      );
    },
    [updateSession],
  );
  const setFacts = useCallback(
    (action: SetStateAction<Fact[]>) => {
      updateSession((current) =>
        reviseSession(current, { facts: applyState(action, current.facts) }),
      );
    },
    [updateSession],
  );
  const setPayments = useCallback(
    (action: SetStateAction<Payment[]>) => {
      updateSession((current) =>
        reviseSession(current, { payments: applyState(action, current.payments) }),
      );
    },
    [updateSession],
  );
  const setReviewed = useCallback(
    (action: SetStateAction<Record<string, string>>) => {
      updateSession((current) =>
        reviseSession(current, { reviewed: applyState(action, current.reviewed) }),
      );
    },
    [updateSession],
  );
  const savePack = useCallback(
    (result: GeneratedPack, expectedRevision: number) => {
      if (!currentCaseId || sessionsRef.current[currentCaseId]?.revision !== expectedRevision)
        return false;
      updateSession((current) => saveSessionPack(current, result, expectedRevision));
      return true;
    },
    [currentCaseId, updateSession],
  );

  useEffect(() => {
    const onHashChange = () => setRoute(getRoute());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    document.title = `DuesDesk · ${route === "cases" ? "Your cases" : route === "settings" ? "Settings" : (currentCase?.buyer ?? "New case")}`;
    setSource(null);
  }, [route, currentCaseId, currentCase?.buyer]);
  useEffect(() => {
    const previous = previousOrganisation.current;
    if (previous === organisation) return;
    previousOrganisation.current = organisation;
    if (
      (Object.keys(previous) as (keyof Organisation)[]).every(
        (key) => previous[key] === organisation[key],
      )
    )
      return;
    setSessions((current) =>
      Object.fromEntries(
        Object.entries(current).map(([id, own]) => {
          const notes = { ...own.reviewed };
          if (
            previous.registration !== organisation.registration ||
            previous.udyam !== organisation.udyam
          )
            delete notes.udyam;
          return [id, reviseSession(own, { reviewed: notes })];
        }),
      ),
    );
  }, [organisation]);
  useEffect(() => {
    const previous = previousBuyers.current;
    previousBuyers.current = buyerDetails;
    if (previous === buyerDetails) return;
    setSessions((current) =>
      Object.fromEntries(
        Object.entries(current).map(([id, own]) => [
          id,
          previous[id]?.gstin !== buyerDetails[id]?.gstin ||
          previous[id]?.address !== buyerDetails[id]?.address
            ? reviseSession(own, {})
            : own,
        ]),
      ),
    );
  }, [buyerDetails]);
  useEffect(() => {
    const previous = previousCases.current;
    previousCases.current = caseRecords;
    const changed = caseRecords.filter((item) =>
      previous.some((old) => old.id === item.id && old.buyer !== item.buyer),
    );
    if (!changed.length) return;
    setSessions((current) =>
      Object.fromEntries(
        Object.entries(current).map(([id, own]) => [
          id,
          changed.some((item) => item.id === id) ? reviseSession(own, {}) : own,
        ]),
      ),
    );
  }, [caseRecords]);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  const navigate = (next: Route) => {
    setRoute(next);
    window.location.hash = `/${next}`;
  };
  const notify = (message: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(""), 4500);
  };
  const openCase = (item: Case, next: Route = "review") => {
    setCurrentCaseId(item.id);
    navigate(next);
  };
  const newCase = () => {
    setCurrentCaseId(null);
    navigate("details");
  };
  const createCase = (buyer: string, gstin: string, address: string) => {
    const id = `DD-2026-${String(Math.max(0, ...caseRecords.map((item) => Number(item.id.split("-").at(-1)))) + 1).padStart(3, "0")}`;
    const item: Case = {
      id,
      buyer,
      initials: buyer
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0])
        .join("")
        .toUpperCase(),
      color: "teal",
      invoices: 0,
      amount: 0,
      status: "Draft",
      updated: "Just now",
    };
    setCases((current) => [item, ...current]);
    setSessions((current) => ({ ...current, [id]: createEmptySession(buyer) }));
    setBuyerDetails((current) => ({ ...current, [id]: { gstin, address } }));
    setCurrentCaseId(id);
    navigate("upload");
    notify("Case created. Your documents and review progress stay separate from other cases.");
  };
  const confirmFact = (
    id: string,
    value?: string,
    note?: string,
    evidence?: Pick<Fact, "source" | "page" | "confidence" | "group">,
  ) => {
    if (isApiEnabled()) {
      const call =
        value !== undefined && evidence === undefined ? editFactApi(id, value) : confirmFactApi(id, value);
      call.catch(() => {});
    }
    setFacts((current) =>
      current.map((fact) =>
        fact.id === id
          ? {
              ...fact,
              confirmed: true,
              conflict: false,
              ...(value !== undefined ? { value, origin: "manual" as const } : {}),
              ...(note !== undefined ? { note } : {}),
              ...evidence,
            }
          : fact,
      ),
    );
  };
  const rejectFact = (id: string) => {
    if (isApiEnabled()) {
      rejectFactApi(id).catch(() => {});
    }
    setFacts((current) => current.filter((fact) => fact.id !== id));
    notify("Fact rejected and excluded from the pack.");
  };
  const loadSamples = () => {
    if (!currentCase) {
      notify("Create or select a case before adding sample documents.");
      return;
    }
    updateSession((current) => {
      const sample = createSampleSession({ ...currentCase, status: "Needs review" });
      const missingSamples = sample.documents.filter(
        (doc) => !current.documents.some((existing) => existing.id === doc.id),
      );
      const hasManualFacts = current.facts.some((fact) => fact.id !== "buyer" && fact.value);
      if (current.sampleMode || hasManualFacts)
        return reviseSession(current, {
          documents: [...current.documents, ...missingSamples],
          sourceFacts: current.sourceFacts.length ? current.sourceFacts : sample.sourceFacts,
        });
      return {
        ...sample,
        documents: [...current.documents, ...missingSamples],
        revision: current.revision + 1,
      };
    });
    notify("Sample documents added. Existing entries are kept; sample facts are clearly labelled.");
  };
  const resetData = () => {
    Object.values(sessions).forEach((own) =>
      own.documents.forEach((doc) => {
        if (doc.previewUrl) URL.revokeObjectURL(doc.previewUrl);
      }),
    );
    setCases([]);
    setSessions({});
    setBuyerDetails({});
    setCurrentCaseId(null);
    navigate("cases");
    notify("Cases, files, payments and review progress cleared from this session.");
  };

  return {
    route,
    navigate,
    cases,
    setCases,
    currentCase,
    currentCaseId,
    openCase,
    newCase,
    createCase,
    documents,
    setDocuments,
    facts,
    setFacts,
    sourceFacts,
    supportingFacts,
    confirmFact,
    rejectFact,
    confirmedCount,
    factCount,
    allFactsConfirmed,
    source,
    setSource,
    toast,
    setToast,
    notify,
    dark,
    setDark,
    userName,
    setUserName,
    mfaEnabled,
    setMfaEnabled,
    buyerDetails,
    setBuyerDetails,
    reviewed,
    setReviewed,
    allReviewed,
    organisation,
    setOrganisation,
    retention,
    setRetention,
    generated: Boolean(pack),
    generatedAt: pack?.generatedAt ?? "",
    packHash: pack?.hash ?? "",
    packBlob: pack?.blob ?? null,
    pack,
    packVersion,
    revision,
    savePack,
    sampleMode,
    payments,
    setPayments,
    principal,
    loadSamples,
    resetData,
  };
}

const WorkspaceContext = createContext<ReturnType<typeof useWorkspaceState> | null>(null);
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const workspace = useWorkspaceState();
  return <WorkspaceContext.Provider value={workspace}>{children}</WorkspaceContext.Provider>;
}
export function useWorkspace() {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error("WorkspaceProvider is required");
  return workspace;
}
