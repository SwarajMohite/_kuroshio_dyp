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
  dataset: string;
  coverage_note: string;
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
  checklist_items?: string[];
};

export type SuggestRequest = {
  state?: string;
  category?: string;
  occupation?: string;
  income?: string;
  query?: string;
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
