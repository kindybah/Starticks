import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/**
 * Tiny, safe Markdown subset for help articles: blank-line paragraphs, "- " bullets, "1. " steps,
 * **bold** and [links](https://…). Everything becomes React elements (text is escaped by React), so
 * there's no HTML injection. Only https/http, mailto and same-site "/" links are kept; anything else
 * renders as plain text.
 */
export function Markdown({ source, className }: { source: string; className?: string }) {
  return <div className={className ?? 'md'}>{blocks(source)}</div>;
}

type Line = { kind: 'ul' | 'ol' | 'p'; text: string };

function classify(raw: string): Line {
  const ul = /^\s*[-*]\s+(.*)$/.exec(raw);
  if (ul) return { kind: 'ul', text: ul[1]! };
  const ol = /^\s*\d+[.)]\s+(.*)$/.exec(raw);
  if (ol) return { kind: 'ol', text: ol[1]! };
  return { kind: 'p', text: raw.trim() };
}

function blocks(src: string): ReactNode[] {
  const out: ReactNode[] = [];
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  let group: Line[] = [];
  let key = 0;
  const flush = () => {
    if (!group.length) return;
    const kind = group[0]!.kind;
    const k = key++;
    if (kind === 'p')
      out.push(
        <p key={k}>
          {group.map((l, i) => (
            <span key={i}>
              {i > 0 && <br />}
              {inline(l.text)}
            </span>
          ))}
        </p>,
      );
    else {
      const items = group.map((l, i) => <li key={i}>{inline(l.text)}</li>);
      out.push(kind === 'ul' ? <ul key={k}>{items}</ul> : <ol key={k}>{items}</ol>);
    }
    group = [];
  };
  for (const raw of lines) {
    if (!raw.trim()) {
      flush();
      continue;
    }
    const line = classify(raw);
    if (group.length && group[0]!.kind !== line.kind) flush();
    group.push(line);
  }
  flush();
  return out;
}

const SAFE_URL = /^(https?:\/\/|mailto:|\/(?!\/))/i;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  // **bold** or [label](url)
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(<strong key={k++}>{inline(m[1])}</strong>);
    else {
      const label = m[2]!;
      const url = m[3]!;
      if (!SAFE_URL.test(url)) out.push(label);
      else if (url.startsWith('/'))
        out.push(
          <Link key={k++} to={url}>
            {label}
          </Link>,
        );
      else
        out.push(
          <a key={k++} href={url} target="_blank" rel="noopener noreferrer nofollow">
            {label}
          </a>,
        );
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Plain-text excerpt (markup stripped) for search results and cards. */
export function excerpt(src: string, n = 140): string {
  const t = src
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*([-*]|\d+[.)])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, '')}…` : t;
}
