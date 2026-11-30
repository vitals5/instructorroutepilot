import React from 'react';

function isSafeExternalUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:')
  );
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    keyIdx += 1;

    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={keyIdx} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={keyIdx} className="italic text-slate-700">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={keyIdx}
          className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-800"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch && isSafeExternalUrl(linkMatch[2])) {
        nodes.push(
          <a
            key={keyIdx}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-teal-700 underline hover:text-teal-900"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export const LegalMarkdown: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let listItems: string[] = [];
  let listOrdered = false;
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    blockKey += 1;
    const items = listItems;
    listItems = [];
    if (listOrdered) {
      elements.push(
        <ol key={`ol-${blockKey}`} className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>,
      );
    } else {
      elements.push(
        <ul key={`ul-${blockKey}`} className="list-disc space-y-1 pl-5 text-sm text-slate-700">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>,
      );
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    if (line === '---' || line === '***') {
      flushList();
      blockKey += 1;
      elements.push(<hr key={`hr-${blockKey}`} className="my-3 border-slate-200" />);
      continue;
    }

    if (line.startsWith('### ')) {
      flushList();
      blockKey += 1;
      elements.push(
        <h3 key={`h3-${blockKey}`} className="pt-2 text-sm font-semibold text-slate-900">
          {renderInlineMarkdown(line.slice(4))}
        </h3>,
      );
      continue;
    }

    if (line.startsWith('## ')) {
      flushList();
      blockKey += 1;
      elements.push(
        <h2
          key={`h2-${blockKey}`}
          className="border-b border-slate-100 pb-1 pt-3 text-base font-bold text-slate-900"
        >
          {renderInlineMarkdown(line.slice(3))}
        </h2>,
      );
      continue;
    }

    if (line.startsWith('# ')) {
      flushList();
      blockKey += 1;
      elements.push(
        <h1 key={`h1-${blockKey}`} className="text-lg font-bold text-slate-900">
          {renderInlineMarkdown(line.slice(2))}
        </h1>,
      );
      continue;
    }

    const unorderedMatch = /^[-*]\s+(.*)$/.exec(line);
    if (unorderedMatch) {
      if (listItems.length > 0 && listOrdered) flushList();
      listOrdered = false;
      listItems.push(unorderedMatch[1]);
      continue;
    }

    const orderedMatch = /^\d+\.\s+(.*)$/.exec(line);
    if (orderedMatch) {
      if (listItems.length > 0 && !listOrdered) flushList();
      listOrdered = true;
      listItems.push(orderedMatch[1]);
      continue;
    }

    flushList();
    blockKey += 1;
    elements.push(
      <p key={`p-${blockKey}`} className="text-sm leading-relaxed text-slate-700">
        {renderInlineMarkdown(line)}
      </p>,
    );
  }

  flushList();

  return <div className="space-y-2">{elements}</div>;
};
