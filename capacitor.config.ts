import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.madhyamikfocus.app',
  appName: 'PrepOS',
  webDir: 'dist',
  backgroundColor: '#08111f',
  android: {
    allowMixedContent: false,
    backgroundColor: '#08111f',
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
      style: 'DARK',
      hidden: false,
    },
  },
};

export default config;
