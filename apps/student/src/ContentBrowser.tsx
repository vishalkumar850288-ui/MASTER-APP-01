import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { InstallationCredentials, ContentItem, loadProtectedContent } from './lib/masterApi';

type Level = 'subjects' | 'chapters' | 'topics' | 'classes';
type Frame = { title: string; level: Level; parentId: string; items: ContentItem[] };

type Props = {
  batchId: string;
  platformId: string;
  credentials: InstallationCredentials | null;
  colors: { card: string; text: string; muted: string; border: string; blue: string };
};

const nextLevel: Record<Level, Level | null> = {
  subjects: 'chapters',
  chapters: 'topics',
  topics: 'classes',
  classes: null,
};

const parentKey: Record<Level, 'batch_id' | 'subject_id' | 'chapter_id' | 'topic_id'> = {
  subjects: 'batch_id',
  chapters: 'subject_id',
  topics: 'chapter_id',
  classes: 'topic_id',
};

export default function ContentBrowser({ batchId, platformId, credentials, colors }: Props) {
  const [level, setLevel] = useState<Level>('subjects');
  const [parentId, setParentId] = useState(batchId);
  const [items, setItems] = useState<ContentItem[]>([]);
  const [history, setHistory] = useState<Frame[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!credentials) {
      setError('Secure device registration is still starting. Please wait a moment.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    loadProtectedContent(credentials, platformId, 'subjects', { batch_id: batchId })
      .then(result => { if (active) setItems(result.items ?? []); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Could not load subjects.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [batchId, platformId, credentials]);

  const openItem = async (item: ContentItem) => {
    const target = nextLevel[level];
    if (!target || !credentials) return;
    setLoading(true);
    setError('');
    try {
      const parent = { [parentKey[target]]: item.id } as {
        batch_id?: string; subject_id?: string; chapter_id?: string; topic_id?: string;
      };
      const result = await loadProtectedContent(credentials, platformId, target, parent);
      setHistory(old => [...old, { title: level[0].toUpperCase() + level.slice(1), level, parentId, items }]);
      setLevel(target);
      setParentId(item.id);
      setItems(result.items ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load content.');
    } finally {
      setLoading(false);
    }
  };

  const goBack = () => {
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory(old => old.slice(0, -1));
    setLevel(previous.level);
    setParentId(previous.parentId);
    setItems(previous.items);
    setError('');
  };

  const heading = level[0].toUpperCase() + level.slice(1);
  return (
    <View style={{ flex: 1, marginTop: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
        {history.length > 0 ? <TouchableOpacity onPress={goBack} style={{ paddingRight: 14, paddingVertical: 8 }}><Text style={{ color: colors.blue, fontWeight: '800' }}>‹ Back</Text></TouchableOpacity> : null}
        <Text style={{ color: colors.text, fontSize: 17, fontWeight: '900' }}>{heading}</Text>
      </View>
      {loading ? <ActivityIndicator color={colors.blue} style={{ marginVertical: 25 }} /> : null}
      {!!error ? <View style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 14, padding: 14 }}><Text style={{ color: colors.muted, fontSize: 12 }}>{error}</Text></View> : null}
      {!loading && !error && items.length === 0 ? <Text style={{ color: colors.muted, fontSize: 12, paddingVertical: 18 }}>No {heading.toLowerCase()} published yet.</Text> : null}
      <ScrollView keyboardShouldPersistTaps="handled">
        {items.map(item => (
          <TouchableOpacity key={item.id} activeOpacity={0.85} onPress={() => openItem(item)} disabled={!nextLevel[level]} style={{ minHeight: 60, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 14, paddingHorizontal: 14, marginBottom: 9, flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: colors.blue + '18', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: colors.blue, fontWeight: '900' }}>{level === 'classes' ? '▶' : '▤'}</Text></View>
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', flex: 1, marginLeft: 11 }}>{item.title}</Text>
            {nextLevel[level] ? <Text style={{ color: colors.muted, fontSize: 18 }}>›</Text> : null}
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}
