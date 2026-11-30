import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/**
 * Tiny, safe Markdown for help articles: blank-line paragraphs, "- " bullets, "1. " steps, "## " headings,
 * **bold** and [links](https://…). Everything renders as React text nodes, so raw HTML in an article is shown
 * as text, never injected.
 */
export function Markdown({ source, className }: { source: string; className?: string }) {
  return <div className={className ?? 'md'}>{blocks(source)}</div>;
}

type Block = { kind: 'p' | 'ul' | 'ol' | 'h'; lines: string[]; level?: number };

function parse(src: string): Block[] {
  const out: Block[] = [];
  let cur: Block | null = null;
  const flush = () => {
    if (cur) out.push(cur);
    cur = null;
  };
  for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flush();
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    const ul = /^\s*[-*]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (h) {
      flush();
      out.push({ kind: 'h', lines: [h[2]!], level: h[1]!.length });
    } else if (ul) {
      if ((cur as Block | null)?.kind !== 'ul') flush();
      cur ??= { kind: 'ul', lines: [] };
      cur.lines.push(ul[1]!);
    } else if (ol) {
      if ((cur as Block | null)?.kind !== 'ol') flush();
      cur ??= { kind: 'ol', lines: [] };
      cur.lines.push(ol[1]!);
    } else if (cur && (cur.kind === 'ul' || cur.kind === 'ol') && /^\s{2,}/.test(raw)) {
      // Indented continuation of the previous list item.
      cur.lines[cur.lines.length - 1] += ` ${line.trim()}`;
    } else {
      if ((cur as Block | null)?.kind !== 'p') flush();
      cur ??= { kind: 'p', lines: [] };
      cur.lines.push(line.trim());
    }
  }
  flush();
  return out;
}

function blocks(src: string): ReactNode[] {
  return parse(src).map((b, i) => {
    if (b.kind === 'h') return b.level! <= 2 ? <h2 key={i}>{inline(b.lines[0]!)}</h2> : <h3 key={i}>{inline(b.lines[0]!)}</h3>;
    if (b.kind === 'ul')
      return (
        <ul key={i}>
          {b.lines.map((l, j) => (
            <li key={j}>{inline(l)}</li>
          ))}
        </ul>
      );
    if (b.kind === 'ol')
      return (
        <ol key={i}>
          {b.lines.map((l, j) => (
            <li key={j}>{inline(l)}</li>
          ))}
        </ol>
      );
    return <p key={i}>{inline(b.lines.join(' '))}</p>;
  });
}

/** Only http(s), mailto and site-relative links are allowed (no javascript: or data: URLs). */
export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^\/(?!\/)/.test(h)) return h;
  if (/^(https?:\/\/|mailto:)/i.test(h)) {
    try {
      return new URL(h).href;
    } catch {
      return null;
    }
  }
  return null;
}

const TOKEN = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/;

function inline(text: string, depth = 0): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  const re = new RegExp(TOKEN.source, 'g');
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${depth}-${m.index}`;
    if (m[1] !== undefined) out.push(<strong key={key}>{depth < 2 ? inline(m[1], depth + 1) : m[1]}</strong>);
    else {
      const href = safeHref(m[3]!);
      const label = depth < 2 ? inline(m[2]!, depth + 1) : m[2];
      if (!href) out.push(<span key={key}>{label}</span>);
      else if (href.startsWith('/'))
        out.push(
          <Link key={key} to={href}>
            {label}
          </Link>,
        );
      else
        out.push(
          <a key={key} href={href} target="_blank" rel="noopener noreferrer">
            {label}
          </a>,
        );
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Plain-text excerpt for article cards. */
export function excerpt(src: string, max = 140): string {
  const t = src
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,4}|[-*]|\d+[.)])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, '')}…` : t;
}
