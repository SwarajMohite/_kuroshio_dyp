const SAVED_KEY = "sevarth:v1:saved-schemes";
const CHECKLIST_KEY = "sevarth:v1:checklists";
const PROFILE_KEY = "sevarth:v1:profile";
const DOCUMENTS_KEY = "sevarth:v1:documents";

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
}

export type SavedChecklist = {
  schemeSlug: string;
  schemeName: string;
  items: Array<{ label: string; checked: boolean }>;
  updatedAt: string;
};

export type CitizenProfile = {
  name: string;
  state: string;
  occupation: string;
  annualIncome: string;
};

export type CitizenDocument = {
  id: string;
  name: string;
  status: "Have it" | "Need to get";
};

export const getSavedSchemes = () => readValue<string[]>(SAVED_KEY, []);
export const setSavedSchemes = (value: string[]) => writeValue(SAVED_KEY, value);
export const getChecklists = () => readValue<SavedChecklist[]>(CHECKLIST_KEY, []);
export const setChecklists = (value: SavedChecklist[]) =>
  writeValue(CHECKLIST_KEY, value);
export const getProfile = () =>
  readValue<CitizenProfile>(PROFILE_KEY, {
    name: "",
    state: "",
    occupation: "",
    annualIncome: "",
  });
export const setProfile = (value: CitizenProfile) => writeValue(PROFILE_KEY, value);
export const getDocuments = () => readValue<CitizenDocument[]>(DOCUMENTS_KEY, []);
export const setDocuments = (value: CitizenDocument[]) =>
  writeValue(DOCUMENTS_KEY, value);
