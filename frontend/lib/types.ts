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
  resolved_at?: string | null;
  resolution_source?: string | null;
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

export type AnswerType = "boolean" | "number" | "text" | "single_select";

export type ConflictHistoryEntry = {
  field: string;
  entries: ConflictSourceValue[];
  resolved: boolean;
  resolved_value: PersonaScalar | null;
  resolved_at: string | null;
  resolution_source: string | null;
};

export type PrioritizedFollowUpQuestion = {
  question_id: string;
  field: string;
  question_text: string;
  answer_type: AnswerType;
  options: QuestionOption[];
  related_scheme_ids: string[];
  reason: "missing" | "conflicting";
  priority: number;
  current_value: PersonaScalar | PersonaScalar[] | null;
  conflict_options: ConflictSourceValue[];
  is_required_for_evaluation: boolean;
  help_text: string | null;
};

export type ClarificationAnswer = {
  field: string;
  value?: PersonaScalar | null;
  mark_unknown?: boolean;
};

export type ResolvedConflictInput = {
  field: string;
  selected_value: PersonaScalar;
  resolution_source?: string;
};

export type ClarifyRequest = {
  profile: CitizenProfileInput;
  unknown_fields: string[];
  conflicting_fields: FieldConflict[];
  answers: ClarificationAnswer[];
  resolved_conflicts: ResolvedConflictInput[];
  scheme_ids?: string[];
};

export type ClarifyResponse = {
  updated_profile: Record<string, PersonaScalar>;
  unknown_fields: string[];
  resolved_fields: string[];
  conflict_history: ConflictHistoryEntry[];
  unresolved_conflicts: FieldConflict[];
  evaluation: EligibilityResponse;
  prioritized_questions: PrioritizedFollowUpQuestion[];
  remaining_question_count: number;
};

export type DocumentVaultStatus =
  | "held"
  | "missing"
  | "uploaded"
  | "under_review"
  | "verified"
  | "expired"
  | "rejected"
  | "needs_correction";

export type TaskStatus =
  | "completed"
  | "available"
  | "blocked"
  | "in_progress"
  | "needs_review";

export type ConditionalApplicability =
  | "required"
  | "applicable"
  | "needs_confirmation"
  | "not_required";

export type HeldDocumentInput = {
  document_id?: string | null;
  document_name: string;
  status: DocumentVaultStatus;
  confirmed: boolean;
  uploaded_at?: string | null;
  expiry_date?: string | null;
  name_on_document?: string | null;
  verified?: boolean | null;
  extracted_hints?: Record<string, unknown>;
  associated_schemes?: string[];
  notes?: string | null;
};

export type RoadmapRequest = {
  scheme_ids: string[];
  profile: CitizenProfileInput;
  documents_held: HeldDocumentInput[];
  task_status_overrides?: Record<string, TaskStatus>;
};

export type RoadmapDocumentItem = {
  document_id: string;
  document_name: string;
  required_status: "mandatory" | "conditional" | "optional";
  applicability: ConditionalApplicability;
  citizen_status: DocumentVaultStatus;
  vault_verified: boolean;
  expiry_date: string | null;
  is_expired: boolean;
  related_scheme_ids: string[];
  related_scheme_names: string[];
  dependencies: string[];
  waiting_period_days: number | null;
  waiting_period_display: string;
  waiting_period_source: string | null;
  waiting_period_note: string | null;
  notes: string[];
};

export type RoadmapTask = {
  task_id: string;
  document_id: string;
  document_name: string;
  required_status: "mandatory" | "conditional" | "optional";
  applicability: ConditionalApplicability;
  action: string;
  status: TaskStatus;
  manual_override_applied: boolean;
  priority: number;
  depends_on: string[];
  unmet_dependencies: string[];
  related_scheme_ids: string[];
  related_scheme_names: string[];
  estimated_wait_days: number | null;
  waiting_period_display: string;
  waiting_period_source: string | null;
  explanation: string;
  is_blocking: boolean;
  is_independent: boolean;
  wave_number: number;
};

export type RoadmapWave = {
  wave_number: number;
  label: string;
  is_parallel: boolean;
  document_ids: string[];
  explanation: string;
};

export type RoadmapSummary = {
  total_schemes: number;
  total_required_documents: number;
  completed_documents: number;
  missing_documents: number;
  needs_review_documents: number;
  blocked_tasks: number;
  not_required_conditional: number;
};

export type RoadmapSchemeRef = {
  scheme_id: string;
  scheme_name: string;
  level: "Central" | "State";
  state: string | null;
  source_url: string;
};

export type RoadmapResponse = {
  summary: RoadmapSummary;
  schemes: RoadmapSchemeRef[];
  documents: RoadmapDocumentItem[];
  tasks: RoadmapTask[];
  dependency_order: string[];
  dependency_waves: RoadmapWave[];
  missing_documents: string[];
  completed_documents: string[];
  blocked_documents: string[];
  needs_review_documents: string[];
  flagged_dependencies: string[];
  unverified_details: string[];
  timeline_note: string;
  disclaimer: string;
};

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "NOT_APPLICABLE";
export type ReadinessStatus =
  | "ready"
  | "needs_attention"
  | "not_ready"
  | "not_applicable";
export type ValidationStatus =
  | "passed"
  | "failed"
  | "needs_review"
  | "not_assessed";

export type ReadinessRequest = {
  scheme_ids: string[];
  profile: CitizenProfileInput;
  eligibility_statuses?: Record<string, ExpectedStatus>;
  documents_held: HeldDocumentInput[];
};

export type DocumentValidationChecks = {
  presence: ValidationStatus;
  verification: ValidationStatus;
  expiry: ValidationStatus;
  name_consistency: ValidationStatus;
  field_consistency: ValidationStatus;
  completeness: ValidationStatus;
  name_similarity_score: number | null;
};

export type DocumentReadinessDetail = {
  document_id: string;
  document_name: string;
  requirement_type: "mandatory" | "conditional" | "optional";
  applicability: ConditionalApplicability;
  counted_in_score: boolean;
  current_status: DocumentVaultStatus;
  validation_status: ValidationStatus;
  is_ready: boolean;
  is_blocking: boolean;
  reason_codes: string[];
  reason: string;
  recommended_action: string;
  source_information: string | null;
  waiting_period_display: string;
  checks: DocumentValidationChecks;
};

export type ReadinessBlocker = {
  document_id: string;
  document_name: string;
  reason_code: string;
  severity: "HIGH" | "MEDIUM";
  message: string;
  recommended_action: string;
};

export type SchemeReadinessResult = {
  scheme_id: string;
  scheme_name: string;
  eligibility_status: ExpectedStatus;
  readiness_score: number | null;
  score_formula: string;
  readiness_status: ReadinessStatus;
  risk_level: RiskLevel;
  risk_explanation: string;
  total_mandatory_documents: number;
  ready_mandatory_documents: number;
  missing_documents: string[];
  expired_documents: string[];
  unverified_documents: string[];
  documents_needing_review: string[];
  conditional_documents: DocumentReadinessDetail[];
  optional_documents: DocumentReadinessDetail[];
  document_details: DocumentReadinessDetail[];
  blockers: ReadinessBlocker[];
  recommendations: string[];
  assessment_limitations: string[];
};

export type ReadinessSummary = {
  total_selected_schemes: number;
  total_applicable_mandatory_documents: number;
  ready_mandatory_documents: number;
  missing_documents: number;
  documents_needing_attention: number;
  overall_readiness_score: number | null;
  overall_risk_level: RiskLevel;
};

export type ReadinessResponse = {
  summary: ReadinessSummary;
  schemes: SchemeReadinessResult[];
  blockers: ReadinessBlocker[];
  recommendations: string[];
  disclaimer: string;
};

export type EvaluationRunRequest = {
  persona_ids?: string[];
  scheme_ids?: string[];
  include_document_metrics?: boolean;
  include_readiness_metrics?: boolean;
};

export type PerClassMetric = {
  status: ExpectedStatus;
  support: number;
  tp: number;
  fp: number;
  fn: number;
  precision_pct: number | null;
  recall_pct: number | null;
  f1_pct: number | null;
};

export type EligibilityMetrics = {
  total_scenarios: number;
  correct_classifications: number;
  incorrect_classifications: number;
  accuracy_pct: number | null;
  macro_precision_pct: number | null;
  macro_recall_pct: number | null;
  macro_f1_pct: number | null;
  per_class: PerClassMetric[];
};

export type UncertaintyMetrics = {
  incomplete_scenarios: number;
  correctly_identified_incomplete: number;
  conflicting_scenarios: number;
  correctly_identified_conflicting: number;
  expected_missing_fields_total: number;
  correctly_detected_missing_fields: number;
  missing_field_detection_rate_pct: number | null;
  expected_conflicts_total: number;
  correctly_detected_conflicts: number;
  conflict_detection_rate_pct: number | null;
  total_followup_questions_generated: number;
  duplicate_followup_questions_generated: number;
  question_duplication_rate_pct: number | null;
};

export type DocumentChecklistMetrics = {
  evaluated_pairs: number;
  total_expected_documents: number;
  total_identified_mandatory_documents: number;
  correctly_identified_documents: number;
  missing_from_roadmap_count: number;
  extra_mandatory_count: number;
  document_completeness_pct: number | null;
  document_precision_pct: number | null;
};

export type ReadinessEvaluationSummary = {
  assessed: boolean;
  total_schemes_assessed: number;
  low_risk_count: number;
  medium_risk_count: number;
  high_risk_count: number;
  not_applicable_count: number;
  average_readiness_score_pct: number | null;
  note: string;
};

export type ScenarioEvaluationResult = {
  persona_id: string;
  persona_name: string;
  scheme_id: string;
  scheme_name: string;
  expected_status: string;
  actual_status: string | null;
  passed: boolean;
  missing_fields_expected: string[];
  missing_fields_actual: string[];
  conflicting_fields_expected: string[];
  conflicting_fields_actual: string[];
  expected_documents: string[];
  identified_documents: string[];
  missing_from_roadmap: string[];
  extra_in_roadmap: string[];
  document_outcome: "complete" | "incomplete" | "not_evaluated";
};

export type PersonaEvaluationResult = {
  persona_id: string;
  persona_name: string;
  category: string;
  scenario: string;
  scenarios_evaluated: number;
  scenarios_passed: number;
  followup_questions_count: number;
  duplicate_questions_count: number;
  readiness_overall_risk: string | null;
  readiness_overall_score: number | null;
  errors: string[];
  scenario_results: ScenarioEvaluationResult[];
};

export type EvaluationRunResponse = {
  run_id: string;
  generated_at: string;
  project_name: string;
  total_personas: number;
  total_scenarios: number;
  eligibility_metrics: EligibilityMetrics;
  confusion_matrix: Record<string, Record<string, number>>;
  uncertainty_metrics: UncertaintyMetrics;
  document_metrics: DocumentChecklistMetrics;
  readiness_summary: ReadinessEvaluationSummary;
  errors_and_inconsistencies: string[];
  failed_scenarios: ScenarioEvaluationResult[];
  persona_results: PersonaEvaluationResult[];
  limitations: string[];
};
