import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { QuietEmpty } from '@/components/empty-state';
import { Sheet } from '@/components/money/sheet';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { apiFetch } from '@/lib/api';
import { usePalette } from '@/lib/use-palette';
import { postDate, readPosts, updateSymbol, type Post, type Update } from '@/lib/whats-new';

type Load = 'loading' | 'failed' | Post[];

const readWhatsNew = async (): Promise<Load> => {
  try {
    const response = await apiFetch('/api/whats-new');
    return (response.ok && readPosts(await response.json())) || 'failed';
  } catch {
    return 'failed';
  }
};

export function WhatsNewPage({ open, onClose }: { open: boolean; onClose: () => void }) {
  const palette = usePalette();
  const [load, setLoad] = useState<Load>('loading');
  const read = () => void readWhatsNew().then(setLoad);
  useEffect(() => {
    if (open) read();
  }, [open]);
  const quiet = (text: string) => <Text style={[styles.quiet, { color: palette.muted }]}>{text}</Text>;
  return (
    <Sheet open={open} title="What’s new" onClose={onClose} onDismissed={() => undefined}>
      {load === 'loading' ? (
        <ActivityIndicator color={palette.accent} accessibilityLabel="Loading" style={styles.wait} />
      ) : load === 'failed' ? (
        <View style={styles.wait}>
          {quiet('Couldn’t load what’s new.')}
          <Button title="Try again" kind="plain" onPress={read} />
        </View>
      ) : load.length ? (
        <Posts posts={load} />
      ) : (
        <View style={styles.wait}><QuietEmpty icon="bolt" text="Nothing new yet" /></View>
      )}
    </Sheet>
  );
}

function Posts({ posts: [latest, ...older] }: { posts: Post[] }) {
  const palette = usePalette();
  const [now] = useState(() => new Date());
  const [lead, ...rest] = latest.updates;
  return (
    <>
      <View style={[styles.latest, { backgroundColor: palette.heroBottom, backgroundImage: `linear-gradient(170deg, ${palette.heroTop} 0%, ${palette.heroBottom} 85%)` }]}>
        <View style={styles.when}>
          <View style={[styles.tag, { backgroundColor: palette.heroInk }]}>
            <Text style={[styles.tagText, { color: palette.heroTop }]}>Latest</Text>
          </View>
          <Text style={[styles.small, { color: palette.heroMuted }]}>{postDate(latest.postedAt, now)}</Text>
        </View>
        <Text accessibilityRole="header" style={[styles.lead, { color: palette.heroInk }]}>
          {lead.heading}
        </Text>
        {lead.line ? <Text style={[styles.leadLine, { color: palette.heroMuted }]}>{lead.line}</Text> : null}
        {rest.length ? (
          <View style={styles.more}>
            <View style={[StyleSheet.absoluteFill, styles.veil, { backgroundColor: palette.heroInk }]} />
            {rest.map((update, index) => (
              <UpdateRow key={index} update={update} hero />
            ))}
          </View>
        ) : null}
      </View>
      {older.length ? (
        <View style={styles.older}>
          <View style={[styles.line, { backgroundColor: palette.lineStrong }]} />
          {older.map((post) => (
            <View key={post.id} style={styles.post}>
              <View style={[styles.dot, { borderColor: palette.accent, backgroundColor: palette.sheet }]} />
              <Text accessibilityRole="header" style={[styles.small, styles.strong, { color: palette.muted }]}>
                {postDate(post.postedAt, now)}
              </Text>
              {post.updates.map((update, index) => (
                <UpdateRow key={index} update={update} />
              ))}
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}

function UpdateRow({ update, hero = false }: { update: Update; hero?: boolean }) {
  const palette = usePalette();
  return (
    <View accessible style={styles.update}>
      <View style={[styles.tile, !hero && { backgroundColor: palette.accentSoft }]}>
        {hero ? <View style={[StyleSheet.absoluteFill, styles.veil, { backgroundColor: palette.heroInk }]} /> : null}
        <SymbolView name={updateSymbol(update.icon)} size={17} tintColor={hero ? palette.heroInk : palette.accent} />
      </View>
      <View style={styles.words}>
        <Text style={[styles.heading, { color: hero ? palette.heroInk : palette.ink }]}>{update.heading}</Text>
        {update.line ? <Text style={[styles.small, { color: hero ? palette.heroMuted : palette.muted }]}>{update.line}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wait: { paddingVertical: 80, gap: 8 },
  quiet: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
  latest: { borderRadius: Corners.card, borderCurve: 'continuous', padding: 20 },
  when: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tag: { borderRadius: Corners.pill, paddingHorizontal: 10, paddingVertical: 4 },
  tagText: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  small: { fontSize: 14, lineHeight: 19 },
  strong: { fontWeight: '600' },
  lead: { fontSize: 24, lineHeight: 30, fontWeight: '700', marginTop: 11 },
  leadLine: { fontSize: 16, lineHeight: 22, marginTop: 6 },
  more: { borderRadius: Corners.card, borderCurve: 'continuous', overflow: 'hidden', padding: 12, gap: 16, marginTop: 16 },
  veil: { opacity: 0.12 },
  older: { gap: 26, marginTop: 6 },
  line: { position: 'absolute', left: 5, top: 10, bottom: 0, width: 2, borderRadius: 1 },
  post: { paddingLeft: 24, gap: 14 },
  dot: { position: 'absolute', left: 0, top: 4, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  update: { flexDirection: 'row', gap: 12 },
  tile: { width: 36, height: 36, borderRadius: Corners.pill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 2 },
  heading: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
});
