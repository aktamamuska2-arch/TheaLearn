import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateStudyFoundation,
  getFoundationBlockingMessage,
} from '../src/utils/studyFoundationGate';
import { computeMaterialFingerprint } from '../src/utils/storage';
import type { KnowledgeGraphData, StudyGuideData, StudySet } from '../src/types';

function makeStudySet(overrides: Partial<StudySet> = {}): StudySet {
  return {
    id: 'set-test-1',
    title: 'Kalkulus Dasar',
    promptTopic: '',
    language: 'id',
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    barCompleted: 0,
    barBaseTarget: 20,
    barRemedialAdded: 0,
    likertLevel: 3,
    enabledIndicators: ['bloom_depth', 'plausible_distractors'],
    materials: [
      {
        id: 'mat-1',
        title: 'Bab 1 Turunan',
        sourceType: 'upload',
        content: 'Turunan fungsi f(x) mengukur laju perubahan sesaat terhadap x.',
        charCount: 68,
        createdAt: 1000,
      },
    ],
    questions: [],
    flashcards: [],
    mistakes: [],
    studyGuide: null,
    mindMap: null,
    weakSpotAnalysis: null,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeReadyKg(studySet: StudySet): KnowledgeGraphData {
  const fp = computeMaterialFingerprint(studySet);
  return {
    id: 'kg-1',
    version: 1,
    schemaVersion: 2,
    title: studySet.title,
    rootNodeId: 'kg_root',
    nodes: [
      {
        id: 'kg_root',
        label: 'Kalkulus Dasar',
        canonicalName: 'Kalkulus Dasar',
        layer: 'hierarchy',
        entityType: 'chapter',
        summary: 'Root topik',
        stage: 0,
        keywords: ['kalkulus'],
        evidenceIds: [],
        extractionMethod: 'direct',
        confidence: 1,
      },
      {
        id: 'kg_turunan',
        label: 'Turunan Fungsi',
        canonicalName: 'Turunan Fungsi',
        layer: 'conceptual',
        entityType: 'concept',
        summary: 'Laju perubahan sesaat fungsi.',
        stage: 1,
        keywords: ['turunan'],
        evidenceIds: [],
        extractionMethod: 'direct',
        confidence: 0.95,
      },
    ],
    edges: [
      {
        id: 'e1',
        from: 'kg_root',
        to: 'kg_turunan',
        relationType: 'PART_OF',
        layer: 'hierarchy',
        label: 'mencakup',
        extractionMethod: 'direct',
        confidence: 0.95,
      },
    ],
    evidence: [],
    sourceFingerprint: fp,
    generatedAt: 2000,
    updatedAt: 2000,
    pipelineStage: 'ready',
  };
}

function makeReadyGuide(studySet: StudySet): StudyGuideData {
  const fp = computeMaterialFingerprint(studySet);
  return {
    generatedAt: 3000,
    materialFingerprint: fp,
    overview: 'Pengantar turunan fungsi.',
    sections: [
      {
        title: 'Konsep Laju Perubahan & Turunan',
        summary: 'Definisi turunan sebagai limit hasil bagi beda.',
        keyPoints: ['Turunan pertama menyatakan kemiringan garis singgung.'],
        glossary: [],
      },
    ],
    checklist: [
      {
        id: 'chk-1',
        sectionIndex: 0,
        sectionTitle: 'Konsep Laju Perubahan & Turunan',
        topic: 'Definisi Turunan',
        keyConcepts: ['turunan'],
        sourceKeywords: ['turunan', 'laju perubahan'],
      },
    ],
  };
}

test('blocks question generation when StudySet has no source materials or topic', () => {
  const emptySet = makeStudySet({ materials: [], promptTopic: '' });
  const gate = evaluateStudyFoundation(emptySet);
  assert.equal(gate.hasSource, false);
  assert.equal(gate.canGenerateQuestions, false);
  assert.equal(gate.blockingReason, 'no_source');
});

test('blocks question generation right after material upload before KG & Study Guide exist', () => {
  const uploadedOnly = makeStudySet();
  const gate = evaluateStudyFoundation(uploadedOnly);
  assert.equal(gate.hasSource, true);
  assert.equal(gate.kgStatus, 'missing');
  assert.equal(gate.guideStatus, 'missing');
  assert.equal(gate.canBuildKnowledgeGraph, true);
  assert.equal(gate.canBuildStudyGuide, true);
  assert.equal(gate.canGenerateQuestions, false);
  assert.equal(gate.blockingReason, 'needs_knowledge_graph');
  assert.match(getFoundationBlockingMessage(gate, 'id'), /Knowledge Graph/);
});

test('still blocks question generation when KG exists alone without Study Guide', () => {
  const base = makeStudySet();
  const withKgOnly = makeStudySet({
    knowledgeGraph: makeReadyKg(base),
  });
  const gate = evaluateStudyFoundation(withKgOnly);
  assert.equal(gate.kgStatus, 'ready');
  assert.equal(gate.guideStatus, 'missing');
  assert.equal(gate.canGenerateQuestions, false);
  assert.equal(gate.blockingReason, 'needs_study_guide');
});

test('allows on-demand question generation only when both KG and Study Guide exist and match materials', () => {
  const base = makeStudySet();
  const readySet = makeStudySet({
    knowledgeGraph: makeReadyKg(base),
    studyGuide: makeReadyGuide(base),
  });
  const gate = evaluateStudyFoundation(readySet);
  assert.equal(gate.kgStatus, 'ready');
  assert.equal(gate.guideStatus, 'ready');
  assert.equal(gate.canGenerateQuestions, true);
  assert.equal(gate.blockingReason, null);
});

test('marks foundation stale and blocks new AI question generation when new materials are added later', () => {
  const base = makeStudySet();
  const initialReady = makeStudySet({
    knowledgeGraph: makeReadyKg(base),
    studyGuide: makeReadyGuide(base),
  });
  const afterMaterialEdit: StudySet = {
    ...initialReady,
    materials: [
      ...initialReady.materials,
      {
        id: 'mat-2',
        title: 'Bab 2 Integral',
        sourceType: 'upload',
        content: 'Integral tak tentu adalah antiturunan dari fungsi.',
        charCount: 54,
        createdAt: 4000,
      },
    ],
  };
  const gate = evaluateStudyFoundation(afterMaterialEdit);
  assert.equal(gate.kgStatus, 'stale');
  assert.equal(gate.guideStatus, 'stale');
  assert.equal(gate.canGenerateQuestions, false);
  assert.equal(gate.blockingReason, 'stale_foundation');
});
