import React, { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ClassVideoPlayer from './ClassVideoPlayer';
import { WebView } from 'react-native-webview';
import { ActivityIndicator, Alert, BackHandler, Image, Modal, Platform, RefreshControl, ScrollView, Text, ToastAndroid, TouchableOpacity, View } from 'react-native';
import {
  InstallationCredentials,
  ContentItem,
  loadProtectedContent,
  refreshProtectedMedia,
  loadHtmlBatch,
} from './lib/masterApi';

type Level = 'subjects' | 'chapters' | 'topics' | 'classes' | 'folder';
type Frame = { title: string; level: Level; parentId: string; items: ContentItem[] };
type ClassResources = { pdfs: ContentItem[]; quizzes: ContentItem[]; extras: ContentItem[] };

type Props = {
  batchId: string;
  htmlBatch?: boolean;
  credentials: InstallationCredentials | null;
  colors: { card: string; text: string; muted: string; border: string; blue: string };
  onExit: () => void;
  onDownloadComplete?: () => void;
};

const nextLevel: Record<Level, Level | null> = {
  subjects: 'chapters',
  chapters: 'topics',
  topics: 'classes',
  classes: null,
  folder: null,
};

function sortContentItems(items: ContentItem[], byVideoOrder = false) {
  if (!byVideoOrder) return items;
  return [...items].sort((a, b) => Number(a.sort_order ?? a.series_no ?? 0) - Number(b.sort_order ?? b.series_no ?? 0));
}
function contentParentType(level: Level): string {
  return level === 'subjects' ? 'batch' : level === 'chapters' ? 'subject' : level === 'topics' ? 'chapter' : level === 'classes' ? 'topic' : 'folder';
}

const HTML_VIDEO_CAPTURE_SCRIPT = `(function(){if(window.__masterMediaCaptureInstalled)return true;window.__masterMediaCaptureInstalled=true;const send=(type,url,title)=>{try{if(!url||!/^https?:/i.test(url))return;window.ReactNativeWebView.postMessage(JSON.stringify({type,url,title:title||document.title||'HTML Batch Media'}));}catch(e){}};const mediaUrl=v=>v.currentSrc||v.src||(v.querySelector('source')||{}).src||'';const scan=()=>{document.querySelectorAll('video').forEach(v=>{if(!v.dataset.masterCapture){v.dataset.masterCapture='1';v.addEventListener('play',()=>send('MASTER_VIDEO_SOURCE',mediaUrl(v),v.getAttribute('title')||v.getAttribute('aria-label')||document.title),true);v.addEventListener('loadedmetadata',()=>send('MASTER_VIDEO_SOURCE',mediaUrl(v),v.getAttribute('title')||document.title),{once:true});}const u=mediaUrl(v);if(u)send('MASTER_VIDEO_SOURCE',u,v.getAttribute('title')||document.title);});};document.addEventListener('click',e=>{const a=e.target&&e.target.closest?e.target.closest('a[href]'):null;if(!a)return;const u=a.href;if(/\\.pdf(?:$|[?#])/i.test(u)){e.preventDefault();e.stopPropagation();send('MASTER_PDF_SOURCE',u,a.textContent||document.title);return;}if(/\\.(mp4|m4v|mov|webm|m3u8)(?:$|[?#])/i.test(u)){e.preventDefault();send('MASTER_VIDEO_SOURCE',u,a.textContent||document.title);}},true);new MutationObserver(scan).observe(document.documentElement,{childList:true,subtree:true,attributes:true});scan();return true;})();`;

export default function ContentBrowser({ batchId, htmlBatch = false, credentials, colors, onExit, onDownloadComplete }: Props) {
  const [level, setLevel] = useState<Level>('subjects');
  const [parentId, setParentId] = useState(batchId);
  const [items, setItems] = useState<ContentItem[]>([]);
  const [completedIds, setCompletedIds] = useState<string[]>([]);
  const [completionBusy, setCompletionBusy] = useState(false);
  const [history, setHistory] = useState<Frame[]>([]);
  const [selectedClass, setSelectedClass] = useState<ContentItem | null>(null);
  const [nextClass, setNextClass] = useState<ContentItem | null>(null);
  const [resources, setResources] = useState<ClassResources>({ pdfs: [], quizzes: [], extras: [] });
  const [loading, setLoading] = useState(false);
  const [openingMedia, setOpeningMedia] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [resourceUrl, setResourceUrl] = useState('');
  const [resourceHtml, setResourceHtml] = useState('');
  const [resourceTitle, setResourceTitle] = useState('');
  const [resourceKind, setResourceKind] = useState<'pdf' | 'quiz' | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [htmlUrl, setHtmlUrl] = useState('');
  const [htmlMarkup, setHtmlMarkup] = useState('');
  const [htmlLoading, setHtmlLoading] = useState(false);
  const [htmlVideoUrl, setHtmlVideoUrl] = useState('');
  const [htmlVideoCandidate, setHtmlVideoCandidate] = useState('');
  const [htmlVideoTitle, setHtmlVideoTitle] = useState('');
  const completedStorageKey = 'master.video.completed.v1';
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(completedStorageKey).then(raw => {
      const parsed: unknown = JSON.parse(raw || '[]');
      if (active && Array.isArray(parsed)) setCompletedIds(parsed.filter((id): id is string => typeof id === 'string'));
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (selectedClass) return;
    AsyncStorage.getItem(completedStorageKey).then(raw => {
      const parsed: unknown = JSON.parse(raw || '[]');
      if (Array.isArray(parsed)) setCompletedIds(parsed.filter((id): id is string => typeof id === 'string'));
    }).catch(() => undefined);
  }, [selectedClass]);
  const saveCompletedIds = async (ids: string[]) => {
    const next = [...new Set(ids)];
    setCompletedIds(next);
    await AsyncStorage.setItem(completedStorageKey, JSON.stringify(next));
  };
  const collectDescendantVideos = async (parentType: string, parentIdValue: string, visited = new Set<string>()): Promise<string[]> => {
    if (!credentials || visited.has(parentType + ':' + parentIdValue)) return [];
    visited.add(parentType + ':' + parentIdValue);
    const result = await loadProtectedContent(credentials, batchId, 'children', { parent_type: parentType, parent_id: parentIdValue });
    const ids: string[] = [];
    for (const child of result.items ?? []) {
      if (child.node_type === 'video') ids.push(child.id);
      else if (['subject', 'chapter', 'topic', 'folder'].includes(String(child.node_type))) {
        ids.push(...await collectDescendantVideos(String(child.node_type), child.id, visited));
      }
    }
    return ids;
  };
  const markItemCompleted = async (item: ContentItem) => {
    if (completionBusy) return;
    setCompletionBusy(true);
    try {
      const ids = item.node_type === 'video' ? [item.id] : await collectDescendantVideos(String(item.node_type), item.id);
      if (ids.length) await saveCompletedIds([...completedIds, ...ids]);
      else Alert.alert('No videos found', 'There are no videos inside this item yet.');
    } catch (reason) {
      Alert.alert('Could not save completion', reason instanceof Error ? reason.message : 'Please try again.');
    } finally { setCompletionBusy(false); }
  };
  const markCurrentContainerCompleted = async () => {
    if (completionBusy) return;
    setCompletionBusy(true);
    try {
      const ids = await collectDescendantVideos(contentParentType(level), parentId);
      if (ids.length) await saveCompletedIds([...completedIds, ...ids]);
      else Alert.alert('No videos found', 'This batch does not contain any videos yet.');
    } catch (reason) {
      Alert.alert('Could not save completion', reason instanceof Error ? reason.message : 'Please try again.');
    } finally { setCompletionBusy(false); }
  };

  const lastHtmlBackPress = useRef(0);
  const lastResourceBackPress = useRef(0);

  const refreshCurrent = async () => {
    if (!credentials) return;
    setRefreshing(true);
    try {
      if (selectedClass) {
        const result = await loadProtectedContent(credentials, batchId, 'children', { parent_type: 'video', parent_id: selectedClass.id });
        setResources({ pdfs: (result.items ?? []).filter(x => x.node_type === 'pdf'), quizzes: (result.items ?? []).filter(x => x.node_type === 'quiz'), extras: (result.items ?? []).filter(x => x.node_type !== 'pdf' && x.node_type !== 'quiz') });
      } else {
        const result = await loadProtectedContent(credentials, batchId, 'children', { parent_type: contentParentType(level), parent_id: parentId });
        setItems(sortContentItems(result.items ?? [], true));
      }
      setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not refresh content.'); }
    finally { setRefreshing(false); }
  };

  useEffect(() => {
    if (!credentials) {
      setError('Secure device registration is still starting. Please wait a moment.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setHtmlUrl(''); setHtmlMarkup(''); setHtmlVideoUrl(''); setHtmlVideoCandidate(''); setHtmlVideoTitle('');
    if (htmlBatch) {
      setHtmlLoading(true);
      loadHtmlBatch(credentials, batchId)
        .then(async url => {
          const response = await fetch(url);
          if (!response.ok) throw new Error(`HTML batch could not be loaded (HTTP ${response.status}).`);
          const markup = await response.text();
          if (!markup.trim()) throw new Error('This HTML batch is empty.');
          if (active) { setHtmlUrl(url); setHtmlMarkup(markup); }
        })
        .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Could not load HTML batch.'); })
        .finally(() => { if (active) { setHtmlLoading(false); setLoading(false); } });
      return () => { active = false; };
    }
    loadProtectedContent(credentials, batchId, 'children', { parent_type: 'batch', parent_id: batchId })
      .then(result => { if (active) setItems(result.items ?? []); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Could not load subjects.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [batchId, credentials, htmlBatch]);

  const openItem = async (item: ContentItem) => {
    if (!credentials) return;
    const nodeType = String(item.node_type ?? '');
    if (nodeType === 'video') {
      setLoading(true); setError('');
      try {
        const result = await loadProtectedContent(credentials, batchId, 'children', { parent_type: 'video', parent_id: item.id });
        setSelectedClass(item);
        const siblingVideos = items.filter(entry => entry.node_type === 'video');
        const index = siblingVideos.findIndex(entry => entry.id === item.id);
        setNextClass(index >= 0 ? siblingVideos[index + 1] ?? null : null);
        setResources({ pdfs: (result.items ?? []).filter(x => x.node_type === 'pdf'), quizzes: (result.items ?? []).filter(x => x.node_type === 'quiz'), extras: (result.items ?? []).filter(x => x.node_type !== 'pdf' && x.node_type !== 'quiz') });
        setVideoUrl('');
      } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load video details.'); }
      finally { setLoading(false); }
      return;
    }
    if (nodeType === 'pdf' || nodeType === 'quiz') {
      await openMedia(nodeType as 'video' | 'pdf' | 'quiz', item.id, item.title);
      return;
    }
    const target: Level | null = nodeType === 'folder' ? 'folder' : nextLevel[level];
    if (!target || !['subject','chapter','topic','folder'].includes(nodeType)) return;
    setLoading(true); setError('');
    try {
      const result = await loadProtectedContent(credentials, batchId, 'children', { parent_type: nodeType, parent_id: item.id });
      setHistory(old => [...old, { title: level[0].toUpperCase() + level.slice(1), level, parentId, items }]);
      setLevel(target); setParentId(item.id); setItems(sortContentItems(result.items ?? [], true));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load content.'); }
    finally { setLoading(false); }
  };

  const openMedia = async (kind: 'video' | 'pdf' | 'quiz', id: string, title: string) => {
    if (!credentials) return;
    setOpeningMedia(id);
    setError('');
    try {
      const result = await refreshProtectedMedia(credentials, batchId, kind, id);
      if (!result.url && !(kind === 'quiz' && result.quiz_html)) throw new Error('This media is not available yet.');
      if (kind === 'video') { if (!result.url) throw new Error('This video is not available yet.'); setVideoUrl(result.url); }
      else {
        setResourceUrl(result.url ?? '');
        setResourceTitle(title);
        if (kind === 'quiz') {
          // Fetch the signed HTML document as markup, then render it in a clean
          // WebView document. Some storage links label .html files as text/plain,
          // which makes WebView display the source instead of rendering it.
          const response = result.url ? await fetch(result.url) : null;
          if (response && !response.ok) throw new Error(`Quiz could not be loaded (HTTP ${response.status}).`);
          const markup = typeof result.quiz_html === 'string' && result.quiz_html ? result.quiz_html : response ? await response.text() : '';
          if (!markup.trim()) throw new Error('This quiz file is empty.');
          setResourceHtml(markup);
        } else {
          setResourceHtml('');
        }
        setResourceKind(kind);
      }
    } catch (reason) {
      Alert.alert(title || 'Unable to open', reason instanceof Error ? reason.message : 'Please try again.');
    } finally {
      setOpeningMedia('');
    }
  };

  const playNextVideo = async () => {
    if (!nextClass || !credentials) return;
    const target = nextClass;
    setOpeningMedia(target.id);
    setError('');
    try {
      const [media, result] = await Promise.all([
        refreshProtectedMedia(credentials, batchId, 'video', target.id),
        loadProtectedContent(credentials, batchId, 'children', { parent_type: 'video', parent_id: target.id }),
      ]);
      if (!media.url) throw new Error('Next video is not available yet.');
      const classIndex = items.findIndex(entry => entry.id === target.id);
      setSelectedClass(target);
      setNextClass(classIndex >= 0 ? items[classIndex + 1] ?? null : null);
      setResources({ pdfs: (result.items ?? []).filter(x => x.node_type === 'pdf'), quizzes: (result.items ?? []).filter(x => x.node_type === 'quiz'), extras: (result.items ?? []).filter(x => x.node_type !== 'pdf' && x.node_type !== 'quiz') });
      setVideoUrl(media.url);
    } catch (reason) {
      Alert.alert('Next video unavailable', reason instanceof Error ? reason.message : 'Please try again.');
    } finally { setOpeningMedia(''); }
  };

  const goBack = useCallback(() => {
    if (htmlVideoUrl) { setHtmlVideoUrl(''); return; }
    if (resourceKind) {
      setResourceUrl('');
      setResourceHtml('');
      setResourceTitle('');
      setResourceKind(null);
      return;
    }
    if (selectedClass) {
      setSelectedClass(null);
      setNextClass(null);
      setVideoUrl('');
      setResources({ pdfs: [], quizzes: [], extras: [] });
      setError('');
      return;
    }
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory(old => old.slice(0, -1));
    setLevel(previous.level);
    setParentId(previous.parentId);
    setItems(previous.items);
    setError('');
  }, [resourceKind, selectedClass, history, htmlVideoUrl, onExit]);

  const requestResourceClose = useCallback(() => {
    const now = Date.now();
    if (now - lastResourceBackPress.current < 2200) {
      lastResourceBackPress.current = 0;
      goBack();
    } else {
      lastResourceBackPress.current = now;
      if (Platform.OS === 'android') ToastAndroid.show('Press Back again to close this page', ToastAndroid.SHORT);
      else Alert.alert('Close page?', 'Press Back again to close this page.');
    }
  }, [goBack]);

  const requestHtmlExit = useCallback(() => {
    const now = Date.now();
    if (now - lastHtmlBackPress.current < 2200) {
      lastHtmlBackPress.current = 0;
      onExit();
    } else {
      lastHtmlBackPress.current = now;
      if (Platform.OS === 'android') ToastAndroid.show('Press Back again to exit this HTML batch', ToastAndroid.SHORT);
      else Alert.alert('Exit HTML batch?', 'Press Back again to exit.');
    }
  }, [onExit]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (resourceKind) { requestResourceClose(); return true; }
      if (selectedClass || htmlVideoUrl || history.length > 0) { goBack(); return true; }
      if (htmlBatch) { requestHtmlExit(); return true; }
      onExit();
      return true;
    });
    return () => subscription.remove();
  }, [resourceKind, selectedClass, htmlVideoUrl, history, goBack, onExit, htmlBatch, requestResourceClose, requestHtmlExit]);

  const heading = selectedClass ? selectedClass.title : level[0].toUpperCase() + level.slice(1);
  const resourceCard = (item: ContentItem, kind?: 'pdf' | 'quiz') => {
    const itemKind = String(kind ?? item.node_type ?? '');
    const icon = itemKind === 'pdf' ? 'PDF' : itemKind === 'quiz' ? '?' : itemKind === 'video' ? '▶' : '▤';
    return (
      <TouchableOpacity
        key={item.id}
        activeOpacity={0.85}
        onPress={() => kind ? openMedia(kind, item.id, item.title) : openItem(item)}
        disabled={openingMedia === item.id}
        style={{ minHeight: 58, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 14, paddingHorizontal: 14, marginBottom: 9, flexDirection: 'row', alignItems: 'center' }}
      >
        <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: colors.blue + '18', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: colors.blue, fontWeight: '900' }}>{icon}</Text>
        </View>
        <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', flex: 1, marginLeft: 11 }}>{item.title}</Text>
        {openingMedia === item.id ? <ActivityIndicator color={colors.blue} /> : <Text style={{ color: colors.muted, fontSize: 18 }}>›</Text>}
      </TouchableOpacity>
    );
  };

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {!htmlBatch ? <View style={{ minHeight: 54, flexDirection: 'row', alignItems: 'center', marginBottom: 12, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
        {history.length > 0 || selectedClass ? (
          <TouchableOpacity onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back in batch" style={{ minWidth: 52, minHeight: 42, justifyContent: 'center', paddingRight: 8 }}>
            <Text style={{ color: colors.blue, fontWeight: '900', fontSize: 14 }}>‹ Back</Text>
          </TouchableOpacity>
        ) : <Image source={require('../assets/master-logo.jpg')} style={{ width: 36, height: 36, flexShrink: 0, marginRight: 10 }} resizeMode="contain" />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, fontWeight: '900' }}>{heading}</Text>
          <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 10, marginTop: 2 }}>MASTER BATCH CONTENT</Text>
        </View>
      </View> : null}

      {loading && !htmlBatch ? <ActivityIndicator color={colors.blue} style={{ marginVertical: 25 }} /> : null}
      {!!error && !htmlBatch ? (
        <View style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 14, padding: 14 }}>
          <Text style={{ color: colors.muted, fontSize: 12 }}>{error}</Text>
        </View>
      ) : null}

      {resourceKind === 'pdf' ? (
        <View style={{ flex: 1, minHeight: 360, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
          {htmlBatch ? <View style={{ minHeight: 56, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}><Image source={require('../assets/master-logo.jpg')} style={{ width: 30, height: 30 }} resizeMode="contain"/><Text style={{ color: colors.text, fontWeight: '900', fontSize: 17, marginLeft: 8 }}>MASTER</Text></View> : null}
          <View style={{ minHeight: 50, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card }}><Text numberOfLines={1} style={{ color: colors.text, fontWeight: '900', flex: 1, minWidth: 0, marginRight: 8 }}>{resourceTitle}</Text><TouchableOpacity onPress={requestResourceClose} accessibilityRole="button" style={{ minWidth: 54, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}><Text style={{ color: colors.blue, fontWeight: '900' }}>Back</Text></TouchableOpacity></View>
          <WebView source={{ uri: resourceUrl }} originWhitelist={['https://*','http://*']} javaScriptEnabled domStorageEnabled allowsFullscreenVideo setSupportMultipleWindows={false} startInLoadingState style={{ flex: 1, backgroundColor: colors.card }} onError={() => Alert.alert('Unable to open PDF', 'This PDF could not be displayed inside MASTER.')} />
        </View>
      ) : htmlBatch ? (
        <View style={{ flex: 1, minHeight: 0, borderRadius: 14, overflow: 'hidden', backgroundColor: '#000' }}>
          <View style={{ minHeight: 58, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}><Image source={require('../assets/master-logo.jpg')} style={{ width: 34, height: 34, flexShrink: 0 }} resizeMode="contain"/><View style={{ flex: 1, minWidth: 0, marginLeft: 9 }}><Text style={{ color: colors.text, fontWeight: '900', fontSize: 16 }}>MASTER</Text><Text style={{ color: colors.muted, fontSize: 9, marginTop: 1 }}>HTML BATCH</Text></View><TouchableOpacity onPress={requestHtmlExit} accessibilityRole="button" accessibilityLabel="Exit HTML batch" style={{ minWidth: 54, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}><Text style={{ color: colors.blue, fontWeight: '900' }}>Back</Text></TouchableOpacity></View>
          {htmlVideoUrl ? (
            <View style={{ flex: 1, minHeight: 0 }}>
              <View style={{ minHeight: 46, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card }}>
                <TouchableOpacity onPress={() => setHtmlVideoUrl('')} style={{ paddingVertical: 8, paddingRight: 14 }}><Text style={{ color: colors.blue, fontWeight: '900' }}>‹ HTML</Text></TouchableOpacity>
                <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '800', flex: 1 }}>{htmlVideoTitle || 'HTML Batch Video'}</Text>
              </View>
              <ScrollView contentContainerStyle={{ padding: 10, paddingBottom: 40 }}>
                <ClassVideoPlayer uri={htmlVideoUrl} title={htmlVideoTitle || 'HTML Batch Video'} colors={colors} headers={{ Referer: htmlUrl, Origin: (() => { try { return new URL(htmlUrl).origin; } catch { return ''; } })() }} resumeKey={batchId + ':html:' + htmlVideoUrl} downloadId={batchId + '-html-' + htmlVideoUrl} onDownloadComplete={onDownloadComplete} />
              </ScrollView>
            </View>
          ) : htmlMarkup ? (
            <View style={{ flex: 1, minHeight: 0 }}>
              <WebView source={{ html: htmlMarkup, baseUrl: htmlUrl }} originWhitelist={['https://*','http://*','file://*','data:*']} javaScriptEnabled domStorageEnabled allowsFullscreenVideo allowsBackForwardNavigationGestures setSupportMultipleWindows={false} injectedJavaScript={HTML_VIDEO_CAPTURE_SCRIPT} injectedJavaScriptForMainFrameOnly={false} onMessage={event => {
                try {
                  const message = JSON.parse(event.nativeEvent.data);
                  if (typeof message.url === 'string' && /^https?:\/\//i.test(message.url)) {
                    if (message.type === 'MASTER_VIDEO_SOURCE') {
                      setHtmlVideoCandidate(message.url);
                      setHtmlVideoTitle(typeof message.title === 'string' ? message.title : 'HTML Batch Video');
                    } else if (message.type === 'MASTER_PDF_SOURCE') {
                      setResourceUrl('https://docs.google.com/gview?embedded=1&url=' + encodeURIComponent(message.url));
                      setResourceTitle(typeof message.title === 'string' ? message.title : 'HTML Batch PDF');
                      setResourceKind('pdf');
                    }
                  }
                } catch { /* Ignore unrelated page messages. */ }
              }} onError={() => setError('This HTML batch could not be opened.')} style={{ flex: 1, backgroundColor: '#000' }} />
              {!!htmlVideoCandidate ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open video in MASTER Player" onPress={() => setHtmlVideoUrl(htmlVideoCandidate)} style={{ position: 'absolute', right: 18, bottom: 26, width: 60, height: 60, borderRadius: 30, backgroundColor: colors.blue, elevation: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF' }}><Text style={{ color: '#fff', fontSize: 24, fontWeight: '900', lineHeight: 28 }}>▶</Text><Text style={{ color: '#fff', fontSize: 8, fontWeight: '900', marginTop: 1 }}>MASTER</Text></TouchableOpacity> : null}
            </View>
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card }}>
              {htmlLoading || !error ? <ActivityIndicator color={colors.blue} /> : null}
              <Text style={{ color: error ? '#D65A5A' : colors.muted, marginTop: 10 }}>{htmlLoading ? 'Loading HTML batch…' : error || 'Preparing HTML batch…'}</Text>
              {!!error ? <TouchableOpacity onPress={() => { setError(''); setHtmlLoading(true); if (credentials) loadHtmlBatch(credentials, batchId).then(async url => { const response = await fetch(url); if (!response.ok) throw new Error(`HTML batch could not be loaded (HTTP ${response.status}).`); const markup = await response.text(); if (!markup.trim()) throw new Error('This HTML batch is empty.'); setHtmlUrl(url); setHtmlMarkup(markup); }).catch(e => setError(e.message)).finally(() => setHtmlLoading(false)); }} style={{ marginTop: 12 }}><Text style={{ color: colors.blue, fontWeight: '800' }}>Retry</Text></TouchableOpacity> : null}
            </View>
          )}
        </View>
      ) : selectedClass ? (
        <ScrollView contentContainerStyle={{ paddingBottom: 110 }} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshCurrent} tintColor={colors.blue} colors={[colors.blue]} />}>
          {videoUrl ? (
            <ClassVideoPlayer uri={videoUrl} title={selectedClass.title} colors={colors} resumeKey={selectedClass.id} downloadId={selectedClass.id} onDownloadComplete={onDownloadComplete} nextTitle={nextClass?.title} onNext={nextClass ? playNextVideo : undefined} />
          ) : (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => openMedia('video', selectedClass.id, selectedClass.title)}
              disabled={openingMedia === selectedClass.id}
              style={{ minHeight: 68, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 16, padding: 15, marginBottom: 18, flexDirection: 'row', alignItems: 'center' }}
            >
              <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: colors.blue + '18', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: colors.blue, fontSize: 18 }}>▶</Text>
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={{ color: colors.text, fontSize: 14, fontWeight: '900' }}>Play Class Video</Text>
                <Text style={{ color: colors.muted, fontSize: 11, marginTop: 3 }}>Secure in-app video player</Text>
              </View>
              {openingMedia === selectedClass.id ? <ActivityIndicator color={colors.blue} /> : <Text style={{ color: colors.muted, fontSize: 18 }}>›</Text>}
            </TouchableOpacity>
          )}          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '900', marginBottom: 10 }}>PDF Notes</Text>
          {resources.pdfs.length ? resources.pdfs.map(item => resourceCard(item, 'pdf')) : (
            <Text style={{ color: colors.muted, fontSize: 12, marginBottom: 18 }}>No PDF notes added yet.</Text>
          )}

          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 10, marginBottom: 10 }}>Quizzes</Text>
          {resources.quizzes.length ? resources.quizzes.map(item => resourceCard(item, 'quiz')) : (
            <Text style={{ color: colors.muted, fontSize: 12, marginBottom: 18 }}>No quizzes added yet.</Text>
          )}
          {resources.extras.length ? <><Text style={{ color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 10, marginBottom: 10 }}>More Parts</Text>{resources.extras.map(item => resourceCard(item))}</> : null}
        </ScrollView>
      ) : (
        <>
          {!loading && !error && items.length === 0 ? (
            <Text style={{ color: colors.muted, fontSize: 12, paddingVertical: 18 }}>No {level.toLowerCase()} published yet.</Text>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, paddingHorizontal: 2 }}>
            <Text style={{ color: colors.muted, fontSize: 11 }}>{completedIds.length} completion marks saved on this device</Text>
            <TouchableOpacity disabled={completionBusy} onPress={() => { void markCurrentContainerCompleted(); }} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.blue + '18', borderWidth: 1, borderColor: colors.blue + '55' }}>
              <Text style={{ color: colors.blue, fontSize: 11, fontWeight: '900' }}>{completionBusy ? 'Saving…' : `Complete ${level === 'subjects' ? 'Batch' : level === 'chapters' ? 'Subject' : level === 'topics' ? 'Chapter' : level === 'classes' ? 'Topic' : 'Folder'} ✓`}</Text>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 110 }} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshCurrent} tintColor={colors.blue} colors={[colors.blue]} />}>
            {items.map(item => (
              <TouchableOpacity
                key={item.id}
                activeOpacity={0.85}
                onPress={() => openItem(item)}
                style={{ minHeight: 60, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 14, paddingHorizontal: 14, marginBottom: 9, flexDirection: 'row', alignItems: 'center' }}
              >
                <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: colors.blue + '18', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: colors.blue, fontWeight: '900' }}>{item.node_type === 'video' ? '▶' : item.node_type === 'pdf' ? 'PDF' : item.node_type === 'quiz' ? '?' : '▤'}</Text>
                </View>
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', flex: 1, marginLeft: 11 }}>{item.title}</Text>
                <TouchableOpacity disabled={completionBusy} onPress={() => { void markItemCompleted(item); }} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 10, backgroundColor: completedIds.includes(item.id) ? '#159B9140' : colors.blue + '15', marginLeft: 6 }}>
                  <Text style={{ color: completedIds.includes(item.id) ? '#159B91' : colors.blue, fontSize: 10, fontWeight: '900' }}>{completedIds.includes(item.id) ? '✓ Done' : 'Complete'}</Text>
                </TouchableOpacity>
                <Text style={{ color: colors.muted, fontSize: 18, marginLeft: 5 }}>›</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </>
      )}
      <Modal visible={resourceKind === 'quiz'} animationType="fade" onRequestClose={requestResourceClose} supportedOrientations={['portrait', 'landscape']} statusBarTranslucent>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <View style={{ minHeight: 56, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card }}><Image source={require('../assets/master-logo.jpg')} style={{ width: 30, height: 30 }} resizeMode="contain"/><Text style={{ color: colors.text, fontWeight: '900', fontSize: 17, flex: 1, marginLeft: 8 }}>MASTER</Text><TouchableOpacity onPress={goBack} style={{ padding: 8 }}><Text style={{ color: colors.blue, fontWeight: '900' }}>Close</Text></TouchableOpacity></View>
          {resourceHtml ? (
            <WebView
              source={{ html: resourceHtml, baseUrl: resourceUrl }}
              originWhitelist={['*']}
              javaScriptEnabled
              domStorageEnabled
              allowsFullscreenVideo
              allowsBackForwardNavigationGestures
              setSupportMultipleWindows={false}
              javaScriptCanOpenWindowsAutomatically={false}
              mixedContentMode="compatibility"
              startInLoadingState
              renderLoading={() => <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>}
              onError={() => Alert.alert('Unable to open quiz', 'This HTML test could not be rendered. Please check the uploaded HTML file.')}
              style={{ flex: 1, backgroundColor: '#000' }}
            />
          ) : <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>}
        </View>
      </Modal>
    </View>
  );
}
