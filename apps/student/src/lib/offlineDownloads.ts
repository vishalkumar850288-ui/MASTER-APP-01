import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

const STORAGE_KEY = 'master.offline-videos.v1';
const DIRECTORY = 'master-offline-videos/';

export type OfflineVideo = {
  id: string;
  title: string;
  uri: string;
  fileName: string;
  savedAt: number;
};

type ProgressCallback = (written: number, total: number) => void;

async function readManifest(): Promise<OfflineVideo[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed: unknown = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is OfflineVideo =>
      !!item && typeof item === 'object' &&
      typeof (item as OfflineVideo).id === 'string' &&
      typeof (item as OfflineVideo).uri === 'string' &&
      typeof (item as OfflineVideo).title === 'string'
    ) : [];
  } catch {
    return [];
  }
}

export async function listOfflineVideos(): Promise<OfflineVideo[]> {
  const entries = await readManifest();
  const existing: OfflineVideo[] = [];
  for (const entry of entries) {
    const info = await FileSystem.getInfoAsync(entry.uri);
    if (info.exists) existing.push(entry);
  }
  if (existing.length !== entries.length) {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
  }
  return existing.sort((a, b) => b.savedAt - a.savedAt);
}

export async function findOfflineVideo(id: string): Promise<OfflineVideo | null> {
  return (await listOfflineVideos()).find(item => item.id === id) ?? null;
}

export async function saveOfflineVideo(
  sourceUrl: string,
  title: string,
  id: string,
  onProgress?: ProgressCallback,
  headers?: Record<string, string>,
): Promise<OfflineVideo> {
  if (!/^https?:\/\//i.test(sourceUrl)) {
    throw new Error('Only direct video file links can be downloaded.');
  }

  let pathname = '';
  try { pathname = decodeURIComponent(new URL(sourceUrl).pathname).toLowerCase(); } catch { /* validated above */ }
  if (/\.(m3u8|mpd)(?:$|\/)/i.test(pathname)) {
    throw new Error('This is a streaming playlist, not a direct video file. Offline download is not supported for this source.');
  }

  const existing = await findOfflineVideo(id);
  if (existing) return existing;

  const root = FileSystem.documentDirectory;
  if (!root) throw new Error('Device storage is unavailable.');
  const directory = root + DIRECTORY;
  const directoryInfo = await FileSystem.getInfoAsync(directory);
  if (!directoryInfo.exists) await FileSystem.makeDirectoryAsync(directory, { intermediates: true });

  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 72) || 'video';
  const extension = pathname.match(/\.(mp4|m4v|mov|webm|mkv|3gp)$/i)?.[1]?.toLowerCase() || 'mp4';
  const fileName = safeId + '.' + extension;
  const destination = directory + fileName;
  await FileSystem.deleteAsync(destination, { idempotent: true });

  const task = FileSystem.createDownloadResumable(
    sourceUrl,
    destination,
    { headers: headers ?? {} },
    progress => onProgress?.(progress.totalBytesWritten, progress.totalBytesExpectedToWrite),
  );

  try {
    const result = await task.downloadAsync();
    if (!result || result.status < 200 || result.status >= 300) {
      throw new Error(`The video server returned HTTP ${result?.status ?? 'no response'}.`);
    }
    const headers = result.headers || {};
    const contentTypeEntry = Object.entries(headers).find(([key]) => key.toLowerCase() === 'content-type');
    const contentType = String(contentTypeEntry?.[1] || result.mimeType || '').toLowerCase();
    if (contentType.includes('text/html') || contentType.includes('application/json') || contentType.includes('text/plain')) {
      throw new Error('This link did not return a downloadable video file.');
    }
    if (contentType && !contentType.startsWith('video/') && !contentType.includes('application/octet-stream')) {
      throw new Error('The selected link is not a supported video file.');
    }
    const info = await FileSystem.getInfoAsync(result.uri);
    if (!info.exists || ('size' in info && typeof info.size === 'number' && info.size <= 0)) {
      throw new Error('The downloaded video file is empty.');
    }
    const saved: OfflineVideo = {
      id,
      title,
      uri: result.uri,
      fileName,
      savedAt: Date.now(),
    };
    const entries = await readManifest();
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([saved, ...entries.filter(item => item.id !== id)]));
    return saved;
  } catch (error) {
    await FileSystem.deleteAsync(destination, { idempotent: true }).catch(() => undefined);
    throw error;
  }
}

export async function removeOfflineVideo(id: string): Promise<void> {
  const entries = await readManifest();
  const target = entries.find(item => item.id === id);
  if (target) await FileSystem.deleteAsync(target.uri, { idempotent: true }).catch(() => undefined);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(entries.filter(item => item.id !== id)));
}
