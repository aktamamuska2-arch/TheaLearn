import React from 'react';
import { ResearchMatrixTable, ResearchSource } from '../types';
import { DesmosEquationBlock, KaTeXMath } from './RichStudyText';
import { unicodeMathToLatex } from '../utils/mathFormat';
import { BookOpen } from 'lucide-react';

interface ResearchProseRendererProps {
  text: string;
  sourcesMap: Map<string, ResearchSource>;
  activeCitationIds?: string[];
  onSelectCitations: (ids: string[]) => void;
}

/**
 * Expands citation references like "[C1]", "[C1, C2, C3]", "[C1–C4]",
 * or consecutive clusters "[C1] [C2] [C3]" into deduplicated ID arrays.
 */
export function expandCitationTokens(rawCluster: string): string[] {
  const ids: string[] = [];
  const pushId = (id: string) => {
    const clean = id.trim().toUpperCase();
    if (/^C\d+$/.test(clean) && !ids.includes(clean)) {
      ids.push(clean);
    }
  };

  // Handle ranges like C1-C4 or C1–C4
  const rangeRegex = /C(\d+)\s*[-–—]\s*C?(\d+)/gi;
  const withoutRanges = rawCluster.replace(rangeRegex, (_m, startStr, endStr) => {
    const start = Number(startStr);
    const end = Number(endStr);
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start && end - start <= 25) {
      for (let i = start; i <= end; i++) {
        pushId(`C${i}`);
      }
    }
    return ' ';
  });

  const singleMatches = withoutRanges.match(/C\d+/gi) || [];
  for (const m of singleMatches) {
    pushId(m);
  }
  return ids;
}

function formatGroupedBadgeLabel(ids: string[]): string {
  if (ids.length === 1) return ids[0];
  if (ids.length === 2) return `${ids[0]}, ${ids[1]}`;
  return `${ids.length} Sumber · ${ids[0]}..${ids[ids.length - 1]}`;
}

export const InlineTextWithGroupedCitations: React.FC<{
  text: string;
  sourcesMap: Map<string, ResearchSource>;
  activeCitationIds?: string[];
  onSelectCitations: (ids: string[]) => void;
}> = ({ text, sourcesMap, activeCitationIds = [], onSelectCitations }) => {
  // Match consecutive bracketed citation clusters e.g. "[C1] [C2] [C3]" or "[C1, C2]" or "[C1-C4]"
  const clusterRegex = /((?:\[\s*C\d+(?:\s*(?:,|[-–—])\s*C?\d+)*\s*\](?:\s*[,;]?\s*)?)+)/gi;
  const segments = text.split(clusterRegex);

  const renderStyledInline = (plain: string, keyPrefix: string) => {
    // Support $$...$$, $...$, ==stabilo==, **bold**, *italic*, `code` safely via token splitting
    const tokenRegex = /(\$\$[^$]+\$\$|\$[^\n$]+\$|==[^=\n]+==|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
    const tokens = plain.split(tokenRegex);
    return tokens.map((tok, i) => {
      if (tok.startsWith('$$') && tok.endsWith('$$') && tok.length > 4) {
        return (
          <KaTeXMath
            key={`${keyPrefix}-${i}`}
            latex={unicodeMathToLatex(tok.slice(2, -2))}
            displayMode={false}
            className="mx-0.5"
          />
        );
      }
      if (tok.startsWith('$') && tok.endsWith('$') && tok.length > 2) {
        const inner = tok.slice(1, -1);
        if (!/^\d[\d.,]*(?:\s|$)/.test(inner.trim())) {
          return (
            <KaTeXMath
              key={`${keyPrefix}-${i}`}
              latex={unicodeMathToLatex(inner)}
              displayMode={false}
              className="mx-0.5"
            />
          );
        }
      }
      if (tok.startsWith('==') && tok.endsWith('==') && tok.length > 4) {
        return (
          <mark key={`${keyPrefix}-${i}`} className="stabilo-yellow">
            {renderStyledInline(tok.slice(2, -2), `${keyPrefix}-hl-${i}`)}
          </mark>
        );
      }
      if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
        return (
          <strong key={`${keyPrefix}-${i}`} className="font-semibold text-[#F4F3EF]">
            {renderStyledInline(tok.slice(2, -2), `${keyPrefix}-b-${i}`)}
          </strong>
        );
      }
      if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
        return (
          <code
            key={`${keyPrefix}-${i}`}
            className="px-1.5 py-0.5 rounded bg-[#0E0F11] border border-[#272A30] font-mono text-[12px] text-[#E8A838]"
          >
            {tok.slice(1, -1)}
          </code>
        );
      }
      if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
        return (
          <em key={`${keyPrefix}-${i}`} className="italic text-[#F4F3EF]">
            {renderStyledInline(tok.slice(1, -1), `${keyPrefix}-i-${i}`)}
          </em>
        );
      }
      return <React.Fragment key={`${keyPrefix}-${i}`}>{tok}</React.Fragment>;
    });
  };

  return (
    <>
      {segments.map((seg, idx) => {
        if (!seg) return null;
        if (/^\s*\[\s*C\d+/i.test(seg)) {
          const ids = expandCitationTokens(seg);
          const validIds = ids.filter((id) => sourcesMap.has(id));
          const displayIds = validIds.length > 0 ? validIds : ids;
          if (displayIds.length === 0) {
            return <React.Fragment key={idx}>{seg}</React.Fragment>;
          }

          const isActive =
            activeCitationIds.length > 0 &&
            displayIds.every((id) => activeCitationIds.includes(id)) &&
            activeCitationIds.length === displayIds.length;

          const tooltipTitles = displayIds
            .map((id) => {
              const s = sourcesMap.get(id);
              return s ? `[${id}] ${s.title}` : id;
            })
            .join('\n');

          return (
            <button
              key={idx}
              type="button"
              onClick={() => onSelectCitations(displayIds)}
              title={tooltipTitles}
              className={`inline-flex items-center gap-1 mx-1 px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold border align-baseline transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#E8A838] text-[#111214] border-[#E8A838]'
                  : validIds.length > 0
                  ? 'bg-[#0E0F11] text-[#E8A838] border-[#343840] hover:bg-[#1E2025] hover:border-[#E8A838]'
                  : 'bg-[#0E0F11] text-[#94969C] border-[#272A30]'
              }`}
            >
              <BookOpen className="w-3 h-3 shrink-0" />
              <span>{formatGroupedBadgeLabel(displayIds)}</span>
            </button>
          );
        }
        return <React.Fragment key={idx}>{renderStyledInline(seg, `seg-${idx}`)}</React.Fragment>;
      })}
    </>
  );
};

export const MatrixTableCard: React.FC<{
  matrix: ResearchMatrixTable;
  sourcesMap: Map<string, ResearchSource>;
  activeCitationIds?: string[];
  onSelectCitations: (ids: string[]) => void;
}> = ({ matrix, sourcesMap, activeCitationIds, onSelectCitations }) => {
  if (!matrix.columns || matrix.columns.length === 0) return null;

  return (
    <div className="rounded-lg border border-[#272A30] bg-[#0E0F11] overflow-hidden my-3">
      {matrix.title && (
        <div className="px-4 py-2.5 bg-[#17191C] border-b border-[#272A30] flex items-center justify-between gap-2">
          <span className="text-xs font-display font-bold text-[#F4F3EF]">
            {matrix.title}
          </span>
          <span className="text-[11px] font-mono text-[#94969C] tabular-nums">
            {matrix.rows.length} baris × {matrix.columns.length} kolom
          </span>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#17191C] border-b border-[#272A30]">
              {matrix.columns.map((col, cIdx) => (
                <th
                  key={cIdx}
                  className="px-3.5 py-2.5 font-display font-semibold text-[#F4F3EF] align-top min-w-[140px]"
                >
                  <InlineTextWithGroupedCitations
                    text={col}
                    sourcesMap={sourcesMap}
                    activeCitationIds={activeCitationIds}
                    onSelectCitations={onSelectCitations}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#272A30]">
            {matrix.rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="odd:bg-[#0E0F11] even:bg-[#141619] hover:bg-[#1E2025] transition-colors"
              >
                {matrix.columns.map((_, cIdx) => {
                  const cellText = row[cIdx] ?? '—';
                  return (
                    <td
                      key={cIdx}
                      className={`px-3.5 py-2.5 align-top leading-relaxed ${
                        cIdx === 0 ? 'font-semibold text-[#F4F3EF]' : 'text-[#D4D3CE]'
                      }`}
                    >
                      <InlineTextWithGroupedCitations
                        text={cellText}
                        sourcesMap={sourcesMap}
                        activeCitationIds={activeCitationIds}
                        onSelectCitations={onSelectCitations}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

function parsePipeRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function isSeparatorRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !trimmed.includes('-')) return false;
  const cells = parsePipeRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{1,}:?$/.test(c.trim()));
}

type ParsedBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'math'; equations: string[] }
  | { type: 'table'; columns: string[]; rows: string[][] }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'quote'; text: string }
  | { type: 'paragraph'; text: string };

function parseMarkdownBlocks(raw: string): ParsedBlock[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: ParsedBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Standalone $$ ... $$ display math block
    if (trimmed.startsWith('$$')) {
      let mathAcc = trimmed.slice(2);
      if (mathAcc.includes('$$')) {
        const inner = mathAcc.slice(0, mathAcc.indexOf('$$')).trim();
        if (inner) blocks.push({ type: 'math', equations: [unicodeMathToLatex(inner)] });
        i++;
        continue;
      }
      i++;
      while (i < lines.length) {
        const nextLine = lines[i];
        const endIdx = nextLine.indexOf('$$');
        if (endIdx !== -1) {
          mathAcc += '\n' + nextLine.slice(0, endIdx);
          i++;
          break;
        }
        mathAcc += '\n' + nextLine;
        i++;
      }
      if (mathAcc.trim()) {
        blocks.push({ type: 'math', equations: [unicodeMathToLatex(mathAcc.trim())] });
      }
      continue;
    }

    // Markdown table detection: header line with pipes followed by separator row
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isSeparatorRow(lines[i + 1])
    ) {
      const columns = parsePipeRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes('|')) break;
        if (!isSeparatorRow(rowLine)) {
          rows.push(parsePipeRow(rowLine));
        }
        i++;
      }
      blocks.push({ type: 'table', columns, rows });
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'quote', text: quoteLines.join(' ') });
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i++;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Standard paragraph (collect consecutive non-empty plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        /^#{1,4}\s+/.test(cur) ||
        /^[-*•]\s+/.test(cur) ||
        /^\d+[.)]\s+/.test(cur) ||
        cur.startsWith('>') ||
        (cur.includes('|') && i + 1 < lines.length && isSeparatorRow(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
    }
  }

  return blocks;
}

export const ResearchProseRenderer: React.FC<ResearchProseRendererProps> = ({
  text,
  sourcesMap,
  activeCitationIds,
  onSelectCitations,
}) => {
  const blocks = React.useMemo(() => parseMarkdownBlocks(text), [text]);

  return (
    <div className="space-y-3 text-sm text-[#D4D3CE] leading-relaxed prose-measure">
      {blocks.map((block, idx) => {
        if (block.type === 'math') {
          return <DesmosEquationBlock key={idx} equations={block.equations} />;
        }
        if (block.type === 'table') {
          return (
            <MatrixTableCard
              key={idx}
              matrix={{ columns: block.columns, rows: block.rows }}
              sourcesMap={sourcesMap}
              activeCitationIds={activeCitationIds}
              onSelectCitations={onSelectCitations}
            />
          );
        }

        if (block.type === 'heading') {
          return (
            <h4
              key={idx}
              className={`font-display font-bold pt-2 ${
                block.level <= 2 ? 'text-base text-[#F4F3EF]' : 'text-sm text-[#E8A838]'
              }`}
            >
              <InlineTextWithGroupedCitations
                text={block.text}
                sourcesMap={sourcesMap}
                activeCitationIds={activeCitationIds}
                onSelectCitations={onSelectCitations}
              />
            </h4>
          );
        }

        if (block.type === 'quote') {
          return (
            <blockquote
              key={idx}
              className="rounded-lg border border-[#272A30] bg-[#0E0F11] px-4 py-2.5 text-xs text-[#D4D3CE] italic"
            >
              <InlineTextWithGroupedCitations
                text={block.text}
                sourcesMap={sourcesMap}
                activeCitationIds={activeCitationIds}
                onSelectCitations={onSelectCitations}
              />
            </blockquote>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={idx} className="list-disc pl-5 space-y-1.5 text-sm text-[#D4D3CE]">
              {block.items.map((item, k) => (
                <li key={k}>
                  <InlineTextWithGroupedCitations
                    text={item}
                    sourcesMap={sourcesMap}
                    activeCitationIds={activeCitationIds}
                    onSelectCitations={onSelectCitations}
                  />
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol key={idx} className="list-decimal pl-5 space-y-1.5 text-sm text-[#D4D3CE]">
              {block.items.map((item, k) => (
                <li key={k}>
                  <InlineTextWithGroupedCitations
                    text={item}
                    sourcesMap={sourcesMap}
                    activeCitationIds={activeCitationIds}
                    onSelectCitations={onSelectCitations}
                  />
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={idx} className="leading-[1.72]">
            <InlineTextWithGroupedCitations
              text={block.text}
              sourcesMap={sourcesMap}
              activeCitationIds={activeCitationIds}
              onSelectCitations={onSelectCitations}
            />
          </p>
        );
      })}
    </div>
  );
};
