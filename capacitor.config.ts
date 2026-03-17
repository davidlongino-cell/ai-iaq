import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.absolutebestair.hvacpro',
  appName: 'AI IAQ',
  webDir: 'dist',
  server: {
    url: 'https://hvacpro.replit.app',
    cleartext: false,
    androidScheme: 'https',
  },
  ios: {
    scheme: 'AI IAQ',
    contentInset: 'automatic',
    allowsLinkPreview: false
  }
};

export default config;
