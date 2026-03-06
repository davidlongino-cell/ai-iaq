import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.hvacpro.app',
  appName: 'HVAC Pro',
  webDir: 'dist/public',
  server: {
    androidScheme: 'https'
  },
  plugins: {}
};

export default config;
