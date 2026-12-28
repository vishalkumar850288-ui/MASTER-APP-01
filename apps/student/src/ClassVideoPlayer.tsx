import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, BackHandler, Modal, Platform, Pressable, ScrollView, StatusBar, Text, TouchableOpacity,
  View, useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEvent } from 'expo';
import { VideoView, useVideoPlayer } from 'expo-video';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as Brightness from 'expo-brightness';
import * as NavigationBar from 'expo-navigation-bar';
import SystemNavigationBar from 'react-native-system-navigation-bar';
import FullscreenSystemBars from './FullscreenSystemBars';
import { findOfflineVideo, saveOfflineVideo } from './lib/offlineDownloads';
import { WebView } from 'react-native-webview';

type PlayerColors = { card: string; text: string; muted: string; border: string; blue: string };
type Props = {
  uri: string;
  title: string;
  colors: PlayerColors;
  resumeKey?: string;
  nextTitle?: string;
  onNext?: () => void;
  downloadId?: string;
  isOffline?: boolean;
  onDownloadComplete?: () => void;
  headers?: Record<string, string>;
};

function youtubeId(value: string): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0] ?? '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (['youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)) {
      const parts = url.pathname.split('/').filter(Boolean);
      const id = url.pathname === '/watch' ? url.searchParams.get('v') :
        ['embed', 'shorts', 'live'].includes(parts[0]) ? parts[1] : null;
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
  } catch { return null; }
  return null;
}

const speeds = Array.from({ length: 26 }, (_, index) => Number((0.5 + index * 0.1).toFixed(1)));
const fmt = (value: number) => {
  const safe = Math.max(0, Number.isFinite(value) ? value : 0);
  return `${Math.floor(safe / 60)}:${String(Math.floor(safe % 60)).padStart(2, '0')}`;
};
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const applyFullscreenSystemBars = async (hidden: boolean) => {
  StatusBar.setHidden(hidden, 'none');
  if (Platform.OS !== 'android') return;
  try {
    if (hidden) {
      // Native WindowInsetsController immersive-sticky works with both
      // three-button and gesture navigation, including Android 15+ edge-to-edge.
      await SystemNavigationBar.setImmersive('sticky');
      await NavigationBar.setVisibilityAsync('hidden');
    } else {
      await SystemNavigationBar.setImmersive('sticky', false);
      await SystemNavigationBar.show('both');
      await NavigationBar.setVisibilityAsync('visible');
    }
  } catch {
    // Keep the player usable on OEM builds that restrict a system-bar operation.
  }
};


async function persistCompleted(key: string, storageKey: string) {
  try {
    const raw = await AsyncStorage.getItem(storageKey);
    const previous = JSON.parse(raw || '[]') as unknown;
    const list = Array.isArray(previous) ? previous.filter((item): item is string => typeof item === 'string') : [];
    if (!list.includes(key)) list.push(key);
    await AsyncStorage.setItem(storageKey, JSON.stringify(list));
  } catch { /* Completion state is best-effort if device storage is unavailable. */ }
}

function Mp4Player({ uri, title, colors, resumeKey, nextTitle, onNext, downloadId, isOffline, onDownloadComplete, headers }: Props) {
  const player = useVideoPlayer({ uri, headers, metadata: { title } }, instance => {
    instance.timeUpdateEventInterval = 0.5;
    instance.preservesPitch = true;
    instance.keepScreenOnWhilePlaying = true;
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { currentTime } = useEvent(player, 'timeUpdate', {
    currentTime: player.currentTime, currentLiveTimestamp: null,
    currentOffsetFromLive: null, bufferedPosition: 0,
  });
  const { status } = useEvent(player, 'statusChange', {
    status: player.status, oldStatus: undefined, error: undefined,
  });
  const { volume } = useEvent(player, 'volumeChange', { volume: player.volume, oldVolume: undefined });
  const { width, height } = useWindowDimensions();

  const [full, setFull] = useState(false);
  const [autoFull, setAutoFull] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [controlsPulse, setControlsPulse] = useState(0);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [brightness, setBrightness] = useState(0.65);
  const [indicator, setIndicator] = useState('');
  const [completed, setCompleted] = useState(false);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [seekWidth, setSeekWidth] = useState(1);
  const [restored, setRestored] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloaded, setDownloaded] = useState(!!isOffline);
  const [downloadProgress, setDownloadProgress] = useState(0);

  const manualFull = useRef(false);
  const lastLandscape = useRef(width > height);
  const firstOrientation = useRef(true);
  const lastSavedSecond = useRef(-1);
  // Keep the latest position outside player access so unmount cleanup never
  // calls into an Expo VideoPlayer that useVideoPlayer may already have released.
  const latestCurrentTime = useRef(0);
  latestCurrentTime.current = currentTime;
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const lastTap = useRef<{ at: number; side: 'left' | 'right' } | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const indicatorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heldForSpeed = useRef(false);
  const initialBrightness = useRef<number | null>(null);
  const positionKey = `master.video.position.${resumeKey || encodeURIComponent(uri).slice(0, 120)}`;
  const completedKey = 'master.video.completed.v1';
  const stableDownloadId = downloadId || resumeKey || uri;

  const showIndicator = (message: string) => {
    setIndicator(message);
    if (indicatorTimer.current) clearTimeout(indicatorTimer.current);
    indicatorTimer.current = setTimeout(() => setIndicator(''), 1200);
  };
  const revealControls = () => {
    setControlsVisible(true);
    setControlsPulse(value => value + 1);
  };
  const togglePlayback = () => {
    if (isPlaying) player.pause();
    else player.play();
    revealControls();
  };
  const enterFull = () => {
    manualFull.current = true;
    setAutoFull(false);
    setFull(true);
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => undefined);
    revealControls();
  };
  const exitFull = () => {
    manualFull.current = false;
    setAutoFull(false);
    setFull(false);
    ScreenOrientation.unlockAsync().catch(() => undefined);
    setLocked(false);
    revealControls();
  };

  useEffect(() => {
    const landscape = width > height;
    if (firstOrientation.current) {
      firstOrientation.current = false;
      if (landscape) { setAutoFull(true); setFull(true); }
    } else if (landscape && !lastLandscape.current && !manualFull.current) {
      setAutoFull(true);
      setFull(true);
    } else if (!landscape && lastLandscape.current && autoFull) {
      setFull(false);
      setAutoFull(false);
    }
    lastLandscape.current = landscape;
  }, [width, height, autoFull]);

  // Android fullscreen behavior is handled automatically per device navigation mode.
  // Use native immersive-sticky mode instead of relying only on Expo's
  // navigation-bar visibility API (which cannot hide gesture navigation).
  // Transient bars may appear only during a system-edge swipe and auto-hide.
  useEffect(() => {
    void applyFullscreenSystemBars(full);
  }, [full]);

  // Re-apply after Android returns the app to the foreground.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void applyFullscreenSystemBars(full);
    });
    return () => subscription.remove();
  }, [full]);

  // Restore Android system UI only when the player is actually unmounted.
  useEffect(() => () => {
    void applyFullscreenSystemBars(false);
  }, []);

  useEffect(() => {
    let active = true;
    if (!isOffline) {
      findOfflineVideo(stableDownloadId).then(item => { if (active) setDownloaded(!!item); }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [stableDownloadId, isOffline]);

  useEffect(() => {
    if (full && manualFull.current) {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => undefined);
    } else {
      ScreenOrientation.unlockAsync().catch(() => undefined);
    }
    return () => { ScreenOrientation.unlockAsync().catch(() => undefined); };
  }, [full]);

  useEffect(() => {
    const subscription = player.addListener('playToEnd', () => {
      setCompleted(true);
      persistCompleted(resumeKey || uri, completedKey);
      AsyncStorage.removeItem(positionKey).catch(() => undefined);
      if (onNext) setNextCountdown(5);
    });
    return () => subscription.remove();
  }, [player, completedKey, positionKey, resumeKey, uri, onNext]);

  useEffect(() => {
    if (status !== 'readyToPlay' || restored) return;
    let active = true;
    AsyncStorage.multiGet([positionKey, completedKey]).then(values => {
      if (!active) return;
      const savedPosition = Number(values[0]?.[1] || 0);
      const done = JSON.parse(values[1]?.[1] || '[]') as unknown;
      if (Array.isArray(done) && done.includes(resumeKey || uri)) setCompleted(true);
      if (savedPosition > 3 && savedPosition < Math.max(0, player.duration - 3)) {
        player.currentTime = savedPosition;
      }
      setRestored(true);
      player.play();
    }).catch(() => {
      if (active) { setRestored(true); player.play(); }
    });
    return () => { active = false; };
  }, [status, restored, player, positionKey, completedKey, resumeKey, uri]);

  useEffect(() => {
    if (!restored || currentTime <= 0) return;
    const second = Math.floor(currentTime);
    if (second === lastSavedSecond.current || second % 2 !== 0) return;
    lastSavedSecond.current = second;
    AsyncStorage.setItem(positionKey, String(second)).catch(() => undefined);
  }, [currentTime, restored, positionKey]);

  useEffect(() => {
    let active = true;
    Brightness.getBrightnessAsync().then(value => {
      if (active) { initialBrightness.current = value; setBrightness(value); }
    }).catch(() => undefined);
    return () => {
      active = false;
      if (initialBrightness.current !== null) {
        Brightness.setBrightnessAsync(initialBrightness.current).catch(() => undefined);
      }
      if (tapTimer.current) clearTimeout(tapTimer.current);
      if (indicatorTimer.current) clearTimeout(indicatorTimer.current);
      AsyncStorage.setItem(positionKey, String(Math.floor(latestCurrentTime.current))).catch(() => undefined);
    };
  }, [positionKey]);

  useEffect(() => {
    if (!controlsVisible || !isPlaying || locked) return;
    const timer = setTimeout(() => setControlsVisible(false), 3000);
    return () => clearTimeout(timer);
  }, [controlsVisible, controlsPulse, isPlaying, locked]);

  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0) { setNextCountdown(null); onNext?.(); return; }
    const timer = setTimeout(() => setNextCountdown(value => value === null ? null : value - 1), 1000);
    return () => clearTimeout(timer);
  }, [nextCountdown, onNext]);

  useEffect(() => {
    if (!full) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      exitFull();
      return true;
    });
    return () => back.remove();
  }, [full]);

  const seekTo = (x: number) => {
    if (player.duration > 0) player.currentTime = clamp(x / seekWidth, 0, 1) * player.duration;
  };
  const handleTap = (x: number) => {
    if (!full) { setControlsVisible(value => !value); setControlsPulse(value => value + 1); return; }
    if (locked) return;
    const side: 'left' | 'right' = x < width / 2 ? 'left' : 'right';
    const now = Date.now();
    if (lastTap.current && lastTap.current.side === side && now - lastTap.current.at < 320) {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      tapTimer.current = null;
      lastTap.current = null;
      player.seekBy(side === 'left' ? -10 : 10);
      showIndicator(side === 'left' ? '−10 seconds' : '+10 seconds');
      revealControls();
      return;
    }
    lastTap.current = { at: now, side };
    if (tapTimer.current) clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => {
      setControlsVisible(value => !value);
      setControlsPulse(value => value + 1);
      tapTimer.current = null;
      lastTap.current = null;
    }, 320);
  };
  const handleTouchStart = (event: any) => {
    const touch = event.nativeEvent.touches?.[0];
    if (touch) touchStart.current = { x: touch.pageX, y: touch.pageY };
  };
  const handleTouchEnd = (event: any) => {
    const start = touchStart.current;
    const touch = event.nativeEvent.changedTouches?.[0];
    touchStart.current = null;
    if (!full || locked || !start || !touch) return;
    const dx = touch.pageX - start.x;
    const dy = touch.pageY - start.y;
    if (Math.abs(dy) < 28 || Math.abs(dy) < Math.abs(dx)) return;
    const isRight = start.x >= width / 2;
    if (isRight) {
      const nextVolume = clamp(player.volume - dy / 260, 0, 1);
      player.volume = nextVolume;
      showIndicator(`Volume ${Math.round(nextVolume * 100)}%`);
    } else {
      const nextBrightness = clamp(brightness - dy / 260, 0.08, 1);
      setBrightness(nextBrightness);
      Brightness.setBrightnessAsync(nextBrightness).catch(() => showIndicator('Brightness control unavailable'));
      showIndicator(`Brightness ${Math.round(nextBrightness * 100)}%`);
    }
    revealControls();
  };
  const adjustVolume = (delta: number) => {
    const next = clamp(player.volume + delta, 0, 1);
    player.volume = next;
    showIndicator(`Volume ${Math.round(next * 100)}%`);
    revealControls();
  };
  const markCompleted = () => {
    setCompleted(true);
    AsyncStorage.setItem(completedKey, JSON.stringify([resumeKey || uri])).catch(() => undefined);
    AsyncStorage.removeItem(positionKey).catch(() => undefined);
    revealControls();
  };
  const retry = () => {
    player.replace(uri);
    player.play();
  };
  const handleDownload = async () => {
    if (downloadBusy || downloaded || isOffline) return;
    setDownloadBusy(true);
    setDownloadProgress(0);
    try {
      await saveOfflineVideo(uri, title, stableDownloadId, (written, total) => {
        if (total > 0) setDownloadProgress(clamp(written / total, 0, 1));
      }, headers);
      setDownloaded(true);
      showIndicator('Saved for offline playback');
      onDownloadComplete?.();
    } catch (error) {
      Alert.alert('Download unavailable', error instanceof Error ? error.message : 'This video could not be downloaded.');
    } finally {
      setDownloadBusy(false);
    }
  };

  const topControls = (fullscreen: boolean) => (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: fullscreen ? 16 : 7, paddingHorizontal: fullscreen ? 18 : 10 }}>
      <View style={{ minHeight: 42, borderRadius: 13, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#0009' }}>
        <Text numberOfLines={1} style={{ color: '#fff', fontSize: 12, fontWeight: '800', flex: 1, marginRight: 10 }}>{title}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {!isOffline ? <TouchableOpacity disabled={downloadBusy || downloaded} onPress={handleDownload} style={{ minHeight: 32, minWidth: 34, paddingHorizontal: 7, borderRadius: 9, backgroundColor: downloaded ? '#168A55' : '#FFFFFF20', alignItems: 'center', justifyContent: 'center', opacity: downloadBusy ? 0.8 : 1 }}><Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>{downloaded ? '✓' : downloadBusy ? (downloadProgress > 0 ? Math.round(downloadProgress * 100) + '%' : '…') : '↓'}</Text></TouchableOpacity> : null}
          <TouchableOpacity onPress={() => { setQualityOpen(true); revealControls(); }} style={{ minHeight: 32, minWidth: 48, paddingHorizontal: 9, borderRadius: 9, backgroundColor: '#FFFFFF20', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Auto</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { setSpeedOpen(true); revealControls(); }} style={{ minHeight: 32, minWidth: 48, paddingHorizontal: 9, borderRadius: 9, backgroundColor: '#FFFFFF20', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{speed.toFixed(1)}×</Text>
          </TouchableOpacity>
          {fullscreen ? <TouchableOpacity onPress={exitFull} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 20 }}>✕</Text></TouchableOpacity> : <TouchableOpacity onPress={enterFull} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 21 }}>⛶</Text></TouchableOpacity>}
        </View>
      </View>
    </View>
  );

  const controls = (fullscreen: boolean) => (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: fullscreen ? 18 : 9, paddingBottom: fullscreen ? 14 : 7 }}>
      <View style={{ backgroundColor: '#000B', borderRadius: 14, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 9 }}>
        <View
          onLayout={event => setSeekWidth(Math.max(1, event.nativeEvent.layout.width))}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={event => seekTo(event.nativeEvent.locationX)}
          onResponderMove={event => seekTo(event.nativeEvent.locationX)}
          style={{ height: 25, justifyContent: 'center', marginBottom: 2 }}
        >
          <View style={{ height: 4, backgroundColor: '#FFFFFF55', borderRadius: 4, overflow: 'hidden' }}>
            <View style={{ height: 4, width: `${player.duration > 0 ? clamp(currentTime / player.duration, 0, 1) * 100 : 0}%`, backgroundColor: colors.blue }} />
          </View>
          <View style={{ position: 'absolute', left: `${player.duration > 0 ? clamp(currentTime / player.duration, 0, 1) * 100 : 0}%`, width: 12, height: 12, marginLeft: -6, borderRadius: 6, backgroundColor: colors.blue, borderWidth: 2, borderColor: '#fff' }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={{ color: '#fff', fontSize: 11, fontVariant: ['tabular-nums'] }}>{fmt(currentTime)} / {fmt(player.duration)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: fullscreen ? 15 : 11 }}>
            <TouchableOpacity onPress={() => player.seekBy(-10)} style={{ minWidth: 34, minHeight: 34, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>↶10</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => adjustVolume(-0.1)} style={{ minWidth: 34, minHeight: 34, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>VOL−</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => adjustVolume(0.1)} style={{ minWidth: 34, minHeight: 34, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>VOL+</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => player.seekBy(10)} style={{ minWidth: 34, minHeight: 34, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>10↷</Text></TouchableOpacity>
            <TouchableOpacity onPress={markCompleted} style={{ minWidth: 36, minHeight: 34, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: completed ? '#7EE0A4' : '#fff', fontSize: 11, fontWeight: '800' }}>{completed ? '✓' : 'Done'}</Text></TouchableOpacity>
            {fullscreen ? <TouchableOpacity onPress={() => setLocked(value => !value)} style={{ minWidth: 34, minHeight: 34, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: locked ? '#7EE0A4' : '#fff', fontSize: 11, fontWeight: '800' }}>{locked ? '🔓' : '🔒'}</Text></TouchableOpacity> : null}
          </View>
        </View>
      </View>
    </View>
  );

  const videoSurface = (fullscreen: boolean) => (
    <View style={{ flex: fullscreen ? 1 : undefined, width: '100%', aspectRatio: fullscreen ? undefined : 16 / 9, backgroundColor: '#000', justifyContent: 'center', overflow: 'hidden' }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <VideoView
        player={player}
        style={{ width: '100%', height: '100%' }}
        contentFit="contain"
        nativeControls={false}
        allowsPictureInPicture
        startsPictureInPictureAutomatically
      />
      {!locked ? (
        <Pressable
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          onPress={event => handleTap(event.nativeEvent.locationX)}
          onLongPress={() => { heldForSpeed.current = true; player.playbackRate = 2; showIndicator('2x speed'); }}
          onPressOut={() => { if (heldForSpeed.current) { heldForSpeed.current = false; player.playbackRate = speed; showIndicator(`${speed.toFixed(1)}x`); } }}
          delayLongPress={350}
        />
      ) : null}
      {controlsVisible && !locked ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'center', alignItems: 'center' }}>
          <TouchableOpacity onPress={togglePlayback} style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#0009', borderWidth: 1, borderColor: '#FFFFFF66', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontSize: 25, fontWeight: '900' }}>{isPlaying ? 'Ⅱ' : '▶'}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {locked ? (
        <TouchableOpacity onPress={() => setLocked(false)} style={{ position: 'absolute', top: 14, right: 14, backgroundColor: '#000B', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 22 }}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>Unlock screen</Text>
        </TouchableOpacity>
      ) : null}
      {controlsVisible && !locked ? topControls(fullscreen) : null}
      {controlsVisible && !locked ? controls(fullscreen) : null}
      {status === 'loading' ? <View pointerEvents="none" style={{ position: 'absolute', alignSelf: 'center', backgroundColor: '#0009', padding: 14, borderRadius: 30 }}><ActivityIndicator color="#fff" size="large" /></View> : null}
      {status === 'error' ? (
        <View style={{ position: 'absolute', alignSelf: 'center', alignItems: 'center', backgroundColor: '#000D', padding: 18, borderRadius: 15, maxWidth: '85%' }}>
          <Text style={{ color: '#fff', fontWeight: '800', textAlign: 'center' }}>Video could not load. Check your internet connection.</Text>
          <TouchableOpacity onPress={retry} style={{ marginTop: 12, backgroundColor: colors.blue, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 20 }}><Text style={{ color: '#fff', fontWeight: '800' }}>Retry</Text></TouchableOpacity>
        </View>
      ) : null}
      {!!indicator ? <View pointerEvents="none" style={{ position: 'absolute', alignSelf: 'center', top: '42%', backgroundColor: '#000C', borderRadius: 24, paddingHorizontal: 18, paddingVertical: 11 }}><Text style={{ color: '#fff', fontWeight: '800' }}>{indicator}</Text></View> : null}
      {nextCountdown !== null ? (
        <View style={{ position: 'absolute', top: 12, right: 12, backgroundColor: '#000D', padding: 12, borderRadius: 12, maxWidth: 220 }}>
          <Text style={{ color: '#fff', fontSize: 11 }}>Next: {nextTitle || 'Next video'} · {nextCountdown}s</Text>
          <TouchableOpacity onPress={() => setNextCountdown(null)}><Text style={{ color: '#8DB8FF', marginTop: 6, fontWeight: '800' }}>Cancel</Text></TouchableOpacity>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: '#000', overflow: 'hidden', marginBottom: 18 }}>
      {!full ? videoSurface(false) : <View style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' }} />}
      <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', padding: 12 }}>{title}</Text>
      <Text style={{ color: '#AAB6C8', fontSize: 10, paddingHorizontal: 12, paddingBottom: 10 }}>Tap to show controls · Fullscreen for gestures · Playback resumes where you left off</Text>

      <Modal visible={full} animationType="fade" onRequestClose={exitFull} supportedOrientations={['landscape', 'portrait']} statusBarTranslucent navigationBarTranslucent>
        <StatusBar hidden={full} />
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <FullscreenSystemBars hidden={full} />
          {videoSurface(true)}
        </View>
      </Modal>

      <Modal visible={speedOpen} transparent animationType="fade" onRequestClose={() => setSpeedOpen(false)}>
        <Pressable onPress={() => setSpeedOpen(false)} style={{ flex: 1, backgroundColor: '#000A', justifyContent: 'center', padding: 20 }}>
          <Pressable onPress={() => undefined} style={{ maxHeight: '75%', backgroundColor: colors.card, borderRadius: 18, padding: 17 }}>
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: '900', marginBottom: 13 }}>Playback speed</Text>
            <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {speeds.map(value => (
                <TouchableOpacity key={value} onPress={() => { setSpeed(value); player.playbackRate = value; setSpeedOpen(false); revealControls(); }} style={{ width: '22%', minHeight: 42, borderRadius: 10, backgroundColor: speed === value ? colors.blue : colors.blue + '18', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: speed === value ? '#fff' : colors.text, fontWeight: '800', fontSize: 11 }}>{value.toFixed(1)}x</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={qualityOpen} transparent animationType="fade" onRequestClose={() => setQualityOpen(false)}>
        <Pressable onPress={() => setQualityOpen(false)} style={{ flex: 1, backgroundColor: '#000A', justifyContent: 'center', padding: 22 }}>
          <Pressable onPress={() => undefined} style={{ backgroundColor: colors.card, borderRadius: 18, padding: 17 }}>
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: '900' }}>Video quality</Text>
            {['Auto', '360p', '720p', '1080p'].map((quality, index) => (
              <View key={quality} style={{ minHeight: 43, justifyContent: 'center', borderBottomWidth: index === 3 ? 0 : 1, borderBottomColor: colors.border }}>
                <Text style={{ color: index === 0 ? colors.blue : colors.muted, fontWeight: index === 0 ? '900' : '600' }}>{quality}{index === 0 ? '  ·  Source controlled' : '  ·  Not provided by this link'}</Text>
              </View>
            ))}
            <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 10 }}>This video link supplies one stream. MASTER will not show a quality that the source does not provide.</Text>
            <TouchableOpacity onPress={() => setQualityOpen(false)} style={{ marginTop: 13, padding: 12, borderRadius: 11, backgroundColor: colors.blue + '18', alignItems: 'center' }}><Text style={{ color: colors.text, fontWeight: '800' }}>Close</Text></TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function MarshmallowPlayer({ uri, title, colors }: Props) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={{ overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: '#000', marginBottom: 18 }}>
      <View style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' }}>
        <WebView
          source={{ uri }}
          originWhitelist={['https://*']}
          javaScriptEnabled
          domStorageEnabled
          allowsFullscreenVideo
          mediaPlaybackRequiresUserAction={false}
          allowsInlineMediaPlayback={false}
          thirdPartyCookiesEnabled
          sharedCookiesEnabled
          setSupportMultipleWindows={false}
          mixedContentMode="never"
          onError={() => setFailed(true)}
          onHttpError={() => setFailed(true)}
          style={{ flex: 1, backgroundColor: '#000' }}
        />
        {failed ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 12, right: 12, bottom: 12, padding: 10, borderRadius: 10, backgroundColor: '#000C' }}>
            <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '700', fontSize: 11 }}>Official provider player could not be loaded. Check your internet connection.</Text>
          </View>
        ) : null}
      </View>
      <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700', padding: 12 }}>{title}</Text>
      <Text style={{ color: '#AAB6C8', fontSize: 10, paddingHorizontal: 12, paddingBottom: 10 }}>Official protected-content player · DRM handled by the provider</Text>
    </View>
  );
}

function isMarshmallowPlayer(value: string): boolean {
  try {
    return new URL(value).hostname.toLowerCase() === 'player.marshmallowapi.workers.dev';
  } catch {
    return false;
  }
}

function YouTubePlayer({ uri, title, colors }: Props) {
  const id = youtubeId(uri);
  if (!id) return <View style={{ padding: 14, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, marginBottom: 18 }}><Text style={{ color: colors.text, fontWeight: '700' }}>This YouTube link is not valid.</Text></View>;
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1"></head><body style="margin:0;background:#000"><iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&controls=1&rel=0&modestbranding=1" title="${title.replace(/[&<>"]/g, '')}" style="position:absolute;inset:0;width:100%;height:100%;border:0" allow="accelerometer;autoplay;clipboard-write;encrypted-media;gyroscope;picture-in-picture;web-share" allowfullscreen></iframe></body></html>`;
  return (
    <View style={{ overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: '#000', marginBottom: 18 }}>

      <View style={{ width: '100%', aspectRatio: 16 / 9 }}>
        <WebView source={{ html, baseUrl: 'https://www.youtube-nocookie.com' }} originWhitelist={['https://www.youtube-nocookie.com', 'https://www.youtube.com', 'about:blank']} javaScriptEnabled domStorageEnabled allowsFullscreenVideo mediaPlaybackRequiresUserAction={false} allowsInlineMediaPlayback mixedContentMode="never" style={{ backgroundColor: '#000' }} />
      </View>
      <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700', padding: 12 }}>{title}</Text>
    </View>
  );
}

export default function ClassVideoPlayer(props: Props) {
  if (isMarshmallowPlayer(props.uri)) return <MarshmallowPlayer {...props} />;
  return youtubeId(props.uri) ? <YouTubePlayer {...props} /> : <Mp4Player {...props} />;
}
