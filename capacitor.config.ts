import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.absolutebestair.hvacpro',
  appName: 'AI IAQ',
  webDir: 'dist/public',
  server: {
    url: 'https://hvacpro.replit.app',
    cleartext: false,
    androidScheme: 'https',
  },
  ios: {
    scheme: 'AI IAQ',
    contentInset: 'automatic',
    allowsLinkPreview: false
  },
  plugins: {
    CapacitorHttp: {
      enabled: true
    },
    Camera: {
      permissions: ['camera', 'photos']
    },
    BluetoothLe: {
      displayStrings: {
        scanning: 'Scanning for Testo Smart Probes...',
        cancel: 'Stop Scanning',
        availableDevices: 'Available Probes',
        noDeviceFound: 'No probes found'
      }
    }
  }
};

export default config;
