import type { ReactNode } from 'react';

/**
 * Renders the help-centre subset of Markdown as React elements (never raw HTML, so it's safe by construction):
 * blank-line paragraphs, "- " bullets, "1. " steps, **bold** and [links](https://…). Anything else is plain text.
 */
export function Markdown({ source, className = '' }: { source: string; className?: string }) {
  return <div className={`md ${className}`}>{blocks(source)}</div>;
}

type Block = { kind: 'p' | 'ul' | 'ol'; lines: string[] };

function blocks(src: string): ReactNode[] {
  const out: Block[] = [];
  let cur: Block | null = null;
  for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      cur = null;
      continue;
    }
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    const step = /^\d+[.)]\s+(.*)$/.exec(line);
    const kind: Block['kind'] = bullet ? 'ul' : step ? 'ol' : 'p';
    const text = bullet?.[1] ?? step?.[1] ?? line;
    if (!cur || cur.kind !== kind) {
      cur = { kind, lines: [] };
      out.push(cur);
    }
    cur.lines.push(text);
  }
  return out.map((b, i) => {
    if (b.kind === 'p') return <p key={i}>{inline(b.lines.join(' '), `${i}`)}</p>;
    const items = b.lines.map((l, j) => <li key={j}>{inline(l, `${i}.${j}`)}</li>);
    return b.kind === 'ul' ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>;
  });
}

const TOKEN = /\*\*(.+?)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+|\/[^\s)]*)\)/g;

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(<strong key={`${key}-${n++}`}>{m[1]}</strong>);
    else
      out.push(
        <a key={`${key}-${n++}`} href={m[3]} target={m[3]!.startsWith('/') ? undefined : '_blank'} rel="noreferrer noopener">
          {m[2]}
        </a>,
      );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
