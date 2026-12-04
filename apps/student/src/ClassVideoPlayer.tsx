import React from 'react';
import { Text, View } from 'react-native';
import { VideoView, useVideoPlayer } from 'expo-video';
import { WebView } from 'react-native-webview';

type Props = {
  uri: string;
  title: string;
  colors: { card: string; text: string; muted: string; border: string; blue: string };
};

function youtubeId(value: string): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0] ?? '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      let id: string | null = null;
      if (url.pathname === '/watch') id = url.searchParams.get('v');
      else {
        const parts = url.pathname.split('/').filter(Boolean);
        if (['embed', 'shorts', 'live'].includes(parts[0])) id = parts[1] ?? null;
      }
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
  } catch {
    return null;
  }
  return null;
}

function Mp4Player({ uri, title, colors }: Props) {
  const player = useVideoPlayer({ uri, metadata: { title } }, instance => {
    instance.play();
  });

  return (
    <View style={{ overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: '#000', marginBottom: 18 }}>
      <VideoView
        player={player}
        style={{ width: '100%', aspectRatio: 16 / 9 }}
        contentFit="contain"
        nativeControls
        fullscreenOptions={{ enable: true }}
      />
      <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', paddingHorizontal: 12, paddingVertical: 10 }}>{title}</Text>
    </View>
  );
}

function YouTubePlayer({ uri, title, colors }: Props) {
  const id = youtubeId(uri);
  if (!id) {
    return (
      <View style={{ padding: 14, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, marginBottom: 18 }}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>This YouTube link is not valid.</Text>
      </View>
    );
  }

  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1"></head><body style="margin:0;background:#000"><iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0" title=" ${title.replace(/[&<>"]/g, '')} " style="position:absolute;inset:0;width:100%;height:100%;border:0" allow="accelerometer;autoplay;clipboard-write;encrypted-media;gyroscope;picture-in-picture;web-share" allowfullscreen></iframe></body></html>`;

  return (
    <View style={{ overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: '#000', marginBottom: 18 }}>
      <View style={{ width: '100%', aspectRatio: 16 / 9 }}>
        <WebView
          source={{ html, baseUrl: 'https://www.youtube-nocookie.com' }}
          originWhitelist={['https://www.youtube-nocookie.com', 'https://www.youtube.com', 'about:blank']}
          javaScriptEnabled
          domStorageEnabled
          allowsFullscreenVideo
          mediaPlaybackRequiresUserAction={false}
          allowsInlineMediaPlayback
          mixedContentMode="never"
          style={{ backgroundColor: '#000' }}
        />
      </View>
      <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', paddingHorizontal: 12, paddingVertical: 10 }}>{title}</Text>
    </View>
  );
}

export default function ClassVideoPlayer(props: Props) {
  return youtubeId(props.uri)
    ? <YouTubePlayer {...props} />
    : <Mp4Player {...props} />;
}
