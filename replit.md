# HVAC Pro Diagnostic Tool

## Overview
An HVAC system diagnostic application inspired by MeasureQuick, with Testo Smart instrument data import support. The app logs measurement data, runs diagnostic algorithms (superheat, subcooling, temperature split, compression ratio, static pressure, airflow), and generates professional reports matching the MeasureQuick format.

## Architecture
- **Frontend**: React + TypeScript with Vite, Shadcn UI, TailwindCSS, wouter routing, TanStack Query
- **Backend**: Express.js with PostgreSQL via Drizzle ORM
- **Database**: PostgreSQL with tables for users, test_sessions, readings, diagnostic_results, reports

## Key Features
1. **Dashboard** - Overview of sessions, diagnostics, quick stats
2. **Test Sessions** - Create/manage HVAC diagnostic sessions with system info
3. **Live Readings** - Enter measurements manually or import from Testo Smart (base64 JSON)
4. **Diagnostics Engine** - Auto-calculates superheat, subcooling, compression ratio; runs pass/warning/fail checks
5. **Report Generation** - Professional reports matching MeasureQuick format with all measurements, performance calcs, and recommendations; generates downloadable PDF via jsPDF server-side
6. **Dark/Light Theme** - Full theme support
7. **Weather from Location** - Auto-fetch atmospheric pressure, elevation, temperature, humidity, dew point via Open-Meteo API (no key needed) using browser geolocation; available on both Gauges weather tab and Readings form

## Data Model
- `customers`: Customer profiles with name, address, phone, email, notes
- `equipment`: Customer equipment with make, model, serial, specs (jsonb), warrantyInfo (jsonb), linked to customers via customerId
- `test_sessions`: System type, refrigerant, tonnage, metering device, customer info, customerId (links to customers table)
- `readings`: All measurement fields (pressures, temps, humidity, electrical, weather)
- `diagnostic_results`: Categorized diagnostic checks with pass/warning/fail status
- `reports`: Generated reports with JSONB for diagnostic data, readings summary, recommendations, performance calcs

## Live Monitoring
- **Monitoring page** (`/monitoring`): At-a-glance view of all customers with operating grades
- **Operating Grade (1-10)**: Calculated from 5 key HVAC data points from the latest report:
  1. Superheat (0-2 pts): pass=2, warning=1, fail=0
  2. Subcooling (0-2 pts): pass=2, warning=1, fail=0
  3. Temperature Split (0-2 pts): pass=2, warning=1, fail=0
  4. Static Pressure (0-2 pts): pass=2, warning=1, fail=0
  5. Efficiency EER/SEER (0-2 pts): ≥14=2, ≥10=1.5, ≥8=1, <8=0.5
- **Customer cards**: Show grade ring, customer name, WiFi status badge, and problem tags with probable causes (e.g., "Temp Split: 30°F — Dirty or clogged air filter")
- **Grade filter badges**: Clickable badges across the top — All, Good (7-10), Fair (5-6), Warning (3-4), Critical (1-2), No Data — with counts; click to filter customer list
- **Sorting**: Worst First, Best First, Recent, A-Z
- **Search**: Filter by customer name, address, phone, email, equipment make/model
- **WiFi badges**: Online (green), Low WiFi (orange pulse), Disconnected (red) — based on active session + last reading age
- **Assumed operating conditions**: After reports are completed, the 5 data points serve as reference baseline
- API endpoint: `GET /api/customers/monitoring`
- Key file: `client/src/pages/monitoring.tsx`

## Shelly IoT Gateway Integration
- **Shelly Plus 1PM**: WiFi smart relay used as gateway — provides power metering (watts, voltage, amps, energy, power factor)
- **Shelly Plus Add-On**: Attaches to Plus 1PM — reads external DS18B20 temperature sensors and DHT22 humidity sensors
- **API**: Shelly Gen2 RPC over HTTP — single call to `/rpc/Shelly.GetStatus` returns all power data + sensor readings
- **Sensor mapping**: Configurable labels for each sensor port (temperature:100-104, humidity:100) — maps to HVAC measurement points (supply temp, return temp, etc.)
- **Database**: `shelly_devices` table — stores device IP, auth credentials, sensor mapping, customer/session links, last polled status
- **Server service**: `server/shelly.ts` — `pollShellyDevice()`, `pollAndUpdateDevice()`, `pollAllActiveDevices()`
- **API endpoints**:
  - `GET /api/shelly/devices` — list all devices
  - `POST /api/shelly/devices` — register a new device
  - `PATCH /api/shelly/devices/:id` — update device config/mapping
  - `DELETE /api/shelly/devices/:id` — remove device
  - `POST /api/shelly/devices/:id/poll` — poll single device and update status
  - `POST /api/shelly/poll-all` — poll all active devices
  - `POST /api/shelly/test-connection` — test connection to a device IP
  - `GET /api/shelly/devices/customer/:customerId` — devices for a customer
- **Key files**: `server/shelly.ts`, `shared/schema.ts` (shellyDevices table)

## Customer Database
- Customers are auto-created when a test session is marked completed (matched by customerName)
- Equipment is auto-transferred from session's outdoor/indoor unit data to customer's equipment list (deduped by serial number)
- Customer detail page shows: info card, Google Maps static image, equipment with warranty badges, service history, reports
- Test Sessions page only shows active sessions; completed sessions live under customer profiles
- Warranty lookup: GET /api/equipment/:id/warranty — estimates warranty based on manufacturer and year manufactured for 20+ major HVAC brands (Trane, Carrier, Lennox, Goodman, Daikin, Rheem, York, etc.) with registered/unregistered terms for parts, compressor, and heat exchanger

## Diagnostic Algorithms
- Superheat/Subcooling calculation from P-T charts (14 refrigerants including R-410A, R-22, R-407C, R-134a)
- Compression ratio calculation
- Temperature split analysis with target calculation
- Static pressure evaluation
- Airflow CFM/ton analysis
- Discharge temperature monitoring
- Voltage range checks
- **Psychrometric calculations**: Wet bulb (Stull approximation), dew point (Magnus formula), enthalpy, humidity ratio, specific volume, grains of moisture (gr/lb) — auto-calculated from dry bulb temp + RH
- **Capacity calculations**: Sensible BTU/h (1.08 × CFM × ΔT), Total BTU/h (4.5 × CFM × Δh), Latent BTU/h (Total - Sensible), Sensible Heat Ratio, Grains Removed — displayed on Gauges Air Handler tab and in PDF Indoor Measurements
- **Cross-parameter correlation engine**: Analyzes multiple readings together for root-cause diagnosis (e.g., high superheat + low subcooling = undercharged; airflow restriction cascading into charge symptoms)
- **Structured recommendations**: Priority-ranked (critical/high/medium/low) with titles, detailed action steps, and root cause explanations
- **Diagnosis tab on Gauges page**: Real-time diagnostic checks with color-coded pass/warning/fail results, structured recommendations, and **inline potential causes** — each fail/warning check shows numbered potential causes with specific action steps (e.g., "Low refrigerant charge → Perform leak search…"). Uses `getPotentialCauses()` from `hvac-diagnostics.ts` which cross-references related checks (e.g., high superheat + low subcooling = undercharge) for smarter cause prioritization
- **Reading selector on Gauges page**: Dropdown to pick any reading by date/time label; defaults to latest; allows reviewing historical readings
- **Reading History (Hx) tracking**: Session detail shows all readings with full date/time; PDF includes a Reading History table with trends (pressures, SH, SC, temps, RH, enthalpy) for customer documentation
- **Educational descriptions**: Each psychrometric value on the Air Handler tab has a tappable info icon with plain-language explanations for technician training

## Testo Integration
Multiple data import methods using official Testo protocols:

### App-to-App (Primary — Testo Tab)
- Uses Testo's official App-to-App protocol (developers.testo.dev/app-to-app)
- **Step 1**: "Open Testo Smart App" button launches `testosmartprobes://start?bundleid=hvacpro&userinfo=0`
- **Step 2**: User takes measurements in Testo Smart app with connected probes
- **Step 3**: When user returns to HVAC Pro (Page Visibility API detects tab becoming visible), auto-fetches data from `http://localhost:54000/api/data/live`
- Testo's callback URI `testoapp+hvacpro://data?json=BASE64` requires native app registration — web apps cannot receive it directly
- Workaround: Testo Smart app's HTTP API (port 54000) stays active, so we fetch data via localhost when both apps are on the same phone
- Auto-maps probe types: 549i (pressure→lowPressure/highPressure), 115i (temp→suctionLine/liquidLine), 605i (humidity/dewpoint), 510i (static pressure), 405i (velocity/temp)
- Auto-converts metric→imperial (°C→°F, bar→PSIG, Pa→inH2O)
- If auto-fetch fails, user is directed to File or Paste tabs as fallback

### Native Android App (Capacitor)
- Capacitor wraps the web app as a native Android APK for true App-to-App support
- `capacitor.config.ts` — appId: `com.hvacpro.app`, webDir: `dist/public`
- `android/app/src/main/AndroidManifest.xml` — registers intent filter for `testoapp+com.hvacpro.app` URI scheme
- `android/app/src/main/java/com/hvacpro/app/MainActivity.java` — receives Testo callback, dispatches `testo-callback` CustomEvent to WebView
- Frontend listens for `window.addEventListener("testo-callback", ...)` and parses base64 JSON payload
- Build: `npm run build` then open `android/` in Android Studio to build APK

### File/Paste Import
- **File Upload**: Accepts TJF (.tjf), JSON, and CSV files exported from Testo Smart app
- **Paste**: Accepts raw TJF JSON, plain JSON, or base64-encoded data
- **TJF Parser**: Handles Testo JSON Format v1.0.2 — channels with valueType (ND=low pressure, HD=high pressure, toh=superheat temp, tcu=subcooling temp), units (bar→PSIG, °C→°F auto-conversion)

### Direct Bluetooth (BLE Tab)
- Uses `@capacitor-community/bluetooth-le` Capacitor plugin for direct BLE communication
- Scans for nearby Testo Smart Probes (549i, 550i, 115i, 605i, 510i, 405i, 770-3, 760-3)
- Connect/disconnect individual probes; discovers GATT services
- Only available in native iOS/Android app (Capacitor); shows fallback message in browser
- iOS permissions: `NSBluetoothAlwaysUsageDescription`, `NSBluetoothPeripheralUsageDescription`, `NSLocalNetworkUsageDescription`
- Key file: `client/src/lib/testo-ble.ts` (BLE scan, connect, service discovery, data parsing)

### Manual Quick Entry
- Direct numeric input for key probe readings (Low/High PSIG, Suction/Liquid Line °F, etc.)

## Live Viewing
- WebSocket server at `/ws` path for real-time session data streaming
- Technician taps Share button on Gauges page → generates share token → copies `/live/:token` URL
- Service manager opens link in any browser → read-only live view with analog gauges, data tabs, diagnostics
- Server broadcasts `reading_update`, `session_update`, `viewers` events to all subscribers
- Share tokens stored in `shareToken` column on `test_sessions` table
- **Live Camera**: Technician taps Video icon on Gauges → captures rear camera → streams via WebRTC peer-to-peer
  - WebSocket server relays WebRTC signaling (offer/answer/ICE candidates) between broadcaster and viewers
  - Manager sees live camera feed above gauges on Live View page, with expand/collapse toggle
  - Uses `facingMode: "environment"` for rear camera (show the equipment, not face)
  - No TURN server — works on same network; STUN via `stun.l.google.com:19302`
- WebSocket validates session authorization before allowing subscribe (authorizedSessions set)
- Key files: `server/websocket.ts`, `client/src/lib/websocket.ts`, `client/src/pages/live-view.tsx`

## Production Security
- `trust proxy` enabled for correct IP/protocol detection behind Replit reverse proxy
- Security headers: X-Content-Type-Options, X-Frame-Options, X-XSS-Protection, Referrer-Policy
- WebSocket authorization: sessions must be authorized (via API creation) before WebSocket clients can subscribe
- All API keys (GOOGLE_MAPS_API_KEY, METERED_TURN_API_KEY, Gemini AI) accessed server-side only via process.env
- No client-side env vars exposed (no VITE_ prefixed vars)
- WebSocket URL auto-detects ws/wss protocol from page location
- Capacitor config server.url must point to published .replit.app URL for App Store builds

## Equipment Nameplate Scanning
- Two-stage scan: outdoor unit and indoor unit, each with separate camera capture
- Uses Gemini 2.5 Flash vision AI via Replit AI Integrations to extract equipment data from nameplate photos
- Schema fields: `outdoorUnitMake/Model/Serial/Specs` and `indoorUnitMake/Model/Serial/Specs` (jsonb) on `test_sessions`
- API endpoint: `POST /api/sessions/:id/scan-equipment` with `{ imageBase64, unitType: "outdoor"|"indoor" }`
- Auto-populates session fields: refrigerant type, tonnage, SEER rating from outdoor unit scan
- Specs JSONB stores: voltage, MCA, max fuse, RLA, LRA, year manufactured
- Components: `client/src/components/equipment-scanner.tsx` — full-screen camera/upload → capture → AI analysis → results display
- Integrated into Gauges page Info tab with Scan/Re-scan buttons for each unit
- Key files: `server/replit_integrations/image/client.ts` (Gemini AI client), `server/routes.ts` (scan endpoint)

## File Structure
- `shared/schema.ts` - All data models and Zod schemas
- `shared/hvac-calculations.ts` - Consolidated PT tables (23 refrigerants), getSatTemp, calculateSuperheat, calculateSubcooling, psychrometric functions (wet bulb, dew point, enthalpy, humidity ratio, specific volume), isPrivateIp/isPrivateSubnet, SUPPORTED_REFRIGERANTS
- `server/routes.ts` - API endpoints (imports calculation functions from shared module)
- `server/storage.ts` - Database CRUD via Drizzle
- `server/db.ts` - Database connection
- `server/seed.ts` - Seed data for demo
- `client/src/lib/hvac-diagnostics.ts` - Frontend diagnostic engine (re-exports shared calculations, plus performance calcs, diagnostics, Testo parsers)
- `client/src/pages/` - Dashboard, Sessions, Readings, Diagnostics, Reports, Settings
- `client/src/components/` - Reusable components (StatusBadge, GaugeDisplay, AppSidebar, ThemeProvider)
