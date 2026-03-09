import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.absolutebestair.hvacpro',
  appName: 'HVAC Pro',
  webDir: 'dist/public',
  server: {
    androidScheme: 'https',
    iosScheme: 'https',
    url: 'https://hvacpro.replit.app',
    cleartext: true
  },
  ios: {
    scheme: 'HVAC Pro',
    contentInset: 'automatic'
  },
  plugins: {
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
