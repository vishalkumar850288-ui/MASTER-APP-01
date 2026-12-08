import React from 'react';
import { Platform, StyleSheet, ViewProps } from 'react-native';
import { requireNativeViewManager } from 'expo-modules-core';

type NativeProps = ViewProps & { hidden: boolean };

const NativeFullscreenBars = Platform.OS === 'android'
  ? requireNativeViewManager<NativeProps>('MasterFullscreenBars')
  : null;

export default function FullscreenSystemBars({ hidden }: { hidden: boolean }) {
  if (!NativeFullscreenBars) return null;
  return (
    <NativeFullscreenBars
      hidden={hidden}
      pointerEvents="none"
      collapsable={false}
      style={StyleSheet.absoluteFillObject}
    />
  );
}
