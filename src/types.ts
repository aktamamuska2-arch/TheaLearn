export type NavTab =
  | 'home'
  | 'materials'
  | 'smart_study'
  | 'study_guide'
  | 'flashcards'
  | 'test'
  | 'mistakes'
  | 'research';

export type UiLanguage = 'id' | 'en';
export type StudyLanguage = 'auto' | 'id' | 'en';
export type LikertLevel = 1 | 2 | 3 | 4 | 5 | 6;
export type SubjectFocus =
  | 'general'
  | 'chemistry'
  | 'english'
  | 'mathematics'
  | 'physics'
  | 'biology'
  | 'indonesian'
  | 'history'
  | 'economics'
  | 'upcoming';

export type EnglishSkillKind =
  | 'passive_voice'
  | 'active_passive_rewrite'
  | 'error_correction'
  | 'reading_comprehension'
  | 'discussion_structure'
  | 'fact_vs_opinion'
  | 'cloze_passage';

export type ReadingSkillTag =
  | 'main_idea'
  | 'explicit'
  | 'inference'
  | 'vocabulary_in_context'
  | 'reference'
  | 'writers_purpose'
  | 'argument_analysis'
  | 'evidence_evaluation'
  | 'perspective'
  | 'conclusion'
  | 'discussion_structure'
  | 'fact_vs_opinion';

export type ChemistryTopicKind =
  | 'vsepr_imf'
  | 'stoichiometry'
  | 'thermo_diagram'
  | 'hess'
  | 'enthalpy_hf'
  | 'bond_energy'
  | 'calorimetry'
  | 'kinetics_order'
  | 'kinetics_graph'
  | 'collision_mb'
  | 'kinetics_lab';

export interface ProceduralStepItem {
  id: string;
  stepKind?: 'choice' | 'short_answer' | 'passive_blocks';
  prompt: string;
  hint?: string;
  options?: string[];
  correctIndex?: number;
  acceptedAnswers?: string[];
  blockBank?: string[];
  expectedBlocks?: string[];
  unit?: string;
  explanation: string;
}

export type ChemistryVisualSpec =
  | {
      kind: 'vsepr';
      formula: string;
      centralAtom: string;
      outerAtom: string;
      bondPairs: number;
      lonePairs: number;
      axeNotation: string;
      geometryName: string;
      hybridization: string;
      bondAngle: string;
      polarity: 'Polar' | 'Nonpolar';
      imf: string;
    }
  | {
      kind: 'mbs_table';
      equation: string;
      isBalanced: boolean;
      balanceNote?: string;
      species: string[];
      coefficients: number[];
      initialMoles: number[];
      reactedMoles: number[];
      remainingMoles: number[];
      limitingSpecies: string;
      unitLabel?: string;
    }
  | {
      kind: 'thermo_diagram';
      reactionLabel: string;
      eReactant: number;
      eProduct: number;
      eaPeak: number;
      deltaH: number;
      isExothermic: boolean;
    }
  | {
      kind: 'hess_steps';
      targetEquation: string;
      steps: Array<{
        equation: string;
        originalDeltaH: number;
        operation: 'keep' | 'reverse' | 'multiply' | 'reverse_multiply';
        factor: number;
        adjustedDeltaH: number;
      }>;
      totalDeltaH: number;
      showCycle?: boolean;
    }
  | {
      kind: 'kinetics_table';
      equation: string;
      labelA: string;
      labelB?: string;
      experiments: Array<{
        run: number;
        concA: number;
        concB?: number;
        rate: number;
      }>;
      orderA: number;
      orderB?: number;
      kValue: number;
      kUnit: string;
    }
  | {
      kind: 'maxwell_boltzmann';
      title: string;
      temperatureK: number;
      eaKj: number;
      catalystEaKj?: number;
    }
  | {
      kind: 'lab_beakers';
      title: string;
      trials: Array<{
        label: string;
        reactantFormula: string;
        molarity: number;
        particleForm: 'serbuk' | 'keping' | 'pita' | 'larutan';
        temperatureC: number;
        hasCatalyst?: boolean;
        durationSec?: number;
        highlightFactor?: string;
      }>;
    };

export type MatrixOperationKind =
  | 'add'
  | 'subtract'
  | 'scalar_multiply'
  | 'multiply'
  | 'transpose'
  | 'determinant'
  | 'inverse'
  | 'cramer_2x2'
  | 'cramer_3x3'
  | 'equality';

export type MatrixVisualSpec =
  | {
      kind: 'matrix_transform';
      title?: string;
      matrix: [[number, number], [number, number]];
      secondMatrix?: [[number, number], [number, number]];
      translation?: [number, number];
      operationLabel?: string;
      polygon?: Array<{ label: string; x: number; y: number }>;
      determinant: number;
      hideAnswerReadout?: boolean;
    }
  | {
      kind: 'matrix_operation';
      operation: MatrixOperationKind;
      title?: string;
      scalar?: number;
      matrixA: number[][];
      matrixB?: number[][];
      labelA?: string;
      labelB?: string;
      labelResult?: string;
      resultMatrix?: number[][];
      resultMatrixLatex?: string[][];
      scalarResult?: number;
      scalarResultLatex?: string;
      isSingular?: boolean;
      vectorB?: number[];
      cramerValues?: Array<{
        variable: string;
        detNum: number;
        detMain: number;
        valueLatex: string;
      }>;
      note?: string;
    };

export type VariabilityIndicatorId =
  | 'bloom_depth'
  | 'scenario_framing'
  | 'multi_hop_reasoning'
  | 'plausible_distractors'
  | 'cross_concept_synthesis'
  | 'stimulus_diversity'
  | 'negation_edge_cases'
  | 'knowledge_transfer'
  | 'information_filtering'
  | 'perspective_shift';

export interface VariabilityIndicator {
  id: VariabilityIndicatorId;
  order: number;
  titleId: string;
  titleEn: string;
  descriptionId: string;
  descriptionEn: string;
  promptDirective: string;
  minRecommendedLikert: LikertLevel;
}

export type AiProvider = 'coarena' | 'groq' | 'gemini' | 'custom';

export type CustomApiFormat = 'openai' | 'anthropic';

export type CustomRateLimitScope = 'per_slot' | 'shared';

export interface CustomRateLimits {
  requestsPerMinute?: number;
  requestsPerDay?: number;
  maxConcurrent?: number;
  minDelayMs?: number;
  scope?: CustomRateLimitScope;
}

export type ApiKeyStatus = 'empty' | 'ready' | 'active' | 'exhausted' | 'invalid';

export interface ApiKeySlot {
  slotIndex: number; // 1 to 6
  label: string;
  apiKey: string;
  /** Optional non-secret Google Cloud Project ID used for accurate shared quota bucketing. */
  projectId?: string;
  provider?: AiProvider;
  customBaseUrl?: string;
  customApiFormat?: CustomApiFormat;
  customModel?: string;
  customRateLimits?: CustomRateLimits;
  status: ApiKeyStatus;
  lastError?: string;
  lastUsedAt?: number;
  cooldownUntil?: number;
  requestCount: number;
}

export interface CoarenaModel {
  id: string;
  provider?: AiProvider;
  object?: string;
  owned_by?: string;
  created?: number;
}

export type MaterialSourceType =
  | 'upload'
  | 'youtube'
  | 'paste'
  | 'image'
  | 'combined'
  | 'catalog';

export interface ScannedPageNote {
  pageNumber: number;
  extractionMode: 'text' | 'vision' | 'hybrid';
  hasHandwritingOrVisuals?: boolean;
  rawText: string;
  aiSummaryNote: string;
  scribbleTranscript?: string;
}

export interface MaterialItem {
  id: string;
  sourceType: MaterialSourceType;
  title: string;
  content: string;
  charCount: number;
  sourceUrl?: string;
  pageNotes?: ScannedPageNote[];
  hasNativeBinary?: boolean;
  nativeMimeType?: string;
  nativeFileSize?: number;
  nativePageCount?: number;
  createdAt: number;
}

export interface GlossaryTerm {
  term: string;
  definition: string;
}

export interface GraphFunctionSeries {
  expr: string; // e.g. "x^2 - 4*x + 3", "sin(x)", or parametric x(t)
  label: string;
  color?: string;
  dashed?: boolean;
  xMin?: number; // Piecewise domain start
  xMax?: number; // Piecewise domain end
  leftEndpoint?: 'open' | 'closed' | 'none';
  rightEndpoint?: 'open' | 'closed' | 'none';
  exprType?: 'cartesian' | 'parametric' | 'polar';
  yExpr?: string; // Parametric y(t) when exprType === 'parametric'
  tMin?: number;
  tMax?: number;
  derivativeOrder?: 0 | 1 | 2;
}

export interface GraphDataPoint {
  x: number | string;
  y: number;
  label?: string;
}

export interface GraphDataSeries {
  label: string;
  color?: string;
  points: GraphDataPoint[];
}

export interface GraphMarker {
  x: number;
  y: number;
  label: string;
  style?: 'solid' | 'hollow';
  color?: string;
}

export interface GraphShadedRegion {
  upperExpr: string;
  lowerExpr?: string; // Defaults to "0" (area under curve)
  xMin: number;
  xMax: number;
  color?: string;
  negColor?: string;
  opacity?: number;
  label?: string;
  hideValue?: boolean;
}

export interface GraphRiemannSumSpec {
  expr: string;
  xMin: number;
  xMax: number;
  n: number;
  rule: 'left' | 'right' | 'midpoint' | 'trapezoid';
  color?: string;
  interactive?: boolean;
}

export interface GraphAsymptote {
  axis: 'x' | 'y';
  value: number;
  label?: string;
  color?: string;
}

export interface GraphTangentLine {
  expr: string;
  atX: number;
  secantToX?: number;
  color?: string;
  label?: string;
}

export interface GraphSlopeFieldSpec {
  dydxExpr: string; // Function of x, y e.g. "x - y"
  solutionCurve?: { x0: number; y0: number };
  gridDensity?: number;
  color?: string;
}

export interface GraphVectorField2DSpec {
  pExpr: string; // P(x, y)
  qExpr: string; // Q(x, y)
  gridDensity?: number;
  showParticles?: boolean;
  highlightClosedCurve?: {
    shape: 'circle' | 'rect';
    center?: [number, number];
    radius?: number;
    width?: number;
    height?: number;
    orientation?: 'ccw' | 'cw';
  };
  colorMode?: 'magnitude' | 'divergence' | 'curl';
}

export interface GraphContourPlotSpec {
  zExpr: string; // f(x, y)
  levels?: number;
  showGradientAt?: [number, number];
  constraintExpr?: string; // e.g. "x^2 + y^2 - 4" (level 0 curve for Lagrange)
  color?: string;
}

export interface GraphSliderParam {
  name: string; // e.g. "a", "k", "n"
  label?: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
}

export interface ScientificGraphSpec {
  chartType:
    | 'function_plot'
    | 'cartesian'
    | 'line_chart'
    | 'bar_chart'
    | 'scatter_chart'
    | 'slope_field'
    | 'vector_field_2d'
    | 'contour_plot'
    | 'polar'
    | 'parametric';
  title: string;
  caption?: string;
  xLabel: string;
  yLabel: string;
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  functions?: GraphFunctionSeries[];
  series?: GraphDataSeries[];
  markers?: GraphMarker[];
  shadedRegions?: GraphShadedRegion[];
  riemannSums?: GraphRiemannSumSpec;
  asymptotes?: GraphAsymptote[];
  tangentLines?: GraphTangentLine[];
  slopeField?: GraphSlopeFieldSpec;
  vectorField2D?: GraphVectorField2DSpec;
  contourPlot?: GraphContourPlotSpec;
  interactiveSliders?: GraphSliderParam[];
  hideAnswerReadout?: boolean;
}

export interface Calculus3DSpec {
  kind:
    | 'surface_3d'
    | 'solid_of_revolution'
    | 'vector_field_3d'
    | 'space_curve_3d'
    | 'planes_vectors_3d';
  title: string;
  caption?: string;
  domain?: {
    xMin: number;
    xMax: number;
    yMin: number;
    yMax: number;
    zMin?: number;
    zMax?: number;
  };
  surface3D?: {
    zExpr: string;
    zExpr2?: string;
    showLevelCurves?: boolean;
    tangentPoint?: [number, number];
    showGradientVector?: boolean;
    colorBy?: 'height' | 'partial_x' | 'partial_y';
  };
  solidOfRevolution?: {
    expr: string;
    innerExpr?: string;
    xMin: number;
    xMax: number;
    axis: 'x' | 'y' | 'line';
    axisValue?: number;
    method?: 'disk' | 'washer' | 'shell';
    defaultSweepDeg?: number;
  };
  vectorField3D?: {
    pExpr: string;
    qExpr: string;
    rExpr: string;
    showFluxSurface?: 'sphere' | 'box' | 'cylinder' | 'disk' | 'paraboloid';
    showCurlProbe?: boolean;
    colorBy?: 'magnitude' | 'divergence' | 'curl';
  };
  spaceCurve3D?: {
    xExpr: string;
    yExpr: string;
    zExpr: string;
    tMin: number;
    tMax: number;
    showVelocityAccel?: boolean;
    surfaceZExpr?: string;
  };
  planesVectors3D?: {
    vectors?: Array<{
      label: string;
      components: [number, number, number];
      origin?: [number, number, number];
      color?: string;
    }>;
    planes?: Array<{
      a: number;
      b: number;
      c: number;
      d: number;
      label?: string;
      color?: string;
    }>;
  };
  hideAnswerReadout?: boolean;
}

export type QuestionType =
  | 'single_choice'
  | 'multiple_choice'
  | 'matching'
  | 'drag_drop'
  | 'short_answer'
  | 'categorical_matrix'
  | 'active_passive_rewrite';

export interface MatchingPair {
  id: string;
  left: string;
  right: string;
}

export interface DragDropSlot {
  id: string;
  prompt: string;
  correctTokenId: string;
}

export interface DragDropToken {
  id: string;
  text: string;
}

export interface DragDropConfig {
  slots: DragDropSlot[];
  tokens: DragDropToken[];
}

export interface ShortAnswerConfig {
  acceptedAnswers: string[];
  unit?: string;
  placeholder?: string;
  caseSensitive?: boolean;
  numericTolerance?: number;
  numericTolerancePercent?: number;
  requireUnit?: boolean;
}

export interface CategoricalMatrixRow {
  id: string;
  statement: string;
  correctColumnIndex: 0 | 1;
  explanation?: string;
}

export interface CategoricalMatrixConfig {
  columns: [string, string];
  rows: CategoricalMatrixRow[];
}

export interface ActivePassiveRewriteConfig {
  direction: 'active_to_passive' | 'passive_to_active';
  sourceSentence: string;
  targetTense: string;
  expectedAnswer: string;
  acceptedVariants: string[];
  allowOptionalByAgent?: boolean;
  rubricNotes?: string;
}

export interface RewriteEvaluationResult {
  scorePercent: number;
  isCorrect: boolean;
  passedTense: boolean;
  passedVoiceV3: boolean;
  passedObjectSubjectSwap: boolean;
  passedByAgent: boolean;
  feedback: string;
  errorTag?: string;
  gradedBy?: 'deterministic' | 'ai_rubric';
}

export interface ReadingPassageParagraph {
  id: string;
  label?: string;
  text: string;
  structureRole?: 'issue' | 'arguments_for' | 'arguments_against' | 'conclusion';
}

export interface ReadingPassageData {
  title?: string;
  paragraphs: ReadingPassageParagraph[];
  signalWords?: string[];
}

export interface ReadingEvidenceAnchor {
  paragraphIndex: number;
  quote: string;
  explanation?: string;
}

export interface ErrorCorrectionSegment {
  id: string;
  text: string;
  isError?: boolean;
  correction?: string;
}

export interface ErrorCorrectionConfig {
  sentenceSegments: ErrorCorrectionSegment[];
  cueWords?: string[];
}

export type EnglishVisualSpec =
  | {
      kind: 'passive_formula_cue';
      tenseId: string;
      tenseLabel: string;
      formula: string;
      cueWord?: string;
      explanationId?: string;
      isTrapQuestion?: boolean;
      baseVerbV1?: string;
      v2?: string;
      v3?: string;
    }
  | {
      kind: 'irregular_verb_cards';
      title: string;
      cards: Array<{ v1: string; v2: string; v3: string; meaningId: string }>;
    }
  | {
      kind: 'error_correction_card';
      sentence: string;
      segments: ErrorCorrectionSegment[];
      explanation: string;
    };

export interface QuestionSubmissionPayload {
  singleIndex?: number;
  multipleIndices?: number[];
  matchingAnswers?: Record<string, string>;
  dragDropAnswers?: Record<string, string>;
  shortAnswer?: string;
  matrixAnswers?: Record<string, number>;
  rewriteAnswer?: string;
}

export interface QuestionItem {
  id: string;
  questionType?: QuestionType;
  question: string;
  options: string[];
  correctIndex: number;
  correctIndices?: number[];
  expectedSelectCount?: number;
  matchingPairs?: MatchingPair[];
  matchingRightOptions?: string[];
  dragDropConfig?: DragDropConfig;
  shortAnswerConfig?: ShortAnswerConfig;
  matrixConfig?: CategoricalMatrixConfig;
  rewriteConfig?: ActivePassiveRewriteConfig;
  solutionSteps?: string[];
  explanationBullets: string[];
  glossaryTerms: GlossaryTerm[];
  difficultyLikert: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  visualGraph?: ScientificGraphSpec;
  calculus3D?: Calculus3DSpec;
  subjectFocus?: SubjectFocus;
  chemistryTopic?: ChemistryTopicKind;
  chemistryVisual?: ChemistryVisualSpec;
  matrixVisual?: MatrixVisualSpec;
  englishSkill?: EnglishSkillKind;
  englishVisual?: EnglishVisualSpec;
  cueWords?: string[];
  isTrapQuestion?: boolean;
  readingSkillTag?: ReadingSkillTag;
  readingPassage?: ReadingPassageData;
  readingEvidence?: ReadingEvidenceAnchor;
  errorCorrectionConfig?: ErrorCorrectionConfig;
  proceduralSteps?: ProceduralStepItem[];
  misconceptionTags?: string[];
  optionMisconceptions?: Record<number, string>;
  optionMetadata?: QuestionOptionMetadata[];
  coarenaRequestId?: string;
  generatedBySlot?: number;
  modelId?: string;
  userAnswerIndex?: number | null;
  userSelectedIndices?: number[] | null;
  userMatchingAnswers?: Record<string, string> | null;
  userDragDropAnswers?: Record<string, string> | null;
  userShortAnswer?: string | null;
  userMatrixAnswers?: Record<string, number> | null;
  userRewriteAnswer?: string | null;
  rewriteEvaluation?: RewriteEvaluationResult | null;
  userIsCorrect?: boolean | null;
  userRating?: 'up' | 'down' | null;
  answeredAt?: number;
  isSkipped?: boolean;
  skippedAt?: number;
  userFlag?: QuestionUserFlag | null;
  isRemedial?: boolean;
  remedialOfId?: string;
  coveredChecklistIds?: string[];
  coveredChecklistLabels?: string[];
  sourceMaterialId?: string;
  sourceMaterialIds?: string[];
  sourcePageNumber?: number;
  sourceExcerpt?: string;
  isLocalFallback?: boolean;
  targetConceptIds?: string[];
  prerequisiteConceptIds?: string[];
  relatedSectionIndices?: number[];
  evidenceIds?: string[];
  graphVersion?: number;
  conceptMappingStatus?: ConceptMappingConfidence;
  conceptMappingConfidence?: number;
  conceptMappingSource?: ConceptMappingSource;
  reconciliationStatus?: QuestionReconciliationStatus;
  reconciledAt?: number;
  candidateConceptIds?: string[];
  reasoningScratchpad?: string;
  modelThinking?: string;
  verificationDerivation?: string;
  auditSummary?: QuestionAuditSummary;
}

export type ConceptMappingConfidence = 'explicit' | 'resolved' | 'inferred' | 'unmapped';

export type ConceptMappingSource =
  | 'canonical_id'
  | 'registry_alias'
  | 'label_match'
  | 'lexical_heuristic'
  | 'mindmap_drill'
  | 'contextual_drill'
  | 'post_gen_reconciliation'
  | 'none';

export type QuestionReconciliationStatus =
  | 'mapped'
  | 'reconciled'
  | 'unmapped'
  | 'needs_reconciliation'
  | 'stale_version';

export type QuestionFlagReason =
  | 'katex_unreadable'
  | 'wrong_answer_key'
  | 'off_topic_irrelevant'
  | 'ambiguous_broken_logic'
  | 'broken_visual_or_media'
  | 'typo_or_language'
  | 'other';

export interface QuestionUserFlag {
  reason: QuestionFlagReason;
  note?: string;
  flaggedAt: number;
  flaggedInMode?: 'smart_study' | 'test';
}

export type CriticVerdict = 'pass' | 'revise' | 'reject' | 'unverified';

export type ArbitratorDecision =
  | 'not_required'
  | 'approved'
  | 'reconciled'
  | 'rebuilt'
  | 'rejected'
  | 'unverified';

export type OverallAuditStatus = 'pass' | 'unverified' | 'rejected';

export interface QuestionAuditSummary {
  architectTopic?: string;
  builderSlot?: number;
  builderModel?: string;
  overallStatus?: OverallAuditStatus;
  substanceSlot?: number;
  substanceVerdict?: CriticVerdict;
  substanceNote?: string;
  psychometricSlot?: number;
  psychometricVerdict?: CriticVerdict;
  psychometricNote?: string;
  editorialSlot?: number;
  editorialVerdict?: CriticVerdict;
  editorialNote?: string;
  arbitratorSlot?: number;
  arbitratorDecision?: ArbitratorDecision;
  arbitratorNote?: string;
  reconciledPostCheckVerdict?: CriticVerdict;
  lastAuditAttemptAt?: number;
  layoutAutoFixes?: string[];
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  hint?: string;
  difficultyLikert: LikertLevel;
  mastery: 'new' | 'learning' | 'known';
  reviewCount: number;
  isLocalFallback?: boolean;
  conceptIds?: string[];
}

export interface StudyGuideWorkedExample {
  title: string;
  problemOrCase: string;
  stepByStepSolution: string[];
  takeaway?: string;
}

export interface StudyGuidePitfall {
  misconception: string;
  correction: string;
}

export type StudyGuideAuditStatus = 'pass' | 'reconciled' | 'unverified';

export interface StudyGuideAuditSummary {
  overallStatus: StudyGuideAuditStatus;
  authorSlot?: number;
  authorModel?: string;
  depthCriticSlot?: number;
  depthCriticModel?: string;
  depthVerdict?: CriticVerdict;
  depthNote?: string;
  pedagogyCriticSlot?: number;
  pedagogyCriticModel?: string;
  pedagogyVerdict?: CriticVerdict;
  pedagogyNote?: string;
  reconcilerSlot?: number;
  reconcilerModel?: string;
  reconcilerDecision?: 'not_required' | 'reconciled' | 'unverified';
  reconcilerNote?: string;
  revisedSectionIndices?: number[];
  structuralStatus?: 'passed' | 'failed';
  semanticStatus?: 'pending' | 'passed' | 'needs_review' | 'failed' | 'unavailable';
  semanticNote?: string;
  auditedAt?: number;
}

export interface StudyGuideSection {
  sectionId?: string;
  title: string;
  summary: string;
  deepExplanation?: string;
  mechanismOrDerivation?: string[];
  keyPoints: string[];
  workedExamples?: StudyGuideWorkedExample[];
  commonPitfalls?: StudyGuidePitfall[];
  synthesisNote?: string;
  glossary: GlossaryTerm[];
  conceptIds?: string[];
  prerequisiteIds?: string[];
  evidenceIds?: string[];
  relatedSectionIds?: string[];
  visualGraph?: ScientificGraphSpec;
  calculus3D?: Calculus3DSpec;
  matrixVisual?: MatrixVisualSpec;
  sourceMaterialId?: string;
  sourceMaterialIds?: string[];
  sourcePageNumber?: number;
  sourceExcerpt?: string;
  stale?: boolean;
  staleReason?: string;
  updatedAt?: number;
  adaptiveElements?: string[];
}

export interface StudyGuideChecklistItem {
  id: string;
  sectionIndex: number;
  sectionTitle: string;
  topic: string;
  keyConcepts: string[];
  sourceKeywords: string[];
  sourceSnippet?: string;
  sourceMaterialId?: string;
  sourcePageNumber?: number;
}

export type ChecklistItemStatus = 'pending' | 'in_progress' | 'mastered' | 'needs_review';

export interface BarChecklistRecord {
  starIndex: number; // 1, 2, or 3
  level: number;
  statuses: Record<string, ChecklistItemStatus>;
  completedAt: number;
}

export interface StudyGuideData {
  overview: string;
  conceptConnections?: string[];
  sections: StudyGuideSection[];
  checklist?: StudyGuideChecklistItem[];
  materialFingerprint?: string;
  graphId?: string;
  graphVersion?: number;
  graphContentFingerprint?: string;
  contentFingerprint?: string;
  architectSlot?: number;
  architectModelId?: string;
  auditSummary?: StudyGuideAuditSummary;
  generatedAt: number;
  modelId?: string;
  coarenaRequestId?: string;
  isLocalFallback?: boolean;
  processingManifest?: ProcessingManifest;
  isPartialCoverage?: boolean;
  missingCoverageNotes?: string[];
  conceptSectionBindings?: ConceptSectionBinding[];
  staleSectionIds?: string[];
}

export type KnowledgeEntityType =
  | 'domain'
  | 'subject'
  | 'chapter'
  | 'section'
  | 'subsection'
  | 'concept'
  | 'subconcept'
  | 'principle'
  | 'formula'
  | 'procedure'
  | 'phenomenon';

export type KnowledgeRelationshipType =
  | 'IS_A'
  | 'PART_OF'
  | 'PREREQUISITE_OF'
  | 'DEPENDS_ON'
  | 'CAUSES'
  | 'CONTRASTS_WITH'
  | 'RELATED_TO'
  | 'APPLIED_IN'
  | 'DERIVED_FROM'
  | 'EXPLAINS'
  | 'EXAMPLE_OF'
  | 'SPECIAL_CASE_OF';

export type KnowledgeLayer = 'hierarchy' | 'conceptual' | 'learning_dependency' | 'evidence';

export type ExtractionMethod = 'direct' | 'inferred' | 'synthetic_fallback';

export type EvidenceVerificationStatus =
  | 'verified'
  | 'inferred'
  | 'generated'
  | 'unverified'
  | 'unresolved';

export interface KnowledgeEvidence {
  id: string;
  kind:
    | 'definition'
    | 'fact'
    | 'formula'
    | 'equation'
    | 'principle'
    | 'procedure'
    | 'example'
    | 'exception'
    | 'explanation';
  title: string;
  content: string;
  sourceMaterialId?: string;
  sourceMaterialTitle?: string;
  sourceBlockId?: string;
  sourcePageNumber?: number;
  sourceLocation?: string;
  sourceExcerpt?: string;
  quotedText?: string;
  evidenceType?: 'direct_quote' | 'paraphrased_summary' | 'formula_derivation' | 'empirical_data';
  extractionMethod: ExtractionMethod;
  confidence: number; // 0..1
  verificationStatus?: EvidenceVerificationStatus;
  verified: boolean;
  evidenceRole?: EvidenceRole;
  verificationMethod?:
    | 'deterministic_text_match'
    | 'deterministic_page_mismatch'
    | 'unverified_model_claim'
    | 'synthetic'
    | 'none';
  verifiedAgainstPage?: number;
  verificationNote?: string;
  relatedConceptIds?: string[];
  relatedRelationshipIds?: string[];
}

export type EvidenceRole =
  | 'direct_quote'
  | 'paraphrase_support'
  | 'inferred_claim'
  | 'synthetic_summary'
  | 'unresolved';

export interface ProcessingManifest {
  pipelineType: 'knowledge_graph' | 'study_guide';
  totalSegments: number;
  processedSegments: number;
  succeededSegments: number;
  failedSegments: number;
  retriedSegments: number;
  unresolvedSegmentIndices: number[];
  failedSegmentIndices: number[];
  pagesRepresented: number[];
  totalSourceChars: number;
  isPartial: boolean;
  completenessStatus: 'complete' | 'partial' | 'failed';
  generatedAt: number;
}

export interface CanonicalSourceSegment {
  segmentIndex: number;
  materialId: string;
  materialTitle: string;
  sourceType: MaterialSourceType;
  pageStart?: number;
  pageEnd?: number;
  pagesRepresented: number[];
  chapterTitle?: string;
  sectionTitle?: string;
  sourceBlockIds: string[];
  primaryText: string;
  supplementaryText: string;
  promptText: string;
  charCount: number;
  contentFingerprint: string;
  hasAiSummaryNotes?: boolean;
  hasScribbleTranscript?: boolean;
}

export interface KnowledgeGraphReadiness {
  freshnessStatus: 'fresh' | 'stale' | 'missing';
  structuralStatus: 'valid' | 'invalid' | 'missing';
  completenessStatus: 'complete' | 'partial' | 'fallback' | 'missing';
  evidenceStatus: 'verified' | 'partially_verified' | 'unverified' | 'missing';
  readinessStatus: 'ready' | 'usable_partial' | 'stale' | 'fallback_only' | 'not_ready';
  canReuseForGeneration: boolean;
  canClaimComplete: boolean;
  needsRetrySegments: boolean;
  reasons: string[];
}

export interface KnowledgeMasteryEvent {
  questionId: string;
  conceptIds: string[];
  isCorrect: boolean;
  recordedAt: number;
  graphVersion: number;
}

export interface KnowledgeNode {
  id: string; // stable identifier e.g. "kg_c_chain_rule"
  label: string;
  canonicalName?: string;
  aliases?: string[];
  disambiguation?: string;
  domainId?: string;
  subjectId?: string;
  sourceMaterialIds?: string[];
  definition?: string;
  prerequisiteConceptIds?: string[];
  layer: KnowledgeLayer;
  entityType: KnowledgeEntityType;
  summary: string;
  detailedDescription?: string;
  chapterTitle?: string;
  sectionTitle?: string;
  stage: number; // 0..4 left-to-right cognitive depth
  keywords: string[];
  evidenceIds: string[];
  sourceMaterialId?: string;
  sourcePageNumber?: number;
  sourceExcerpt?: string;
  extractionMethod: ExtractionMethod;
  verificationStatus?: EvidenceVerificationStatus;
  confidence: number;
  masteryScore?: number; // 0..100
  misconceptionNotes?: string[];
  relatedStudyGuideSectionIndex?: number;
  stableId?: string;
  learningObjectives?: string[];
  coverageStatus?: 'complete' | 'partial' | 'unmapped';
  renamedFromLabels?: string[];
  stale?: boolean;
  staleReason?: string;
}

export interface KnowledgeEdge {
  id: string;
  from: string; // node id
  to: string; // node id
  relationType: KnowledgeRelationshipType;
  layer: KnowledgeLayer;
  label?: string;
  description?: string;
  pedagogicalWeight?: number; // 1..5 for learning order
  evidenceIds?: string[];
  sourceExcerpt?: string;
  extractionMethod: ExtractionMethod;
  confidence: number;
}

export type KnowledgeAuditOverallStatus =
  | 'pass'
  | 'pass_with_warnings'
  | 'needs_reconciliation'
  | 'unverified'
  | 'reconciled';

export interface KnowledgeGraphCoverageAudit {
  overallStatus: KnowledgeAuditOverallStatus;
  auditedAt: number;
  auditorSlot?: number;
  auditorModel?: string;
  sourceChunksProcessed?: number;
  sourceChunksExtracted?: number;
  unresolvedChunksCount?: number;
  conceptsIdentifiedCount?: number;
  conceptsWithEvidenceCount?: number;
  relationshipsWithEvidenceCount?: number;
  unresolvedConceptMatches?: string[];
  unverifiedClaimsCount?: number;
  hierarchyCoveragePercent?: number;
  conceptCoveragePercent?: number;
  conceptualCoveragePercent?: number;
  learningDependencyCoveragePercent?: number;
  evidenceCoveragePercent?: number;
  isolatedNodeCount?: number;
  missingConceptsDetected: string[];
  missingRelationshipsDetected: string[];
  unsupportedRelationshipsRemoved: string[];
  reconciledIssues: string[];
  coverageScorePercent: number; // 0..100
  structuralErrors?: string[];
  semanticWarnings?: string[];
  pedagogicalCyclesDetected?: string[];
  provenanceAnomalies?: string[];
  notes?: string;
}

export interface CrossArtifactConsistencyAudit {
  overallStatus: 'pass' | 'pass_with_warnings' | 'needs_reconciliation' | 'unverified' | 'failed';
  isValid?: boolean;
  auditedAt: number;
  unmappedGraphConcepts: string[];
  danglingGuideConcepts: string[];
  danglingConceptIdsInStudyGuide?: string[];
  danglingQuestionConcepts: string[];
  danglingConceptIdsInQuestions?: string[];
  unsupportedQuestionSources: string[];
  unsupportedSourceMaterialIds?: string[];
  unsupportedRelationships?: string[];
  mindMapDivergentEdges: string[];
  mindMapDivergentNodes?: string[];
  orphanedEvidenceIds: string[];
  danglingEvidenceIdsInQuestions?: string[];
  danglingEvidenceIdsInStudyGuide?: string[];
  unmappedQuestionsCount?: number;
  unmappedQuestionIds?: string[];
  questionsMissingGraphVersionCount?: number;
  staleQuestionVersionIds?: string[];
  invalidPageReferences?: string[];
  questionConceptCoveragePercent?: number;
  evidenceVerificationPercent?: number;
  structuralValid?: boolean;
  pedagogicalAndSourceValid?: boolean;
  staleArtifactsDetected: string[];
  staleArtifacts?: string[];
  warnings?: string[];
  summary: string;
}

export interface KnowledgeGraphOutline {
  id: string;
  title: string;
  pageStart: number;
  pageEnd: number;
  nodeIds: string[];
}

export interface KnowledgeGraphData {
  id: string;
  title: string;
  subjectFocus?: SubjectFocus;
  rootNodeId: string;
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
  evidence: KnowledgeEvidence[];
  hierarchyOutlines?: KnowledgeGraphOutline[];
  coverageAudit?: KnowledgeGraphCoverageAudit;
  crossArtifactAudit?: CrossArtifactConsistencyAudit;
  processingManifest?: ProcessingManifest;
  readiness?: KnowledgeGraphReadiness;
  appliedMasteryLedger?: Record<string, KnowledgeMasteryEvent>;
  schemaVersion?: number;
  migratedFromSchemaVersion?: number;
  sourceFingerprint?: string;
  contentFingerprint?: string;
  version?: number;
  pipelineStage?: 'extracted' | 'validated' | 'reconciled' | 'ready' | 'fallback';
  staleArtifacts?: {
    studyGuide?: boolean;
    questions?: boolean;
    mindMap?: boolean;
  };
  generatedAt: number;
  updatedAt: number;
  modelId?: string;
  isLocalFallback?: boolean;
}

export interface MindMapNode {
  id: string;
  label: string;
  category?: string;
  summary: string;
  stage?: number;
  kgNodeId?: string;
  entityType?: KnowledgeEntityType;
  layer?: KnowledgeLayer;
  evidenceCount?: number;
  prerequisiteIds?: string[];
  studyGuideSectionIndex?: number;
  studyGuideSectionId?: string;
  studyGuideSectionIds?: string[];
}

export interface MindMapEdge {
  from: string;
  to: string;
  label?: string;
  relationType?: KnowledgeRelationshipType;
  layer?: KnowledgeLayer;
}

export interface MindMapData {
  title: string;
  rootId: string;
  nodes: MindMapNode[];
  edges: MindMapEdge[];
  generatedAt: number;
  modelId?: string;
  kgGraphId?: string;
  graphVersion?: number;
  visualMeta?: {
    collapsedNodeIds?: string[];
    positions?: Record<string, { x: number; y: number }>;
    layoutMode?: string;
  };
}

export interface MistakeRecord {
  id: string;
  question: QuestionItem;
  userSelectedIndex: number;
  userAnswerSummary?: string;
  correctAnswerSummary?: string;
  source: 'smart_study' | 'test';
  recordedAt: number;
  resolved: boolean;
  misconceptionTags?: string[];
}

export interface WeakSpotPattern {
  concept: string;
  frequency: number;
  misconception: string;
  recommendation: string;
}

export interface WeakSpotAnalysis {
  summary: string;
  patterns: WeakSpotPattern[];
  generatedAt: number;
  modelId?: string;
}

export interface ExamSession {
  id: string;
  studySetId: string;
  title: string;
  likertLevel: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  durationSeconds: number;
  remainingSeconds: number;
  startedAt: number;
  completedAt?: number;
  questions: QuestionItem[];
  answers: Record<string, number | QuestionSubmissionPayload>;
  flaggedIds: string[];
  status: 'config' | 'running' | 'completed';
}

export interface StudySet {
  id: string;
  title: string;
  promptTopic: string;
  language: StudyLanguage;
  explanationLanguage?: StudyLanguage;
  optionCount?: 4 | 5;
  subjectFocus?: SubjectFocus;
  customSubjectLabel?: string;
  materials: MaterialItem[];
  questions: QuestionItem[];
  flashcards: FlashcardItem[];
  studyGuide: StudyGuideData | null;
  mindMap: MindMapData | null;
  knowledgeGraph?: KnowledgeGraphData | null;
  mistakes: MistakeRecord[];
  weakSpotAnalysis: WeakSpotAnalysis | null;
  level: number;
  xpPercent: number;
  masteryStars: number;
  barCompleted: number;
  barBaseTarget: number;
  barRemedialAdded: number;
  likertLevel: LikertLevel;
  enabledIndicators: VariabilityIndicatorId[];
  barChecklistStatuses?: Record<string, ChecklistItemStatus>;
  completedStarChecklists?: BarChecklistRecord[];
  feynmanSessions?: Record<string, FeynmanSession>;
  updatedAt: number;
  // P2–P8 optional additive fields (safely migrated for legacy StudySets)
  studySetSchemaVersion?: number;
  learningEvidence?: LearningEvidenceEvent[];
  prunedEvidenceSummary?: Record<string, PrunedEvidenceArchiveSummary>;
  diagnoses?: LearningDiagnosisRecord[];
  activeLearningSessions?: ActiveLearningContext[];
  retentionStates?: Record<string, ConceptRetentionState>;
  masteryRecords?: Record<string, ConceptMasteryAnalytics>;
  masteryHistory?: MasterySnapshot[];
  learnerGoals?: LearnerGoalPreferences;
  interventionHistory?: AdaptiveInterventionFeedback[];
}

export interface FeedbackLogEntry {
  id: string;
  coarenaRequestId: string;
  questionPreview: string;
  rating: 'up' | 'down';
  note?: string;
  slotIndex: number;
  createdAt: number;
}

export interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  visualGraph?: ScientificGraphSpec;
  calculus3D?: Calculus3DSpec;
  coarenaRequestId?: string;
  rating?: 'up' | 'down' | null;
  createdAt: number;
}

export type ResearchChannel = 'web' | 'wikipedia' | 'arxiv' | 'youtube' | 'url';

export type ResearchSourceType =
  | 'web'
  | 'wikipedia'
  | 'arxiv'
  | 'youtube'
  | 'pdf'
  | 'url'
  | 'upload';

export type ResearchRoleId =
  | 'orchestrator'
  | 'deputy'
  | 'explorer'
  | 'critic'
  | 'writer'
  | 'analyst'
  | 'quiz_architect';

export type ResearchDepth = 'quick' | 'deep';

export type SlotModelOverrides = Record<number, string>;

export interface ResearchRoleAssignment {
  roleId: ResearchRoleId;
  roleTitleId: string;
  roleTitleEn: string;
  responsibilityId: string;
  responsibilityEn: string;
  slotIndex: number;
  slotLabel: string;
  modelId: string;
}

export interface ResearchSource {
  id: string; // e.g. "C1", "C2", ...
  sourceType: ResearchSourceType;
  title: string;
  url?: string;
  authorOrChannel?: string;
  publishedAt?: string;
  excerpt: string;
  fullText: string;
  retrievedAt: number;
}

export interface ResearchDiagramNode {
  id: string;
  title: string;
  category: 'thesis' | 'evidence' | 'mechanism' | 'comparison' | 'data' | 'conclusion' | 'open_question';
  stage: number; // 0..3 left-to-right column
  summary: string;
  detailedAnalysis: string;
  citationIds: string[]; // e.g. ["C1", "C3"]
  visualGraph?: ScientificGraphSpec;
  calculus3D?: Calculus3DSpec;
}

export interface ResearchDiagramEdge {
  from: string;
  to: string;
  label?: string;
}

export interface ResearchMatrixTable {
  title?: string;
  columns: string[];
  rows: string[][];
}

export interface ResearchReportSection {
  id: string;
  heading: string;
  content: string; // Contains Markdown/prose with inline [C1], [C2] citation markers
  matrices?: ResearchMatrixTable[];
  keyTakeaways: string[];
  citationIds: string[];
  visualGraph?: ScientificGraphSpec;
  calculus3D?: Calculus3DSpec;
}

export interface AgentExecutionStep {
  id: string;
  roleId: ResearchRoleId;
  roleTitle: string;
  slotIndex: number;
  modelId: string;
  phase:
    | 'plan'
    | 'supervise'
    | 'harvest'
    | 'analyze'
    | 'critique'
    | 'revise'
    | 'recover'
    | 'synthesize'
    | 'quiz_prep';
  authoredPrompt: string; // The custom prompt crafted by Orchestrator (or meta-prompt for Orchestrator)
  outputSummary: string;
  warnings?: string[];
  status: 'running' | 'completed' | 'warning' | 'revised' | 'recovered' | 'error';
  revisionTarget?: string;
  timestamp: number;
}

export interface ResearchProject {
  id: string;
  title: string;
  query: string;
  depth: ResearchDepth;
  language: StudyLanguage;
  enabledChannels: ResearchChannel[];
  status: 'draft' | 'running' | 'completed' | 'error';
  errorMessage?: string;
  roleAssignments: ResearchRoleAssignment[];
  sources: ResearchSource[];
  executiveSummary: string;
  reportSections: ResearchReportSection[];
  diagramNodes: ResearchDiagramNode[];
  diagramEdges: ResearchDiagramEdge[];
  excalidrawElementsJson?: string;
  agentTrace: AgentExecutionStep[];
  starterQuizDraft?: QuestionItem[];
  linkedStudySetId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SlotModelHealthMetric {
  key: string;
  slotIndex: number;
  modelId: string;
  successCount: number;
  failureCount: number;
  avgLatencyMs: number;
  lastLatencyMs: number;
  lastFailureAt?: number;
  lastSuccessAt?: number;
  supportsJsonMode?: boolean;
  auditEvaluatedCount?: number;
  auditPassCount?: number;
  auditReviseCount?: number;
  auditRejectCount?: number;
}

export type AgentRoleId6 =
  | 'architect'
  | 'builder'
  | 'substance_critic'
  | 'psychometric_critic'
  | 'editorial_critic'
  | 'arbitrator'
  | 'layout_linter';

export type GenerationTracePhase =
  | 'architect'
  | 'builder'
  | 'critic_substance'
  | 'critic_psychometric'
  | 'critic_editorial'
  | 'layout_linter'
  | 'arbitrator'
  | 'dispatch'
  | 'parallel'
  | 'stream_thinking'
  | 'model_fallback'
  | 'parse_repair'
  | 'dedupe'
  | 'verify_hots'
  | 'local_fallback'
  | 'complete'
  | 'error';

export type AiActivityKind =
  | 'questions'
  | 'exam'
  | 'study_guide'
  | 'knowledge_graph'
  | 'mind_map'
  | 'flashcards'
  | 'tutor'
  | 'feynman'
  | 'mistake_analysis'
  | 'weak_spot_drill'
  | 'deep_research'
  | 'remedial'
  | 'vision'
  | 'visual_lab'
  | 'utility';

export interface ActiveAiActivity {
  id: string;
  kind: AiActivityKind;
  labelId: string;
  labelEn: string;
  phaseLabelId: string;
  phaseLabelEn: string;
  slotIndex?: number;
  modelId?: string;
  startedAt: number;
  updatedAt: number;
  thinkingChars: number;
  outputChars: number;
  hasThinking: boolean;
}

export interface LiveThinkingSnapshot {
  text: string;
  activityId?: string;
  activityKind?: AiActivityKind;
  activityLabelId?: string;
  activityLabelEn?: string;
  slotIndex?: number;
  modelId?: string;
  isWritingOutput?: boolean;
  updatedAt: number;
}

export interface GenerationTraceEvent {
  id: string;
  timestamp: number;
  phase: GenerationTracePhase;
  agentRole?: AgentRoleId6;
  critiqueVerdict?: 'pass' | 'revise' | 'reject' | 'fixed' | 'unverified';
  slotIndex?: number;
  modelId?: string;
  batchLabel?: string;
  title: string;
  detail?: string;
  latencyMs?: number;
  operationId?: string;
  artifactType?: GeminiArtifactType;
  projectId?: string;
  activityKind?: AiActivityKind;
  activityLabel?: string;
}

export interface FeynmanTurn {
  id: string;
  role: 'ai' | 'user';
  content: string;
  createdAt: number;
}

export type FeynmanDiagnosisStatus =
  | 'needs_depth'
  | 'logic_leap'
  | 'memorized_only'
  | 'analogy_flaw'
  | 'mastered';

export interface FeynmanEvaluation {
  scoreClarity: number; // 1..5
  scoreLogic: number; // 1..5
  scoreAnalogy: number; // 1..5
  isMastered: boolean;
  statusLabel: FeynmanDiagnosisStatus;
  detectedIssues: string[];
  praise: string;
  analogyFeedback?: string;
  nextProbeQuestion: string;
}

export interface FeynmanSession {
  id: string;
  topicTitle: string;
  conceptContext?: string;
  promptQuestion: string;
  sourceMaterialId?: string;
  sourcePageNumber?: number;
  sourceExcerpt?: string;
  turns: FeynmanTurn[];
  latestEvaluation?: FeynmanEvaluation;
  coarenaRequestId?: string;
  updatedAt: number;
  conceptIds?: string[];
}

export interface GroundingRequest {
  title: string;
  queryText: string;
  sourceMaterialId?: string;
  sourcePageNumber?: number;
  sourceExcerpt?: string;
  keywords?: string[];
  conceptId?: string;
  conceptLabel?: string;
  conceptMappingStatus?: ConceptMappingConfidence;
  targetConceptIds?: string[];
  relatedSectionIndex?: number;
  evidenceIds?: string[];
  prerequisiteLabels?: string[];
}

export type RecoverySourceMode = 'smart_study' | 'test';

export interface QuestionLearningContextRequest {
  studySetId: string;
  question: QuestionItem;
  questionIndex: number;
  totalQuestions?: number;
  sourceMode: RecoverySourceMode;
  examSessionId?: string;
  examStatus?: ExamSession['status'];
}

export interface RecoveryReturnContext {
  studySetId: string;
  sourceMode: RecoverySourceMode;
  questionId: string;
  questionIndex: number;
  questionLabel: string;
  conceptLabel?: string;
  examSessionId?: string;
  examStatus?: ExamSession['status'];
  reason: 'study_guide' | 'concept_drill';
}

export type StudyGuideSectionMatchReason =
  | 'explicit_section_index'
  | 'node_section_link'
  | 'concept_id_match'
  | 'evidence_id_match';

export interface StudyGuideSectionFocus {
  studySetId: string;
  sectionIndex: number;
  conceptId?: string;
  conceptLabel?: string;
  mappingStatus?: ConceptMappingConfidence;
  matchReason?: StudyGuideSectionMatchReason;
  isConceptualOnly?: boolean;
  sourceQuestionLabel?: string;
  highlightedPassage?: string;
  nonce: number;
}

export interface ActiveConceptDrillContext {
  studySetId: string;
  conceptId: string;
  conceptLabel: string;
  isPrerequisite: boolean;
  parentConceptLabel?: string;
  insertedQuestionIds: string[];
  sourceReturn: RecoveryReturnContext;
  startedAt: number;
}

export interface TestRestoreFocus {
  examSessionId?: string;
  questionId: string;
  questionIndex: number;
  nonce: number;
}

export interface ConceptMasteryRecord {
  score: number; // 0..100
  attempts: number;
  correctCount: number;
  lastTestedAt: number;
}

export interface RootPrerequisiteGap {
  conceptId: string;
  conceptLabel: string;
  failedPrerequisiteId: string;
  failedPrerequisiteLabel: string;
  reason: string;
}

export interface LearnerAdaptiveProfile {
  weakChecklistIds: string[];
  weakTopics: string[];
  dominantMisconceptions: string[];
  feynmanGaps: Array<{
    topic: string;
    status: FeynmanDiagnosisStatus;
    issues: string[];
  }>;
  strugglingFlashcardFronts: string[];
  downvotedQuestionPreviews: string[];
  flaggedIssues?: Array<{
    reason: QuestionFlagReason;
    note?: string;
    questionPreview: string;
  }>;
  correctStreak: number;
  wrongStreak: number;
  pacingDirective: 'stretch_challenge' | 'reinforce_scaffold' | 'balanced';
  pacingRationale: string;
  conceptMastery?: Record<string, ConceptMasteryRecord>;
  rootPrerequisiteGaps?: RootPrerequisiteGap[];
}

// ============================================================================
// P2: Knowledge Architecture & Grounded Content
// ============================================================================

export type RelationshipSemanticCategory =
  | 'hierarchical'
  | 'learning_dependency'
  | 'causal'
  | 'semantic_association';

export interface ConceptSectionBinding {
  conceptId: string;
  sectionId: string;
  role: 'primary' | 'supporting';
  source: 'explicit' | 'derived' | 'reconciled';
}

export interface UnresolvedConceptMapping {
  nextConceptId: string;
  nextLabel: string;
  candidates: Array<{
    previousConceptId: string;
    previousLabel: string;
    confidence: number;
    reason: string;
  }>;
  reason: string;
}

export interface ConceptIdentityReconciliationResult {
  idMap: Record<string, string>; // previousId -> canonical nextId (or preserved previousId)
  matched: Array<{
    previousConceptId: string;
    nextConceptId: string;
    preservedId: string;
    confidence: number;
    method: 'exact_id' | 'canonical_or_alias' | 'token_evidence_overlap';
  }>;
  addedConceptIds: string[];
  retiredConceptIds: string[];
  unresolvedMappings: UnresolvedConceptMapping[];
}

export interface KnowledgeCoverageUnit {
  total: number;
  covered: number;
  percent: number;
  missingIds: string[];
}

export interface KnowledgeCoverageReport {
  status: 'empty' | 'partial' | 'ready';
  computedAt: number;
  source: KnowledgeCoverageUnit;
  concept: KnowledgeCoverageUnit;
  relationship: KnowledgeCoverageUnit;
  studyGuide: KnowledgeCoverageUnit;
  evidence: KnowledgeCoverageUnit;
  unresolvedConceptIds: string[];
  unmappedSegmentIds: string[];
  lowConfidenceIds: string[];
  staleConceptIds: string[];
  staleSectionIds: string[];
  reasons: string[];
}

export interface IncrementalInvalidationPlan {
  changedConceptIds: string[];
  affectedConceptIds: string[]; // includes downstream prerequisites when prerequisiteChanged
  downstreamConceptIds: string[];
  affectedSectionIds: string[];
  affectedQuestionIds: string[];
  affectedMindMapNodeIds: string[];
  unaffectedSectionIds: string[];
  requiresMindMapReprojection: boolean;
  prerequisiteChanged: boolean;
  cycleDetected: boolean;
  summary: string;
}

// ============================================================================
// P3: Shared Learning Evidence & Diagnosis Engine
// ============================================================================

export type LearningEvidenceSourceType =
  | 'smart_study'
  | 'test'
  | 'feynman'
  | 'flashcard'
  | 'active_learning'
  | 'study_guide'
  | 'concept_drill';

export type LearningEvidenceClass =
  | 'telemetry'
  | 'self_report'
  | 'evaluated_performance'
  | 'legacy_unverified';

export type LearningEvaluationStatus =
  | 'evaluated'
  | 'unevaluated'
  | 'uncertain'
  | 'needs_review';

export type LearningEvaluationMethod =
  | 'answer_key'
  | 'deterministic_rule'
  | 'rubric_ai'
  | 'flashcard_recall'
  | 'self_report'
  | 'none';

export type DistractorMisconceptionCategory =
  | 'conceptual_confusion'
  | 'reversed_relationship'
  | 'overgeneralization'
  | 'undergeneralization'
  | 'sign_or_calculation_slip'
  | 'formula_misapplication'
  | 'procedural_step_omission'
  | 'unit_or_scale_mismatch'
  | 'surface_cue_trap'
  | 'out_of_scope_assumption';

export interface QuestionOptionMetadata {
  optionId: string;
  index: number;
  text: string;
  isCorrect: boolean;
  misconceptionHypothesis?: string;
  misconceptionCategory?: DistractorMisconceptionCategory;
  relatedConceptIds?: string[];
  rationale?: string;
  whyIncorrect?: string;
  sourceGrounding?: string;
  difficultyHint?: 'easy' | 'medium' | 'hard';
}

export interface PrunedEvidenceArchiveSummary {
  conceptId: string;
  prunedCount: number;
  prunedEvaluativeCount: number;
  oldestRecordedAt: number;
  newestRecordedAt: number;
  outcomeCounts: Record<string, number>;
  sourceCounts: Record<string, number>;
  lastPrunedAt: number;
}

export type LearningEvidenceOutcomeKind =
  | 'correct_response'
  | 'partial_response'
  | 'incorrect_response'
  | 'feynman_evaluation'
  | 'retrieval_known'
  | 'retrieval_learning'
  | 'guided_problem_evaluated'
  | 'contrast_evaluated'
  | 'guided_application_completed'
  | 'contrast_completed'
  | 'prediction_evaluated'
  | 'transfer_evaluated'
  | 'activity_started'
  | 'activity_completed'
  | 'activity_abandoned'
  | 'hint_revealed'
  | 'activity_skipped'
  | 'confidence_reported'
  | 'self_rating_reported'
  | 'note_submitted';

export type CapabilityDimension =
  | 'recall'
  | 'recognition'
  | 'retrieval'
  | 'conceptual'
  | 'procedural'
  | 'transfer';

export interface LearningEvidenceEvent {
  evidenceId: string;
  dedupeKey?: string;
  conceptIds: string[];
  sourceType: LearningEvidenceSourceType;
  outcomeKind: LearningEvidenceOutcomeKind;
  dimension: CapabilityDimension;
  evidenceClass?: LearningEvidenceClass;
  evaluationStatus?: LearningEvaluationStatus;
  evaluationMethod?: LearningEvaluationMethod;
  assessmentType?: string;
  optionId?: string;
  selectedOptionIndex?: number;
  evaluatorVersion?: string;
  sourceReferences?: string[];
  confidence?: number; // 0..1 evaluator/signal confidence
  reliability?: number; // 0..1 evaluator reliability weight
  hintsUsedBeforeAnswer?: number;
  answerExposedBeforeResponse?: boolean;
  contextKey?: string;
  legacyReason?: string;
  distractorCategory?: DistractorMisconceptionCategory;
  misconceptionHypothesis?: string;
  scoreNormalized?: number; // 0..1 when evaluative
  isCorrect?: boolean;
  isEvaluative: boolean;
  isRetrieval: boolean;
  questionId?: string;
  sectionId?: string;
  sessionId?: string;
  activityPattern?: ActiveLearningPattern;
  questionType?: string;
  difficultyLikert?: LikertLevel;
  weight?: number;
  recordedAt: number;
  metadata?: Record<string, string | number | boolean>;
}

export type LearningErrorCategory =
  | 'prerequisite_gap'
  | 'conceptual_misconception'
  | 'procedural_error'
  | 'computational_error'
  | 'interpretation_error'
  | 'recall_failure'
  | 'reasoning_gap'
  | 'uncertain_cause';

export type DiagnosisStatus = 'CONFIRMED' | 'INFERRED' | 'UNCERTAIN';

export interface DiagnosisObservedEvidence {
  questionId?: string;
  conceptIds: string[];
  userAnswerSummary?: string;
  expectedAnswerSummary?: string;
  selectedOptionId?: string;
  distractorHypothesis?: string;
  distractorCategory?: DistractorMisconceptionCategory;
  interpretationStatus?: 'possible';
  hasWorkingSteps: boolean;
  workingStepCount: number;
  misconceptionTags: string[];
  priorWrongCountForConcept: number;
  priorWrongCountForQuestion: number;
  weakPrerequisiteIds: string[];
  feynmanIssues: string[];
  supportingEvidenceIds: string[];
}

export interface DiagnosisAiInterpretation {
  suggestedCategory: LearningErrorCategory;
  confidence: number;
  rationale: string;
  modelId?: string;
  enrichedAt: number;
}

export interface DiagnosisUserOverride {
  category: LearningErrorCategory;
  note?: string;
  overriddenAt: number;
}

export interface LearningDiagnosisRecord {
  diagnosisId: string;
  questionId?: string;
  conceptIds: string[];
  primaryCategory: LearningErrorCategory;
  secondaryCategories: LearningErrorCategory[];
  status: DiagnosisStatus;
  confidence: number; // 0..1
  reasoning: string;
  missingSignals: string[];
  observedEvidence: DiagnosisObservedEvidence;
  aiInterpretation?: DiagnosisAiInterpretation;
  userOverride?: DiagnosisUserOverride;
  createdAt: number;
  updatedAt: number;
}

export interface DiagnosisHistorySummary {
  totalDiagnoses: number;
  effectiveCategoryCounts: Record<LearningErrorCategory, number>;
  weightedCategoryScores: Record<LearningErrorCategory, number>;
  dominantCategory: LearningErrorCategory | null;
  consistency: number; // 0..1
  repeatedPatterns: Array<{
    category: LearningErrorCategory;
    count: number;
    conceptIds: string[];
    weightedScore: number;
  }>;
  bottleneckPrerequisiteIds: string[];
}

// ============================================================================
// P5: Active Learning Integration
// ============================================================================

export type ActiveLearningPattern =
  | 'explain_back'
  | 'guided_application'
  | 'conceptual_contrast'
  | 'predict_and_explore'
  | 'transfer_challenge'
  | 'retrieval_flashcard'
  | 'study_guide_review';

export interface ActiveLearningContext {
  sessionId: string;
  pattern: ActiveLearningPattern;
  conceptIds: string[];
  primaryConceptId: string;
  conceptLabel: string;
  questionId?: string;
  sectionId?: string;
  diagnosisId?: string;
  interventionId?: string;
  completionStatus: 'in_progress' | 'completed' | 'abandoned';
  startedAt: number;
  completedAt?: number;
  outcomeSummary?: string;
  scoreNormalized?: number;
  payload?: Record<string, unknown>;
}

// ============================================================================
// P4: Adaptive Learning Orchestrator
// ============================================================================

export type AdaptiveInterventionType =
  | 'prerequisite_review'
  | 'study_guide_section'
  | 'explain_back'
  | 'guided_application'
  | 'conceptual_contrast'
  | 'predict_and_explore'
  | 'transfer_challenge'
  | 'retrieval_flashcard'
  | 'concept_drill'
  | 'scheduled_review'
  | 'source_grounding_check';

export interface AdaptiveInterventionAction {
  type: AdaptiveInterventionType;
  labelId: string;
  labelEn: string;
  activityPattern?: ActiveLearningPattern;
  targetConceptIds: string[];
  targetSectionIds: string[];
  questionId?: string;
}

export interface AdaptiveInterventionRecommendation {
  interventionId: string;
  type: AdaptiveInterventionType;
  priority: number; // higher = more urgent (0..100)
  confidence: number; // 0..1
  titleId: string;
  titleEn: string;
  reasonId: string;
  reasonEn: string;
  sourceLayer: 'deterministic' | 'ai_refined' | 'fallback';
  triggerCategory?: LearningErrorCategory | 'strong_mastery' | 'high_forgetting_risk' | 'general';
  diagnosisId?: string;
  action: AdaptiveInterventionAction;
  alternativesCount?: number;
  createdAt: number;
}

export interface AdaptiveInterventionFeedback {
  feedbackId: string;
  interventionId: string;
  interventionType: AdaptiveInterventionType;
  conceptIds: string[];
  action: 'accepted' | 'skipped' | 'dismissed' | 'alternative_requested';
  recordedAt: number;
}

// ============================================================================
// P6: Knowledge Retention & Spaced Repetition (SM-2)
// ============================================================================

export type RetrievalFormat =
  | 'flashcard'
  | 'mcq'
  | 'constructed_response'
  | 'feynman'
  | 'transfer'
  | 'active_learning';

export interface RetentionReviewEntry {
  reviewedAt: number;
  quality: number; // 0..5 SM-2 grade
  format: RetrievalFormat;
  intervalDaysAfter: number;
  easeFactorAfter: number;
  evidenceId?: string;
  questionId?: string;
  contextKey?: string;
  sessionId?: string;
  hintsUsed?: number;
  reliability?: number;
  dampenedRepeat?: boolean;
}

export interface ConceptRetentionState {
  conceptId: string;
  algorithm: 'sm2-v1';
  stateVersion: 1;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  lapses: number;
  totalReviews: number;
  lastReviewedAt: number;
  nextReviewAt: number;
  lastQuality: number;
  lastFormat: RetrievalFormat;
  reviewHistory: RetentionReviewEntry[];
}

export interface ReviewQueueItem {
  conceptId: string;
  conceptLabel: string;
  state: ConceptRetentionState;
  isDue: boolean;
  overdueDays: number;
  daysUntilDue: number;
  forgettingRisk: number; // 0..1 transparent interval-based estimate
  priorityScore: number; // 0..100+
  isPrerequisiteForOthers: boolean;
  isLearnerPriority: boolean;
  reasons: string[];
}

// ============================================================================
// P7: Mastery Analytics & Learner Control
// ============================================================================

export type MasteryState =
  | 'not_evaluated'
  | 'insufficient_evidence'
  | 'developing'
  | 'in_progress'
  | 'proficient'
  | 'strongly_demonstrated';

export type PrerequisiteBottleneckStatus =
  | 'no_prerequisites'
  | 'clear'
  | 'observed_weak_prerequisite'
  | 'possible_learning_bottleneck'
  | 'confirmed_dependency_failure';

export interface MasteryDimensionSummary {
  dimension: CapabilityDimension;
  score: number | null; // 0..100 when evaluated
  evidenceCount: number;
  weight: number;
  lastRecordedAt?: number;
}

export interface ConceptMasteryAnalytics {
  conceptId: string;
  state: MasteryState;
  estimatedMastery: number | null; // 0..100 or null when not_evaluated
  confidence: number; // 0..1
  consistency: number; // 0..1
  trend: 'improving' | 'stable' | 'declining' | 'insufficient_data';
  evidenceCount: number; // evaluated_performance events only
  uniqueQuestionCount?: number;
  distinctContextCount?: number;
  distinctDimensionCount?: number;
  averageReliability?: number;
  legacyExcludedCount?: number;
  modelVersion?: string;
  distinctSessionCount: number;
  distinctSourceTypeCount: number;
  lastEvaluatedAt?: number;
  dimensions: Record<CapabilityDimension, MasteryDimensionSummary>;
  bottleneckStatus: PrerequisiteBottleneckStatus;
  weakPrerequisiteIds: string[];
  supportingEvidenceIds: string[];
  computedAt: number;
}

export interface MasterySnapshot {
  snapshotId: string;
  recordedAt: number;
  evaluatedConceptCount: number;
  totalConceptCount: number;
  averageMastery: number | null;
  stateCounts: Record<MasteryState, number>;
  conceptScores: Record<string, number>; // conceptId -> estimatedMastery (evaluated only)
}

export interface LearnerGoalPreferences {
  priorityConceptIds: string[];
  targetConceptIds: string[];
  targetDate?: string;
  dailyReviewTarget?: number;
  updatedAt: number;
}

// ============================================================================
// P8: Schema Migration & Platform Reliability
// ============================================================================

export interface StudySetMigrationReport {
  studySetId: string;
  fromVersion: number;
  toVersion: number;
  status: 'up_to_date' | 'migrated' | 'partial' | 'failed';
  warnings: string[];
  errors: string[];
  migratedAt: number;
}

// ============================================================================
// P9: Gemini Pool Quota Management V2 & Request Telemetry
// ============================================================================

export type GeminiArtifactType =
  | 'knowledge_graph'
  | 'study_guide'
  | 'audit'
  | 'repair'
  | 'other';

export type GeminiRequestLifecycleStatus =
  | 'reserved'
  | 'dispatched'
  | 'success'
  | 'failed'
  | 'aborted'
  | 'uncertain';

export interface GeminiRequestTrace {
  operationId: string;
  requestId: string;
  artifactType: GeminiArtifactType;
  projectId: string;
  slotIndex?: number;
  modelId: string;
  attemptNumber: number;
  startedAt: number;
  latencyMs: number;
  status: GeminiRequestLifecycleStatus;
  tokenUsage: {
    inputEstimated?: number;
    inputActual?: number;
    outputActual?: number;
    thinkingActual?: number;
    cachedInputActual?: number;
    totalActual?: number;
    metadataSource?: 'provider' | 'estimated' | 'unknown';
  };
  retryReason?: string;
  httpStatus?: number;
}

export interface UnifiedEvaluationIssue {
  issueId: string;
  severity: 'low' | 'medium' | 'high';
  sectionId?: string;
  sectionIndex?: number;
  nodeId?: string;
  problem: string;
  evidence?: string;
  repairInstruction: string;
}

export interface UnifiedQualityEvaluation {
  overallStatus: 'pass' | 'needs_repair' | 'unverified';
  knowledgeGraph: {
    status: 'pass' | 'needs_repair' | 'skipped' | 'unverified';
    notes?: string;
    issues: UnifiedEvaluationIssue[];
  };
  studyGuide: {
    status: 'pass' | 'needs_repair' | 'unverified';
    notes?: string;
    issues: UnifiedEvaluationIssue[];
  };
  crossArtifact: {
    status: 'pass' | 'needs_repair' | 'skipped' | 'unverified';
    notes?: string;
    issues: UnifiedEvaluationIssue[];
  };
  repairPlan: {
    required: boolean;
    targetedSections: string[];
    targetedSectionIndices: number[];
    targetedNodeIds: string[];
    instructionsBySectionIndex?: Record<number, string>;
  };
  summary?: string;
  parseError?: boolean;
  structuralStatus?: 'passed' | 'failed';
  semanticStatus?: 'pending' | 'passed' | 'needs_review' | 'failed' | 'unavailable';
  samplingCoverage?: {
    totalNodes: number;
    sampledNodes: number;
    totalEdges: number;
    sampledEdges: number;
    totalEvidence: number;
    sampledEvidence: number;
    isPartial: boolean;
    strategy: string;
  };
  evaluatedAt: number;
  modelId?: string;
  slotIndex?: number;
  latencyMs?: number;
}
