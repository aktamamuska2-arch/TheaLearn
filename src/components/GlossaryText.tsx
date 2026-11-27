import React, { useState } from 'react';
import { GlossaryTerm } from '../types';
import { BookOpen, X } from 'lucide-react';

interface GlossaryTextProps {
  text: string;
  terms?: GlossaryTerm[];
  className?: string;
}

export const GlossaryText: React.FC<GlossaryTextProps> = ({ text, terms = [], className = '' }) => {
  const [selectedTerm, setSelectedTerm] = useState<GlossaryTerm | null>(null);

  if (!terms || terms.length === 0) {
    return <span className={className}>{text}</span>;
  }

  const validTerms = terms.filter((t) => t.term && t.term.trim().length > 1);
  if (validTerms.length === 0) {
    return <span className={className}>{text}</span>;
  }

  const escaped = validTerms
    .map((t) => t.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .sort((a, b) => b.length - a.length);

  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);

  return (
    <span className={`relative ${className}`}>
      {parts.map((part, idx) => {
        const matched = validTerms.find(
          (t) => t.term.toLowerCase() === part.toLowerCase()
        );
        if (!matched) {
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        }
        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedTerm((prev) =>
                prev?.term.toLowerCase() === matched.term.toLowerCase() ? null : matched
              );
            }}
            className="inline underline decoration-dashed decoration-[#C4A5E8]/80 underline-offset-4 hover:text-[#C4A5E8] hover:decoration-solid transition-colors cursor-pointer font-medium"
            title={matched.definition}
          >
            {part}
          </button>
        );
      })}

      {selectedTerm && (
        <span className="mt-2.5 flex items-start justify-between gap-3 rounded-xl bg-[#1F1542] border border-[#3B2B6E] px-3.5 py-2.5 text-left text-xs text-slate-200 shadow-lg">
          <span className="flex items-start gap-2">
            <BookOpen className="w-3.5 h-3.5 text-[#C4A5E8] shrink-0 mt-0.5" />
            <span>
              <strong className="text-[#C4A5E8] font-semibold">{selectedTerm.term}:</strong>{' '}
              {selectedTerm.definition}
            </span>
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedTerm(null);
            }}
            className="text-slate-400 hover:text-white shrink-0"
            aria-label="Close definition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </span>
      )}
    </span>
  );
};
