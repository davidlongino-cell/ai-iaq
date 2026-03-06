import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.absolutebestair.hvacpro',
  appName: 'HVAC Pro',
  webDir: 'dist/public',
  server: {
    androidScheme: 'https',
    iosScheme: 'https',
    url: 'https://d790e202-3220-4e75-a508-03502c619456-00-273xs8j24mu4x.janeway.replit.dev?v=2',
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
