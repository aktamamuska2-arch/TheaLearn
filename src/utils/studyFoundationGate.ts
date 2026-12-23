import { StudySet, UiLanguage } from '../types';
import { computeMaterialFingerprint } from './storage';
import { evaluateKnowledgeGraphReadiness } from './knowledgeGraph';

export type FoundationArtifactStatus = 'missing' | 'stale' | 'ready';

export type FoundationBlockingReason =
  | 'no_source'
  | 'needs_knowledge_graph'
  | 'needs_study_guide'
  | 'stale_foundation'
  | null;

export interface StudyFoundationEvaluation {
  hasSource: boolean;
  kgStatus: FoundationArtifactStatus;
  guideStatus: FoundationArtifactStatus;
  kgNodeCount: number;
  guideSectionCount: number;
  hasMindMap: boolean;
  kgIsFallback: boolean;
  guideIsFallback: boolean;
  canBuildKnowledgeGraph: boolean;
  canBuildStudyGuide: boolean;
  canGenerateQuestions: boolean;
  blockingReason: FoundationBlockingReason;
}

/**
 * Pure architectural gate:
 * AI question/flashcard/exam agents MUST NOT run before both a visible
 * Knowledge Graph (and projected Mind Map) and a fresh Study Guide exist.
 */
export function evaluateStudyFoundation(
  studySet: StudySet | null | undefined
): StudyFoundationEvaluation {
  if (!studySet) {
    return {
      hasSource: false,
      kgStatus: 'missing',
      guideStatus: 'missing',
      kgNodeCount: 0,
      guideSectionCount: 0,
      hasMindMap: false,
      kgIsFallback: false,
      guideIsFallback: false,
      canBuildKnowledgeGraph: false,
      canBuildStudyGuide: false,
      canGenerateQuestions: false,
      blockingReason: 'no_source',
    };
  }

  const hasSource =
    (studySet.materials?.length || 0) > 0 ||
    Boolean(studySet.promptTopic?.trim());

  const currentFingerprint = computeMaterialFingerprint(studySet);
  const kg = studySet.knowledgeGraph ?? null;
  const kgNodeCount = kg?.nodes?.length || 0;
  const hasKnowledgeGraph = kgNodeCount > 0;
  const kgReadiness = evaluateKnowledgeGraphReadiness(kg, studySet);
  const isKgStale =
    hasKnowledgeGraph &&
    (kgReadiness.readinessStatus === 'stale' ||
      (Boolean(kg?.sourceFingerprint) &&
        kg?.sourceFingerprint !== currentFingerprint));

  const kgStatus: FoundationArtifactStatus = !hasKnowledgeGraph
    ? 'missing'
    : isKgStale
    ? 'stale'
    : 'ready';

  const guide = studySet.studyGuide ?? null;
  const guideSectionCount = guide?.sections?.length || 0;
  const hasStudyGuide = guideSectionCount > 0;
  const isGuideStale =
    hasStudyGuide &&
    Boolean(guide?.materialFingerprint) &&
    guide?.materialFingerprint !== currentFingerprint;

  const guideStatus: FoundationArtifactStatus = !hasStudyGuide
    ? 'missing'
    : isGuideStale
    ? 'stale'
    : 'ready';

  const hasMindMap = Boolean(
    studySet.mindMap && (studySet.mindMap.nodes?.length || 0) > 0
  );

  const canGenerateQuestions =
    hasSource && kgStatus === 'ready' && guideStatus === 'ready';

  let blockingReason: FoundationBlockingReason = null;
  if (!hasSource) {
    blockingReason = 'no_source';
  } else if (kgStatus === 'missing') {
    blockingReason = 'needs_knowledge_graph';
  } else if (guideStatus === 'missing') {
    blockingReason = 'needs_study_guide';
  } else if (kgStatus === 'stale' || guideStatus === 'stale') {
    blockingReason = 'stale_foundation';
  }

  return {
    hasSource,
    kgStatus,
    guideStatus,
    kgNodeCount,
    guideSectionCount,
    hasMindMap,
    kgIsFallback: Boolean(kg?.isLocalFallback),
    guideIsFallback: Boolean(guide?.isLocalFallback),
    canBuildKnowledgeGraph: hasSource,
    canBuildStudyGuide: hasSource,
    canGenerateQuestions,
    blockingReason,
  };
}

export function getFoundationBlockingMessage(
  gate: StudyFoundationEvaluation,
  uiLang: UiLanguage
): string {
  const isId = uiLang === 'id';
  switch (gate.blockingReason) {
    case 'no_source':
      return isId
        ? 'Tambahkan materi atau topik terlebih dahulu sebelum memulai.'
        : 'Add materials or a topic before starting.';
    case 'needs_knowledge_graph':
      return isId
        ? 'Bangun Knowledge Graph & Study Guide terlebih dahulu sebelum AI membuat soal.'
        : 'Build the Knowledge Graph & Study Guide first before AI generates questions.';
    case 'needs_study_guide':
      return isId
        ? 'Knowledge Graph sudah siap — selesaikan Study Guide terlebih dahulu sebelum AI membuat soal.'
        : 'Knowledge Graph is ready — complete the Study Guide first before AI generates questions.';
    case 'stale_foundation':
      return isId
        ? 'Materi baru berubah. Perbarui Knowledge Graph & Study Guide sebelum membuat soal baru.'
        : 'Materials changed. Refresh the Knowledge Graph & Study Guide before generating new questions.';
    case null:
    default:
      return isId
        ? 'Fondasi Knowledge Graph & Study Guide siap. AI dapat membuat soal saat Anda meminta.'
        : 'Knowledge Graph & Study Guide are ready. AI can generate questions on your command.';
  }
}
