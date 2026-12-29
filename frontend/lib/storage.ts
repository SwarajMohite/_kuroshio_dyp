export const SAVED_KEY = "sevarth:v1:saved-schemes";
export const CHECKLIST_KEY = "sevarth:v1:checklists";
export const SAVED_AI_KEY = "sevarth:v1:saved-ai-responses";
export const PROFILE_KEY = "sevarth:v1:profile";
export const DOCUMENTS_KEY = "sevarth:v1:documents";
export const ROADMAP_PROGRESS_KEY = "sevarth:v1:roadmap-progress";
export const CLOUD_STATUS_KEY = "sevarth:v1:cloud-status";
export const EMPTY_SAVED_SCHEMES: string[] = [];
export const EMPTY_DOCUMENTS: CitizenDocument[] = [];
export const EMPTY_CHECKLISTS: SavedChecklist[] = [];
export const EMPTY_SAVED_AI: SavedAiResponse[] = [];
export const EMPTY_ROADMAP_PROGRESS: RoadmapProgressState = {
  statuses: {},
  notes: {},
};
export const EMPTY_PROFILE: CitizenProfile = {
  name: "",
  phone: "",
  state: "",
  occupation: "",
  annualIncome: "",
};

export function subscribeLocalStorage(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener("sevarth-storage", listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener("sevarth-storage", listener);
  };
}

export function getStoredSnapshot(key: string, fallback: unknown) {
  return window.localStorage.getItem(key) ?? JSON.stringify(fallback);
}

function readValue<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  const raw = window.localStorage.getItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    console.error(`Could not read saved Sevarth data (${key}).`, error);
    return fallback;
  }
}

function writeValue<T>(key: string, value: T) {
  window.localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new Event("sevarth-storage"));
}

export type SavedChecklist = {
  schemeSlug: string;
  schemeName: string;
  items: Array<{ label: string; checked: boolean }>;
  updatedAt: string;
};

export type SavedAiResponse = {
  id: string;
  question: string;
  answer: string;
  officialUrl?: string;
  schemeName?: string;
  schemeSlug?: string;
  savedAt: string;
};

export type CitizenProfile = {
  name: string;
  phone?: string;
  state: string;
  occupation: string;
  annualIncome: string;
};

export type CitizenDocument = {
  id: string;
  name: string;
  status: "Have it" | "Need to get";
  summary?: string;
  document_id?: string;
  vault_status?:
    | "held"
    | "missing"
    | "uploaded"
    | "under_review"
    | "verified"
    | "expired"
    | "rejected";
  uploaded_at?: string;
  verified?: boolean;
  expiry_date?: string | null;
  associated_schemes?: string[];
  notes?: string;
};

export type RoadmapProgressState = {
  statuses: Record<
    string,
    "completed" | "available" | "blocked" | "in_progress" | "needs_review"
  >;
  notes: Record<string, string>;
};

export const getSavedSchemes = () => readValue<string[]>(SAVED_KEY, []);
export const setSavedSchemes = (value: string[]) => writeValue(SAVED_KEY, value);
export const getChecklists = () => readValue<SavedChecklist[]>(CHECKLIST_KEY, []);
export const setChecklists = (value: SavedChecklist[]) =>
  writeValue(CHECKLIST_KEY, value);
export const getSavedAiResponses = () =>
  readValue<SavedAiResponse[]>(SAVED_AI_KEY, []);
export const setSavedAiResponses = (value: SavedAiResponse[]) =>
  writeValue(SAVED_AI_KEY, value);
export const getProfile = () =>
  readValue<CitizenProfile>(PROFILE_KEY, {
    name: "",
    phone: "",
    state: "",
    occupation: "",
    annualIncome: "",
  });
export const setProfile = (value: CitizenProfile) => writeValue(PROFILE_KEY, value);
export const getDocuments = () => readValue<CitizenDocument[]>(DOCUMENTS_KEY, []);
export const setDocuments = (value: CitizenDocument[]) =>
  writeValue(DOCUMENTS_KEY, value);
export const getRoadmapProgress = () =>
  readValue<RoadmapProgressState>(ROADMAP_PROGRESS_KEY, EMPTY_ROADMAP_PROGRESS);
export const setRoadmapProgress = (value: RoadmapProgressState) =>
  writeValue(ROADMAP_PROGRESS_KEY, value);
