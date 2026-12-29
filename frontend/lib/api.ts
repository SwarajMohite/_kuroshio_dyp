import type {
  ChatResponse,
  ClarifyRequest,
  ClarifyResponse,
  EligibilityRequest,
  EligibilityResponse,
  EvaluationRunRequest,
  EvaluationRunResponse,
  OcrResponse,
  Persona,
  PersonaFilterParams,
  PersonaListResponse,
  QuestionRegistryResponse,
  ReadinessRequest,
  ReadinessResponse,
  RoadmapRequest,
  RoadmapResponse,
  Scheme,
  SchemeGuide,
  SchemeMeta,
  SchemeResults,
  SmsAlertResponse,
  SuggestRequest,
  SuggestResponse,
} from "./types";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000"
).replace(/\/$/, "");

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
    cache: "no-store",
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export function fetchMeta() {
  return request<SchemeMeta>("/api/meta");
}

export function fetchSchemes(params: URLSearchParams) {
  const query = params.toString();
  return request<SchemeResults>(`/api/schemes${query ? `?${query}` : ""}`);
}

export function fetchScheme(slug: string) {
  return request<Scheme>(`/api/schemes/${encodeURIComponent(slug)}`);
}

export function fetchSchemeGuide(slug: string) {
  return request<SchemeGuide>(`/api/schemes/${encodeURIComponent(slug)}/guide`);
}

export function askAssistant(
  message: string,
  schemeSlug?: string,
  language = "en",
) {
  return request<ChatResponse>("/api/chat", {
    method: "POST",
    body: JSON.stringify({ message, scheme_slug: schemeSlug, language }),
  });
}

export function suggestSchemes(payload: SuggestRequest) {
  return request<SuggestResponse>("/api/suggest", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function scanDocumentOcr(payload: {
  filename: string;
  mime_type: string;
  data_base64: string;
}) {
  return request<OcrResponse>("/api/ocr", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function sendSmsAlert(payload: {
  phone: string;
  title: string;
  items: string[];
  message_type: "checklist" | "schemes";
}) {
  return request<SmsAlertResponse>("/api/sms-alert", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchPersonas(filters?: PersonaFilterParams) {
  const params = new URLSearchParams();
  if (filters?.category) params.set("category", filters.category);
  if (filters?.scenario) params.set("scenario", filters.scenario);
  if (filters?.scheme_id) params.set("scheme_id", filters.scheme_id);
  const query = params.toString();
  return request<PersonaListResponse>(`/api/personas${query ? `?${query}` : ""}`);
}

export function fetchPersona(personaId: string) {
  return request<Persona>(`/api/personas/${encodeURIComponent(personaId)}`);
}

export function fetchEligibilityQuestions(schemeIds?: string[]) {
  const params = new URLSearchParams();
  if (schemeIds && schemeIds.length > 0) {
    params.set("scheme_ids", schemeIds.join(","));
  }
  const query = params.toString();
  return request<QuestionRegistryResponse>(
    `/api/eligibility/questions${query ? `?${query}` : ""}`,
  );
}

export function evaluateEligibility(payload: EligibilityRequest) {
  return request<EligibilityResponse>("/api/eligibility/evaluate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function clarifyEligibility(payload: ClarifyRequest) {
  return request<ClarifyResponse>("/api/eligibility/clarify", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchDocumentRoadmap(payload: RoadmapRequest) {
  return request<RoadmapResponse>("/api/roadmap", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function assessReadiness(payload: ReadinessRequest) {
  return request<ReadinessResponse>("/api/readiness", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function runEvaluationSuite(payload?: EvaluationRunRequest) {
  return request<EvaluationRunResponse>("/api/evaluation/run", {
    method: "POST",
    body: JSON.stringify(payload ?? {}),
  });
}
