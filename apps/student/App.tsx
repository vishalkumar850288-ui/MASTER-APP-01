import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Alert, AppState, BackHandler, ScrollView, FlatList, RefreshControl, StatusBar, StyleSheet, Text, TextInput, Image, useWindowDimensions, ToastAndroid,
  TouchableOpacity, View, Platform, Linking, Modal, Share,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { loadHomeData, loadNotifications, getAccessStatus, checkPlatformAccess, redeemAccessKey, getAdminPanelUrl, getGenerateKeyUrl, markNotificationRead, loadAppMenuConfig, AccessStatus, HomeBatch, HomeCategory, HomePlatform, InstallationCredentials, MasterNotification, AppMenuButton, AppInfoPage } from './src/lib/masterApi';
import { ensureInstallationRegistered } from './src/lib/installation';
import ContentBrowser from './src/ContentBrowser';
import ClassVideoPlayer from './src/ClassVideoPlayer';
import FullscreenSystemBars from './src/FullscreenSystemBars';
import { listOfflineVideos, removeOfflineVideo, OfflineVideo } from './src/lib/offlineDownloads';

type Tab = 'Home' | 'Saved' | 'Validity' | 'Notifications';
type Theme = 'light' | 'dark';
type Tile = { id: string; title: string; subtitle: string; kind: 'batch' | 'platform'; tag?: string; categoryId?: string | null };

const PLATFORM_MEDIA_CAPTURE_SCRIPT = `(function(){
if(window.__masterPlatformCaptureInstalled)return true;
window.__masterPlatformCaptureInstalled=true;
var sent=Object.create(null);
function normalize(value){try{var u=new URL(value,location.href);return (u.protocol==='http:'||u.protocol==='https:')?u.href:'';}catch(e){return '';}}
function send(type,value,title){var url=normalize(value);if(!url)return;var key=type+'|'+url;if(sent[key])return;sent[key]=true;try{if(window.ReactNativeWebView&&window.ReactNativeWebView.postMessage)window.ReactNativeWebView.postMessage(JSON.stringify({type:type,url:url,title:title||document.title||'Platform media'}));}catch(e){}}
function inspectVideo(video){if(!video.dataset.masterPlatformCapture){video.dataset.masterPlatformCapture='1';['play','playing','loadedmetadata','canplay','durationchange'].forEach(function(name){video.addEventListener(name,function(){var current=video.currentSrc||video.src||((video.querySelector('source')||{}).src)||'';if(current)send('MASTER_VIDEO_SOURCE',current,video.getAttribute('title')||video.getAttribute('aria-label')||document.title);},true);});}}
function scan(){try{document.querySelectorAll('video').forEach(function(video){inspectVideo(video);var current=video.currentSrc||video.src||((video.querySelector('source')||{}).src)||'';if(current)send('MASTER_VIDEO_SOURCE',current,video.getAttribute('title')||video.getAttribute('aria-label')||document.title);});}catch(e){}try{document.querySelectorAll('iframe[src],embed[src],object[data]').forEach(function(frame){var raw=frame.getAttribute('src')||frame.getAttribute('data')||'';var frameUrl=normalize(raw);if(frameUrl&&/\\.pdf(?:$|[?#])/i.test(frameUrl))send('MASTER_PDF_SOURCE',frameUrl,frame.getAttribute('title')||'Platform PDF');});}catch(e){}try{performance.getEntriesByType('resource').forEach(function(entry){var url=normalize(entry.name);if(!url)return;var path=url.toLowerCase().split('#')[0].split('?')[0];if(path.endsWith('.m3u8')||path.endsWith('.mp4')||path.endsWith('.m4v')||path.endsWith('.mov')||path.endsWith('.webm'))send('MASTER_VIDEO_SOURCE',url,document.title||'Platform Video');else if(path.endsWith('.pdf'))send('MASTER_PDF_SOURCE',url,document.title||'Platform PDF');});}catch(e){}}
document.addEventListener('play',function(event){if(event.target&&String(event.target.tagName).toLowerCase()==='video'){inspectVideo(event.target);scan();}},true);
document.addEventListener('click',function(event){var target=event.target;var anchor=target&&target.closest?target.closest('a[href]'):null;if(!anchor)return;var url=normalize(anchor.href);if(!url)return;var path=url.toLowerCase().split('#')[0].split('?')[0];if(path.endsWith('.pdf')||/pdf/i.test(url)||/pdf/i.test(anchor.textContent||'')){event.preventDefault();event.stopPropagation();send('MASTER_PDF_SOURCE',url,anchor.textContent||document.title);return;}if(path.endsWith('.mp4')||path.endsWith('.m4v')||path.endsWith('.mov')||path.endsWith('.webm')||path.endsWith('.m3u8')){event.preventDefault();event.stopPropagation();send('MASTER_VIDEO_SOURCE',url,anchor.textContent||document.title);}},true);
let scanTimer=0;try{new MutationObserver(function(){if(scanTimer)return;scanTimer=setTimeout(function(){scanTimer=0;scan();},400);}).observe(document.documentElement,{childList:true,subtree:true});}catch(e){}
scan();return true;
})();`;

function resolveNotificationImageUrl(value: string): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (!/drive\.google\.com/i.test(raw)) return raw;
  const filePathId = raw.match(/drive\.google\.com\/(?:file|thumbnail)\/d\/([^/?#]+)/i)?.[1]
    || raw.match(/(?:[?&])id=([^&]+)/i)?.[1];
  return filePathId ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(filePathId)}&sz=w1200` : raw;
}

function NotificationImage({ url, width, height, backgroundColor, radius = 12 }: { url: string; width: number; height: number; backgroundColor: string; radius?: number }) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveNotificationImageUrl(url);
  useEffect(() => { setFailed(false); }, [resolved]);
  if (failed || !/^https:\/\//i.test(resolved)) return null;
  return <Image source={{ uri: resolved }} resizeMode="cover" onError={() => setFailed(true)} style={{ width, height, borderRadius: radius, backgroundColor }} />;
}

function ValidityCountdown({ expiresAt, hasAccess, textColor, mutedColor }: { expiresAt?: string | null; hasAccess?: boolean; textColor: string; mutedColor: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  const expiry = expiresAt ? new Date(expiresAt).getTime() : null;
  const remaining = expiry === null || !Number.isFinite(expiry) ? null : Math.max(0, expiry - now);
  const value = remaining === null ? (hasAccess ? 'LIFETIME' : '--:--') : `${String(Math.floor(remaining / 3600000)).padStart(2,'0')}:${String(Math.floor((remaining % 3600000) / 60000)).padStart(2,'0')}:${String(Math.floor((remaining % 60000) / 1000)).padStart(2,'0')}`;
  return <><Text style={{ color: textColor, fontSize: value === 'LIFETIME' ? 18 : 25, fontWeight: '900' }}>{value}</Text><Text style={{ color: mutedColor, fontSize: 11 }}>REMAINING</Text></>;
}

function MasterApp() {
  const [themeOverride, setThemeOverride] = useState<Theme>('light');
  const [themeReady, setThemeReady] = useState(false);
  const theme = themeOverride;
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem('master.theme.v1').then(value => {
      if (active && (value === 'light' || value === 'dark')) setThemeOverride(value);
    }).catch(() => undefined).finally(() => { if (active) setThemeReady(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (themeReady) AsyncStorage.setItem('master.theme.v1', themeOverride).catch(() => undefined);
  }, [themeOverride, themeReady]);
  const { width: windowWidth } = useWindowDimensions();
  const platformWebViewRef = useRef<WebView>(null);
  const [platformCanGoBack, setPlatformCanGoBack] = useState(false);
  const [platformVideoCandidate, setPlatformVideoCandidate] = useState('');
  const [platformVideoUrl, setPlatformVideoUrl] = useState('');
  const [platformVideoTitle, setPlatformVideoTitle] = useState('');
  const [platformVideoPromptVisible, setPlatformVideoPromptVisible] = useState(false);
  const [platformPdfUrl, setPlatformPdfUrl] = useState('');
  const [platformPdfTitle, setPlatformPdfTitle] = useState('');
  const [openingPlatform, setOpeningPlatform] = useState(false);
  const [tab, setTab] = useState<Tab>('Home');
  const [search, setSearch] = useState('');
  const [showSearchPage, setShowSearchPage] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<{ type: 'all' | 'category' | 'subject'; value: string; label: string }>({ type: 'all', value: '', label: 'All' });
  const [saved, setSaved] = useState<string[]>([]);
  const [savedLoaded, setSavedLoaded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selected, setSelected] = useState<Tile | null>(null);
  const [catalogPage, setCatalogPage] = useState<'home' | 'batches' | 'platforms' | 'category'>('home');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [categories, setCategories] = useState<HomeCategory[]>([]);
  const [batches, setBatches] = useState<HomeBatch[]>([]);
  const [platforms, setPlatforms] = useState<HomePlatform[]>([]);
  const [appMenuButtons, setAppMenuButtons] = useState<AppMenuButton[]>([]);
  const [appInfoPages, setAppInfoPages] = useState<AppInfoPage[]>([]);
  const [notifications, setNotifications] = useState<MasterNotification[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(true);
  const [notificationsError, setNotificationsError] = useState('');
  const [activeAnnouncement, setActiveAnnouncement] = useState<MasterNotification | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);
  const [homeError, setHomeError] = useState('');
  const [installation, setInstallation] = useState<InstallationCredentials | null>(null);
  const [installationError, setInstallationError] = useState('');
  const [accessStatus, setAccessStatus] = useState<AccessStatus | null>(null);
  const [accessLoading, setAccessLoading] = useState(true);
  const [keyInput, setKeyInput] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);
  const [offlineVideos, setOfflineVideos] = useState<OfflineVideo[]>([]);
  const [offlinePlaying, setOfflinePlaying] = useState<OfflineVideo | null>(null);
  const accessCheckRef = useRef<Promise<boolean> | null>(null);
  const htmlBatchBackPressRef = useRef(0);
  const requestHtmlBatchExit = useCallback(() => {
    const now = Date.now();
    if (now - htmlBatchBackPressRef.current < 2200) {
      htmlBatchBackPressRef.current = 0;
      setSelected(null);
    } else {
      htmlBatchBackPressRef.current = now;
      if (Platform.OS === 'android') ToastAndroid.show('HTML Batch बंद करने के लिए Back फिर से दबाएँ', ToastAndroid.SHORT);
      else Alert.alert('Exit HTML Batch?', 'Press Back again to exit this HTML batch.');
    }
  }, []);

  const verifyCurrentAccess = useCallback(async (): Promise<boolean> => {
    if (!installation) return false;
    if (accessCheckRef.current) return accessCheckRef.current;

    const request = (async () => {
      setAccessLoading(true);
      setAccessStatus(null);
      try {
        const status = await getAccessStatus(installation);
        setAccessStatus(status);
        return status.ok === true && status.has_access === true && status.blocked !== true && (status.verification_required !== true || status.device_verified === true);
      } catch (error) {
        setAccessStatus({
          ok: false,
          has_access: false,
          error: error instanceof Error ? error.message : 'Internet connection is required to verify Saved access.',
        });
        return false;
      } finally {
        setAccessLoading(false);
        accessCheckRef.current = null;
      }
    })();

    accessCheckRef.current = request;
    return request;
  }, [installation]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (menuOpen) { setMenuOpen(false); return true; }
      if (showSearchPage) { setShowSearchPage(false); setSearch(''); return true; }
      if (selected?.kind === 'platform') {
        if (platformVideoPromptVisible) { setPlatformVideoPromptVisible(false); return true; }
        if (platformVideoUrl) { setPlatformVideoUrl(''); return true; }
        if (platformPdfUrl) { setPlatformPdfUrl(''); return true; }
        if (platformCanGoBack && platformWebViewRef.current) { platformWebViewRef.current.goBack(); return true; }
        setSelected(null); setPlatformCanGoBack(false); setPlatformVideoCandidate(''); return true;
      }
      if (selected?.kind === 'batch') return false;
      if (catalogPage !== 'home') { setCatalogPage('home'); return true; }
      if (tab !== 'Home') { setTab('Home'); return true; }
      return false;
    });
    return () => subscription.remove();
  }, [menuOpen, selected, platformCanGoBack, platformVideoUrl, platformPdfUrl, platformVideoPromptVisible, catalogPage, tab, showSearchPage]);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem('master.saved-items.v1').then(raw => {
      if (!active || !raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setSaved([...new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0))]);
      }
    }).catch(() => {
      if (active) Alert.alert('Saved items', 'Saved items could not be restored on this device.');
    }).finally(() => { if (active) setSavedLoaded(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!savedLoaded) return;
    AsyncStorage.setItem('master.saved-items.v1', JSON.stringify(saved)).catch(() => {
      Alert.alert('Saved items', 'Could not save your latest changes. Please check device storage.');
    });
  }, [saved, savedLoaded]);
  useEffect(() => {
    let active = true;
    ensureInstallationRegistered().then(value => { if (active) { setInstallation(value); setInstallationError(''); } }).catch(error => { if (active) { const message = error instanceof Error ? error.message : 'Secure device setup failed.'; setInstallationError(message); setAccessStatus({ ok: false, has_access: false, error: message }); setAccessLoading(false); } });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!installation) return;
    let active = true;
    const load = async () => {
      try {
        const items = await loadNotifications(installation);
        if (active) {
          setNotifications(items);
          setActiveAnnouncement(current => current ?? items.find(item => !item.is_read) ?? null);
          setNotificationsError('');
          if (tab === 'Notifications') {
          }
        }
      } catch (error) {
        if (active) setNotificationsError(error instanceof Error ? error.message : 'Could not load notifications.');
      } finally {
        if (active) setNotificationsLoading(false);
      }
    };
    void load();
    const timer = setInterval(() => { void load(); }, 30000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void load();
    });
    return () => { active = false; clearInterval(timer); subscription.remove(); };
  }, [tab, installation]);
  useEffect(() => {
    let active = true;
    loadAppMenuConfig().then(config => { if (active) { setAppMenuButtons(config.buttons); setAppInfoPages(config.pages); } }).catch(() => undefined);
    loadHomeData().then(data => {
      if (active) { setCategories(data.categories); setBatches(data.batches); setPlatforms(data.platforms); setHomeError(''); }
    }).catch(error => {
      if (active) setHomeError(error instanceof Error ? error.message : 'Could not load MASTER content.');
    }).finally(() => { if (active) setHomeLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!installation) return;
    void verifyCurrentAccess();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void verifyCurrentAccess();
      } else if (state === 'background' || state === 'inactive') {
        setAccessStatus(null);
        setAccessLoading(true);
      }
    });
    return () => subscription.remove();
  }, [installation, verifyCurrentAccess]);
  useEffect(() => {
    let active = true;
    if (tab === 'Saved' && accessStatus?.ok === true && accessStatus.has_access === true && accessStatus.blocked !== true && (accessStatus.verification_required !== true || accessStatus.device_verified === true) && !accessLoading) {
      listOfflineVideos().then(items => { if (active) setOfflineVideos(items); }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [tab, selected, accessStatus, accessLoading]);
  const refreshAll = async () => {
    setRefreshing(true);
    try {
      const [data, menuConfig] = await Promise.all([loadHomeData(), loadAppMenuConfig()]);
      setAppMenuButtons(menuConfig.buttons); setAppInfoPages(menuConfig.pages);
      setCategories(data.categories); setBatches(data.batches); setPlatforms(data.platforms); setHomeError('');
      try {
        const items = installation ? await loadNotifications(installation) : [];
        setNotifications(items);
        setActiveAnnouncement(current => current ?? items.find(item => !item.is_read) ?? null);
        setNotificationsError('');
        if (tab === 'Notifications') {
        }
      } catch (error) {
        setNotificationsError(error instanceof Error ? error.message : 'Could not load notifications.');
      }
      if (installation) setAccessStatus(await getAccessStatus(installation));
    } catch (error) { Alert.alert('Refresh failed', error instanceof Error ? error.message : 'Please try again.'); }
    finally { setRefreshing(false); }
  };

  const openNotifications = async () => {
    setSelected(null);
    setTab('Notifications');
    setNotificationsLoading(true);
    try {
      if (!installation) throw new Error('Secure device setup is still starting.');
      const items = await loadNotifications(installation);
      setNotifications(items);
      setActiveAnnouncement(current => current ?? items.find(item => !item.is_read) ?? null);
      setNotificationsError('');
    } catch (error) {
      setNotificationsError(error instanceof Error ? error.message : 'Could not load notifications.');
    } finally {
      setNotificationsLoading(false);
    }
  };

  const closeAnnouncement = async () => {
    if (!activeAnnouncement || !installation) { setActiveAnnouncement(null); return; }
    const current = activeAnnouncement;
    try {
      await markNotificationRead(installation, current.id);
      setNotifications(old => old.map(item => item.id === current.id ? { ...item, is_read: true } : item));
      const next = notifications.find(item => item.id !== current.id && !item.is_read);
      setActiveAnnouncement(next ?? null);
    } catch (error) {
      Alert.alert('Notification', error instanceof Error ? error.message : 'Could not close this announcement. Please try again.');
    }
  };

  const hasUnreadNotifications = notifications.some(item => item.is_read !== true);

  const verifyAccessKey = async () => {
    if (!installation) { Alert.alert('Please wait', 'Secure device setup is still starting.'); return; }
    if (!keyInput.trim()) { Alert.alert('Enter key', 'Please enter your access key.'); return; }
    setKeyBusy(true);
    try {
      const result = await redeemAccessKey(installation, keyInput.trim());
      if (result.ok) {
        const refreshed = await getAccessStatus(installation);
        setAccessStatus(refreshed);
        if (refreshed.has_access) { setKeyInput(''); Alert.alert('Access activated', 'Your MASTER access is active on this device.'); }
        else Alert.alert('Key redeemed', 'The key was accepted, but access status could not be confirmed. Please refresh.');
      } else {
        setAccessStatus(result);
        Alert.alert('Key not activated', result.error || 'Please check the key and try again.');
      }
    } catch (error) {
      Alert.alert('Verification failed', error instanceof Error ? error.message : 'Please try again.');
    } finally { setKeyBusy(false); }
  };
  useEffect(() => {
    if (!offlinePlaying && tab !== 'Saved') return;
    const timer = setInterval(() => { void verifyCurrentAccess(); }, 30000);
    return () => clearInterval(timer);
  }, [offlinePlaying, tab, verifyCurrentAccess]);

  useEffect(() => {
    if (!offlinePlaying || !accessStatus) return;
    if (accessStatus.ok !== true || accessStatus.has_access !== true || accessStatus.blocked === true) {
      setOfflinePlaying(null);
      Alert.alert('Saved playback locked', accessStatus.error || 'Your device validity is no longer active. Reconnect and verify access to continue.');
    }
  }, [offlinePlaying, accessStatus]);

  const dark = theme === 'dark';
  const c = dark ? palette.dark : palette.light;

  const categoryNameById = useMemo(() => new Map(categories.map(category => [category.id, category.name])), [categories]);
  const batchById = useMemo(() => new Map(batches.map(batch => [batch.id, batch])), [batches]);
  const batchTiles: Tile[] = useMemo(() => batches.map(item => ({ id:item.id, title:item.title, subtitle:categoryNameById.get(item.category_id ?? '') ?? 'Batch', kind:'batch', tag:item.is_featured?'FEATURED':undefined, categoryId:item.category_id })),[batches,categoryNameById]);
  const platformTiles: Tile[] = useMemo(() => platforms.map(item => ({ id:item.id, title:item.name, subtitle:item.is_free?'Free platform':item.platform_type, kind:'platform' })),[platforms]);
  const subjectNames = useMemo(() => [...new Set(batches.flatMap(batch => batch.subject_names ?? []).map(name => String(name).trim()).filter(Boolean))], [batches]);
  const filteredBatches = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filterValue = activeFilter.value.toLowerCase();
    return batchTiles.filter(tile => {
      const batch = batchById.get(tile.id);
      const subjects = batch?.subject_names ?? [];
      const matchesSearch = !query || [tile.title, tile.subtitle, ...subjects].some(value => String(value).toLowerCase().includes(query));
      // A typed global search intentionally searches across every category, regardless of the current filter.
      const matchesFilter = !!query || activeFilter.type === 'all' || (activeFilter.type === 'category' ? tile.categoryId === activeFilter.value : subjects.some(name => String(name).toLowerCase() === filterValue));
      return matchesSearch && matchesFilter;
    });
  }, [batchTiles, batchById, search, activeFilter]);
  const filteredPlatforms = useMemo(() => {
    const query = search.trim().toLowerCase();
    return platformTiles.filter(item => !query || item.title.toLowerCase().includes(query));
  }, [platformTiles, search]);
  const globalBatchSearchResults = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query ? batchTiles.filter(tile => {
      const batch = batchById.get(tile.id);
      return [tile.title, tile.subtitle, ...(batch?.subject_names ?? [])].some(value => String(value).toLowerCase().includes(query));
    }) : [];
  }, [batchTiles, batchById, search]);
  const globalPlatformSearchResults = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query ? platformTiles.filter(item => item.title.toLowerCase().includes(query)) : [];
  }, [platformTiles, search]);
  const searchCategoryResults = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query ? categories.filter(category => category.name.toLowerCase().includes(query)) : [];
  }, [categories, search]);
  const hasSavedAccess = accessStatus?.ok === true &&
    accessStatus.has_access === true &&
    accessStatus.blocked !== true &&
    (accessStatus.verification_required !== true || accessStatus.device_verified === true) &&
    !accessLoading;

  const openSavedItems = async () => {
    const allowed = await verifyCurrentAccess();
    if (!allowed) {
      setSelected(null);
      setTab('Validity');
      Alert.alert('Saved access locked', 'Internet connection and an active, verified device validity are required to open Saved.');
      return;
    }
    try {
      setOfflineVideos(await listOfflineVideos());
    } catch {
      setOfflineVideos([]);
    }
    setSelected(null);
    setTab('Saved');
  };

  const playOfflineVideo = async (item: OfflineVideo) => {
    const allowed = await verifyCurrentAccess();
    if (!allowed) {
      setOfflinePlaying(null);
      setTab('Validity');
      Alert.alert('Playback locked', 'Connect to the internet and confirm that your device validity is active before playing downloaded videos.');
      return;
    }
    setOfflinePlaying(item);
  };

  const toggleSaved = (id: string) => {
    if (!savedLoaded) return;
    setSaved(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id]);
  };

  const openTile = async (item: Tile) => {
    if (item.kind !== 'platform') { setSelected(item); return; }
    if (!installation) { Alert.alert('Please wait', 'Secure device setup is still starting.'); return; }
    if (openingPlatform) return;
    setOpeningPlatform(true);
    try {
      const result = await checkPlatformAccess(installation, item.id);
      setAccessStatus(result);
      if (result.has_access) {
        setPlatformCanGoBack(false);
        setPlatformVideoCandidate(''); setPlatformVideoUrl(''); setPlatformVideoPromptVisible(false); setPlatformPdfUrl('');
        setSelected(item);
      } else {
        setTab('Validity');
        Alert.alert('Key verification required', 'A valid access key is required before opening this platform. Please verify your key on the Validity page.');
      }
    } catch (error) {
      setTab('Validity');
      Alert.alert('Platform verification required', error instanceof Error ? error.message : 'Please verify a valid access key before opening this platform.');
    } finally { setOpeningPlatform(false); }
  };

  const TileCard = ({ item }: { item: Tile }) => {
    const isSaved = saved.includes(item.id);
    const batch = item.kind === 'batch';
    const imageUrl = batch
      ? batches.find(entry => entry.id === item.id)?.banner_url
      : platforms.find(entry => entry.id === item.id)?.banner_url;
    const [imageFailed, setImageFailed] = useState(false);
    useEffect(() => { setImageFailed(false); }, [imageUrl]);
    const art = (size: 'batch' | 'platform') => (
      <View style={[size === 'batch' ? styles.batchArt : styles.platformArt, { backgroundColor: size === 'batch' ? (dark ? '#183C70' : '#E8F1FF') : (dark ? '#183F43' : '#E7F7F4') }]}>
        {imageUrl && !imageFailed ? <Image source={{ uri: imageUrl }} style={StyleSheet.absoluteFillObject} resizeMode="cover" onError={() => setImageFailed(true)} /> : <Text style={[styles.tileGlyph, { color: size === 'batch' ? c.blue : c.teal }]}>{size === 'batch' ? '▤' : '◈'}</Text>}
      </View>
    );
    return batch ? (
      <TouchableOpacity activeOpacity={0.88} onPress={() => openTile(item)} style={[styles.batchTile, { width: windowWidth >= 760 ? '31.8%' : windowWidth < 360 ? '48.4%' : '48.2%', backgroundColor: c.card, borderColor: c.border }]}>
        <View style={styles.batchImageWrap}>
          {art('batch')}
          {item.tag ? <Text style={[styles.tag, styles.batchTag, { color: '#FFFFFF', backgroundColor: c.blue }]}>{item.tag}</Text> : null}
          <TouchableOpacity accessibilityLabel={isSaved ? 'Remove saved item' : 'Save item'} onPress={() => toggleSaved(item.id)} style={styles.batchSaveButton}>
            <Text style={{ color: isSaved ? '#FFFFFF' : '#FFFFFF', fontSize: 20 }}>{isSaved ? '♥' : '♡'}</Text>
          </TouchableOpacity>
        </View>
        <Text numberOfLines={2} style={[styles.batchTitle, { color: c.text }]}>{item.title}</Text>
      </TouchableOpacity>
    ) : (
      <TouchableOpacity activeOpacity={0.88} onPress={() => openTile(item)} style={[styles.tile, { backgroundColor: c.card, borderColor: c.border }]}>
        {art('platform')}
        <View style={styles.tileCopy}>
          <Text style={[styles.tileTitle, { color: c.text }]}>{item.title}</Text>
          <Text style={[styles.muted, { color: c.muted }]}>{item.subtitle}</Text>
        </View>
        <TouchableOpacity accessibilityLabel={isSaved ? 'Remove saved item' : 'Save item'} onPress={() => toggleSaved(item.id)} style={styles.saveButton}>
          <Text style={{ color: isSaved ? c.blue : c.muted, fontSize: 22 }}>{isSaved ? '♥' : '♡'}</Text>
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  const Section = ({ title, action, onPress, children }: { title: string; action?: string; onPress?: () => void; children: React.ReactNode }) => (
    <View style={styles.section}>
      <View style={styles.sectionHead}><Text style={[styles.sectionTitle, { color: c.text }]}>{title}</Text>{action ? <TouchableOpacity onPress={onPress}><Text style={[styles.actionText, { color: c.blue }]}>{action}</Text></TouchableOpacity> : null}</View>
      {children}
    </View>
  );

  return (
    <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={[styles.safe, { backgroundColor: c.bg }]}>
      <StatusBar hidden={!!offlinePlaying} barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={c.bg} translucent={false} />
      {selected?.kind !== 'platform' ? <View style={[styles.header, { borderBottomColor: c.border }]}>
        <Image source={require('./assets/master-logo.jpg')} style={styles.logoImage} resizeMode="contain" />
        <Text style={[styles.brand, { color: c.text }]}>MASTER</Text>
        <View style={{ flex: 1 }} />
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Search all batches, categories and platforms" onPress={() => { setSearch(''); setCatalogPage('home'); setShowSearchPage(true); }} style={styles.headerIcon}><Text style={[styles.headerIconText, { color: c.text }]}>⌕</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => { void openNotifications(); }} style={styles.headerIcon} accessibilityLabel={hasUnreadNotifications ? 'Notifications, new items' : 'Notifications'}>
          <Text style={[styles.headerIconText, { color: c.text, fontSize: 19 }]}>🔔</Text>
          {hasUnreadNotifications ? <View style={styles.notificationDot} /> : null}
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setMenuOpen(v => !v)} style={styles.headerIcon}><Text style={[styles.headerIconText, { color: c.text }]}>☰</Text></TouchableOpacity>
      </View> : null}

      <Modal visible={!!activeAnnouncement} transparent animationType="fade" statusBarTranslucent onRequestClose={() => void closeAnnouncement()}>
        <View style={{ flex: 1, backgroundColor: '#00000088', justifyContent: 'center', padding: 22 }}>
          <View style={{ backgroundColor: c.card, borderColor: c.border, borderWidth: 1, borderRadius: 22, padding: 20, elevation: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
              <Text style={{ fontSize: 21, marginRight: 9 }}>🔔</Text>
              <Text style={{ color: c.blue, fontSize: 11, fontWeight: '900', letterSpacing: 1 }}>OWNER ANNOUNCEMENT</Text>
            </View>
            <Text style={{ color: c.text, fontSize: 19, fontWeight: '900', marginBottom: 9 }}>{activeAnnouncement?.title}</Text>
            <ScrollView style={{ maxHeight: 300 }}>
              <Text style={{ color: c.text, fontSize: 14, lineHeight: 21 }}>{activeAnnouncement?.body}</Text>
            </ScrollView>
            {activeAnnouncement?.image_urls?.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 14 }} contentContainerStyle={{ gap: 10 }}>
              {activeAnnouncement.image_urls.filter(url => /^https:\/\//i.test(url)).map((url, index) => <Image key={url + index} source={{ uri: resolveNotificationImageUrl(url) }} resizeMode="cover" style={{ width: Math.min(windowWidth - 88, 270), height: 170, borderRadius: 14, backgroundColor: c.border }} />)}
            </ScrollView> : null}
            <TouchableOpacity onPress={() => void closeAnnouncement()} style={{ marginTop: 18, minHeight: 46, borderRadius: 13, backgroundColor: c.blue, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontWeight: '900' }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={filterOpen} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setFilterOpen(false)}>
        <View style={styles.filterBackdrop}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setFilterOpen(false)} />
          <View style={[styles.filterSheet, { backgroundColor: c.card, borderColor: c.border }]}>
            <View style={styles.filterSheetHead}>
              <Text style={[styles.sectionTitle, { color: c.text }]}>Filter batches</Text>
              <TouchableOpacity onPress={() => setFilterOpen(false)}><Text style={{ color: c.muted, fontSize: 22 }}>×</Text></TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 440 }} keyboardShouldPersistTaps="handled">
              <TouchableOpacity style={[styles.filterOption, { borderColor: c.border }]} onPress={() => { setActiveFilter({ type: 'all', value: '', label: 'All' }); setFilterOpen(false); }}>
                <Text style={{ color: c.text, fontWeight: activeFilter.type === 'all' ? '900' : '600' }}>All batches</Text><Text style={{ color: c.blue }}>{activeFilter.type === 'all' ? '✓' : ''}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.filterOption, { borderColor: c.border }]} onPress={() => { setActiveFilter({ type: 'all', value: '', label: 'All Categories' }); setFilterOpen(false); }}>
                <Text style={{ color: c.text }}>All Categories</Text><Text style={{ color: c.blue }}>{activeFilter.label === 'All Categories' ? '✓' : ''}</Text>
              </TouchableOpacity>
              <Text style={[styles.filterGroupTitle, { color: c.muted }]}>CATEGORIES</Text>
              {categories.map(category => <TouchableOpacity key={category.id} style={[styles.filterOption, { borderColor: c.border }]} onPress={() => { setActiveFilter({ type: 'category', value: category.id, label: category.name }); setFilterOpen(false); }}>
                <Text style={{ color: c.text, fontWeight: activeFilter.type === 'category' && activeFilter.value === category.id ? '900' : '600' }}>{category.name}</Text><Text style={{ color: c.blue }}>{activeFilter.type === 'category' && activeFilter.value === category.id ? '✓' : ''}</Text>
              </TouchableOpacity>)}
              <TouchableOpacity style={[styles.filterOption, { borderColor: c.border }]} onPress={() => { setActiveFilter({ type: 'all', value: '', label: 'All Subjects' }); setFilterOpen(false); }}>
                <Text style={{ color: c.text }}>All Subjects</Text><Text style={{ color: c.blue }}>{activeFilter.label === 'All Subjects' ? '✓' : ''}</Text>
              </TouchableOpacity>
              <Text style={[styles.filterGroupTitle, { color: c.muted }]}>SUBJECTS</Text>
              {subjectNames.map(name => <TouchableOpacity key={name} style={[styles.filterOption, { borderColor: c.border }]} onPress={() => { setActiveFilter({ type: 'subject', value: name, label: name }); setFilterOpen(false); }}>
                <Text style={{ color: c.text, fontWeight: activeFilter.type === 'subject' && activeFilter.value.toLowerCase() === name.toLowerCase() ? '900' : '600' }}>{name}</Text><Text style={{ color: c.blue }}>{activeFilter.type === 'subject' && activeFilter.value.toLowerCase() === name.toLowerCase() ? '✓' : ''}</Text>
              </TouchableOpacity>)}
              {categories.length === 0 && subjectNames.length === 0 ? <Text style={[styles.muted, { color: c.muted, paddingVertical: 12 }]}>No categories or subjects have been added yet.</Text> : null}
            </ScrollView>
            <TouchableOpacity style={[styles.filterReset, { backgroundColor: c.blue }]} onPress={() => { setActiveFilter({ type: 'all', value: '', label: 'All' }); setFilterOpen(false); }}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>Reset filter</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={menuOpen} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setMenuOpen(false)}>
        <View style={styles.menuBackdrop}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setMenuOpen(false)} />
          <View style={[styles.menu, { backgroundColor: c.card, borderColor: c.border }]}>
          {[
            { id: 'theme', label: 'Change Theme', system: true, button: undefined as AppMenuButton | undefined },
            ...(hasSavedAccess ? [{ id: 'saved', label: 'Saved Items', system: true, button: undefined as AppMenuButton | undefined }] : []),
            { id: 'notifications', label: 'Notifications', system: true, button: undefined as AppMenuButton | undefined },
            { id: 'admin', label: 'Admin Panel', system: true, button: undefined as AppMenuButton | undefined },
            ...appMenuButtons.map(button => ({ id: button.id, label: button.text, button, system: false })),
          ].map(item => (
            <TouchableOpacity key={item.id} onPress={async () => {
              setMenuOpen(false);
              if (item.id === 'theme') { setThemeOverride(dark ? 'light' : 'dark'); return; }
              if (item.id === 'saved') { void openSavedItems(); return; }
              if (item.id === 'notifications') { void openNotifications(); return; }
              if (item.id === 'admin') { try { const url = await getAdminPanelUrl(); if (!url) { Alert.alert('Admin Panel not ready', 'Admin website link is not configured yet.'); return; } await Linking.openURL(url); } catch (error) { Alert.alert('Could not open Admin Panel', error instanceof Error ? error.message : 'Please try again.'); } return; }
              const button = 'button' in item ? item.button : undefined;
              if (!button) return;
              const label = button.text.trim().toLowerCase();
              const icon = String(button.icon || '').toLowerCase();
              if (icon === 'share' || label.includes('share')) {
                try { const message = [button.text, button.url].filter(Boolean).join('\n'); await Share.share({ message }); }
                catch (error) { Alert.alert('Share failed', error instanceof Error ? error.message : 'Please try again.'); }
                return;
              }
              if (icon === 'about' || label.includes('about')) {
                const page = appInfoPages.find(p => p.slug === 'about-master' || p.slug === 'about');
                Alert.alert(page?.title || button.text, page?.body || 'MASTER • Learn with clarity');
                return;
              }
              if (button.url) { try { await Linking.openURL(button.url); } catch (error) { Alert.alert('Unable to open link', error instanceof Error ? error.message : 'Please try again.'); } }
            }} style={styles.menuRow}>
              <Text style={{ color: c.text, fontSize: 14 }}>{item.label}</Text><Text style={{ color: c.muted }}>›</Text>
            </TouchableOpacity>
          ))}
          </View>
        </View>
      </Modal>

      {showSearchPage ? (
        <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: windowWidth < 360 ? 12 : 18 }]} keyboardShouldPersistTaps="handled">
          <TouchableOpacity onPress={() => { setShowSearchPage(false); setSearch(''); }} style={styles.backRow}><Text style={{color:c.blue,fontSize:16}}>‹  Back</Text></TouchableOpacity>
          <Text style={[styles.pageTitle,{color:c.text}]}>Search MASTER</Text>
          <View style={[styles.searchBox, { backgroundColor: c.card, borderColor: c.border, marginTop: 12 }]}>
            <Text style={{ color: c.muted, fontSize: 19, marginRight: 9 }}>⌕</Text>
            <TextInput autoFocus value={search} onChangeText={setSearch} placeholder="Search any batch, category or platform" placeholderTextColor={c.muted} style={[styles.searchInput, { color: c.text }]} returnKeyType="search" />
            {search.length > 0 ? <TouchableOpacity onPress={() => setSearch('')}><Text style={{ color: c.muted }}>✕</Text></TouchableOpacity> : null}
          </View>
          {!search.trim() ? <Text style={[styles.empty,{color:c.muted}]}>Search across every category, batch and platform.</Text> : homeLoading ? <Text style={[styles.empty,{color:c.muted}]}>Loading search results…</Text> : (
            <>
              {searchCategoryResults.length > 0 ? <Section title="Categories" action={String(searchCategoryResults.length)}><View style={{gap:8}}>{searchCategoryResults.map(category=><TouchableOpacity key={category.id} onPress={()=>{setSelectedCategoryId(category.id);setCatalogPage('category');setShowSearchPage(false);setSearch('');}} style={[styles.filterOption,{backgroundColor:c.card,borderColor:c.border}]}><Text style={{color:c.text,fontWeight:'800'}}>{category.name}</Text><Text style={{color:c.blue}}>Open ›</Text></TouchableOpacity>)}</View></Section> : null}
              {globalBatchSearchResults.length > 0 ? <Section title="Batches" action={String(globalBatchSearchResults.length)}><View style={styles.batchGrid}>{globalBatchSearchResults.map(item=><TileCard key={item.id} item={item}/>)}</View></Section> : null}
              {globalPlatformSearchResults.length > 0 ? <Section title="Platforms" action={String(globalPlatformSearchResults.length)}>{globalPlatformSearchResults.map(item=><TileCard key={item.id} item={item}/>)}</Section> : null}
              {searchCategoryResults.length===0 && globalBatchSearchResults.length===0 && globalPlatformSearchResults.length===0 ? <Text style={[styles.empty,{color:c.muted}]}>No matching categories, batches or platforms found.</Text> : null}
            </>
          )}
        </ScrollView>
      ) : tab === 'Home' && catalogPage !== 'home' ? (
        <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: windowWidth < 360 ? 12 : 18 }]} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} tintColor={c.blue} colors={[c.blue]} />}>
          <TouchableOpacity onPress={() => setCatalogPage('home')} style={styles.backRow}><Text style={{color:c.blue,fontSize:16}}>‹  Home</Text></TouchableOpacity>
          <Text style={[styles.pageTitle,{color:c.text}]}>{catalogPage === 'batches' ? 'All Batches' : catalogPage === 'platforms' ? 'All Platforms' : (categories.find(item => item.id === selectedCategoryId)?.name ?? 'Category')}</Text>
          {catalogPage === 'batches' ? (filteredBatches.length ? <View style={styles.batchGrid}>{filteredBatches.map(item=><TileCard key={item.id} item={item}/>)}</View> : <Text style={[styles.empty,{color:c.muted}]}>No batches available yet.</Text>) : catalogPage === 'platforms' ? (filteredPlatforms.length ? filteredPlatforms.map(item=><TileCard key={item.id} item={item}/>) : <Text style={[styles.empty,{color:c.muted}]}>No platforms available yet.</Text>) : (() => { const items = batchTiles.filter(item => item.categoryId === selectedCategoryId && item.title.toLowerCase().includes(search.toLowerCase())); return items.length ? <View style={styles.batchGrid}>{items.map(item=><TileCard key={item.id} item={item}/>)}</View> : <Text style={[styles.empty,{color:c.muted}]}>No batches are available in this category yet.</Text>; })()}
        </ScrollView>
      ) : tab === 'Home' ? (
        <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: windowWidth < 360 ? 12 : 18 }]} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} tintColor={c.blue} colors={[c.blue]} />}>
          <View style={[styles.hero, { backgroundColor: dark ? '#102B53' : '#EAF2FF' }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.eyebrow, { color: c.blue }]}>LEARN • PRACTICE • ACHIEVE</Text>
              <Text style={[styles.heroTitle, { color: c.text }]}>Your learning,{"\n"}one step ahead.</Text>
              <Text style={[styles.muted, { color: c.muted, marginTop: 7 }]}>Welcome to MASTER learning space</Text>
            </View>
            <View style={[styles.heroMark, { backgroundColor: c.blue }]}><Image source={require('./assets/master-logo.jpg')} style={styles.heroLogo} resizeMode="contain" /></View>
          </View>
          <View style={{ alignItems: 'flex-end', marginTop: 12 }}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Filter categories and subjects" onPress={() => setFilterOpen(true)} style={[styles.filterButton, { backgroundColor: c.card, borderColor: c.border }]}>
              <Text style={{ color: c.blue, fontSize: 17 }}>☷</Text>
              <Text numberOfLines={1} style={{ color: c.text, fontSize: 11, fontWeight: '800', maxWidth: 100 }}>{activeFilter.label}</Text>
            </TouchableOpacity>
          </View>
          <Section title="Categories" action="All batches" onPress={() => setCatalogPage('batches')}>
            {homeLoading ? <Text style={[styles.empty,{color:c.muted}]}>Loading categories…</Text> : null}
            {!homeLoading && categories.length === 0 ? <Text style={[styles.empty,{color:c.muted}]}>{homeError || 'No categories available yet.'}</Text> : null}
            <View style={styles.categoryGrid}>
              {categories.map(category => {
                const firstBatch = batches.find(batch => batch.category_id === category.id && !!batch.banner_url);
                const categoryThumbnail = category.thumbnail_url || firstBatch?.banner_url || null;
                const count = batches.filter(batch => batch.category_id === category.id).length;
                return (
                  <TouchableOpacity key={category.id} activeOpacity={0.88} onPress={() => { setSelectedCategoryId(category.id); setCatalogPage('category'); }} style={[styles.categoryTile, { backgroundColor: c.card, borderColor: c.border }]}>
                    <View style={[styles.categoryImage, { backgroundColor: dark ? '#183C70' : '#E8F1FF' }]}>
                      {categoryThumbnail ? <Image source={{ uri: categoryThumbnail }} style={StyleSheet.absoluteFillObject} resizeMode="cover" /> : <Text style={{ color: c.blue, fontSize: 34, fontWeight: '900' }}>▤</Text>}
                    </View>
                    <Text numberOfLines={2} style={[styles.categoryTitle, { color: c.text }]}>{category.name}</Text>
                    <Text style={{ color: c.muted, fontSize: 10 }}>{count} {count === 1 ? 'Batch' : 'Batches'}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {filteredBatches.filter(item=>!item.categoryId || !categories.some(category=>category.id===item.categoryId)).length ? <View style={{ marginTop: 14 }}><Text style={[styles.sectionTitle,{color:c.text,marginBottom:10}]}>Other Batches</Text><View style={styles.batchGrid}>{filteredBatches.filter(item=>!item.categoryId || !categories.some(category=>category.id===item.categoryId)).slice(0,4).map(item=><TileCard key={item.id} item={item}/>)}</View></View> : null}
          </Section>
          <Section title="Platforms" action="View all" onPress={() => setCatalogPage('platforms')}>
            {homeLoading ? <Text style={[styles.empty,{color:c.muted}]}>Loading platforms…</Text> : null}
            {filteredPlatforms.slice(0,4).map(item=><TileCard key={item.id} item={item}/>)}
            {!homeLoading && filteredPlatforms.length===0 ? <Text style={[styles.empty,{color:c.muted}]}>No platforms available yet.</Text> : null}
          </Section>
          <Text style={[styles.footerNote, { color: c.muted }]}>MASTER • Learn with clarity</Text>
        </ScrollView>
      ) : tab === 'Notifications' ? (
        <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: windowWidth < 360 ? 12 : 18 }]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} tintColor={c.blue} colors={[c.blue]} />}>
          <Text style={[styles.pageTitle, { color: c.text }]}>Notifications</Text>
          {notificationsLoading && notifications.length === 0 ? <Text style={[styles.empty, { color: c.muted }]}>Loading notifications…</Text> : null}
          {!!notificationsError && notifications.length === 0 ? (
            <View style={[styles.formCard, { backgroundColor: c.card, borderColor: c.border }]}>
              <Text style={[styles.tileTitle, { color: c.text }]}>Could not load notifications</Text>
              <Text style={[styles.muted, { color: c.muted, marginTop: 6 }]}>{notificationsError}</Text>
              <TouchableOpacity onPress={() => void openNotifications()} style={[styles.secondaryButton, { borderColor: c.blue }]}><Text style={{ color: c.blue, fontWeight: '800' }}>Try again</Text></TouchableOpacity>
            </View>
          ) : null}
          {!notificationsLoading && !notificationsError && notifications.length === 0 ? (
            <View style={[styles.formCard, { backgroundColor: c.card, borderColor: c.border, alignItems: 'center', paddingVertical: 30 }]}>
              <Text style={{ fontSize: 32, color: c.muted }}>🔔</Text>
              <Text style={[styles.tileTitle, { color: c.text, marginTop: 10 }]}>No notifications yet</Text>
              <Text style={[styles.muted, { color: c.muted, textAlign: 'center', marginTop: 5 }]}>MASTER updates and announcements will appear here.</Text>
            </View>
          ) : null}
          {notifications.map(item => (
            <View key={item.id} style={[styles.formCard, { backgroundColor: c.card, borderColor: c.border, marginTop: 12 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                <Text style={[styles.tileTitle, { color: c.text, flex: 1 }]}>{item.title}</Text>
                <Text style={{ color: c.blue, fontSize: 9, fontWeight: '900', letterSpacing: 0.5 }}>MASTER</Text>
              </View>
              <Text style={[styles.muted, { color: c.text, fontSize: 13, lineHeight: 20, marginTop: 9 }]}>{item.body}</Text>
              {item.image_urls?.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 12 }} contentContainerStyle={{ gap: 9 }}>
                {item.image_urls.filter(url => /^https:\/\//i.test(url)).map((url, index) => <NotificationImage key={url + index} url={url} width={Math.min(windowWidth - 78, 240)} height={145} backgroundColor={c.border} />)}
              </ScrollView> : null}
              <Text style={{ color: c.muted, fontSize: 10, marginTop: 12 }}>{new Date(item.published_at).toLocaleString()}</Text>
            </View>
          ))}
        </ScrollView>
      ) : tab === 'Saved' && hasSavedAccess ? (
        <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: windowWidth < 360 ? 12 : 18 }]}>
          <Text style={[styles.pageTitle, { color: c.text }]}>Saved Items</Text>
          <Text style={[styles.muted, { color: c.muted, marginBottom: 16 }]}>Saved batches, platforms and offline videos.</Text>
          {offlineVideos.length > 0 ? (
            <View style={{ marginBottom: 22 }}>
              <Text style={[styles.sectionTitle, { color: c.text, marginBottom: 12 }]}>Downloaded Videos · Offline</Text>
              {offlineVideos.map(item => (
                <View key={item.id} style={{ minHeight: 70, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, borderRadius: 15, padding: 11, marginBottom: 9, flexDirection: 'row', alignItems: 'center' }}>
                  <TouchableOpacity onPress={() => { void playOfflineVideo(item); }} style={{ width: 44, height: 44, borderRadius: 13, backgroundColor: c.blue + '20', alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: c.blue, fontSize: 18, fontWeight: '900' }}>▶</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => { void playOfflineVideo(item); }} style={{ flex: 1, marginLeft: 11 }}>
                    <Text numberOfLines={2} style={{ color: c.text, fontSize: 13, fontWeight: '800' }}>{item.title}</Text>
                    <Text style={{ color: c.muted, fontSize: 10, marginTop: 4 }}>Available offline · {new Date(item.savedAt).toLocaleDateString()}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityLabel="Delete downloaded video" onPress={() => Alert.alert('Remove download?', 'This video will be deleted from this device.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { await removeOfflineVideo(item.id); setOfflineVideos(await listOfflineVideos()); } }])} style={{ padding: 10 }}>
                    <Text style={{ color: '#D65A5A', fontSize: 18, fontWeight: '800' }}>⌫</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          ) : null}
          <Text style={[styles.sectionTitle, { color: c.text, marginBottom: 12 }]}>Saved Batches & Platforms</Text>
          {[...batchTiles, ...platformTiles].filter(x => saved.includes(x.id)).map(item => <TileCard key={item.id} item={item} />)}
          {saved.length === 0 && offlineVideos.length === 0 ? <View style={styles.emptyState}><Text style={{ fontSize: 34, color: c.muted }}>♡</Text><Text style={[styles.emptyTitle, { color: c.text }]}>Nothing saved yet</Text><Text style={[styles.muted, { color: c.muted }]}>Save a batch or platform, or download a video for offline viewing.</Text></View> : null}
        </ScrollView>
      ) : tab === 'Saved' ? (
        <View style={[styles.content, { paddingHorizontal: windowWidth < 360 ? 12 : 18 }]}>
          <Text style={[styles.pageTitle, { color: c.text }]}>Saved is locked</Text>
          <Text style={[styles.muted, { color: c.muted, marginTop: 8 }]}>
            {accessLoading ? 'Checking device and validity with MASTER…' : accessStatus?.error || 'Connect to the internet and verify an active validity to open Saved.'}
          </Text>
          <TouchableOpacity onPress={() => { void openSavedItems(); }} style={[styles.primaryButton, { backgroundColor: c.blue, marginTop: 18 }]}>
            <Text style={styles.primaryButtonText}>{accessLoading ? 'Checking…' : 'Verify Again'}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: windowWidth < 360 ? 12 : 18 }]}>
          <Text style={[styles.pageTitle, { color: c.text }]}>Validity</Text>
          <View style={[styles.validityCard, { backgroundColor: c.card, borderColor: c.border }]}>
            <View style={[styles.validityCircle, { borderColor: c.blue }]}><Text style={[styles.validityValue, { color: c.text, fontSize: remainingText === 'LIFETIME' ? 18 : 25 }]}><ValidityCountdown expiresAt={accessStatus?.expires_at} hasAccess={accessStatus?.has_access} textColor={c.text} mutedColor={c.muted} /></View>
            <Text style={[styles.tileTitle, { color: c.text, marginTop: 18 }]}>{accessStatus?.has_access ? 'Access active' : 'No active access'}</Text>
            <Text style={[styles.muted, { color: c.muted, textAlign: 'center', marginTop: 5 }]}>{accessLoading ? 'Checking your access…' : accessStatus?.has_access ? 'Your MASTER access is active.' : accessStatus?.error || 'Enter a valid access key to activate access.'}</Text>
          </View>
          <View style={[styles.formCard, { backgroundColor: c.card, borderColor: c.border }]}>
            <Text style={[styles.sectionTitle, { color: c.text, marginBottom: 12 }]}>Verify Key</Text>
            <TextInput value={keyInput} onChangeText={setKeyInput} placeholder="Enter your access key" placeholderTextColor={c.muted} autoCapitalize="characters" autoCorrect={false} style={[styles.keyInput, { color: c.text, borderColor: c.border }]} />
            <TouchableOpacity disabled={keyBusy || !installation} onPress={verifyAccessKey} style={[styles.primaryButton, { backgroundColor: c.blue, opacity: keyBusy || !installation ? 0.65 : 1 }]}><Text style={styles.primaryButtonText}>{keyBusy ? 'Verifying…' : 'Verify Key'}</Text></TouchableOpacity>
            <TouchableOpacity onPress={async () => { try { const url = await getGenerateKeyUrl(); if (!url) { Alert.alert('Generate Key link not set', 'Please ask the MASTER Admin to add a valid HTTPS Generate Key URL in App Settings.'); return; } await Linking.openURL(url); } catch (error) { Alert.alert('Could not open Generate Key', error instanceof Error ? error.message : 'Please try again.'); } }} style={styles.generateButton}><Text style={{ color: c.blue, fontWeight: '700' }}>Generate Key ↗</Text></TouchableOpacity>
          </View>
          <View style={[styles.formCard, { backgroundColor: c.card, borderColor: c.border }]}>
            <Text style={[styles.sectionTitle, { color: c.text }]}>Device Verification</Text>
            <Text style={[styles.muted, { color: c.muted, marginTop: 6 }]}>MASTER automatically verifies this registered device and checks your active Key online whenever the app opens and before Saved is used. VPLINK-based verification will be connected later.</Text>
            <TouchableOpacity onPress={() => Alert.alert('Coming later', 'VPLINK-based device verification will be connected in a future update. MASTER already checks this registered device and its active Key online.')} style={[styles.secondaryButton, { borderColor: c.blue }]}><Text style={{ color: c.blue, fontWeight: '700' }}>VPLINK Verification · Coming Soon</Text></TouchableOpacity>
          </View>
        </ScrollView>
      )}

      <Modal visible={!!offlinePlaying} animationType="fade" onRequestClose={() => setOfflinePlaying(null)} statusBarTranslucent navigationBarTranslucent>
        <View style={{ flex: 1, backgroundColor: '#000', justifyContent: 'center' }}>
          <StatusBar hidden />
          <FullscreenSystemBars hidden={!!offlinePlaying} />
          <View style={{ position: 'absolute', top: 12, left: 14, right: 14, zIndex: 5, flexDirection: 'row', justifyContent: 'flex-end' }}>
            <TouchableOpacity onPress={() => setOfflinePlaying(null)} style={{ backgroundColor: '#FFFFFF20', borderRadius: 20, paddingHorizontal: 15, paddingVertical: 9 }}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>Close</Text>
            </TouchableOpacity>
          </View>
          {offlinePlaying ? <ClassVideoPlayer uri={offlinePlaying.uri} title={offlinePlaying.title} colors={c} resumeKey={'offline-' + offlinePlaying.id} isOffline /> : null}
        </View>
      </Modal>

      <Modal
        visible={Boolean(selected?.kind === 'batch' && batches.find(item => item.id === selected.id)?.html_enabled)}
        animationType="none"
        presentationStyle="fullScreen"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={requestHtmlBatchExit}
      >
        <View style={{ flex: 1, width: '100%', height: '100%', backgroundColor: '#000', paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0 }}>
          <StatusBar hidden={false} barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={c.bg} />
          {selected?.kind === 'batch' ? (
            <ContentBrowser
              batchId={selected.id}
              htmlBatch
              credentials={installation}
              colors={c}
              onExit={() => setSelected(null)}
              onDownloadComplete={() => { listOfflineVideos().then(setOfflineVideos).catch(() => undefined); }}
            />
          ) : null}
        </View>
      </Modal>

      {selected ? (
        <View style={[styles.detailOverlay, { backgroundColor: c.bg, padding: selected.kind === 'platform' ? 0 : 14, paddingTop: selected.kind === 'platform' ? 0 : 12 }]}>
          {selected.kind !== 'platform' ? <View style={styles.detailTopBar}>
            <TouchableOpacity onPress={() => setSelected(null)} style={styles.backRow}><Text style={{ color: c.blue, fontSize: 16 }}>‹  Back</Text></TouchableOpacity>
            {selected.kind === 'batch' ? <Text numberOfLines={1} ellipsizeMode="tail" style={{ color: c.text, fontSize: 15, fontWeight: '900', flex: 1, minWidth: 0, marginLeft: 12 }}>{selected.title}</Text> : null}
          </View> : null}
          {selected.kind === 'batch' ? (
            <View style={{flex:1,minHeight:0}}>
              {!Boolean(batches.find(item => item.id === selected.id)?.html_enabled) ? (
                <ContentBrowser batchId={selected.id} credentials={installation} colors={c} onExit={() => setSelected(null)} onDownloadComplete={() => { listOfflineVideos().then(setOfflineVideos).catch(() => undefined); }} />
              ) : null}
            </View>
          ) : selected.kind === 'platform' ? (() => {
            const platform = platforms.find(item => item.id === selected.id);
            const rawUrl = platform?.web_url?.trim() || '';
            const safeUrl = /^https:\/\//i.test(rawUrl) ? rawUrl : '';
            return safeUrl ? (
              <View style={{ flex: 1, minHeight: 0, overflow: 'hidden', backgroundColor: c.bg }}>
                <View style={{ minHeight: 58, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, borderBottomWidth: 1, borderBottomColor: c.border }}>
                  <TouchableOpacity onPress={() => { if (platformVideoUrl) setPlatformVideoUrl(''); else if (platformPdfUrl) setPlatformPdfUrl(''); else if (platformCanGoBack && platformWebViewRef.current) platformWebViewRef.current.goBack(); else setSelected(null); }} style={{ minWidth: 48, minHeight: 44, justifyContent: 'center' }}><Text style={{ color: c.blue, fontSize: 16, fontWeight: '900' }}>‹ Back</Text></TouchableOpacity>
                  <View style={{ flex: 1, minWidth: 0, marginLeft: 8 }}><Text numberOfLines={1} style={{ color: c.text, fontSize: 15, fontWeight: '900' }}>{platform?.name || 'Web Platform'}</Text><Text style={{ color: c.muted, fontSize: 10, marginTop: 2 }}>WEB PLATFORM</Text></View>
                  <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: c.blue + '18', alignItems: 'center', justifyContent: 'center' }}><Image source={require('./assets/master-logo.jpg')} style={{ width: 27, height: 27 }} resizeMode="contain" /></View>
                </View>
                <View style={{ flex: 1, minHeight: 0 }}>
                  <WebView source={{ uri: safeUrl }} style={[StyleSheet.absoluteFillObject, { backgroundColor: c.bg, opacity: platformVideoUrl || platformPdfUrl ? 0 : 1 }]} originWhitelist={['https://*','http://*']} javaScriptEnabled domStorageEnabled sharedCookiesEnabled setSupportMultipleWindows={false} allowsFullscreenVideo allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} mixedContentMode="compatibility" startInLoadingState
                    injectedJavaScriptBeforeContentLoaded={PLATFORM_MEDIA_CAPTURE_SCRIPT} injectedJavaScript={PLATFORM_MEDIA_CAPTURE_SCRIPT} injectedJavaScriptForMainFrameOnly={false}
                    onMessage={event => { try { const message = JSON.parse(event.nativeEvent.data); if (typeof message.url === 'string' && /^https?:\/\//i.test(message.url)) { if (message.type === 'MASTER_VIDEO_SOURCE') { setPlatformVideoCandidate(message.url); setPlatformVideoTitle(typeof message.title === 'string' ? message.title : 'Platform Video'); setPlatformVideoPromptVisible(true); } else if (message.type === 'MASTER_PDF_SOURCE') { setPlatformVideoPromptVisible(false); setPlatformPdfUrl(message.url); setPlatformPdfTitle(typeof message.title === 'string' ? message.title : 'Platform PDF'); } } } catch { /* Ignore unrelated page messages. */ } }}
                    onShouldStartLoadWithRequest={request => { const cleanUrl = request.url.toLowerCase().split('#')[0].split('?')[0]; if (cleanUrl.endsWith('.pdf') && !request.url.includes('docs.google.com/gview')) { setPlatformVideoPromptVisible(false); setPlatformPdfUrl(request.url); setPlatformPdfTitle(request.url.split('/').pop()?.split(/[?#]/)[0] || 'Platform PDF'); return false; } if (['.mp4','.m4v','.mov','.webm','.m3u8'].some(ext => cleanUrl.endsWith(ext))) { setPlatformVideoCandidate(request.url); setPlatformVideoTitle(request.url.split('/').pop()?.split(/[?#]/)[0] || 'Platform Video'); setPlatformVideoPromptVisible(true); return false; } return true; }}
                    renderLoading={() => <View style={[styles.webLoading, { backgroundColor: c.card }]}><Text style={{ color: c.muted }}>Opening platform…</Text></View>}
                    ref={platformWebViewRef} onNavigationStateChange={state => setPlatformCanGoBack(state.canGoBack)} onLoadStart={() => { setPlatformCanGoBack(false); setPlatformVideoCandidate(''); setPlatformVideoPromptVisible(false); }} onLoadEnd={() => platformWebViewRef.current?.injectJavaScript(PLATFORM_MEDIA_CAPTURE_SCRIPT)}
                    onError={() => Alert.alert('Platform unavailable', 'This website could not be opened. Please try again later.')}
                    onHttpError={() => Alert.alert('Website error', 'The platform website returned an error.')} />
                  {!!platformVideoCandidate && !platformVideoUrl && !platformPdfUrl ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open detected video in MASTER Player" onPress={() => { const url = platformVideoCandidate; platformWebViewRef.current?.injectJavaScript('document.querySelectorAll("video").forEach(video => video.pause()); true;'); setPlatformVideoPromptVisible(false); setPlatformVideoUrl(url); }} style={{ position: 'absolute', right: 18, bottom: 26, width: 64, height: 64, borderRadius: 32, backgroundColor: c.blue, elevation: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF' }}><Text style={{ color: '#fff', fontSize: 24, fontWeight: '900', lineHeight: 28 }}>▶</Text><Text style={{ color: '#fff', fontSize: 8, fontWeight: '900', marginTop: 1 }}>MASTER</Text></TouchableOpacity> : null}

                  {platformVideoUrl ? <View style={{ ...StyleSheet.absoluteFillObject, backgroundColor: c.bg }}>
                    <View style={{ minHeight: 46, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, borderBottomWidth: 1, borderBottomColor: c.border }}><TouchableOpacity onPress={() => setPlatformVideoUrl('')} style={{ paddingVertical: 9, paddingRight: 12 }}><Text style={{ color: c.blue, fontWeight: '900' }}>‹ Platform</Text></TouchableOpacity><Text numberOfLines={1} style={{ color: c.text, fontWeight: '800', flex: 1 }}>{platformVideoTitle || 'Platform Video'}</Text></View>
                    <ScrollView contentContainerStyle={{ padding: 10, paddingBottom: 28 }}><ClassVideoPlayer uri={platformVideoUrl} title={platformVideoTitle || 'Platform Video'} colors={c} headers={{ Referer: safeUrl }} resumeKey={'platform:' + selected.id + ':' + platformVideoUrl} downloadId={'platform:' + selected.id + ':' + platformVideoUrl} /></ScrollView>
                  </View> : null}
                  {platformPdfUrl ? <View style={{ ...StyleSheet.absoluteFillObject, backgroundColor: c.bg }}>
                    <View style={{ minHeight: 46, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, borderBottomWidth: 1, borderBottomColor: c.border }}><TouchableOpacity onPress={() => setPlatformPdfUrl('')} style={{ paddingVertical: 9, paddingRight: 12 }}><Text style={{ color: c.blue, fontWeight: '900' }}>‹ Platform</Text></TouchableOpacity><Text numberOfLines={1} style={{ color: c.text, fontWeight: '800', flex: 1 }}>{platformPdfTitle || 'Platform PDF'}</Text></View>
                    <WebView source={{ uri: 'https://docs.google.com/gview?embedded=1&url=' + encodeURIComponent(platformPdfUrl) }} originWhitelist={['https://*']} javaScriptEnabled domStorageEnabled sharedCookiesEnabled setSupportMultipleWindows={false} startInLoadingState style={{ flex: 1, backgroundColor: c.bg }} onError={() => Alert.alert('Unable to open PDF', 'This PDF cannot be displayed in MASTER. The source may require a private login or block PDF preview.')} />
                  </View> : null}
                </View>
              </View>
            ) : <View style={[styles.formCard, { backgroundColor: c.card, borderColor: c.border, marginTop: 22 }]}><Text style={[styles.tileTitle, { color: c.text }]}>Platform link unavailable</Text><Text style={[styles.muted, { color: c.muted, marginTop: 6 }]}>Admin needs to add a valid HTTPS website link for this platform.</Text></View>;
          })() : null}
          {!!installationError ? <Text style={[styles.muted, { color: c.muted, marginTop: 12 }]}>{installationError}</Text> : null}
        </View>
      ) : null}

      {selected?.kind !== 'platform' ? <View style={[styles.bottomWrap, { backgroundColor: c.bg }]}>
        <View style={[styles.bottomCapsule, { backgroundColor: c.card, borderColor: c.border }]}>
          {(['Home', 'Saved', 'Validity'] as Tab[]).filter(item => item !== 'Saved' || hasSavedAccess).map((item) => {
            const active = tab === item;
            return <TouchableOpacity key={item} onPress={() => { if (item === 'Saved') { void openSavedItems(); return; } setTab(item); setSelected(null); if (item === 'Home') setCatalogPage('home'); }} style={[styles.navItem, active && { backgroundColor: c.blue }]}>
              <Text style={{ color: active ? '#FFFFFF' : c.muted, fontSize: 15 }}>{item === 'Home' ? '⌂' : item === 'Saved' ? '♡' : '◷'}</Text>
              <Text style={{ color: active ? '#FFFFFF' : c.muted, fontSize: 11, fontWeight: active ? '700' : '500' }}>{item}</Text>
            </TouchableOpacity>;
          })}
        </View>
      </View> : null}
    </SafeAreaView>
  );
}

const palette = {
  light: { bg: '#F8F7FC', card: '#FFFFFF', text: '#171D2D', muted: '#85889A', border: '#EAE7F0', blue: '#2582E8', teal: '#159B91' },
  dark: { bg: '#0C1220', card: '#151D2E', text: '#F4F5FC', muted: '#A2A8B8', border: '#29344A', blue: '#5AA2FF', teal: '#42C2B5' },
};
const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { minHeight: 58, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  logoImage: { width: 38, height: 38, borderRadius: 9 },
  heroLogo: { width: 76, height: 76, borderRadius: 24 },
  filterButton: { height: 49, minWidth: 76, maxWidth: 116, borderRadius: 15, borderWidth: 1, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 }, 
  brand: { fontSize: 16, fontWeight: '900', letterSpacing: 1.4, marginLeft: 10 },
  headerIcon: { width: 34, height: 40, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  headerIconText: { fontSize: 23 },
  notificationDot: { position: 'absolute', top: 6, right: 3, width: 9, height: 9, borderRadius: 5, backgroundColor: '#EF4444', borderWidth: 1.5, borderColor: '#FFFFFF' },
  menuBackdrop: { flex: 1, backgroundColor: '#00000035', alignItems: 'flex-end', paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) + 62 : 70, paddingRight: 14 },
  filterBackdrop: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end', padding: 14 },
  filterSheet: { maxHeight: '78%', borderWidth: 1, borderRadius: 22, padding: 16, overflow: 'hidden' },
  filterSheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  filterOption: { minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 9 },
  filterGroupTitle: { fontSize: 10, fontWeight: '900', letterSpacing: 1, marginTop: 14, marginBottom: 4 },
  filterReset: { minHeight: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  menu: { width: 245, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 7, elevation: 18 },
  menuRow: { minHeight: 43, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#71809630' },
  content: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 110 },
  hero: { minHeight: 166, borderRadius: 25, padding: 19, flexDirection: 'row', alignItems: 'center', overflow: 'hidden', borderWidth: 1, borderColor: '#6FA8FF30', shadowColor: '#438BEB', shadowOpacity: 0.13, shadowRadius: 18, shadowOffset: { width: 0, height: 7 }, elevation: 3 },
  eyebrow: { fontSize: 9, fontWeight: '800', letterSpacing: 1.2 },
  heroTitle: { fontSize: 25, lineHeight: 31, fontWeight: '900', marginTop: 8 },
  heroMark: { width: 76, height: 76, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000000', transform: [{ rotate: '-8deg' }], overflow: 'hidden' },
  heroM: { color: '#FFFFFF', fontSize: 52, fontWeight: '900', fontStyle: 'italic' },
  searchBox: { height: 49, borderRadius: 15, borderWidth: 1, marginTop: 17, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' },
  searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
  section: { marginTop: 24 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '800' },
  actionText: { fontSize: 12, fontWeight: '700' },
  tile: { minHeight: 91, borderRadius: 20, borderWidth: 1, padding: 10, flexDirection: 'row', alignItems: 'center', marginBottom: 10, shadowColor: '#5A76A8', shadowOpacity: 0.08, shadowRadius: 11, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  platformArt: { width: 68, height: 68, borderRadius: 13, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  batchGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  categoryTile: { width: '48.2%', borderRadius: 19, borderWidth: 1, padding: 8, marginBottom: 8, overflow: 'hidden', shadowColor: '#5A76A8', shadowOpacity: 0.08, shadowRadius: 11, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  categoryImage: { width: '100%', aspectRatio: 1, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  categoryTitle: { fontSize: 13, lineHeight: 18, fontWeight: '900', marginTop: 8, minHeight: 18 },
  batchTile: { width: '48.2%', borderRadius: 19, borderWidth: 1, padding: 7, marginBottom: 11, overflow: 'hidden', shadowColor: '#5A76A8', shadowOpacity: 0.09, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  batchImageWrap: { width: '100%', aspectRatio: 16 / 9, borderRadius: 11, overflow: 'hidden' },
  batchArt: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  batchTag: { position: 'absolute', left: 7, top: 7, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 5 },
  batchSaveButton: { position: 'absolute', right: 6, top: 5, width: 30, height: 30, borderRadius: 15, backgroundColor: '#00000070', alignItems: 'center', justifyContent: 'center' },
  batchTitle: { fontSize: 13, lineHeight: 18, fontWeight: '800', marginTop: 8, marginHorizontal: 2, minHeight: 36 },
  tileGlyph: { fontSize: 31, fontWeight: '800' },
  tileCopy: { flex: 1, paddingHorizontal: 12 },
  tag: { fontSize: 8, letterSpacing: 1, fontWeight: '900', marginBottom: 3 },
  tileTitle: { fontSize: 14, fontWeight: '800' },
  muted: { fontSize: 11, lineHeight: 17 },
  saveButton: { width: 32, height: 42, alignItems: 'center', justifyContent: 'center' },
  footerNote: { textAlign: 'center', fontSize: 10, marginTop: 17 },
  pageTitle: { fontSize: 25, fontWeight: '900', marginTop: 6, marginBottom: 8 },
  empty: { fontSize: 12, padding: 18, textAlign: 'center' },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingTop: 85, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '800' },
  validityCard: { alignItems: 'center', padding: 25, borderRadius: 22, borderWidth: 1, marginTop: 12 },
  validityCircle: { width: 148, height: 148, borderRadius: 74, borderWidth: 6, alignItems: 'center', justifyContent: 'center' },
  validityValue: { fontSize: 30, fontWeight: '900' },
  formCard: { padding: 17, borderRadius: 19, borderWidth: 1, marginTop: 15 },
  keyInput: { height: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 13, fontSize: 13 },
  primaryButton: { height: 47, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginTop: 11 },
  primaryButtonText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  generateButton: { alignItems: 'center', padding: 13 },
  secondaryButton: { height: 44, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  bottomWrap: { position: 'absolute', bottom: 20, left: 16, right: 16, paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 },
  bottomCapsule: { minHeight: 66, borderRadius: 34, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 5, elevation: 10, shadowColor: '#000000', shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 5 } },
  navItem: { flex: 1, minWidth: 0, height: 50, borderRadius: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  detailOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 30, padding: 14, paddingTop: 12 },
  detailTopBar: { minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 5, marginBottom: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#71809635' },
  platformWeb: { flex: 1, minHeight: 300, marginTop: 14, borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  platformWebView: { flex: 1, backgroundColor: 'transparent' },
  webLoading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  backRow: { height: 40 },
  detailArt: { height: 180, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
});


export default function App() {
  return <SafeAreaProvider><MasterApp /></SafeAreaProvider>;
}
