import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiKeySlot,
  FeynmanEvaluation,
  FeynmanSession,
  FeynmanTurn,
  MochiChatMessage,
  NavTab,
  QuestionItem,
  SlotModelOverrides,
  StudySet,
  UiLanguage,
} from '../types';
import {
  askMochiCompanion,
  evaluateFeynmanExplanation,
  startFeynmanChallenge,
} from '../services/coarenaService';
import { RichStudyText } from './RichStudyText';
import {
  GraduationCap,
  Loader2,
  MessageCircle,
  Pin,
  PinOff,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';

export interface MochiMascotProps {
  studySet?: StudySet;
  activeTab: NavTab;
  activeQuestion?: QuestionItem;
  uiLang: UiLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  selectedModel: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (slots: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onSaveFeynmanSession?: (sessionKey: string, session: FeynmanSession) => void;
}

type MochiMood = 'idle' | 'curious' | 'thinking' | 'dizzy' | 'delighted';
type MochiMode = 'chat' | 'feynman';

const SLIME_SIZE = 68;
const EDGE_PADDING = 14;
const POPUP_WIDTH = 348;
const POPUP_HEIGHT = 440;

const DIAGNOSIS_LABELS: Record<string, { id: string; en: string; color: string }> = {
  mastered: { id: 'Mantap! Konsep Dikuasai', en: 'Concept Mastered', color: '#34D399' },
  logic_leap: { id: 'Ada Lompatan Logika', en: 'Logic Leap Detected', color: '#FBBF24' },
  memorized_only: { id: 'Terlalu Hafalan Rumus', en: 'Rote Formula Only', color: '#F87171' },
  analogy_flaw: { id: 'Analogi Perlu Diperhalus', en: 'Analogy Needs Refinement', color: '#FBBF24' },
  needs_depth: { id: 'Perlu Lebih Detail', en: 'Needs More Depth', color: '#60A5FA' },
};

export const MochiMascot: React.FC<MochiMascotProps> = ({
  studySet,
  activeTab,
  activeQuestion,
  uiLang,
  slots,
  activeSlotIndex,
  selectedModel,
  slotModelOverrides,
  onSlotsChange,
  onActiveSlotChange,
  onRotationNotice,
  onSaveFeynmanSession,
}) => {
  const isId = uiLang === 'id';

  const [isOpen, setIsOpen] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [mode, setMode] = useState<MochiMode>('chat');
  const [mood, setMood] = useState<MochiMood>('idle');
  const [isBlinking, setIsBlinking] = useState(false);
  const [bounceCount, setBounceCount] = useState(0);

  // Physics visual state
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 248, y: 520 };
    const startX = window.innerWidth >= 1024 ? 248 : 20;
    const startY = Math.max(96, window.innerHeight - 108);
    return { x: startX, y: startY };
  });
  const [squash, setSquash] = useState<{ sx: number; sy: number; rot: number }>({
    sx: 1,
    sy: 1,
    rot: 0,
  });

  // Chat state
  const [chatMessages, setChatMessages] = useState<MochiChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);

  // Feynman Mochi state
  const [feynmanTurns, setFeynmanTurns] = useState<FeynmanTurn[]>([]);
  const [feynmanEval, setFeynmanEval] = useState<FeynmanEvaluation | null>(null);
  const [feynmanInput, setFeynmanInput] = useState('');
  const [isFeynmanLoading, setIsFeynmanLoading] = useState(false);

  // Physics mutable refs for zero-lag 60fps RAF loop
  const posRef = useRef(pos);
  const velRef = useRef({ vx: 0, vy: 0 });
  const isDraggingRef = useRef(false);
  const pointerDownRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    totalDist: number;
  } | null>(null);
  const velocitySamplesRef = useRef<Array<{ x: number; y: number; t: number }>>([]);
  const lastFrameTimeRef = useRef<number>(0);
  const dizzyUntilRef = useRef<number>(0);
  const delightedUntilRef = useRef<number>(0);
  const prefersReducedMotionRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const hasHealthyKey = slots.some(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid' && s.status !== 'exhausted'
  );

  // Reduced motion check
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    prefersReducedMotionRef.current = mq.matches;
    const onChange = () => {
      prefersReducedMotionRef.current = mq.matches;
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  // Periodic natural blink
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (isDraggingRef.current || dizzyUntilRef.current > Date.now()) return;
      setIsBlinking(true);
      window.setTimeout(() => setIsBlinking(false), 140);
    }, 3800);
    return () => window.clearInterval(interval);
  }, []);

  // Keep inside viewport on window resize
  useEffect(() => {
    const handleResize = () => {
      const maxX = Math.max(EDGE_PADDING, window.innerWidth - SLIME_SIZE - EDGE_PADDING);
      const maxY = Math.max(70, window.innerHeight - SLIME_SIZE - EDGE_PADDING);
      const clamped = {
        x: Math.min(Math.max(EDGE_PADDING, posRef.current.x), maxX),
        y: Math.min(Math.max(70, posRef.current.y), maxY),
      };
      posRef.current = clamped;
      setPos(clamped);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Slippery physics + elastic wall bounce RAF loop
  useEffect(() => {
    let rafId = 0;

    const tick = (now: number) => {
      const prevTime = lastFrameTimeRef.current || now;
      const dtMs = Math.min(36, Math.max(4, now - prevTime));
      lastFrameTimeRef.current = now;
      const dtFrames = dtMs / 16.6667;

      const vx = velRef.current.vx;
      const vy = velRef.current.vy;
      const speed = Math.hypot(vx, vy);

      if (
        !isDraggingRef.current &&
        !isPinned &&
        !prefersReducedMotionRef.current &&
        speed > 0.08
      ) {
        let nx = posRef.current.x + vx * dtFrames;
        let ny = posRef.current.y + vy * dtFrames;
        let nvx = vx;
        let nvy = vy;

        const minX = EDGE_PADDING;
        const maxX = Math.max(minX, window.innerWidth - SLIME_SIZE - EDGE_PADDING);
        const minY = 68;
        const maxY = Math.max(minY, window.innerHeight - SLIME_SIZE - EDGE_PADDING);

        let bounced = false;
        let impactSpeed = 0;

        if (nx <= minX) {
          nx = minX;
          impactSpeed = Math.max(impactSpeed, Math.abs(nvx));
          nvx = Math.abs(nvx) * 0.78;
          bounced = true;
        } else if (nx >= maxX) {
          nx = maxX;
          impactSpeed = Math.max(impactSpeed, Math.abs(nvx));
          nvx = -Math.abs(nvx) * 0.78;
          bounced = true;
        }

        if (ny <= minY) {
          ny = minY;
          impactSpeed = Math.max(impactSpeed, Math.abs(nvy));
          nvy = Math.abs(nvy) * 0.78;
          bounced = true;
        } else if (ny >= maxY) {
          ny = maxY;
          impactSpeed = Math.max(impactSpeed, Math.abs(nvy));
          nvy = -Math.abs(nvy) * 0.78;
          bounced = true;
        }

        // Slippery low-friction coefficient (glides smoothly across screen)
        const friction = Math.pow(0.986, dtFrames);
        nvx *= friction;
        nvy *= friction;

        if (Math.hypot(nvx, nvy) < 0.09) {
          nvx = 0;
          nvy = 0;
        }

        posRef.current = { x: nx, y: ny };
        velRef.current = { vx: nvx, vy: nvy };
        setPos({ x: nx, y: ny });

        // Velocity-coupled squash & stretch
        const nextSpeed = Math.hypot(nvx, nvy);
        if (bounced && impactSpeed > 3.5) {
          setBounceCount((c) => c + 1);
          if (impactSpeed > 7.5) {
            dizzyUntilRef.current = Date.now() + 720;
            setMood('dizzy');
          }
          setSquash({ sx: 1.24, sy: 0.78, rot: nvx >= 0 ? 8 : -8 });
        } else if (nextSpeed > 0.6) {
          const stretch = Math.min(0.24, nextSpeed * 0.011);
          const dominantHoriz = Math.abs(nvx) >= Math.abs(nvy);
          setSquash({
            sx: dominantHoriz ? 1 + stretch : 1 - stretch * 0.65,
            sy: dominantHoriz ? 1 - stretch * 0.65 : 1 + stretch,
            rot: Math.max(-14, Math.min(14, nvx * 0.7)),
          });
        } else {
          setSquash({ sx: 1, sy: 1, rot: 0 });
        }
      } else if (!isDraggingRef.current && (squash.sx !== 1 || squash.sy !== 1 || squash.rot !== 0)) {
        setSquash({ sx: 1, sy: 1, rot: 0 });
      }

      // Reset transient dizzy / delighted moods when timers expire
      const ts = Date.now();
      if (dizzyUntilRef.current > 0 && ts >= dizzyUntilRef.current) {
        dizzyUntilRef.current = 0;
        setMood(isChatLoading || isFeynmanLoading ? 'thinking' : 'idle');
      }
      if (delightedUntilRef.current > 0 && ts >= delightedUntilRef.current) {
        delightedUntilRef.current = 0;
        setMood(isChatLoading || isFeynmanLoading ? 'thinking' : 'idle');
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPinned, isChatLoading, isFeynmanLoading, squash.sx, squash.sy, squash.rot]);

  // Mood sync with loading states
  useEffect(() => {
    if (isChatLoading || isFeynmanLoading) {
      setMood('thinking');
    } else if (dizzyUntilRef.current > Date.now()) {
      setMood('dizzy');
    } else if (delightedUntilRef.current > Date.now()) {
      setMood('delighted');
    } else if (isOpen) {
      setMood('curious');
    } else {
      setMood('idle');
    }
  }, [isChatLoading, isFeynmanLoading, isOpen]);

  // Auto-scroll pop-up conversation
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [chatMessages, feynmanTurns, isChatLoading, isFeynmanLoading, mode, isOpen]);

  // Greeting message on first open
  useEffect(() => {
    if (isOpen && chatMessages.length === 0) {
      const topicHint = activeQuestion
        ? isId
          ? `Lihat soal #${activeQuestion.question.slice(0, 42)}...`
          : `Looking at "${activeQuestion.question.slice(0, 42)}..."`
        : studySet
        ? studySet.title
        : 'TheaLearn Studio';

      setChatMessages([
        {
          id: `mochi-hi-${Date.now()}`,
          role: 'assistant',
          mode: 'chat',
          content: isId
            ? `Plup! Aku **Mochi**, slime lab paling penasaran di **${topicHint}**. Klik tab **Ajari Mochi** kalau berani ngajarin aku konsepnya dengan bahasamu sendiri—atau lempar aja aku ke dinding kalau lagi jenuh!`
            : `Plup! I'm **Mochi**, your curious lab slime on **${topicHint}**. Switch to **Teach Mochi** to test your Feynman skills—or flick me around the screen for a quick break!`,
          createdAt: Date.now(),
        },
      ]);
    }
  }, [isOpen, chatMessages.length, activeQuestion, studySet, isId]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isDraggingRef.current = true;
    velRef.current = { vx: 0, vy: 0 };

    const rect = e.currentTarget.getBoundingClientRect();
    pointerDownRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      totalDist: 0,
    };
    velocitySamplesRef.current = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = pointerDownRef.current;
    if (!drag || drag.id !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    drag.totalDist = Math.max(drag.totalDist, Math.hypot(dx, dy));

    if (isPinned && drag.totalDist > 6) return;

    const minX = EDGE_PADDING;
    const maxX = Math.max(minX, window.innerWidth - SLIME_SIZE - EDGE_PADDING);
    const minY = 68;
    const maxY = Math.max(minY, window.innerHeight - SLIME_SIZE - EDGE_PADDING);

    const nextX = Math.min(maxX, Math.max(minX, e.clientX - drag.offsetX));
    const nextY = Math.min(maxY, Math.max(minY, e.clientY - drag.offsetY));

    const now = performance.now();
    velocitySamplesRef.current.push({ x: e.clientX, y: e.clientY, t: now });
    // Keep only last 90ms of pointer samples
    velocitySamplesRef.current = velocitySamplesRef.current.filter((s) => now - s.t <= 90);

    const prevPos = posRef.current;
    const moveVx = nextX - prevPos.x;
    posRef.current = { x: nextX, y: nextY };
    setPos({ x: nextX, y: nextY });

    if (drag.totalDist > 6) {
      setSquash({
        sx: 1.09,
        sy: 0.91,
        rot: Math.max(-16, Math.min(16, moveVx * 0.9)),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = pointerDownRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }

    isDraggingRef.current = false;
    pointerDownRef.current = null;

    if (drag.totalDist < 6) {
      // Clean click -> toggle partial AI popup
      setIsOpen((prev) => !prev);
      setSquash({ sx: 1.12, sy: 0.88, rot: 0 });
      window.setTimeout(() => setSquash({ sx: 1, sy: 1, rot: 0 }), 140);
      return;
    }

    if (isPinned || prefersReducedMotionRef.current) {
      setSquash({ sx: 1, sy: 1, rot: 0 });
      return;
    }

    // Launch throw velocity from recent samples
    const samples = velocitySamplesRef.current;
    if (samples.length >= 2) {
      const first = samples[0];
      const last = samples[samples.length - 1];
      const dt = Math.max(12, last.t - first.t);
      const rawVx = ((last.x - first.x) / dt) * 16.6667;
      const rawVy = ((last.y - first.y) / dt) * 16.6667;
      const maxSpeed = 34;
      const clampedVx = Math.max(-maxSpeed, Math.min(maxSpeed, rawVx * 1.15));
      const clampedVy = Math.max(-maxSpeed, Math.min(maxSpeed, rawVy * 1.15));
      velRef.current = { vx: clampedVx, vy: clampedVy };
    }
  };

  const feynmanTopicTitle = useMemo(() => {
    if (activeQuestion) {
      return (
        activeQuestion.coveredChecklistLabels?.[0] ||
        activeQuestion.question.replace(/\*\*/g, '').slice(0, 72)
      );
    }
    return studySet?.title || (isId ? 'Konsep Utama' : 'Core Concept');
  }, [activeQuestion, studySet, isId]);

  const feynmanSessionKey = activeQuestion
    ? `mochi-q-${activeQuestion.id}`
    : `mochi-set-${studySet?.id || 'general'}`;

  const handleInitMochiFeynman = useCallback(async () => {
    if (!studySet || isFeynmanLoading) return;
    setIsFeynmanLoading(true);
    try {
      const res = await startFeynmanChallenge({
        studySet,
        topicTitle: feynmanTopicTitle,
        conceptContext: activeQuestion
          ? `${activeQuestion.question}\n${activeQuestion.explanationBullets.join('\n')}`
          : studySet.promptTopic,
        persona: 'mochi',
        slots,
        activeSlotIndex,
        model: selectedModel,
        slotModelOverrides,
        onSlotsChange,
        onActiveSlotChange,
        onRotationNotice,
      });
      const firstTurn: FeynmanTurn = {
        id: `mft-${Date.now()}`,
        role: 'ai',
        content: res.promptQuestion,
        createdAt: Date.now(),
      };
      setFeynmanTurns([firstTurn]);
      setFeynmanEval(null);
    } catch (err) {
      setFeynmanTurns([
        {
          id: `mft-err-${Date.now()}`,
          role: 'ai',
          content: err instanceof Error ? err.message : 'Gagal memulai tantangan Mochi.',
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setIsFeynmanLoading(false);
    }
  }, [
    studySet,
    isFeynmanLoading,
    feynmanTopicTitle,
    activeQuestion,
    slots,
    activeSlotIndex,
    selectedModel,
    slotModelOverrides,
    onSlotsChange,
    onActiveSlotChange,
    onRotationNotice,
  ]);

  useEffect(() => {
    if (isOpen && mode === 'feynman' && feynmanTurns.length === 0 && studySet && !isFeynmanLoading) {
      void handleInitMochiFeynman();
    }
  }, [isOpen, mode, feynmanTurns.length, studySet, isFeynmanLoading, handleInitMochiFeynman]);

  const sendChatPrompt = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || isChatLoading) return;

    const userMsg: MochiChatMessage = {
      id: `mc-u-${Date.now()}`,
      role: 'user',
      mode: 'chat',
      content: clean,
      createdAt: Date.now(),
    };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatInput('');

    if (!hasHealthyKey) {
      setChatMessages([
        ...nextHistory,
        {
          id: `mc-offline-${Date.now()}`,
          role: 'assistant',
          mode: 'chat',
          content: isId
            ? 'Plup! Aku belum punya Coarena API Key aktif di slot manapun. Tambahkan API Key di bar atas supaya otak slime-ku bisa langsung nyambung ke AI!'
            : 'Plup! Add at least one Coarena API Key in the top bar so my slime brain can connect to AI!',
          createdAt: Date.now(),
        },
      ]);
      return;
    }

    setIsChatLoading(true);
    try {
      const res = await askMochiCompanion({
        studySet,
        activeTab,
        activeQuestion,
        history: nextHistory,
        userPrompt: clean,
        uiLang,
        slots,
        activeSlotIndex,
        model: selectedModel,
        slotModelOverrides,
        onSlotsChange,
        onActiveSlotChange,
        onRotationNotice,
      });
      setChatMessages((prev) => [
        ...prev,
        {
          id: `mc-a-${Date.now()}`,
          role: 'assistant',
          mode: 'chat',
          content: res.reply,
          coarenaRequestId: res.requestId,
          createdAt: Date.now(),
        },
      ]);
      delightedUntilRef.current = Date.now() + 1800;
      setMood('delighted');
    } catch (err) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `mc-err-${Date.now()}`,
          role: 'assistant',
          mode: 'chat',
          content: err instanceof Error ? err.message : 'Waduh, Mochi gagal terhubung.',
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setIsChatLoading(false);
    }
  };

  const handleSubmitFeynman = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = feynmanInput.trim();
    if (!clean || isFeynmanLoading || !studySet) return;

    const userTurn: FeynmanTurn = {
      id: `mfu-${Date.now()}`,
      role: 'user',
      content: clean,
      createdAt: Date.now(),
    };
    const updatedTurns = [...feynmanTurns, userTurn];
    setFeynmanTurns(updatedTurns);
    setFeynmanInput('');

    if (!hasHealthyKey) {
      const offlineMsg: FeynmanTurn = {
        id: `mfa-off-${Date.now()}`,
        role: 'ai',
        content: isId
          ? 'Isi minimal 1 API Key Coarena di bilah atas agar Mochi bisa menilai logika dan analogimu!'
          : 'Add a Coarena API Key in the top bar so Mochi can evaluate your logic and analogy!',
        createdAt: Date.now(),
      };
      setFeynmanTurns([...updatedTurns, offlineMsg]);
      return;
    }

    setIsFeynmanLoading(true);
    try {
      const res = await evaluateFeynmanExplanation({
        studySet,
        topicTitle: feynmanTopicTitle,
        conceptContext: activeQuestion
          ? `${activeQuestion.question}\n${activeQuestion.explanationBullets.join('\n')}`
          : studySet.promptTopic,
        history: updatedTurns,
        userExplanation: clean,
        persona: 'mochi',
        slots,
        activeSlotIndex,
        model: selectedModel,
        slotModelOverrides,
        onSlotsChange,
        onActiveSlotChange,
        onRotationNotice,
      });

      const aiTurn: FeynmanTurn = {
        id: `mfa-${Date.now()}`,
        role: 'ai',
        content: res.reply,
        createdAt: Date.now(),
      };
      const finalTurns = [...updatedTurns, aiTurn];
      setFeynmanTurns(finalTurns);
      setFeynmanEval(res.evaluation);

      if (res.evaluation.isMastered) {
        delightedUntilRef.current = Date.now() + 2400;
        setMood('delighted');
      }

      onSaveFeynmanSession?.(feynmanSessionKey, {
        id: `fs-${Date.now()}`,
        topicTitle: feynmanTopicTitle,
        promptQuestion: finalTurns[0]?.content || feynmanTopicTitle,
        sourceMaterialId: activeQuestion?.sourceMaterialId,
        sourcePageNumber: activeQuestion?.sourcePageNumber,
        turns: finalTurns,
        latestEvaluation: res.evaluation,
        updatedAt: Date.now(),
      });
    } catch (err) {
      setFeynmanTurns((prev) => [
        ...prev,
        {
          id: `mfa-err-${Date.now()}`,
          role: 'ai',
          content: err instanceof Error ? err.message : 'Gagal menilai penjelasan.',
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setIsFeynmanLoading(false);
    }
  };

  // Compute safe quadrant for partial pop-up panel so it never clips offscreen
  const popupCoords = useMemo(() => {
    if (typeof window === 'undefined') return { left: 20, top: 80 };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(POPUP_WIDTH, vw - 24);
    const height = Math.min(POPUP_HEIGHT, vh - 90);

    const preferRight = pos.x < vw - width - SLIME_SIZE - 24;
    let left = preferRight ? pos.x + SLIME_SIZE + 12 : pos.x - width - 12;
    left = Math.max(12, Math.min(vw - width - 12, left));

    let top = pos.y + SLIME_SIZE - height;
    if (top < 68) {
      top = Math.min(vh - height - 16, Math.max(68, pos.y));
    }
    top = Math.max(68, Math.min(vh - height - 16, top));

    return { left, top, width, height };
  }, [pos]);

  const triggerPlayfulBoost = () => {
    if (isPinned || prefersReducedMotionRef.current) return;
    const angle = Math.random() * Math.PI * 2;
    velRef.current = {
      vx: Math.cos(angle) * 22,
      vy: Math.sin(angle) * 22,
    };
  };

  return (
    <>
      {/* Partial Pop-up AI Conversation Panel (opens cleanly next to Mochi) */}
      {isOpen && (
        <div
          style={{
            left: `${popupCoords.left}px`,
            top: `${popupCoords.top}px`,
            width: `${popupCoords.width}px`,
            height: `${popupCoords.height}px`,
          }}
          className="fixed z-40 rounded-xl bg-[#17191C]/95 backdrop-blur-md border border-[#343840] shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-3.5 py-2.5 bg-[#0E0F11] border-b border-[#272A30] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-[#34D399] shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-display font-bold text-[#F4F3EF] truncate">
                  Mochi · Lab Slime
                </p>
                <p className="text-[10px] font-mono text-[#94969C] truncate tabular-nums">
                  {bounceCount > 0
                    ? isId
                      ? `${bounceCount}x pantulan`
                      : `${bounceCount} bounces`
                    : isId
                    ? 'Geser & lempar aku'
                    : 'Drag & flick me'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setIsPinned((p) => !p)}
                title={
                  isPinned
                    ? isId
                      ? 'Lepas Pin (aktifkan fisika memantul)'
                      : 'Unpin (enable bounce physics)'
                    : isId
                    ? 'Pin Posisi Mochi (hentikan gerak)'
                    : 'Pin Mochi in place'
                }
                className={`p-1.5 rounded-lg border text-xs transition-colors ${
                  isPinned
                    ? 'bg-[#E8A838]/15 border-[#E8A838]/50 text-[#E8A838]'
                    : 'bg-[#17191C] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
                }`}
              >
                {isPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025]"
                aria-label="Close Mochi panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mode Tabs: Chat | Ajari Mochi (Feynman) */}
          <div className="px-3 py-2 bg-[#111214] border-b border-[#272A30] flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMode('chat')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                mode === 'chat'
                  ? 'bg-[#E8A838] text-[#111214]'
                  : 'bg-[#17191C] border border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              {isId ? 'Tanya Mochi' : 'Ask Mochi'}
            </button>
            <button
              type="button"
              onClick={() => setMode('feynman')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                mode === 'feynman'
                  ? 'bg-[#34D399] text-[#0B1611]'
                  : 'bg-[#17191C] border border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              {isId ? 'Ajari Mochi (Feynman)' : 'Teach Mochi'}
            </button>
          </div>

          {/* Conversation Body */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {mode === 'chat' ? (
              <>
                {chatMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[#1E2025] border border-[#343840] text-[#F4F3EF] ml-6'
                        : 'bg-[#0E0F11] border border-[#272A30] text-[#D4D3CE] mr-4'
                    }`}
                  >
                    <RichStudyText text={m.content} className="text-xs" />
                  </div>
                ))}
                {isChatLoading && (
                  <div className="flex items-center gap-2 text-[11px] text-[#34D399] px-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{isId ? 'Mochi sedang mikir...' : 'Mochi is thinking...'}</span>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[#34D399]">
                      {isId ? 'Mode Feynman · Kamu Gurunya' : 'Feynman Mode · You Teach'}
                    </p>
                    <p className="text-[11px] font-medium text-[#F4F3EF] truncate">
                      {feynmanTopicTitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleInitMochiFeynman()}
                    disabled={isFeynmanLoading}
                    title={isId ? 'Ganti pertanyaan baru' : 'New challenge'}
                    className="p-1 rounded text-[#94969C] hover:text-[#F4F3EF] shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>

                {feynmanTurns.map((t) => (
                  <div
                    key={t.id}
                    className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                      t.role === 'user'
                        ? 'bg-[#1E2025] border border-[#343840] text-[#F4F3EF] ml-6'
                        : 'bg-[#0E0F11] border border-[#272A30] text-[#D4D3CE] mr-4'
                    }`}
                  >
                    <RichStudyText text={t.content} className="text-xs" />
                  </div>
                ))}

                {feynmanEval && (
                  <div className="rounded-lg bg-[#0B0C0E] border border-[#272A30] p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-semibold">
                      <span
                        style={{
                          color:
                            DIAGNOSIS_LABELS[feynmanEval.statusLabel]?.color || '#E8A838',
                        }}
                      >
                        {isId
                          ? DIAGNOSIS_LABELS[feynmanEval.statusLabel]?.id
                          : DIAGNOSIS_LABELS[feynmanEval.statusLabel]?.en}
                      </span>
                      <span className="font-mono tabular-nums text-[#94969C]">
                        C:{feynmanEval.scoreClarity} · L:{feynmanEval.scoreLogic} · A:
                        {feynmanEval.scoreAnalogy}
                      </span>
                    </div>
                  </div>
                )}

                {isFeynmanLoading && (
                  <div className="flex items-center gap-2 text-[11px] text-[#34D399] px-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>
                      {isId
                        ? 'Mochi memeriksa logika & analogimu...'
                        : 'Mochi is checking your logic...'}
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Quick Action Strip (Chat Mode) */}
          {mode === 'chat' && (
            <div className="px-3 py-1.5 bg-[#111214] border-t border-[#272A30] flex flex-wrap gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isChatLoading}
                onClick={() =>
                  void sendChatPrompt(
                    isId
                      ? 'Kasih analogi super gampang buat konsep yang lagi kubaca sekarang!'
                      : 'Give me an easy everyday analogy for the concept I am studying!'
                  )
                }
                className="px-2 py-1 rounded bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[10px] text-[#E8A838] transition-colors"
              >
                <Sparkles className="w-3 h-3 inline mr-1" />
                {isId ? 'Kasih Analogi' : 'Analogy'}
              </button>
              <button
                type="button"
                onClick={triggerPlayfulBoost}
                disabled={isPinned}
                className="px-2 py-1 rounded bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[10px] text-[#34D399] transition-colors disabled:opacity-40"
              >
                {isId ? 'Sentil Mochi!' : 'Flick Mochi!'}
              </button>
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (mode === 'chat') {
                void sendChatPrompt(chatInput);
              } else {
                void handleSubmitFeynman(e);
              }
            }}
            className="p-2.5 bg-[#0E0F11] border-t border-[#272A30] flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={mode === 'chat' ? chatInput : feynmanInput}
              onChange={(e) =>
                mode === 'chat'
                  ? setChatInput(e.target.value)
                  : setFeynmanInput(e.target.value)
              }
              placeholder={
                mode === 'chat'
                  ? isId
                    ? 'Tanya Mochi apa saja...'
                    : 'Ask Mochi anything...'
                  : isId
                  ? 'Jelaskan pakai kata-katamu + analogi...'
                  : 'Explain in simple words + analogy...'
              }
              className="flex-1 rounded-lg bg-[#17191C] border border-[#272A30] focus:border-[#E8A838] px-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
            />
            <button
              type="submit"
              disabled={
                mode === 'chat'
                  ? !chatInput.trim() || isChatLoading
                  : !feynmanInput.trim() || isFeynmanLoading
              }
              className="p-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] disabled:opacity-40 text-[#111214] transition-colors shrink-0"
              aria-label="Send to Mochi"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Draggable & Throw-Physics Matte Lab Slime Mascot */}
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0) scale(${squash.sx}, ${squash.sy}) rotate(${squash.rot}deg)`,
          width: `${SLIME_SIZE}px`,
          height: `${SLIME_SIZE}px`,
          touchAction: 'none',
        }}
        aria-label={
          isId
            ? 'Mochi si Slime Lab — klik untuk bicara atau seret & lempar'
            : 'Mochi the Lab Slime — click to chat or drag & throw'
        }
        className="fixed top-0 left-0 z-40 select-none cursor-grab active:cursor-grabbing focus:outline-none group"
      >
        <svg
          viewBox="0 0 80 80"
          className="w-full h-full drop-shadow-[0_10px_18px_rgba(0,0,0,0.6)] transition-transform duration-150 group-hover:scale-105"
          fill="none"
          aria-hidden="true"
        >
          {/* Matte Charcoal-Emerald Lab Slime Silhouette (Zero Glossy 3D Ball Cliché) */}
          <path
            d="M11 54 C11 31 21 18 40 18 C59 18 69 31 69 54 C69 66 59 69 40 69 C21 69 11 66 11 54 Z"
            fill="#17231E"
            stroke="#34D399"
            strokeWidth="2.4"
          />

          {/* Subtle Inner Lab Agar Layer */}
          <path
            d="M17 53 C17 36 25 25 40 25 C55 25 63 36 63 53 C63 61 55 63 40 63 C25 63 17 61 17 53 Z"
            fill="#1D2E27"
          />

          {/* Tiny Perched Lab Goggles on Forehead */}
          <rect x="21" y="13" width="16" height="10" rx="4" fill="#111214" stroke="#E8A838" strokeWidth="1.8" />
          <rect x="43" y="13" width="16" height="10" rx="4" fill="#111214" stroke="#E8A838" strokeWidth="1.8" />
          <line x1="37" y1="18" x2="43" y2="18" stroke="#E8A838" strokeWidth="2" />

          {/* Suspended Amber Bubble Nucleus */}
          <circle
            cx="57"
            cy="35"
            r={mood === 'thinking' ? '4.5' : '3.2'}
            fill="#E8A838"
            opacity="0.9"
          />
          <circle cx="23" cy="39" r="2" fill="#34D399" opacity="0.65" />

          {/* Eyes by Mood */}
          {mood === 'dizzy' ? (
            <>
              <path d="M26 42 L32 48 M32 42 L26 48" stroke="#F4F3EF" strokeWidth="2.3" strokeLinecap="round" />
              <path d="M48 42 L54 48 M54 42 L48 48" stroke="#F4F3EF" strokeWidth="2.3" strokeLinecap="round" />
            </>
          ) : isBlinking ? (
            <>
              <line x1="26" y1="45" x2="33" y2="45" stroke="#F4F3EF" strokeWidth="2.4" strokeLinecap="round" />
              <line x1="47" y1="45" x2="54" y2="45" stroke="#F4F3EF" strokeWidth="2.4" strokeLinecap="round" />
            </>
          ) : mood === 'delighted' ? (
            <>
              <path d="M25 46 Q29.5 40 34 46" stroke="#34D399" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M46 46 Q50.5 40 55 46" stroke="#34D399" strokeWidth="2.5" strokeLinecap="round" />
            </>
          ) : (
            <>
              <circle cx="29.5" cy="44.5" r="3.4" fill="#F4F3EF" />
              <circle cx="50.5" cy="44.5" r="3.4" fill="#F4F3EF" />
              <circle cx={mood === 'curious' ? '30.5' : '29.8'} cy="44" r="1.4" fill="#111214" />
              <circle cx={mood === 'curious' ? '51.5' : '50.8'} cy="44" r="1.4" fill="#111214" />
            </>
          )}

          {/* Mouth */}
          {mood === 'dizzy' ? (
            <path d="M35 55 Q40 52 45 55" stroke="#E8A838" strokeWidth="2.2" strokeLinecap="round" />
          ) : mood === 'delighted' ? (
            <path d="M33 52 Q40 59 47 52" stroke="#34D399" strokeWidth="2.4" strokeLinecap="round" />
          ) : mood === 'thinking' ? (
            <circle cx="40" cy="54" r="2.2" fill="#E8A838" />
          ) : (
            <path d="M35 53 Q40 56.5 45 53" stroke="#F4F3EF" strokeWidth="2.1" strokeLinecap="round" />
          )}
        </svg>

        {/* Subtle Pin Indicator Dot */}
        {isPinned && (
          <span
            title={isId ? 'Dipin' : 'Pinned'}
            className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#17191C] border border-[#E8A838] flex items-center justify-center text-[#E8A838]"
          >
            <Pin className="w-2.5 h-2.5" />
          </span>
        )}
      </button>
    </>
  );
};
