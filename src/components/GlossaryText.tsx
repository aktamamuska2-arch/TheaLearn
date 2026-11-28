import React from 'react';
import { GlossaryTerm } from '../types';
import { RichStudyText } from './RichStudyText';

interface GlossaryTextProps {
  text: string;
  terms?: GlossaryTerm[];
  inlineOnly?: boolean;
  className?: string;
}

export const GlossaryText: React.FC<GlossaryTextProps> = ({
  text,
  terms = [],
  inlineOnly = false,
  className = '',
}) => {
  return (
    <RichStudyText
      text={text}
      terms={terms}
      inlineOnly={inlineOnly}
      className={className}
    />
  );
};
