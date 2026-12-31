import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.skylineswingers.app',
  appName: 'Skyline Swingers',
  webDir: 'dist',
  backgroundColor: '#050816',
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#050816',
  },
};

export default config;
