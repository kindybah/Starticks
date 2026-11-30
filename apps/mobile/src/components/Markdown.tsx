import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Fragment, type ReactNode } from 'react';
import { Linking, View } from 'react-native';
import { colors, fonts, space } from '../lib/theme';
import { Text } from './ui';

type Block = { kind: 'p'; text: string } | { kind: 'ul'; items: string[] } | { kind: 'ol'; items: string[] } | { kind: 'h'; text: string };

/** Splits simple Markdown into blocks: blank-line paragraphs, "- " bullets, "1. " steps and "## " headings. */
export function parseBlocks(src: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: 'p', text: para.join(' ') });
    para = [];
  };
  for (const raw of src.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const step = /^\d+[.)]\s+(.*)$/.exec(line);
    const head = /^#{1,4}\s+(.*)$/.exec(line);
    if (bullet || step) {
      flush();
      const kind = bullet ? 'ul' : 'ol';
      const last = out[out.length - 1];
      const text = (bullet ?? step)![1]!;
      if (last && last.kind === kind) last.items.push(text);
      else out.push({ kind, items: [text] } as Block);
    } else if (head) {
      flush();
      out.push({ kind: 'h', text: head[1]! });
    } else para.push(line);
  }
  flush();
  return out;
}

function openLink(href: string) {
  if (href.startsWith('/')) {
    if (href.startsWith('/help/')) return router.push(`/help/${href.slice(6)}`);
    if (href.startsWith('/support')) return router.push('/support');
    if (href.startsWith('/tickets')) return router.push('/tickets');
  }
  if (/^https?:\/\//.test(href)) return void WebBrowser.openBrowserAsync(href).catch(() => Linking.openURL(href));
  void Linking.openURL(href).catch(() => {});
}

/** Inline: **bold** and [label](url). */
function inline(text: string, key: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1] !== undefined)
      parts.push(
        <Text key={`${key}-b${i++}`} style={{ fontFamily: fonts.bold }}>
          {m[1]}
        </Text>,
      );
    else {
      const href = m[3]!;
      parts.push(
        <Text key={`${key}-a${i++}`} accessibilityRole="link" onPress={() => openLink(href)} color={colors.tealInk} style={{ fontFamily: fonts.bold, textDecorationLine: 'underline' }}>
          {m[2]}
        </Text>,
      );
    }
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function Markdown({ source }: { source: string }) {
  const blocks = parseBlocks(source);
  return (
    <View style={{ gap: space(4) }}>
      {blocks.map((b, bi) => {
        const key = `b${bi}`;
        if (b.kind === 'h')
          return (
            <Text key={key} variant="h3" accessibilityRole="header">
              {inline(b.text, key)}
            </Text>
          );
        if (b.kind === 'p')
          return (
            <Text key={key} color={colors.ink2} style={{ fontSize: 16, lineHeight: 25 }}>
              {inline(b.text, key)}
            </Text>
          );
        return (
          <View key={key} style={{ gap: space(3) }}>
            {b.items.map((it, ii) => (
              <View key={`${key}-${ii}`} style={{ flexDirection: 'row', gap: space(3), alignItems: 'flex-start' }}>
                {b.kind === 'ol' ? (
                  <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center', marginTop: 0 }}>
                    <Text variant="smallBold">{ii + 1}</Text>
                  </View>
                ) : (
                  <View style={{ width: 26, alignItems: 'center', paddingTop: 9 }}>
                    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.teal }} />
                  </View>
                )}
                <Text color={colors.ink2} style={{ flex: 1, fontSize: 16, lineHeight: 25 }}>
                  <Fragment>{inline(it, `${key}-${ii}`)}</Fragment>
                </Text>
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}
