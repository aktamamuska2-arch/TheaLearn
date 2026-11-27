import React from 'react';
import { ResearchMatrixTable, ResearchSource } from '../types';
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
    // Support **bold**, *italic*, `code` safely via token splitting (no raw HTML)
    const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
    const tokens = plain.split(tokenRegex);
    return tokens.map((tok, i) => {
      if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
        return (
          <strong key={`${keyPrefix}-${i}`} className="font-semibold text-white">
            {tok.slice(2, -2)}
          </strong>
        );
      }
      if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
        return (
          <code
            key={`${keyPrefix}-${i}`}
            className="px-1.5 py-0.5 rounded bg-[#0E0721] border border-[#2E2252] font-mono text-[12px] text-[#E9D8FD]"
          >
            {tok.slice(1, -1)}
          </code>
        );
      }
      if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
        return (
          <em key={`${keyPrefix}-${i}`} className="italic text-slate-100">
            {tok.slice(1, -1)}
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
                  ? 'bg-[#C4A5E8] text-[#0D061F] border-[#C4A5E8]'
                  : validIds.length > 0
                  ? 'bg-[#231747] text-[#D8B4FE] border-[#4A3685] hover:bg-[#312161] hover:border-[#C4A5E8]'
                  : 'bg-[#1A1233] text-slate-400 border-[#2E2252]'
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
    <div className="rounded-xl border border-[#2E2252] bg-[#0E0721] overflow-hidden my-3">
      {matrix.title && (
        <div className="px-4 py-2.5 bg-[#190F36] border-b border-[#2E2252] flex items-center justify-between gap-2">
          <span className="text-xs font-display font-bold text-[#E9D8FD]">
            {matrix.title}
          </span>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            {matrix.rows.length} baris × {matrix.columns.length} kolom
          </span>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#1A1038] border-b border-[#2E2252]">
              {matrix.columns.map((col, cIdx) => (
                <th
                  key={cIdx}
                  className="px-3.5 py-2.5 font-display font-semibold text-[#E9D8FD] align-top min-w-[140px]"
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
          <tbody className="divide-y divide-[#241945]">
            {matrix.rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="odd:bg-[#0E0721] even:bg-[#130A2B]/80 hover:bg-[#1D123D] transition-colors"
              >
                {matrix.columns.map((_, cIdx) => {
                  const cellText = row[cIdx] ?? '—';
                  return (
                    <td
                      key={cIdx}
                      className={`px-3.5 py-2.5 align-top leading-relaxed ${
                        cIdx === 0 ? 'font-semibold text-white' : 'text-slate-200'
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
    <div className="space-y-3 text-sm text-slate-200 leading-relaxed">
      {blocks.map((block, idx) => {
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
              className={`font-display font-bold text-white pt-2 ${
                block.level <= 2 ? 'text-base' : 'text-sm text-[#E9D8FD]'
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
              className="rounded-xl bg-[#110826] border border-[#3B2B6E] px-4 py-3 text-xs text-slate-300 italic"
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
            <ul key={idx} className="list-disc pl-5 space-y-1.5 text-sm text-slate-200">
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
            <ol key={idx} className="list-decimal pl-5 space-y-1.5 text-sm text-slate-200">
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
