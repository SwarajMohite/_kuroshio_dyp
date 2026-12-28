export type Scheme = {
  slug: string;
  name: string;
  level: string;
  category: string;
  categories: string[];
  tags: string;
  details: string;
  benefits: string;
  eligibility: string;
  application: string;
  documents: string;
  documents_items: string[];
  official_url?: string;
};

export type SchemeGuide = {
  official_url: string;
  summary: string;
  steps: string[];
};

export type SchemeResults = {
  items: Scheme[];
  total: number;
  page: number;
  page_size: number;
};

export type SchemeMeta = {
  total: number;
  levels: Record<string, number>;
  categories: Array<{ name: string; count: number }>;
  states?: Array<{ name: string; count: number }>;
  top_tags?: Array<{ name: string; count: number }>;
};

export type ChatCitation = {
  scheme_name: string;
  scheme_slug: string;
  field: string;
  excerpt: string;
  source: string;
  source_type?: "dataset" | "up_to_date_fallback";
};

export type ChatResponse = {
  answer: string;
  citations: ChatCitation[];
  official_url?: string;
  checklist_items?: string[];
};

export type SuggestRequest = {
  state?: string;
  category?: string;
  occupation?: string;
  income?: string;
  query?: string;
  documents?: string[];
  limit?: number;
};

export type SuggestMatch = {
  scheme: Scheme;
  score: number;
  match_reasons: string[];
};

export type SuggestResponse = {
  items: SuggestMatch[];
  total_evaluated: number;
};

export type OcrResponse = {
  document_name: string;
  summary: string;
  extracted_hints: {
    state?: string;
    occupation?: string;
    income?: string;
    category?: string;
  };
  ocr_engine: string;
};

export type SmsAlertResponse = {
  sent: boolean;
  phone: string;
  sms_preview: string;
};
