import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGeminiGenerationConfig,
  extractGeminiInteractionOutputs,
  extractGeminiThoughtDelta,
  resolveGeminiThinkingSummaries,
} from '../src/utils/geminiSmartRouter';
import {
  beginAiActivity,
  clearAiTraceLogs,
  emitAiTraceEvent,
  endAiActivity,
  getAiActivityDisplayLabel,
  getAiActivitySnapshot,
  inferAiActivityKindFromArtifact,
  resetAiActivityTrackerForTest,
  resolveSmartReasoningMode,
  shouldEnableGeminiThinkingSummaries,
  subscribeAiActivity,
  updateAiActivity,
  updateLiveThinking,
} from '../src/utils/aiActivityTracker';

beforeEach(() => {
  resetAiActivityTrackerForTest();
});

test('resolveGeminiThinkingSummaries and buildGeminiGenerationConfig enforce smart per-task config safely', () => {
  assert.equal(resolveGeminiThinkingSummaries('low'), 'auto');
  assert.equal(resolveGeminiThinkingSummaries('default'), 'auto');
  assert.equal(resolveGeminiThinkingSummaries('disabled'), undefined);
  assert.equal(resolveGeminiThinkingSummaries('disabled', true), 'auto');
  assert.equal(resolveGeminiThinkingSummaries('low', false), undefined);

  // Study workflows on Gemini Helium get low thinking + auto summaries
  assert.deepEqual(
    buildGeminiGenerationConfig({ modelId: 'gemini-helium', reasoningMode: 'low' }),
    {
      thinking_level: 'low',
      thinking_summaries: 'auto',
    }
  );

  // Utility workflows on Hydrogen/3.8 Flash keep floor 'low' (to avoid 400 minimal rejection) without summary overhead
  assert.deepEqual(
    buildGeminiGenerationConfig({ modelId: 'gemini-4-hydrogen', reasoningMode: 'disabled' }),
    {
      thinking_level: 'low',
    }
  );
  assert.deepEqual(
    buildGeminiGenerationConfig({ modelId: 'gemini-3.8-flash', reasoningMode: 'disabled' }),
    {
      thinking_level: 'low',
    }
  );

  // Fallback compatibility flags cleanly strip unsupported fields
  assert.deepEqual(
    buildGeminiGenerationConfig({
      modelId: 'gemini-helium',
      reasoningMode: 'low',
      useThinkingSummaries: false,
    }),
    {
      thinking_level: 'low',
    }
  );
  assert.equal(
    buildGeminiGenerationConfig({
      modelId: 'gemini-3.8-flash',
      reasoningMode: 'default',
      useThinkingSummaries: false,
    }),
    undefined
  );
});

test('extractGeminiInteractionOutputs and extractGeminiThoughtDelta handle summary, content, and delta shapes', () => {
  const fromSummary = extractGeminiInteractionOutputs({
    output_text: '{"ok":true}',
    steps: [
      {
        type: 'thought',
        summary: [{ type: 'text', text: 'Merumuskan konsep inti.' }],
        content: [{ type: 'text', text: 'Ignored raw internal content when summary exists.' }],
      },
    ],
  });
  assert.equal(fromSummary.content, '{"ok":true}');
  assert.equal(fromSummary.thinking, 'Merumuskan konsep inti.');

  const fromContentFallback = extractGeminiInteractionOutputs({
    steps: [
      {
        type: 'thought',
        content: [{ type: 'text', text: 'Fallback thought step.' }],
      },
      {
        type: 'model_output',
        content: [{ type: 'text', text: 'Final answer text' }],
      },
    ],
  });
  assert.equal(fromContentFallback.content, 'Final answer text');
  assert.equal(fromContentFallback.thinking, 'Fallback thought step.');

  assert.equal(
    extractGeminiThoughtDelta({ type: 'thought_summary', text: 'Delta A ' }),
    'Delta A '
  );
  assert.equal(
    extractGeminiThoughtDelta({
      type: 'thought_summary',
      content: { type: 'text', text: 'Delta B' },
    }),
    'Delta B'
  );
  assert.equal(
    extractGeminiThoughtDelta({
      type: 'thought_summary',
      content: [
        { type: 'text', text: 'Part 1 ' },
        { type: 'text', text: 'Part 2' },
      ],
    }),
    'Part 1 Part 2'
  );
  assert.equal(extractGeminiThoughtDelta({ type: 'text', text: 'Normal text' }), '');
});

test('Smart reasoning policy keeps study features active and utilities lightweight', () => {
  assert.equal(resolveSmartReasoningMode({ activityKind: 'tutor' }), 'low');
  assert.equal(resolveSmartReasoningMode({ activityKind: 'feynman' }), 'low');
  assert.equal(resolveSmartReasoningMode({ activityKind: 'knowledge_graph' }), 'low');
  assert.equal(resolveSmartReasoningMode({ activityKind: 'deep_research' }), 'low');

  assert.equal(resolveSmartReasoningMode({ activityKind: 'utility' }), 'disabled');
  assert.equal(resolveSmartReasoningMode({ activityKind: 'vision' }), 'disabled');
  assert.equal(resolveSmartReasoningMode({ artifactType: 'repair' }), 'disabled');
  assert.equal(resolveSmartReasoningMode({ agentRole: 'editorial_critic' }), 'disabled');
  assert.equal(resolveSmartReasoningMode({ activityKind: 'questions', leanMode: true }), 'disabled');

  assert.equal(shouldEnableGeminiThinkingSummaries({ activityKind: 'study_guide', reasoningMode: 'low' }), true);
  assert.equal(shouldEnableGeminiThinkingSummaries({ activityKind: 'feynman', reasoningMode: 'low' }), true);
  assert.equal(shouldEnableGeminiThinkingSummaries({ activityKind: 'utility', reasoningMode: 'disabled' }), false);
  assert.equal(shouldEnableGeminiThinkingSummaries({ agentRole: 'psychometric_critic' }), false);
  assert.equal(shouldEnableGeminiThinkingSummaries({ activityKind: 'questions', requestedSummaries: false }), false);
});

test('aiActivityTracker tracks concurrent activities, live thinking attribution, and preserves active tasks on log clear', () => {
  let notifications = 0;
  const unsub = subscribeAiActivity(() => {
    notifications += 1;
  });

  assert.equal(getAiActivityDisplayLabel('feynman', 'id'), 'Mode Feynman');
  assert.equal(inferAiActivityKindFromArtifact('knowledge_graph'), 'knowledge_graph');
  assert.equal(inferAiActivityKindFromArtifact('repair'), 'utility');

  const act1 = beginAiActivity({
    kind: 'feynman',
    phaseLabelId: 'Menilai analogi',
    slotIndex: 2,
    modelId: 'gemini-helium',
  });
  const act2 = beginAiActivity({
    kind: 'knowledge_graph',
    phaseLabelId: 'Ekstraksi segmen 1/2',
    slotIndex: 3,
    modelId: 'gemini-4-hydrogen',
  });

  updateAiActivity(act1, { hasThinking: true, thinkingChars: 145 });
  updateLiveThinking({
    activityId: act1,
    activityKind: 'feynman',
    activityLabelId: 'Mode Feynman',
    activityLabelEn: 'Feynman Coach',
    slotIndex: 2,
    modelId: 'gemini-helium',
    text: 'Mengecek mekanisme kausal penjelasan user...',
    isWritingOutput: false,
    updatedAt: Date.now(),
  });

  emitAiTraceEvent({
    id: 'evt-1',
    timestamp: 1000,
    phase: 'stream_thinking',
    activityKind: 'feynman',
    slotIndex: 2,
    modelId: 'gemini-helium',
    title: 'Ringkasan berpikir Feynman',
  });
  // Updating same event ID dedupes cleanly
  emitAiTraceEvent({
    id: 'evt-1',
    timestamp: 1100,
    phase: 'stream_thinking',
    activityKind: 'feynman',
    slotIndex: 2,
    modelId: 'gemini-helium',
    title: 'Ringkasan berpikir Feynman (updated)',
  });

  let snap = getAiActivitySnapshot();
  assert.equal(snap.activities.length, 2);
  assert.equal(snap.traces.length, 1);
  assert.equal(snap.traces[0].activityLabel, 'Mode Feynman');
  assert.equal(snap.traces[0].title, 'Ringkasan berpikir Feynman (updated)');
  assert.equal(snap.liveThinking?.activityLabelId, 'Mode Feynman');
  assert.ok(notifications >= 4);

  // Clearing logs preserves currently running activities!
  clearAiTraceLogs();
  snap = getAiActivitySnapshot();
  assert.equal(snap.traces.length, 0);
  assert.equal(snap.liveThinking, null);
  assert.equal(snap.activities.length, 2);

  endAiActivity(act1);
  endAiActivity(act2);
  snap = getAiActivitySnapshot();
  assert.equal(snap.activities.length, 0);

  unsub();
});
