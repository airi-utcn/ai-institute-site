'use client';

import { useId, useMemo, useState } from 'react';
import RichMarkdown from '@/components/shared/RichMarkdown';

function toPlainText(markdown) {
  if (typeof markdown !== 'string') return '';

  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^>\s?/gm, '')
    .replace(/#{1,6}\s+/g, '')
    .replace(/[*_~]/g, '')
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildPreview(text, limit) {
  if (text.length <= limit) return text;

  const slice = text.slice(0, limit);
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace > Math.floor(limit * 0.6)
    ? slice.slice(0, lastSpace)
    : slice;

  return `${trimmed.trimEnd()}…`;
}

export default function ExpandableMarkdown({
  content,
  previewLength = 180,
  expandLabel = 'Show more',
  collapseLabel = 'Show less',
  markdownClassName = 'prose prose-sm dark:prose-invert max-w-none text-gray-700 dark:text-gray-300',
  buttonClassName = 'text-sm font-medium text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 transition-colors',
}) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();

  const markdown = typeof content === 'string' ? content.trim() : '';
  const plainText = useMemo(() => toPlainText(markdown), [markdown]);

  if (!markdown) return null;

  const shouldCollapse = plainText.length > previewLength;
  const previewText = shouldCollapse
    ? buildPreview(plainText, previewLength)
    : plainText;

  if (!shouldCollapse) {
    return <RichMarkdown content={markdown} className={markdownClassName} />;
  }

  return (
    <div className="space-y-2">
      <div id={contentId}>
        {expanded ? (
          <RichMarkdown content={markdown} className={markdownClassName} />
        ) : (
          <div className={markdownClassName}>
            <p>{previewText}</p>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        className={buttonClassName}
        aria-expanded={expanded}
        aria-controls={contentId}
      >
        {expanded ? collapseLabel : expandLabel}
      </button>
    </div>
  );
}
