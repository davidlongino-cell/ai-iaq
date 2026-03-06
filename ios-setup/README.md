# HVAC Pro - iOS Build Guide

## Prerequisites
- Mac with Xcode 15+ installed (free from Mac App Store)
- Apple Developer Account ($99/year at https://developer.apple.com)
- Node.js 18+ installed on your Mac
- An iPhone for testing

## Step-by-Step Build Instructions

### 1. Download the Project
Download or clone this entire project folder to your Mac.

### 2. Install Dependencies
Open Terminal, navigate to the project folder, and run:
```bash
npm install
```

### 3. Build the Web App
```bash
npm run build
```

### 4. Add iOS Platform
```bash
npx cap add ios
npx cap sync ios
```

### 5. Replace AppDelegate.swift
Copy `ios-setup/AppDelegate.swift` and replace the generated file at:
```
ios/App/App/AppDelegate.swift
```
This adds the Testo Smart callback URL handler so the app receives measurement data back from Testo.

### 6. Update Info.plist
Open `ios/App/App/Info.plist` in a text editor and add all the entries from `ios-setup/Info.plist.additions`:
- Testo URL scheme (`testoapp+com.absolutebestair.hvacpro`)
- Camera permission (nameplate scanning + live video)
- Photo library permission (upload nameplate photos)
- Microphone permission (WebRTC audio)
- Location permission (weather data)
- Bluetooth permission (direct connection to Testo probes)
- Local Network permission (instrument discovery)
- App Transport Security (allow Replit server connection)

### 7. Open in Xcode
```bash
npx cap open ios
```

### 8. Configure Signing in Xcode
1. Select the "App" target in the project navigator
2. Go to "Signing & Capabilities" tab
3. Check "Automatically manage signing"
4. Select your Team (your Apple Developer account)
5. The Bundle Identifier should be: `com.absolutebestair.hvacpro`

### 9. Run on Your iPhone
1. Plug in your iPhone via USB
2. Trust the computer on your iPhone if prompted
3. Select your iPhone from the device dropdown in Xcode toolbar
4. Click the Play button (or Cmd+R) to build and run

### 10. Distribute to Other Users

#### Option A: TestFlight (Recommended for beta testing)
1. In Xcode: Product → Archive
2. Click "Distribute App" → "App Store Connect"
3. Upload the build
4. Go to https://appstoreconnect.apple.com
5. Select your app → TestFlight tab
6. Add testers by email — they'll get a TestFlight invite to install the app

#### Option B: App Store (Public release)
1. Same archive and upload process as TestFlight
2. In App Store Connect, fill out the App Store listing (screenshots, description, etc.)
3. Submit for Apple review (typically 1-3 days)

## How Testo Integration Works on iOS

1. User taps "Open Testo Smart App" in HVAC Pro
2. iOS launches Testo Smart app via `testosmartprobes://start?bundleid=com.absolutebestair.hvacpro`
3. User connects probes and takes measurements in Testo Smart
4. Testo Smart calls back to HVAC Pro via `testoapp+com.absolutebestair.hvacpro://data?json=BASE64`
5. AppDelegate.swift receives the URL, extracts the base64 JSON, and dispatches it to the web view
6. The web app decodes and imports the readings automatically

## Troubleshooting

**"Untrusted Developer" error on iPhone:**
Go to Settings → General → VPN & Device Management → tap your developer certificate → Trust

**Testo callback not working:**
Verify the URL scheme is registered in Info.plist. You can test by opening Safari on the device and typing `testoapp+com.absolutebestair.hvacpro://test` — it should open HVAC Pro.

**Camera not working:**
Ensure NSCameraUsageDescription is in Info.plist and the user granted permission.

**App shows blank screen:**
Check that the Replit server URL in `capacitor.config.ts` is correct and the server is running.
