import React, { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StatusBar, Text, TouchableOpacity, View } from 'react-native';
import { useEvent } from 'expo';
import { VideoView, useVideoPlayer } from 'expo-video';
import * as ScreenOrientation from 'expo-screen-orientation';
import { WebView } from 'react-native-webview';

type Props = { uri: string; title: string; colors: { card: string; text: string; muted: string; border: string; blue: string } };
function youtubeId(value: string): string | null {
  try {
    const url = new URL(value); const host = url.hostname.toLowerCase().replace(/^www\\./, '');
    if (host === 'youtu.be') { const id = url.pathname.split('/').filter(Boolean)[0] ?? ''; return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null; }
    if (['youtube.com','m.youtube.com','music.youtube.com'].includes(host)) {
      const parts = url.pathname.split('/').filter(Boolean);
      const id = url.pathname === '/watch' ? url.searchParams.get('v') : ['embed','shorts','live'].includes(parts[0]) ? parts[1] : null;
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
  } catch { return null; }
  return null;
}
const speeds = [0.5,0.75,1,1.25,1.5,1.75,2,2.5,3];
const fmt = (n:number) => `${Math.floor(Math.max(0,n)/60)}:${String(Math.floor(Math.max(0,n)%60)).padStart(2,'0')}`;

function Mp4Player({uri,title,colors}:Props) {
  const player=useVideoPlayer({uri,metadata:{title}},p=>{p.play();p.timeUpdateEventInterval=0.5;p.preservesPitch=true;});
  const {isPlaying}=useEvent(player,'playingChange',{isPlaying:player.playing});
  const {currentTime}=useEvent(player,'timeUpdate',{currentTime:player.currentTime,currentLiveTimestamp:null,currentOffsetFromLive:null,bufferedPosition:0});
  const [full,setFull]=useState(false),[speedOpen,setSpeedOpen]=useState(false),[qualityOpen,setQualityOpen]=useState(false),[shown,setShown]=useState(0);
  const leftTap=useRef(0),rightTap=useRef(0);
  useEffect(()=>{if(!full){ScreenOrientation.unlockAsync().catch(()=>undefined);return;} ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(()=>undefined);return()=>{ScreenOrientation.unlockAsync().catch(()=>undefined);};},[full]);
  useEffect(()=>{if(!speedOpen){setShown(0);return;}const timers:ReturnType<typeof setTimeout>[]=[];speeds.forEach((_,i)=>timers.push(setTimeout(()=>setShown(i+1),i*100)));return()=>timers.forEach(clearTimeout);},[speedOpen]);
  const tap=(side:'left'|'right')=>{const now=Date.now(),ref=side==='left'?leftTap:rightTap;if(now-ref.current<320){player.seekBy(side==='left'?-10:10);ref.current=0;}else ref.current=now;};
  const controls=(fullscreen:boolean)=><View style={{position:'absolute',left:0,right:0,bottom:0,backgroundColor:'#000B',padding:12}}>
    <View style={{height:3,backgroundColor:'#FFFFFF55',borderRadius:3,marginBottom:10,overflow:'hidden'}}><View style={{height:3,width:`${player.duration>0?Math.min(100,currentTime/player.duration*100):0}%`,backgroundColor:colors.blue}}/></View>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
      <View style={{flexDirection:'row',alignItems:'center',gap:12}}>
        <TouchableOpacity onPress={()=>player.seekBy(-10)}><Text style={{color:'#fff',fontWeight:'800'}}>↶ 10</Text></TouchableOpacity>
        <TouchableOpacity onPress={()=>isPlaying?player.pause():player.play()}><Text style={{color:'#fff',fontSize:20,fontWeight:'900'}}>{isPlaying?'Ⅱ':'▶'}</Text></TouchableOpacity>
        <TouchableOpacity onPress={()=>player.seekBy(10)}><Text style={{color:'#fff',fontWeight:'800'}}>10 ↷</Text></TouchableOpacity>
        <Text style={{color:'#fff',fontSize:11}}>{fmt(currentTime)} / {fmt(player.duration)}</Text>
      </View>
      <View style={{flexDirection:'row',alignItems:'center',gap:13}}>
        <TouchableOpacity onPress={()=>setQualityOpen(true)}><Text style={{color:'#fff',fontSize:11,fontWeight:'800'}}>Quality</Text></TouchableOpacity>
        <TouchableOpacity onPress={()=>setSpeedOpen(true)}><Text style={{color:'#fff',fontSize:11,fontWeight:'800'}}>{player.playbackRate}x</Text></TouchableOpacity>
        {fullscreen?<TouchableOpacity onPress={()=>setFull(false)}><Text style={{color:'#fff',fontSize:18}}>✕</Text></TouchableOpacity>:<TouchableOpacity onPress={()=>setFull(true)}><Text style={{color:'#fff',fontSize:20}}>⛶</Text></TouchableOpacity>}
      </View>
    </View>
  </View>;
  return <View style={{borderRadius:16,borderWidth:1,borderColor:colors.border,backgroundColor:'#000',overflow:'hidden',marginBottom:18}}>
    <View style={{width:'100%',aspectRatio:16/9}}>
      <VideoView player={player} style={{width:'100%',height:'100%'}} contentFit="contain" nativeControls />
      <TouchableOpacity activeOpacity={1} onPress={()=>setFull(true)} style={{position:'absolute',right:8,bottom:8,backgroundColor:'#0009',borderRadius:8,padding:7}}><Text style={{color:'#fff',fontSize:18}}>⛶</Text></TouchableOpacity>
    </View>
    <Text style={{color:'#fff',fontSize:12,fontWeight:'700',padding:12}}>{title}</Text>
    <Modal visible={full} animationType="fade" onRequestClose={()=>setFull(false)} supportedOrientations={['landscape','portrait']} statusBarTranslucent>
      <StatusBar hidden />
      <View style={{flex:1,backgroundColor:'#000',justifyContent:'center'}}>
        <VideoView player={player} style={{width:'100%',height:'100%'}} contentFit="contain" nativeControls={false}/>
        <View pointerEvents="box-none" style={{position:'absolute',left:0,right:0,top:0,bottom:0,flexDirection:'row'}}><Pressable onPress={()=>tap('left')} style={{flex:1}}/><Pressable onPress={()=>tap('right')} style={{flex:1}}/></View>
        {controls(true)}
      </View>
    </Modal>
    <Modal visible={speedOpen} transparent animationType="fade" onRequestClose={()=>setSpeedOpen(false)}>
      <Pressable onPress={()=>setSpeedOpen(false)} style={{flex:1,backgroundColor:'#0009',justifyContent:'center',padding:22}}><Pressable onPress={()=>undefined} style={{backgroundColor:colors.card,borderRadius:18,padding:16}}>
        <Text style={{color:colors.text,fontSize:16,fontWeight:'900',marginBottom:14}}>Playback Speed</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:9}}>{speeds.map((v,i)=>i<shown?<View key={v} style={{width:'30%'}}><TouchableOpacity onPress={()=>{player.playbackRate=v;setSpeedOpen(false);}} style={{minHeight:42,borderRadius:11,backgroundColor:player.playbackRate===v?colors.blue:colors.blue+'18',alignItems:'center',justifyContent:'center'}}><Text style={{color:player.playbackRate===v?'#fff':colors.text,fontWeight:'800'}}>{v}x</Text></TouchableOpacity></View>:null)}</View>
      </Pressable></Pressable>
    </Modal>
    <Modal visible={qualityOpen} transparent animationType="fade" onRequestClose={()=>setQualityOpen(false)}><Pressable onPress={()=>setQualityOpen(false)} style={{flex:1,backgroundColor:'#0009',justifyContent:'center',padding:22}}><Pressable onPress={()=>undefined} style={{backgroundColor:colors.card,borderRadius:18,padding:16}}><Text style={{color:colors.text,fontSize:16,fontWeight:'900'}}>Video Quality</Text><Text style={{color:colors.muted,fontSize:12,marginTop:9}}>This direct video link provides one stream. Quality is controlled by the source; adaptive streams select quality automatically.</Text><TouchableOpacity onPress={()=>setQualityOpen(false)} style={{marginTop:14,padding:12,borderRadius:11,backgroundColor:colors.blue+'18'}}><Text style={{color:colors.text,fontWeight:'800'}}>Auto · Close</Text></TouchableOpacity></Pressable></Pressable></Modal>
  </View>;
}
function YouTubePlayer({uri,title,colors}:Props){
 const id=youtubeId(uri);
 if(!id)return <View style={{padding:14,borderRadius:14,backgroundColor:colors.card,borderWidth:1,borderColor:colors.border,marginBottom:18}}><Text style={{color:colors.text,fontWeight:'700'}}>This YouTube link is not valid.</Text></View>;
 const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1"></head><body style="margin:0;background:#000"><iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&controls=1&rel=0&modestbranding=1" title="${title.replace(/[&<>"]/g,'')}" style="position:absolute;inset:0;width:100%;height:100%;border:0" allow="accelerometer;autoplay;clipboard-write;encrypted-media;gyroscope;picture-in-picture;web-share" allowfullscreen></iframe></body></html>`;
 return <View style={{overflow:'hidden',borderRadius:16,borderWidth:1,borderColor:colors.border,backgroundColor:'#000',marginBottom:18}}><View style={{width:'100%',aspectRatio:16/9}}><WebView source={{html,baseUrl:'https://www.youtube-nocookie.com'}} originWhitelist={['https://www.youtube-nocookie.com','https://www.youtube.com','about:blank']} javaScriptEnabled domStorageEnabled allowsFullscreenVideo mediaPlaybackRequiresUserAction={false} allowsInlineMediaPlayback mixedContentMode="never" style={{backgroundColor:'#000'}}/></View><Text style={{color:colors.text,fontSize:12,fontWeight:'700',padding:12}}>{title}</Text></View>;
}
export default function ClassVideoPlayer(props:Props){return youtubeId(props.uri)?<YouTubePlayer {...props}/>:<Mp4Player {...props}/>;}
