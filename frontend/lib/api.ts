import type {
  ChatResponse,
  OcrResponse,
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
