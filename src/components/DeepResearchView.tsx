import React, { useMemo, useRef, useState } from 'react';
import {
  ApiKeySlot,
  CoarenaModel,
  ResearchChannel,
  ResearchDepth,
  ResearchProject,
  ResearchSource,
  SlotModelOverrides,
  StudyLanguage,
  UiLanguage,
} from '../types';
import {
  buildHeterogeneousRoster,
  fetchResearchUrlSource,
  getHealthySlots,
  runDeepResearchMission,
} from '../services/researchAgentService';
import { ExcalidrawWhiteboardPanel } from './ExcalidrawWhiteboardPanel';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import { Calculus3DVisualPanel } from './Calculus3DVisualPanel';
import { extractDocumentText } from '../utils/clientFileExtractor';
import { toSafeHttpUrl } from '../utils/safeUrl';
import {
  InlineTextWithGroupedCitations,
  MatrixTableCard,
  ResearchProseRenderer,
} from './ResearchProseRenderer';
import {
  Activity,
  AlertCircle,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  FileText,
  Globe,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';

interface DeepResearchViewProps {
  projects: ResearchProject[];
  activeProjectId: string | null;
  slots: ApiKeySlot[];
  selectedModel: string;
  availableModels: CoarenaModel[];
  slotModelOverrides: SlotModelOverrides;
  uiLang: UiLanguage;
  onSelectProject: (id: string | null) => void;
  onSaveProject: (project: ResearchProject) => void;
  onUpdateProject: (id: string, patch: Partial<ResearchProject>) => void;
  onDeleteProject: (id: string) => void;
  onUpdateSlotModelOverride: (slotIndex: number, modelId: string) => void;
  onSlotsChange: (slots: ApiKeySlot[]) => void;
  onOpenApiKeyModal: () => void;
  onConvertToStudySet: (project: ResearchProject) => void;
  onToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

type WorkspaceSubTab = 'whiteboard' | 'dossier' | 'sources' | 'trace';

function getChannelLabel(ch: ResearchChannel, isId: boolean): string {
  switch (ch) {
    case 'web':
      return isId ? 'Web Search' : 'Web Search';
    case 'wikipedia':
      return 'Wikipedia';
    case 'arxiv':
      return 'arXiv Paper';
    case 'youtube':
      return 'YouTube + Transkrip';
    case 'url':
      return isId ? 'URL / PDF Manual' : 'Manual URL / PDF';
  }
}

function sourceTypeIcon(type: ResearchSource['sourceType']) {
  switch (type) {
    case 'youtube':
      return <Video className="w-4 h-4 text-[#F87171] shrink-0" />;
    case 'arxiv':
    case 'pdf':
      return <FileText className="w-4 h-4 text-[#60A5FA] shrink-0" />;
    case 'wikipedia':
      return <BookOpen className="w-4 h-4 text-[#34D399] shrink-0" />;
    case 'upload':
      return <Upload className="w-4 h-4 text-[#FBBF24] shrink-0" />;
    default:
      return <Globe className="w-4 h-4 text-[#E8A838] shrink-0" />;
  }
}

export const DeepResearchView: React.FC<DeepResearchViewProps> = ({
  projects,
  activeProjectId,
  slots,
  selectedModel,
  availableModels,
  slotModelOverrides,
  uiLang,
  onSelectProject,
  onSaveProject,
  onUpdateProject,
  onDeleteProject,
  onUpdateSlotModelOverride,
  onSlotsChange,
  onOpenApiKeyModal,
  onConvertToStudySet,
  onToast,
}) => {
  const isId = uiLang === 'id';
  const healthySlots = useMemo(() => getHealthySlots(slots), [slots]);
  const roster = useMemo(
    () => buildHeterogeneousRoster(slots, selectedModel, slotModelOverrides),
    [slots, selectedModel, slotModelOverrides]
  );

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId]
  );

  // Composer state (shown when activeProject is null)
  const [query, setQuery] = useState('');
  const [depth, setDepth] = useState<ResearchDepth>('deep');
  const [language, setLanguage] = useState<StudyLanguage>('auto');
  const [enabledChannels, setEnabledChannels] = useState<ResearchChannel[]>([
    'web',
    'wikipedia',
    'arxiv',
    'youtube',
    'url',
  ]);
  const [seedUrlInput, setSeedUrlInput] = useState('');
  const [isFetchingSeedUrl, setIsFetchingSeedUrl] = useState(false);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [seedSources, setSeedSources] = useState<Array<Omit<ResearchSource, 'id'>>>([]);

  // Workspace viewing state
  const [subTab, setSubTab] = useState<WorkspaceSubTab>('whiteboard');
  const [isRosterOpen, setIsRosterOpen] = useState(true);
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [sourceSearch, setSourceSearch] = useState('');
  const [spotlightSourceIds, setSpotlightSourceIds] = useState<string[]>([]);
  const [expandedPromptIds, setExpandedPromptIds] = useState<Record<string, boolean>>({});
  const [expandedSourceIds, setExpandedSourceIds] = useState<Record<string, boolean>>({});
  const [showFullHeaderQuery, setShowFullHeaderQuery] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isRunning = activeProject?.status === 'running';

  const toggleChannel = (ch: ResearchChannel) => {
    setEnabledChannels((prev) => {
      if (prev.includes(ch)) {
        const next = prev.filter((item) => item !== ch);
        return next.length > 0 ? next : [ch];
      }
      return [...prev, ch];
    });
  };

  const handleAddSeedUrl = async () => {
    const url = seedUrlInput.trim();
    if (!url) return;
    setIsFetchingSeedUrl(true);
    try {
      const normalizedUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;
      const src = await fetchResearchUrlSource(normalizedUrl);
      setSeedSources((prev) => [...prev, src]);
      setSeedUrlInput('');
      onToast(
        isId ? `Sumber "${src.title}" siap diteliti.` : `Added seed source "${src.title}".`,
        'success'
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Gagal membaca URL.',
        'error'
      );
    } finally {
      setIsFetchingSeedUrl(false);
    }
  };

  const handleUploadSeedFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingFile(true);
    try {
      const data = await extractDocumentText(file);
      const text = data.extractedText.trim();
      setSeedSources((prev) => [
        ...prev,
        {
          sourceType: file.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'upload',
          title: data.filename || file.name,
          authorOrChannel: isId ? 'Berkas Lokal Pengguna' : 'User Uploaded File',
          excerpt: text.slice(0, 420),
          fullText: text.slice(0, 40000),
          retrievedAt: Date.now(),
        },
      ]);
      onToast(
        isId ? `Berkas "${file.name}" ditambahkan.` : `Attached "${file.name}".`,
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal membaca berkas.', 'error');
    } finally {
      setIsUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleStartResearch = async (overrideQuery?: string) => {
    const targetQuery = (overrideQuery ?? query).trim();
    if (!targetQuery) {
      onToast(
        isId ? 'Tulis topik atau pertanyaan riset terlebih dahulu.' : 'Enter a research topic first.',
        'error'
      );
      return;
    }
    if (healthySlots.length < 2) {
      onToast(
        isId
          ? 'Minimal 2 API Key sehat wajib diisi untuk orkestrasi multi-agen.'
          : 'At least 2 healthy API keys are required.',
        'error'
      );
      onOpenApiKeyModal();
      return;
    }

    const projectId = `res-${Date.now()}`;
    const initialProject: ResearchProject = {
      id: projectId,
      title: targetQuery.slice(0, 64),
      query: targetQuery,
      depth,
      language,
      enabledChannels,
      status: 'running',
      roleAssignments: roster,
      sources: [],
      executiveSummary: '',
      reportSections: [],
      diagramNodes: [],
      diagramEdges: [],
      agentTrace: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    onSaveProject(initialProject);
    onSelectProject(projectId);
    setSubTab('trace');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const completed = await runDeepResearchMission({
        projectId,
        query: targetQuery,
        depth,
        language,
        enabledChannels,
        seedSources,
        slots,
        defaultModel: selectedModel,
        slotModelOverrides,
        signal: controller.signal,
        onSlotsChange,
        onRotationNotice: (msg) => onToast(msg, 'info'),
        onProgress: (patch) => {
          onUpdateProject(projectId, patch);
        },
      });
      onSaveProject(completed);
      setSubTab('whiteboard');
      setQuery('');
      setSeedSources([]);
      onToast(
        isId
          ? `Riset "${completed.title}" selesai (${completed.sources.length} sumber, ${completed.diagramNodes.length} node Excalidraw).`
          : `Research "${completed.title}" complete.`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Riset gagal dijalankan.';
      onUpdateProject(projectId, {
        status: 'error',
        errorMessage: msg,
        updatedAt: Date.now(),
      });
      onToast(msg, 'error');
    } finally {
      abortRef.current = null;
    }
  };

  const handleCancelRun = () => {
    abortRef.current?.abort();
    if (activeProject) {
      onUpdateProject(activeProject.id, {
        status: 'error',
        errorMessage: isId ? 'Riset dihentikan oleh pengguna.' : 'Aborted by user.',
      });
    }
  };

  const handleRerunProject = (proj: ResearchProject) => {
    setQuery(proj.query);
    setDepth(proj.depth);
    setLanguage(proj.language);
    setEnabledChannels(proj.enabledChannels);
    onSelectProject(null);
  };

  const sourcesMap = useMemo(() => {
    const m = new Map<string, ResearchSource>();
    (activeProject?.sources || []).forEach((s) => m.set(s.id.toUpperCase(), s));
    return m;
  }, [activeProject?.sources]);

  const spotlightSources = useMemo(
    () =>
      spotlightSourceIds
        .map((id) => sourcesMap.get(id.toUpperCase()))
        .filter((s): s is ResearchSource => Boolean(s)),
    [spotlightSourceIds, sourcesMap]
  );

  const filteredSources = useMemo(() => {
    const list = activeProject?.sources || [];
    return list.filter((s) => {
      if (sourceFilter !== 'all' && s.sourceType !== sourceFilter) return false;
      if (sourceSearch.trim()) {
        const q = sourceSearch.toLowerCase();
        return (
          s.title.toLowerCase().includes(q) ||
          s.excerpt.toLowerCase().includes(q) ||
          (s.url || '').toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeProject?.sources, sourceFilter, sourceSearch]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Top Studio Header & Project Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#272A30]">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#17191C] border border-[#272A30] flex items-center justify-center text-[#E8A838]">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-display font-bold text-[#F4F3EF] tracking-tight">
                Deep Research Studio
              </h1>
              <p className="text-xs text-[#94969C]">
                {isId
                  ? 'Orkestrator Multi-Agen Heterogen · Verifikasi Silang · Papan Excalidraw & Konversi 1-Klik ke Quiz'
                  : 'Heterogeneous Multi-Agent Research · Verified Citations · Interactive Excalidraw & 1-Click Quiz'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {projects.length > 0 && (
            <select
              value={activeProject?.id ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                onSelectProject(val || null);
                setSpotlightSourceIds([]);
              }}
              className="max-w-[230px] rounded-lg bg-[#17191C] border border-[#272A30] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#E8A838] truncate"
            >
              <option value="">
                {isId ? '-- Buat Riset Baru --' : '-- New Research Mission --'}
              </option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.sources.length} src)
                </option>
              ))}
            </select>
          )}

          {activeProject && (
            <button
              type="button"
              onClick={() => {
                onSelectProject(null);
                setSpotlightSourceIds([]);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {isId ? 'Riset Baru' : 'New Research'}
            </button>
          )}

          {activeProject && activeProject.status === 'completed' && (
            <button
              type="button"
              onClick={() => onConvertToStudySet(activeProject)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5" />
              {activeProject.linkedStudySetId
                ? isId
                  ? 'Buka Study Set & Quiz'
                  : 'Open Linked Study Set'
                : isId
                ? 'Jadikan Study Set & Quiz'
                : 'Convert to Study Set & Quiz'}
            </button>
          )}
        </div>
      </div>

      {/* Mandatory 2-API-Key Gate Banner */}
      {healthySlots.length < 2 && (
        <div className="rounded-xl bg-[#241D0F] border border-[#FBBF24]/45 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-[#FBBF24] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-display font-bold text-[#F4F3EF]">
                {isId
                  ? `Deep Research Mewajibkan Minimal 2 API Key Aktif (${healthySlots.length}/2 siap)`
                  : `Deep Research Requires at Least 2 Active API Keys (${healthySlots.length}/2 ready)`}
              </h2>
              <p className="text-xs text-[#D4D3CE] mt-1 leading-relaxed prose-measure">
                {isId
                  ? 'Agar peran Orchestrator (pemberi perintah & evaluator) terpisah secara heterogen dari agen Eksplorer/Kritikus di bawahnya, aktifkan minimal 2 slot Coarena API Key. Dengan 3–6 key, peran Penulis, Kritikus Skeptis, Analis Grafik, dan Arsitek Kuis otomatis memisah tanpa tumpang tindih.'
                  : 'To keep the Orchestrator strictly separated from subordinate Explorer/Critic agents, configure at least 2 healthy Coarena API keys. Adding 3–6 keys unlocks dedicated Writer, Skeptic Critic, Graph Analyst, and Quiz Architect slots.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenApiKeyModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <KeyRound className="w-4 h-4" />
            {isId ? 'Isi / Kelola API Keys' : 'Configure API Keys'}
          </button>
        </div>
      )}

      {/* Heterogeneous Agent Team Roster + Optional Per-Slot Model Selector */}
      {healthySlots.length >= 2 && (
        <div className="rounded-xl bg-[#17191C] border border-[#272A30] overflow-hidden">
          <button
            type="button"
            onClick={() => setIsRosterOpen((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#1E2025] transition-colors"
          >
            <div className="flex items-center gap-2.5 text-left min-w-0">
              <Bot className="w-4 h-4 text-[#E8A838] shrink-0" />
              <span className="text-xs font-semibold text-[#F4F3EF]">
                {isId
                  ? `Tim Agen Heterogen (${roster.length} API Key Aktif · Peran Non-Tumpang-Tindih)`
                  : `Heterogeneous Agent Roster (${roster.length} Active Keys · Non-Overlapping Roles)`}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#94969C] shrink-0">
              <span className="hidden sm:inline">
                {isId ? 'Atur model per slot (opsional)' : 'Per-slot model override'}
              </span>
              {isRosterOpen ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </div>
          </button>

          {isRosterOpen && (
            <div className="border-t border-[#272A30] bg-[#0E0F11] grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 divide-y md:divide-y-0 md:gap-px md:bg-[#272A30]">
              {roster.map((role) => {
                const overrideVal = slotModelOverrides[role.slotIndex] || '';
                return (
                  <div
                    key={`${role.roleId}-${role.slotIndex}`}
                    className="bg-[#17191C] p-4 flex flex-col justify-between gap-2.5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-display font-bold text-[#F4F3EF] truncate">
                          {isId ? role.roleTitleId : role.roleTitleEn}
                        </span>
                        <span className="font-mono text-[11px] text-[#E8A838] shrink-0 tabular-nums">
                          Slot {role.slotIndex}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#94969C] leading-relaxed">
                        {isId ? role.responsibilityId : role.responsibilityEn}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-[#272A30] flex items-center gap-2">
                      <span className="text-[11px] font-mono text-[#94969C] shrink-0">Model:</span>
                      {availableModels.length > 0 ? (
                        <select
                          value={overrideVal}
                          onChange={(e) =>
                            onUpdateSlotModelOverride(role.slotIndex, e.target.value)
                          }
                          disabled={isRunning}
                          className="flex-1 min-w-0 rounded-lg bg-[#0E0F11] border border-[#272A30] px-2 py-1 text-[11px] font-mono text-[#D4D3CE] focus:outline-none focus:border-[#E8A838] truncate"
                        >
                          <option value="">
                            {`Default (${selectedModel})`}
                          </option>
                          {overrideVal && !availableModels.some((m) => m.id === overrideVal) && (
                            <option value={overrideVal}>{overrideVal}</option>
                          )}
                          {availableModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.id}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={overrideVal}
                          onChange={(e) =>
                            onUpdateSlotModelOverride(role.slotIndex, e.target.value)
                          }
                          disabled={isRunning}
                          placeholder={`Default: ${selectedModel}`}
                          className="flex-1 min-w-0 rounded-lg bg-[#0E0F11] border border-[#272A30] px-2 py-1 text-[11px] font-mono text-[#D4D3CE] placeholder:text-[#686B73] focus:outline-none focus:border-[#E8A838]"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODE A: MISSION COMPOSER (when no active project selected) */}
      {!activeProject && (
        <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 sm:p-6 space-y-6 divide-y divide-[#272A30]">
          <div>
            <label className="block text-sm font-display font-semibold text-[#F4F3EF] mb-2">
              {isId
                ? 'Apa topik atau pertanyaan mendalam yang ingin diteliti?'
                : 'What deep topic or research question should the agent team investigate?'}
            </label>
            <textarea
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              rows={3}
              placeholder={
                isId
                  ? 'Contoh: Bagaimana mekanisme CRISPR-Cas9 generasi terbaru (Prime Editing) dibandingkan dengan terapi gen konvensional dari sisi akurasi, risiko off-target, dan uji klinis terkini?'
                  : 'Example: Compare Prime Editing vs CRISPR-Cas9 base editing in recent clinical trials, accuracy, and off-target profiles...'
              }
              className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-4 py-3 text-sm text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none leading-relaxed"
            />
          </div>

          {/* Options Grid */}
          <div className="pt-5 grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Channels */}
            <div className="lg:col-span-2 space-y-2.5">
              <span className="block text-xs font-semibold text-[#D4D3CE]">
                {isId ? 'Kanal Eksplorasi Eksternal (Semua Terverifikasi)' : 'External Research Channels'}
              </span>
              <div className="flex flex-wrap gap-2">
                {(['web', 'wikipedia', 'arxiv', 'youtube', 'url'] as ResearchChannel[]).map(
                  (ch) => {
                    const checked = enabledChannels.includes(ch);
                    return (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => toggleChannel(ch)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          checked
                            ? 'bg-[#E8A838]/15 border-[#E8A838] text-[#F4F3EF]'
                            : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF] hover:border-[#343840]'
                        }`}
                      >
                        {checked ? '✓ ' : ''}
                        {getChannelLabel(ch, isId)}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* Depth & Language */}
            <div className="space-y-3 lg:border-l lg:border-[#272A30] lg:pl-6">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#D4D3CE]">
                  {isId ? 'Kedalaman' : 'Depth'}
                </span>
                <div className="flex items-center p-0.5 rounded-lg bg-[#0E0F11] border border-[#272A30]">
                  {(['quick', 'deep'] as ResearchDepth[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDepth(d)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        depth === d ? 'bg-[#E8A838] text-[#111214]' : 'text-[#94969C] hover:text-[#F4F3EF]'
                      }`}
                    >
                      {d === 'quick' ? (isId ? 'Ringkas' : 'Quick') : isId ? 'Mendalam' : 'Deep'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#D4D3CE]">
                  {isId ? 'Bahasa Laporan' : 'Output Lang'}
                </span>
                <div className="flex items-center p-0.5 rounded-lg bg-[#0E0F11] border border-[#272A30]">
                  {(['auto', 'id', 'en'] as StudyLanguage[]).map((lng) => (
                    <button
                      key={lng}
                      type="button"
                      onClick={() => setLanguage(lng)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold uppercase transition-colors whitespace-nowrap shrink-0 ${
                        language === lng ? 'bg-[#E8A838] text-[#111214]' : 'text-[#94969C] hover:text-[#F4F3EF]'
                      }`}
                    >
                      {lng}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Seed URL / PDF / YouTube / File Attachments */}
          <div className="pt-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#D4D3CE]">
                {isId
                  ? 'Tambahkan Sumber Rujukan Awal (Opsional: URL Artikel, PDF Web, Video YouTube, atau Berkas Lokal)'
                  : 'Attach Seed Sources (Optional: Web URL, Remote PDF, YouTube, or Local Document)'}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt,.md,.csv,.json"
                onChange={handleUploadSeedFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingFile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E2025] hover:bg-[#272A30] border border-[#343840] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
              >
                {isUploadingFile ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                {isId ? 'Unggah PDF / DOCX / TXT' : 'Upload PDF / DOCX / TXT'}
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-[#94969C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={seedUrlInput}
                  onChange={(e) => setSeedUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSeedUrl();
                    }
                  }}
                  placeholder="https://... (artikel web, tautan .pdf, atau youtube.com/watch?v=...)"
                  className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] pl-9 pr-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={handleAddSeedUrl}
                disabled={!seedUrlInput.trim() || isFetchingSeedUrl}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E2025] hover:bg-[#272A30] border border-[#343840] disabled:opacity-40 text-xs font-semibold text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
              >
                {isFetchingSeedUrl ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                {isId ? 'Ambil Konteks URL' : 'Fetch URL'}
              </button>
            </div>

            {seedSources.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {seedSources.map((src, i) => (
                  <div
                    key={`${src.title}-${i}`}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0E0F11] border border-[#272A30] text-xs text-[#D4D3CE] max-w-xs"
                  >
                    {sourceTypeIcon(src.sourceType)}
                    <span className="truncate">{src.title}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSeedSources((prev) => prev.filter((_, idx) => idx !== i))
                      }
                      className="text-[#94969C] hover:text-[#F4F3EF] shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-5 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[#94969C]">
              {isId
                ? 'Setiap agen menggunakan custom prompt konsisten dari Orchestrator dan wajib merujuk ID [C#].'
                : 'Every agent receives a consistent custom prompt from the Orchestrator and cites [C#] IDs.'}
            </span>
            <button
              type="button"
              onClick={() => handleStartResearch()}
              disabled={healthySlots.length < 2 || !query.trim()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] disabled:opacity-40 text-[#111214] text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Compass className="w-4 h-4" />
              {isId ? 'Jalankan Riset Multi-Agen' : 'Launch Multi-Agent Research'}
            </button>
          </div>
        </div>
      )}

      {/* MODE B: ACTIVE PROJECT WORKSPACE */}
      {activeProject && (
        <div className="space-y-5">
          {/* Project Meta & Sub-Tab Bar */}
          <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#94969C]">
                  <span
                    className={`font-semibold ${
                      activeProject.status === 'completed'
                        ? 'text-[#34D399]'
                        : activeProject.status === 'running'
                        ? 'text-[#E8A838]'
                        : 'text-[#F87171]'
                    }`}
                  >
                    {activeProject.status === 'completed'
                      ? isId
                        ? 'Selesai Terverifikasi'
                        : 'Verified Complete'
                      : activeProject.status === 'running'
                      ? isId
                        ? 'Orkestrasi Berjalan...'
                        : 'Orchestrating...'
                      : isId
                      ? 'Terhenti / Error'
                      : 'Stopped / Error'}
                  </span>
                  <span>·</span>
                  <span className="tabular-nums">
                    {activeProject.sources.length} {isId ? 'sumber' : 'sources'}
                  </span>
                  <span>·</span>
                  <span className="tabular-nums">
                    {activeProject.diagramNodes.length} {isId ? 'node diagram' : 'diagram nodes'}
                  </span>
                  <span>·</span>
                  <span className="tabular-nums">
                    {activeProject.agentTrace.length} {isId ? 'langkah agen' : 'agent steps'}
                  </span>
                </div>
                <h2 className="text-lg sm:text-xl font-display font-bold text-[#F4F3EF]">
                  {activeProject.title}
                </h2>
                <div>
                  <p
                    className={`text-xs text-[#D4D3CE] leading-relaxed whitespace-pre-line prose-measure ${
                      showFullHeaderQuery ? '' : 'line-clamp-2'
                    }`}
                  >
                    {activeProject.query}
                  </p>
                  {activeProject.query.length > 130 && (
                    <button
                      type="button"
                      onClick={() => setShowFullHeaderQuery((v) => !v)}
                      className="mt-1 text-[11px] font-medium text-[#E8A838] hover:text-[#F0B954] transition-colors"
                    >
                      {showFullHeaderQuery
                        ? isId
                          ? 'Ringkas prompt'
                          : 'Collapse prompt'
                        : isId
                        ? 'Lihat prompt riset lengkap'
                        : 'View full research prompt'}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeProject.status === 'running' ? (
                  <button
                    type="button"
                    onClick={handleCancelRun}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#261214] hover:bg-[#35181B] border border-[#F87171]/50 text-xs font-semibold text-[#F87171] whitespace-nowrap shrink-0"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    {isId ? 'Hentikan' : 'Stop'}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleRerunProject(activeProject)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {isId ? 'Teliti Ulang' : 'Re-run'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteProject(activeProject.id);
                        setSpotlightSourceIds([]);
                      }}
                      className="p-2 rounded-lg bg-[#0E0F11] hover:bg-[#261214] border border-[#272A30] text-[#94969C] hover:text-[#F87171] transition-colors"
                      title={isId ? 'Hapus Proyek Riset' : 'Delete Project'}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {activeProject.errorMessage && (
              <div className="rounded-lg bg-[#261214] border border-[#F87171]/45 px-4 py-2.5 text-xs text-[#F87171]">
                {activeProject.errorMessage}
              </div>
            )}

            {/* Sub-Tabs */}
            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#272A30]">
              {(
                [
                  {
                    id: 'whiteboard' as WorkspaceSubTab,
                    label: isId ? 'Whiteboard Excalidraw' : 'Excalidraw Whiteboard',
                    icon: <Layers className="w-3.5 h-3.5" />,
                  },
                  {
                    id: 'dossier' as WorkspaceSubTab,
                    label: isId ? 'Laporan Riset (Dossier)' : 'Research Dossier',
                    icon: <BookOpen className="w-3.5 h-3.5" />,
                  },
                  {
                    id: 'sources' as WorkspaceSubTab,
                    label: `${isId ? 'Sumber & Rujukan' : 'Sources'} (${activeProject.sources.length})`,
                    icon: <Globe className="w-3.5 h-3.5" />,
                  },
                  {
                    id: 'trace' as WorkspaceSubTab,
                    label: `${isId ? 'Jejak Agen & Prompt' : 'Agent Trace'} (${activeProject.agentTrace.length})`,
                    icon: <Activity className="w-3.5 h-3.5" />,
                  },
                ] as const
              ).map((tab) => {
                const active = subTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSubTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#E8A838] text-[#111214]'
                        : 'bg-[#0E0F11] border border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
                    }`}
                  >
                    {tab.icon}
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* SUB-TAB 1: EXCALIDRAW WHITEBOARD */}
          {subTab === 'whiteboard' && (
            <div>
              {activeProject.diagramNodes.length > 0 ? (
                <ExcalidrawWhiteboardPanel
                  key={`${activeProject.id}-${activeProject.diagramNodes.length}`}
                  projectTitle={activeProject.title}
                  nodes={activeProject.diagramNodes}
                  edges={activeProject.diagramEdges}
                  sources={activeProject.sources}
                  savedElementsJson={activeProject.excalidrawElementsJson}
                  uiLang={uiLang}
                  onPersistElements={(json) =>
                    onUpdateProject(activeProject.id, { excalidrawElementsJson: json })
                  }
                  onInspectSource={(cid) => setSpotlightSourceIds([cid])}
                />
              ) : (
                <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-10 text-center text-sm text-[#D4D3CE]">
                  {activeProject.status === 'running' ? (
                    <div className="flex flex-col items-center gap-3">
                      <Loader2 className="w-6 h-6 text-[#E8A838] animate-spin" />
                      <span>
                        {isId
                          ? 'Menunggu Agen Penulis & Arsitek Excalidraw menyusun peta temuan...'
                          : 'Waiting for Writer & Excalidraw Architect to synthesize findings...'}
                      </span>
                    </div>
                  ) : (
                    <span>
                      {isId
                        ? 'Belum ada node diagram pada proyek ini.'
                        : 'No diagram nodes available for this project.'}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 2: DIGITAL RESEARCH DOSSIER */}
          {subTab === 'dossier' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div
                className={`${
                  spotlightSources.length > 0 ? 'lg:col-span-8' : 'lg:col-span-12'
                } space-y-5`}
              >
                {/* Executive Summary */}
                {activeProject.executiveSummary && (
                  <div className="rounded-xl bg-[#17191C] border border-[#E8A838]/40 p-5 sm:p-6 space-y-3">
                    <span className="text-xs font-mono font-semibold text-[#E8A838] block">
                      {isId ? 'Ringkasan Eksekutif' : 'Executive Summary'}
                    </span>
                    <ResearchProseRenderer
                      text={activeProject.executiveSummary}
                      sourcesMap={sourcesMap}
                      activeCitationIds={spotlightSourceIds}
                      onSelectCitations={(ids) => setSpotlightSourceIds(ids)}
                    />
                  </div>
                )}

                {/* Report Sections */}
                {activeProject.reportSections.map((sec, idx) => (
                  <article
                    key={sec.id || idx}
                    className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 sm:p-6 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#272A30]">
                      <h3 className="text-lg font-display font-bold text-[#F4F3EF]">
                        {idx + 1}. {sec.heading}
                      </h3>
                      {sec.citationIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSpotlightSourceIds(sec.citationIds)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#343840] font-mono text-[11px] font-semibold text-[#E8A838] transition-colors whitespace-nowrap shrink-0"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>
                            {sec.citationIds.length}{' '}
                            {isId ? 'Sumber Pendukung' : 'Backing Sources'}
                          </span>
                        </button>
                      )}
                    </div>

                    <ResearchProseRenderer
                      text={sec.content}
                      sourcesMap={sourcesMap}
                      activeCitationIds={spotlightSourceIds}
                      onSelectCitations={(ids) => setSpotlightSourceIds(ids)}
                    />

                    {Array.isArray(sec.matrices) &&
                      sec.matrices.map((mat, mIdx) => (
                        <MatrixTableCard
                          key={mIdx}
                          matrix={mat}
                          sourcesMap={sourcesMap}
                          activeCitationIds={spotlightSourceIds}
                          onSelectCitations={(ids) => setSpotlightSourceIds(ids)}
                        />
                      ))}

                    {sec.visualGraph && (
                      <div className="pt-1">
                        <ScientificGraphRenderer spec={sec.visualGraph} uiLang={uiLang} />
                      </div>
                    )}

                    {sec.calculus3D && (
                      <div className="pt-1">
                        <Calculus3DVisualPanel spec={sec.calculus3D} uiLang={uiLang} />
                      </div>
                    )}

                    {sec.keyTakeaways.length > 0 && (
                      <div className="pt-4 border-t border-[#272A30] space-y-2">
                        <span className="text-xs font-semibold text-[#E8A838] block">
                          {isId ? 'Poin Kunci' : 'Key Takeaways'}
                        </span>
                        <ul className="space-y-1.5 text-xs text-[#D4D3CE] list-disc pl-4 prose-measure">
                          {sec.keyTakeaways.map((kt, kIdx) => (
                            <li key={kIdx} className="leading-relaxed">
                              <InlineTextWithGroupedCitations
                                text={kt}
                                sourcesMap={sourcesMap}
                                activeCitationIds={spotlightSourceIds}
                                onSelectCitations={(ids) => setSpotlightSourceIds(ids)}
                              />
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </article>
                ))}
              </div>

              {/* Sticky Multi-Source Citation Drawer (1 click shows ALL backing sources) */}
              {spotlightSources.length > 0 && (
                <aside className="lg:col-span-4 lg:sticky lg:top-20 rounded-xl bg-[#17191C] border border-[#E8A838]/60 p-5 space-y-3 max-h-[82vh] flex flex-col">
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#272A30]">
                    <div className="flex items-center gap-2 min-w-0">
                      <BookOpen className="w-4 h-4 text-[#E8A838] shrink-0" />
                      <span className="text-xs font-display font-bold text-[#F4F3EF] truncate">
                        {spotlightSources.length}{' '}
                        {isId ? 'Sumber Latar Belakang' : 'Backing Sources'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSpotlightSourceIds([])}
                      className="text-[#94969C] hover:text-[#F4F3EF] shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="overflow-y-auto divide-y divide-[#272A30] pr-1">
                    {spotlightSources.map((src) => {
                      const isExpanded = !!expandedSourceIds[`drawer-${src.id}`];
                      return (
                        <div
                          key={src.id}
                          className="py-3.5 first:pt-1 last:pb-1 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <span className="mt-0.5">{sourceTypeIcon(src.sourceType)}</span>
                              <div className="min-w-0">
                                <span className="font-mono text-[11px] font-bold text-[#E8A838]">
                                  [{src.id}] · {src.sourceType.toUpperCase()}
                                </span>
                                <h4 className="text-xs font-semibold text-[#F4F3EF] leading-snug">
                                  {src.title}
                                </h4>
                              </div>
                            </div>
                            {(() => {
                              const safeUrl = toSafeHttpUrl(src.url);
                              return safeUrl ? (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1 rounded-md bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[#E8A838] shrink-0"
                                  title={safeUrl}
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              ) : null;
                            })()}
                          </div>

                          <p className="text-[11px] text-[#94969C]">
                            {src.authorOrChannel || src.sourceType}
                            {src.publishedAt ? ` · ${src.publishedAt}` : ''}
                          </p>

                          <p className="text-xs text-[#D4D3CE] leading-relaxed whitespace-pre-line">
                            {isExpanded ? src.fullText || src.excerpt : src.excerpt}
                          </p>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSourceIds((prev) => ({
                                  ...prev,
                                  [`drawer-${src.id}`]: !prev[`drawer-${src.id}`],
                                }))
                              }
                              className="text-[11px] font-semibold text-[#E8A838] hover:underline"
                            >
                              {isExpanded
                                ? isId
                                  ? 'Ringkas'
                                  : 'Collapse'
                                : isId
                                ? 'Baca penuh'
                                : 'Read full'}
                            </button>
                            {(() => {
                              const safeUrl = toSafeHttpUrl(src.url);
                              return safeUrl ? (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[11px] font-mono text-[#94969C] hover:text-[#E8A838] truncate max-w-[180px]"
                                >
                                  {safeUrl}
                                </a>
                              ) : null;
                            })()}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </aside>
              )}
            </div>
          )}

          {/* SUB-TAB 3: VERIFIABLE SOURCES BANK */}
          {subTab === 'sources' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {['all', 'web', 'wikipedia', 'arxiv', 'youtube', 'pdf', 'url', 'upload'].map(
                    (f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setSourceFilter(f)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold uppercase transition-colors ${
                          sourceFilter === f
                            ? 'bg-[#E8A838] text-[#111214]'
                            : 'bg-[#17191C] border border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
                        }`}
                      >
                        {f}
                      </button>
                    )
                  )}
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-[#94969C] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={sourceSearch}
                    onChange={(e) => setSourceSearch(e.target.value)}
                    placeholder={isId ? 'Cari judul atau ID [C#]...' : 'Search title or [C#]...'}
                    className="w-full rounded-lg bg-[#17191C] border border-[#272A30] focus:border-[#E8A838] pl-8 pr-3 py-1.5 text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
                  />
                </div>
              </div>

              {filteredSources.length === 0 ? (
                <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-8 text-center text-xs text-[#94969C]">
                  {isId ? 'Tidak ada sumber yang cocok.' : 'No matching sources found.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredSources.map((src) => {
                    const isExpanded = !!expandedSourceIds[src.id];
                    return (
                      <div
                        key={src.id}
                        className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="mt-0.5">{sourceTypeIcon(src.sourceType)}</span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-xs font-bold text-[#E8A838]">
                                  [{src.id}]
                                </span>
                                <span className="text-[11px] font-mono uppercase text-[#94969C]">
                                  {src.sourceType}
                                </span>
                              </div>
                              <h4 className="text-sm font-display font-semibold text-[#F4F3EF] leading-snug">
                                {src.title}
                              </h4>
                            </div>
                          </div>
                          {(() => {
                            const safeUrl = toSafeHttpUrl(src.url);
                            return safeUrl ? (
                              <a
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[#E8A838] shrink-0"
                                title={safeUrl}
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            ) : null;
                          })()}
                        </div>

                        <p className="text-[11px] text-[#94969C]">
                          {src.authorOrChannel || '-'}
                          {src.publishedAt ? ` · ${src.publishedAt}` : ''}
                        </p>

                        <p className="text-xs text-[#D4D3CE] leading-relaxed whitespace-pre-line prose-measure">
                          {isExpanded ? src.fullText || src.excerpt : src.excerpt}
                        </p>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSourceIds((prev) => ({
                                ...prev,
                                [src.id]: !prev[src.id],
                              }))
                            }
                            className="text-[11px] font-semibold text-[#E8A838] hover:underline"
                          >
                            {isExpanded
                              ? isId
                                ? 'Ringkas teks'
                                : 'Show less'
                              : isId
                              ? 'Baca teks penuh'
                              : 'Read full extract'}
                          </button>
                          {(() => {
                            const safeUrl = toSafeHttpUrl(src.url);
                            return safeUrl ? (
                              <a
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] font-mono text-[#94969C] hover:text-[#E8A838] truncate max-w-[220px]"
                              >
                                {safeUrl}
                              </a>
                            ) : null;
                          })()}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 4: AGENT ORCHESTRATION TRACE & CUSTOM PROMPTS */}
          {subTab === 'trace' && (
            <div className="rounded-xl bg-[#17191C] border border-[#272A30] divide-y divide-[#272A30]">
              {activeProject.agentTrace.map((step, idx) => {
                const promptExpanded = !!expandedPromptIds[step.id];
                return (
                  <div
                    key={step.id}
                    className={`p-4 sm:p-5 space-y-2.5 ${
                      step.roleId === 'deputy' || step.status === 'warning'
                        ? 'bg-[#241D0F]/35'
                        : step.status === 'recovered'
                        ? 'bg-[#101D2C]/35'
                        : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 h-6 rounded-md bg-[#0E0F11] border border-[#272A30] text-[#E8A838] font-mono text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-display font-bold text-[#F4F3EF]">
                              {step.roleTitle}
                            </span>
                            <span className="font-mono text-[11px] text-[#94969C]">
                              Slot {step.slotIndex} · {step.modelId}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 text-xs">
                        {step.status === 'running' ? (
                          <span className="inline-flex items-center gap-1 text-[#E8A838] font-medium">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            {isId ? 'Bekerja...' : 'Running...'}
                          </span>
                        ) : step.status === 'warning' ? (
                          <span className="inline-flex items-center gap-1 text-[#FBBF24] font-medium">
                            <AlertCircle className="w-3.5 h-3.5" />
                            {isId ? 'Peringatan Wakil' : 'Deputy Warning'}
                          </span>
                        ) : step.status === 'recovered' ? (
                          <span className="inline-flex items-center gap-1 text-[#60A5FA] font-medium">
                            <RefreshCw className="w-3.5 h-3.5" />
                            {isId ? 'Dipulihkan Wakil' : 'Recovered'}
                          </span>
                        ) : step.status === 'revised' ? (
                          <span className="inline-flex items-center gap-1 text-[#FBBF24] font-medium">
                            <RefreshCw className="w-3.5 h-3.5" />
                            {isId ? 'Revisi Mid-Flight' : 'Mid-Flight Revised'}
                          </span>
                        ) : step.status === 'error' ? (
                          <span className="text-[#F87171] font-medium">Error</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#34D399] font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {isId ? 'Selesai' : 'Completed'}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-[#D4D3CE] leading-relaxed pl-8 prose-measure">
                      {step.outputSummary}
                    </p>

                    {Array.isArray(step.warnings) && step.warnings.length > 0 && (
                      <div className="ml-8 rounded-lg bg-[#241D0F] border border-[#FBBF24]/35 px-3.5 py-2.5 space-y-1">
                        <span className="text-[11px] font-semibold text-[#FBBF24] block">
                          {isId
                            ? 'Peringatan Wakil kepada Orchestrator:'
                            : 'Deputy Warnings to Orchestrator:'}
                        </span>
                        <ul className="list-disc pl-4 space-y-1 text-xs text-[#D4D3CE]">
                          {step.warnings.map((w, wIdx) => (
                            <li key={wIdx}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="pl-8">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPromptIds((prev) => ({
                            ...prev,
                            [step.id]: !prev[step.id],
                          }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#E8A838] hover:underline"
                      >
                        {promptExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        {promptExpanded
                          ? isId
                            ? 'Sembunyikan Custom Prompt Orchestrator'
                            : 'Hide Authored Prompt'
                          : isId
                          ? 'Lihat Custom Prompt dari Orchestrator'
                          : 'Inspect Orchestrator Custom Prompt'}
                      </button>

                      {promptExpanded && (
                        <pre className="mt-2 rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 text-[11px] font-mono text-[#D4D3CE] whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
                          {step.authoredPrompt}
                        </pre>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
