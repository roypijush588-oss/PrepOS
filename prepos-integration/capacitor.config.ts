import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.madhyamikfocus.app',
  appName: 'PrepOS',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
};

export default config;