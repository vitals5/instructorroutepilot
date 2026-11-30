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

interface SubListBlock {
  ordered: boolean;
  start: number;
  items: string[];
}

interface TopListItem {
  text: string;
  continuations: string[];
  subLists: SubListBlock[];
}

interface TopListBlock {
  ordered: boolean;
  start: number;
  items: TopListItem[];
}

export const LegalMarkdown: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let currentList: TopListBlock | null = null;
  let blockKey = 0;

  const flushList = () => {
    if (!currentList || currentList.items.length === 0) {
      currentList = null;
      return;
    }
    blockKey += 1;
    const list = currentList;
    currentList = null;

    const listBody = list.items.map((item, idx) => (
      <li key={idx} className="space-y-1">
        <span>{renderInlineMarkdown(item.text)}</span>
        {item.continuations.map((cont, cIdx) => (
          <p key={`c-${cIdx}`} className="text-sm leading-relaxed text-slate-700">
            {renderInlineMarkdown(cont)}
          </p>
        ))}
        {item.subLists.map((sub, sIdx) =>
          sub.ordered ? (
            <ol
              key={`sl-${sIdx}`}
              start={sub.start}
              className="mt-1 list-decimal space-y-1 pl-5 text-sm text-slate-700"
            >
              {sub.items.map((subItem, siIdx) => (
                <li key={siIdx}>{renderInlineMarkdown(subItem)}</li>
              ))}
            </ol>
          ) : (
            <ul
              key={`sl-${sIdx}`}
              className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700"
            >
              {sub.items.map((subItem, siIdx) => (
                <li key={siIdx}>{renderInlineMarkdown(subItem)}</li>
              ))}
            </ul>
          ),
        )}
      </li>
    ));

    if (list.ordered) {
      elements.push(
        <ol
          key={`ol-${blockKey}`}
          start={list.start}
          className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700"
        >
          {listBody}
        </ol>,
      );
    } else {
      elements.push(
        <ul key={`ul-${blockKey}`} className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
          {listBody}
        </ul>,
      );
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const leadingSpacesMatch = /^(\s*)/.exec(rawLine);
    const indent = leadingSpacesMatch ? leadingSpacesMatch[1].length : 0;

    if (trimmed === '---' || trimmed === '***') {
      flushList();
      blockKey += 1;
      elements.push(<hr key={`hr-${blockKey}`} className="my-3 border-slate-200" />);
      continue;
    }

    if (trimmed.startsWith('### ')) {
      flushList();
      blockKey += 1;
      elements.push(
        <h3 key={`h3-${blockKey}`} className="pt-2 text-sm font-semibold text-slate-900">
          {renderInlineMarkdown(trimmed.slice(4))}
        </h3>,
      );
      continue;
    }

    if (trimmed.startsWith('## ')) {
      flushList();
      blockKey += 1;
      elements.push(
        <h2
          key={`h2-${blockKey}`}
          className="border-b border-slate-100 pb-1 pt-3 text-base font-bold text-slate-900"
        >
          {renderInlineMarkdown(trimmed.slice(3))}
        </h2>,
      );
      continue;
    }

    if (trimmed.startsWith('# ')) {
      flushList();
      blockKey += 1;
      elements.push(
        <h1 key={`h1-${blockKey}`} className="text-lg font-bold text-slate-900">
          {renderInlineMarkdown(trimmed.slice(2))}
        </h1>,
      );
      continue;
    }

    const unorderedMatch = /^[-*]\s+(.*)$/.exec(trimmed);
    const orderedMatch = /^(\d+)\.\s+(.*)$/.exec(trimmed);

    if (indent >= 2 && currentList && currentList.items.length > 0) {
      const lastItem = currentList.items[currentList.items.length - 1];
      if (unorderedMatch) {
        const prevSub = lastItem.subLists[lastItem.subLists.length - 1];
        if (prevSub && !prevSub.ordered) {
          prevSub.items.push(unorderedMatch[1]);
        } else {
          lastItem.subLists.push({ ordered: false, start: 1, items: [unorderedMatch[1]] });
        }
        continue;
      }
      if (orderedMatch) {
        const num = Number(orderedMatch[1]);
        const prevSub = lastItem.subLists[lastItem.subLists.length - 1];
        if (prevSub && prevSub.ordered) {
          prevSub.items.push(orderedMatch[2]);
        } else {
          lastItem.subLists.push({ ordered: true, start: num, items: [orderedMatch[2]] });
        }
        continue;
      }
      lastItem.continuations.push(trimmed);
      continue;
    }

    if (unorderedMatch) {
      if (currentList && currentList.ordered) flushList();
      if (!currentList) {
        currentList = { ordered: false, start: 1, items: [] };
      }
      currentList.items.push({ text: unorderedMatch[1], continuations: [], subLists: [] });
      continue;
    }

    if (orderedMatch) {
      const num = Number(orderedMatch[1]);
      if (currentList && !currentList.ordered) flushList();
      if (!currentList) {
        currentList = { ordered: true, start: num, items: [] };
      }
      currentList.items.push({ text: orderedMatch[2], continuations: [], subLists: [] });
      continue;
    }

    flushList();
    blockKey += 1;
    elements.push(
      <p key={`p-${blockKey}`} className="text-sm leading-relaxed text-slate-700">
        {renderInlineMarkdown(trimmed)}
      </p>,
    );
  }

  flushList();

  return <div className="space-y-2">{elements}</div>;
};
