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

export type ExpectedStatus =
  | "likely_eligible"
  | "not_eligible"
  | "incomplete"
  | "conflicting";

export type PersonaScalar = string | number | boolean;

export type PersonaConflict = {
  field: string;
  profile_value: PersonaScalar;
  profile_source: string;
  document_value: PersonaScalar;
  document_source: string;
};

export type PersonaDocumentHeld = {
  id: string;
  name: string;
  confirmed: boolean;
  expires: string | null;
  name_on_document: string;
  note: string;
};

export type PersonaExpectedScenario = {
  scheme_id: string;
  expected_status: ExpectedStatus;
  matched_conditions: string[];
  failed_conditions: string[];
  missing_fields: string[];
  conflicting_fields: string[];
  explanation: string;
  rule_basis: "module_1_verified" | "module_1_limited";
};

export type Persona = {
  id: string;
  name: string;
  full_name: string;
  category: ExpectedStatus;
  scenario: string;
  description: string;
  profile: Record<string, PersonaScalar>;
  from_docs: Record<string, PersonaScalar>;
  known_fields: string[];
  unknown_fields: string[];
  conflicting_fields: PersonaConflict[];
  documents_held: PersonaDocumentHeld[];
  expected_scenarios: PersonaExpectedScenario[];
  tags: string[];
};

export type PersonaFilterParams = {
  category?: ExpectedStatus;
  scenario?: string;
  scheme_id?: string;
};

export type PersonaListResponse = {
  total: number;
  total_personas: number;
  items: Persona[];
  filters: {
    category: ExpectedStatus | null;
    scenario: string | null;
    scheme_id: string | null;
  };
  synthetic_notice: string;
};

export type QuestionOption = {
  value: string;
  label: string;
};

export type EligibilityQuestion = {
  field: string;
  question: string;
  explanation: string;
  step: number;
  step_title: string;
  label: string;
  input_type: "number" | "select" | "boolean" | "text";
  options: QuestionOption[];
  min: number | null;
  max: number | null;
  placeholder: string | null;
  help_text: string | null;
  depends_on: { field: string; value: PersonaScalar } | null;
  scheme_ids: string[];
};

export type QuestionRegistryResponse = {
  total: number;
  items: EligibilityQuestion[];
};

export type CitizenProfileInput = {
  full_name?: string;
  citizenship?: string;
  state?: string;
  age?: number;
  gender?: "female" | "male" | "other";
  income?: number;
  category?: "general" | "sc" | "st" | "obc" | "vjnt" | "sbc" | "ews";
  is_student?: boolean;
  current_education_level?:
    | "below_10"
    | "class_10"
    | "class_11"
    | "class_12"
    | "diploma"
    | "graduation"
    | "post_graduation";
  course_type?: "professional_technical" | "non_professional";
  admission_mode?: "cap" | "management" | "institute_level" | "merit";
  class_10_percentage?: number;
  owns_cultivable_land?: boolean;
  is_institutional_landholder?: boolean;
  is_nri?: boolean;
  is_income_tax_payer?: boolean;
  owns_house_with_roof?: boolean;
  has_electricity_connection?: boolean;
  prior_solar_subsidy?: boolean;
  has_existing_lpg_connection?: boolean;
  pmuy_eligible_household_category?: boolean;
  is_new_enterprise?: boolean;
  prior_pmegp_cmegp_benefit?: boolean;
  pmjay_pathway_eligible?: boolean;
};

export type ConflictSourceValue = {
  value: PersonaScalar;
  source: string;
};

export type FieldConflict = {
  field: string;
  entries: ConflictSourceValue[];
  profile_value?: PersonaScalar | null;
  profile_source?: string | null;
  document_value?: PersonaScalar | null;
  document_source?: string | null;
  resolved: boolean;
  resolved_value?: PersonaScalar | null;
};

export type EligibilityRequest = {
  profile: CitizenProfileInput;
  unknown_fields: string[];
  conflicting_fields: FieldConflict[];
  scheme_ids?: string[];
};

export type EvaluationResult = "passed" | "failed" | "unknown" | "conflicting";

export type ConditionResult = {
  field: string;
  operator: "eq" | "lte" | "gte" | "in";
  expected_value: PersonaScalar | PersonaScalar[];
  actual_value: PersonaScalar | PersonaScalar[] | null;
  explanation: string;
  evaluation_result: EvaluationResult;
};

export type FollowUpQuestion = {
  field: string;
  question: string;
  reason: "missing" | "conflicting";
  scheme_ids: string[];
  conflict_options: ConflictSourceValue[];
};

export type SchemeEligibilityResult = {
  scheme_id: string;
  scheme_name: string;
  level: "Central" | "State";
  state: string | null;
  catalog_slug: string | null;
  source_url: string;
  checked_on: string;
  status: ExpectedStatus;
  applicable: boolean;
  matched_conditions: ConditionResult[];
  failed_conditions: ConditionResult[];
  missing_conditions: ConditionResult[];
  conflicting_conditions: ConditionResult[];
  explanation: string;
  follow_up_questions: FollowUpQuestion[];
  notes_and_exceptions: string[];
  guidance_disclaimer: string;
};

export type EligibilitySummary = {
  total_evaluated: number;
  likely_eligible: number;
  incomplete: number;
  conflicting: number;
  not_eligible: number;
  not_applicable_other_state: number;
};

export type GroupedEligibilityResults = {
  likely_eligible: SchemeEligibilityResult[];
  incomplete: SchemeEligibilityResult[];
  conflicting: SchemeEligibilityResult[];
  not_eligible: SchemeEligibilityResult[];
  not_applicable: SchemeEligibilityResult[];
};

export type EligibilityResponse = {
  summary: EligibilitySummary;
  profile_echo: Record<string, PersonaScalar>;
  known_fields: string[];
  unknown_fields: string[];
  unresolved_conflicts: FieldConflict[];
  follow_up_questions: FollowUpQuestion[];
  results: SchemeEligibilityResult[];
  grouped: GroupedEligibilityResults;
  guidance_disclaimer: string;
};
