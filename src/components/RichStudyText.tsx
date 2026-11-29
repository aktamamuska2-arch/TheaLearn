import React, { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import 'katex/contrib/mhchem';
import { GlossaryTerm } from '../types';
import { InlineToken, parseRichStudyContent, RichBlock } from '../utils/mathFormat';
import { BookOpen, X } from 'lucide-react';

interface KaTeXMathProps {
  latex: string;
  displayMode?: boolean;
  className?: string;
}

/**
 * Safe KaTeX renderer using katex.render() into a DOM ref (zero dangerouslySetInnerHTML).
 */
export const KaTeXMath: React.FC<KaTeXMathProps> = ({
  latex,
  displayMode = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    try {
      katex.render(latex, el, {
        displayMode,
        throwOnError: false,
        strict: false,
        output: 'htmlAndMathml',
      });
    } catch {
      el.textContent = latex;
    }
  }, [latex, displayMode]);

  return (
    <span
      ref={containerRef}
      className={`${displayMode ? 'block' : 'inline-block align-middle'} ${className}`}
    />
  );
};

/**
 * Desmos-style stacked equation block: each formula renders on its own dedicated row
 * with vertical fractions, roots, limits, and serif variables.
 */
export const DesmosEquationBlock: React.FC<{ equations: string[]; className?: string }> = ({
  equations,
  className = '',
}) => {
  if (equations.length === 0) return null;
  return (
    <div
      className={`my-2.5 rounded-lg bg-[#0E0F11] border border-[#272A30] divide-y divide-[#272A30] overflow-x-auto ${className}`}
    >
      {equations.map((eq, idx) => (
        <div key={idx} className="px-4 py-2.5 min-w-0">
          <KaTeXMath latex={eq} displayMode />
        </div>
      ))}
    </div>
  );
};

interface RichStudyTextProps {
  text: string;
  terms?: GlossaryTerm[];
  inlineOnly?: boolean;
  className?: string;
}

export const RichStudyText: React.FC<RichStudyTextProps> = ({
  text,
  terms = [],
  inlineOnly = false,
  className = '',
}) => {
  const [selectedTerm, setSelectedTerm] = useState<GlossaryTerm | null>(null);

  const validTerms = useMemo(
    () => (terms || []).filter((t) => t.term && t.term.trim().length > 1),
    [terms]
  );

  const termRegex = useMemo(() => {
    if (validTerms.length === 0) return null;
    const escaped = validTerms
      .map((t) => t.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .sort((a, b) => b.length - a.length);
    return new RegExp(`(${escaped.join('|')})`, 'gi');
  }, [validTerms]);

  const blocks = useMemo(
    () => parseRichStudyContent(text, { inlineOnly }),
    [text, inlineOnly]
  );

  const renderPlainWithGlossary = (plain: string, keyPrefix: string): React.ReactNode => {
    if (!termRegex) return plain;
    const parts = plain.split(termRegex);
    return parts.map((part, idx) => {
      if (!part) return null;
      const matched = validTerms.find(
        (t) => t.term.toLowerCase() === part.toLowerCase()
      );
      if (!matched) {
        return <React.Fragment key={`${keyPrefix}-g-${idx}`}>{part}</React.Fragment>;
      }
      return (
        <button
          key={`${keyPrefix}-g-${idx}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setSelectedTerm((prev) =>
              prev?.term.toLowerCase() === matched.term.toLowerCase() ? null : matched
            );
          }}
          className="inline underline decoration-dashed decoration-[#E8A838]/75 underline-offset-4 hover:text-[#E8A838] hover:decoration-solid transition-colors cursor-pointer font-medium"
          title={matched.definition}
        >
          {part}
        </button>
      );
    });
  };

  const renderInlineTokens = (tokens: InlineToken[], keyPrefix: string): React.ReactNode => {
    return tokens.map((tok, idx) => {
      const k = `${keyPrefix}-${idx}`;
      switch (tok.type) {
        case 'inline-math':
          return <KaTeXMath key={k} latex={tok.latex} displayMode={false} className="mx-0.5" />;
        case 'highlight':
          return (
            <mark key={k} className="stabilo-yellow">
              {renderInlineTokens(tok.children, `${k}-hl`)}
            </mark>
          );
        case 'bold':
          return (
            <strong key={k} className="font-semibold text-[#F4F3EF]">
              {renderInlineTokens(tok.children, `${k}-b`)}
            </strong>
          );
        case 'italic':
          return (
            <em key={k} className="italic text-[#F4F3EF]">
              {renderInlineTokens(tok.children, `${k}-i`)}
            </em>
          );
        case 'code':
          return (
            <code
              key={k}
              className="px-1.5 py-0.5 rounded bg-[#0E0F11] border border-[#272A30] font-mono text-[12px] text-[#E8A838]"
            >
              {tok.value}
            </code>
          );
        case 'text':
        default:
          return (
            <React.Fragment key={k}>
              {renderPlainWithGlossary(tok.value, k)}
            </React.Fragment>
          );
      }
    });
  };

  const renderBlocks = (blockList: RichBlock[], keyPrefix: string): React.ReactNode => {
    return blockList.map((block, idx) => {
      const k = `${keyPrefix}-${idx}`;
      if (block.type === 'math-group') {
        return <DesmosEquationBlock key={k} equations={block.equations} />;
      }
      if (block.type === 'table') {
        const alignClass = (a?: 'left' | 'center' | 'right') =>
          a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left';
        return (
          <div
            key={k}
            className="my-2.5 overflow-x-auto rounded-xl border border-[#272A30] bg-[#0E0F11]"
          >
            <table className="w-full text-xs sm:text-sm border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[#272A30] bg-[#14161A] text-[#E8A838]">
                  {block.headers.map((hTokens, hIdx) => (
                    <th
                      key={`${k}-th-${hIdx}`}
                      className={`py-2.5 px-3 font-semibold whitespace-nowrap ${alignClass(
                        block.alignments[hIdx]
                      )}`}
                    >
                      {renderInlineTokens(hTokens, `${k}-th-${hIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#22252A] text-[#F4F3EF]">
                {block.rows.map((rowCells, rIdx) => (
                  <tr key={`${k}-tr-${rIdx}`} className="hover:bg-[#17191C]/60">
                    {rowCells.map((cellTokens, cIdx) => (
                      <td
                        key={`${k}-td-${rIdx}-${cIdx}`}
                        className={`py-2 px-3 ${alignClass(block.alignments[cIdx])}`}
                      >
                        {renderInlineTokens(cellTokens, `${k}-td-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      if (block.type === 'heading') {
        const headingClass =
          block.level <= 2
            ? 'text-base font-display font-bold text-[#F4F3EF] pt-2'
            : 'text-sm font-display font-semibold text-[#E8A838] pt-1.5';
        return (
          <div key={k} className={headingClass}>
            {renderInlineTokens(block.tokens, k)}
          </div>
        );
      }
      if (block.type === 'quote') {
        return (
          <blockquote
            key={k}
            className="rounded-lg border border-[#272A30] bg-[#0E0F11] px-4 py-2.5 text-[#D4D3CE] space-y-2 my-2"
          >
            {renderBlocks(block.blocks, `${k}-q`)}
          </blockquote>
        );
      }
      if (block.type === 'ul') {
        return (
          <ul key={k} className="list-disc pl-5 space-y-2">
            {block.items.map((itemBlocks, itemIdx) => (
              <li key={`${k}-ul-${itemIdx}`} className="space-y-1.5">
                {renderBlocks(itemBlocks, `${k}-ul-${itemIdx}`)}
              </li>
            ))}
          </ul>
        );
      }
      if (block.type === 'ol') {
        return (
          <ol key={k} className="list-decimal pl-5 space-y-2">
            {block.items.map((itemBlocks, itemIdx) => (
              <li key={`${k}-ol-${itemIdx}`} className="space-y-1.5">
                {renderBlocks(itemBlocks, `${k}-ol-${itemIdx}`)}
              </li>
            ))}
          </ol>
        );
      }

      if (inlineOnly) {
        return (
          <React.Fragment key={k}>
            {renderInlineTokens(block.tokens, k)}
          </React.Fragment>
        );
      }

      return (
        <div key={k} className="leading-[1.72]">
          {renderInlineTokens(block.tokens, k)}
        </div>
      );
    });
  };

  if (inlineOnly) {
    return (
      <span className={`relative ${className}`}>
        {renderBlocks(blocks, 'inl')}
        {selectedTerm && (
          <span className="mt-2.5 flex items-start justify-between gap-3 rounded-lg bg-[#17191C] border border-[#272A30] px-3.5 py-2.5 text-left text-xs text-[#D4D3CE] shadow-lg prose-measure">
            <span className="flex items-start gap-2">
              <BookOpen className="w-3.5 h-3.5 text-[#E8A838] shrink-0 mt-0.5" />
              <span>
                <strong className="text-[#E8A838] font-semibold">{selectedTerm.term}:</strong>{' '}
                {selectedTerm.definition}
              </span>
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedTerm(null);
              }}
              className="text-[#94969C] hover:text-[#F4F3EF] shrink-0"
              aria-label="Close definition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </span>
        )}
      </span>
    );
  }

  return (
    <div className={`space-y-2 ${className}`}>
      {renderBlocks(blocks, 'blk')}
      {selectedTerm && (
        <div className="mt-2.5 flex items-start justify-between gap-3 rounded-lg bg-[#17191C] border border-[#272A30] px-3.5 py-2.5 text-left text-xs text-[#D4D3CE] shadow-lg prose-measure">
          <div className="flex items-start gap-2">
            <BookOpen className="w-3.5 h-3.5 text-[#E8A838] shrink-0 mt-0.5" />
            <div>
              <strong className="text-[#E8A838] font-semibold">{selectedTerm.term}:</strong>{' '}
              {selectedTerm.definition}
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedTerm(null);
            }}
            className="text-[#94969C] hover:text-[#F4F3EF] shrink-0"
            aria-label="Close definition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
