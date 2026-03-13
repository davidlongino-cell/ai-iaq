import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.absolutebestair.hvacpro',
  appName: 'HVAC Pro',
  webDir: 'dist/public',
  ios: {
    scheme: 'HVAC Pro',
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
