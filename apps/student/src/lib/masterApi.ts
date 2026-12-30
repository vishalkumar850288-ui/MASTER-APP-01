import { supabase, isSupabaseConfigured } from './supabase';

export type InstallationCredentials = {
  installId: string;
  installToken: string;
};

export type AccessStatus = {
  ok: boolean;
  has_access?: boolean;
  expires_at?: string | null;
  verified?: boolean;
  blocked?: boolean;
  device_verified?: boolean;
  verification_required?: boolean;
  verified_until?: string | null;
  server_now?: string;
  error?: string;
};

export type HomeCategory = {
  id: string;
  name: string;
  thumbnail_url: string | null;
  sort_order: number;
};

export type HomeBatch = {
  id: string;
  category_id: string | null;
  title: string;
  banner_url: string | null;
  description: string | null;
  is_featured: boolean;
  sort_order: number;
  html_enabled: boolean;
  subject_names: string[];
};

export type HomePlatform = {
  id: string;
  name: string;
  banner_url: string | null;
  platform_type: string;
  web_url: string | null;
  is_free: boolean;
  sort_order: number;
};

export type AppMenuButton = { id:string; text:string; url:string|null; placement:string; icon:string|null; sort_order:number; is_active:boolean };
export type AppInfoPage = { slug:string; title:string; body:string; is_active:boolean };

export async function loadAppMenuConfig(): Promise<{buttons:AppMenuButton[]; pages:AppInfoPage[]}> {
  requireConfig();
  const [buttons,pages] = await Promise.all([
    supabase!.from('app_buttons').select('id,text,url,placement,icon,sort_order,is_active').eq('is_active',true).eq('placement','menu').order('sort_order'),
    supabase!.from('app_pages').select('slug,title,body,is_active').eq('is_active',true),
  ]);
  if(buttons.error) throw new Error(buttons.error.message);
  if(pages.error) throw new Error(pages.error.message);
  return {buttons:(buttons.data??[]) as AppMenuButton[],pages:(pages.data??[]) as AppInfoPage[]};
}

export type ContentItem = {
  id: string;
  title: string;
  sort_order?: number;
  [key: string]: unknown;
};

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

function requireConfig() {
  if (!isSupabaseConfigured || !supabaseUrl || !publishableKey) {
    throw new Error('MASTER is not configured. Add the Supabase URL and publishable key.');
  }
}

async function edge<T>(
  functionName: 'master-access' | 'master-content' | 'master-html' | 'master-notifications',
  payload: Record<string, unknown>,
): Promise<T> {
  requireConfig();
  const response = await fetch(`${supabaseUrl}/functions/v1/${functionName}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: publishableKey! },
    body: JSON.stringify(payload),
  });
  const responseText = await response.text();
  let result: any;
  try { result = responseText ? JSON.parse(responseText) : null; }
  catch { throw new Error(`MASTER server returned an unreadable response (HTTP ${response.status}).`); }
  if (!response.ok || result?.ok === false) {
    throw new Error(String(result?.error ?? `Request failed (HTTP ${response.status})`));
  }
  if (!result || typeof result !== 'object') {
    throw new Error('MASTER server returned an empty response. Please try again.');
  }
  return result as T;
}

export async function loadHomeData() {
  requireConfig();
  const [categories, batches, platforms] = await Promise.all([
    supabase!.from('categories')
      .select('id,name,thumbnail_url,sort_order')
      .eq('is_active', true)
      .is('deleted_at', null)
      .order('sort_order'),
    supabase!.from('batches')
      .select('id,category_id,title,banner_url,description,is_featured,sort_order,html_enabled,subject_names')
      .eq('is_active', true)
      .is('deleted_at', null)
      .or(`publish_at.is.null,publish_at.lte.${new Date().toISOString()}`)
      .order('sort_order'),
    supabase!.from('platforms')
      .select('id,name,banner_url,platform_type,web_url,is_free,sort_order')
      .eq('is_active', true)
      .is('deleted_at', null)
      .order('sort_order'),
  ]);

  const firstError = categories.error ?? batches.error ?? platforms.error;
  if (firstError) throw new Error(firstError.message);
  return {
    categories: (categories.data ?? []) as HomeCategory[],
    batches: (batches.data ?? []) as HomeBatch[],
    platforms: (platforms.data ?? []) as HomePlatform[],
  };
}

export function registerInstallation(credentials: InstallationCredentials) {
  return edge<AccessStatus>('master-access', {
    action: 'register',
    install_id: credentials.installId,
    install_token: credentials.installToken,
  });
}

export function checkPlatformAccess(credentials: InstallationCredentials, platformId: string) {
  return edge<AccessStatus>('master-access', {
    action: 'platform_access',
    install_id: credentials.installId,
    install_token: credentials.installToken,
    platform_id: platformId,
  });
}

export function getAccessStatus(credentials: InstallationCredentials) {
  return edge<AccessStatus>('master-access', {
    action: 'status',
    install_id: credentials.installId,
    install_token: credentials.installToken,
  });
}

export function redeemAccessKey(credentials: InstallationCredentials, key: string) {
  return edge<AccessStatus>('master-access', {
    action: 'redeem',
    install_id: credentials.installId,
    install_token: credentials.installToken,
    key: key.trim(),
  });
}

export function loadProtectedContent(
  credentials: InstallationCredentials,
  batchId: string,
  action: 'children' | 'subjects' | 'chapters' | 'topics' | 'classes' | 'class_resources',
  parent: { batch_id?: string; subject_id?: string; chapter_id?: string; topic_id?: string; class_id?: string; parent_type?: string; parent_id?: string },
) {
  return edge<{ ok: true; items?: ContentItem[]; pdfs?: ContentItem[]; quizzes?: ContentItem[]; access: AccessStatus }>(
    'master-content',
    {
      action,
      install_id: credentials.installId,
      install_token: credentials.installToken,
      batch_id: batchId,
      ...parent,
    },
  );
}

export function refreshProtectedMedia(
  credentials: InstallationCredentials,
  batchId: string,
  mediaType: 'video' | 'pdf' | 'quiz',
  id: string,
) {
  return edge<{ ok: true; url: string | null; quiz_type?: string | null; quiz_html?: string | null; expires_in: number; access: AccessStatus }>(
    'master-content',
    {
      action: 'refresh_media',
      install_id: credentials.installId,
      install_token: credentials.installToken,
      batch_id: batchId,
      media_type: mediaType,
      node_id: id,
    },
  );
}

export async function getAdminPanelUrl(): Promise<string | null> {
  requireConfig();
  const { data, error } = await supabase!
    .from('app_settings')
    .select('value')
    .eq('key', 'admin_url')
    .maybeSingle();
  if (error) throw new Error(error.message);
  const url = data?.value && typeof data.value === 'object' ? (data.value as { url?: unknown }).url : null;
  return typeof url === 'string' && /^https:\/\//i.test(url.trim()) ? url.trim() : null;
}


export async function getGenerateKeyUrl(): Promise<string | null> {
  requireConfig();
  const { data, error } = await supabase!
    .from('app_settings')
    .select('value')
    .eq('key', 'generate_key_url')
    .maybeSingle();
  if (error) throw new Error(error.message);
  const url = data?.value && typeof data.value === 'object' ? (data.value as { url?: unknown }).url : null;
  return typeof url === 'string' && /^https:\/\//i.test(url.trim()) ? url.trim() : null;
}


export type MasterNotification = {
  id: string;
  title: string;
  body: string;
  published_at: string;
  created_at: string;
  is_read?: boolean;
  image_urls?: string[];
};

export async function loadNotifications(credentials: InstallationCredentials): Promise<MasterNotification[]> {
  const result = await edge<{ ok: true; items?: MasterNotification[] }>('master-notifications', {
    action: 'list', install_id: credentials.installId, install_token: credentials.installToken,
  });
  return result.items ?? [];
}

export async function markNotificationRead(credentials: InstallationCredentials, notificationId: string): Promise<void> {
  await edge<{ ok: true }>('master-notifications', {
    action: 'mark_read', install_id: credentials.installId, install_token: credentials.installToken,
    notification_id: notificationId,
  });
}


export async function loadHtmlBatch(credentials: InstallationCredentials, batchId: string): Promise<string> {
  const result = await edge<{ ok: boolean; url?: string; error?: string }>('master-html', {
    action: 'load_html_batch',
    install_id: credentials.installId,
    install_token: credentials.installToken,
    batch_id: batchId,
  });
  if (!result.url) throw new Error(result.error || 'HTML batch is not available.');
  return result.url;
}
