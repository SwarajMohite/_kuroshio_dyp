export type Scheme = {
  slug: string;
  name: string;
  level: string;
  category: string;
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
  dataset: string;
  coverage_note: string;
};

export type ChatCitation = {
  scheme_name: string;
  scheme_slug: string;
  field: string;
  excerpt: string;
  source: string;
};
