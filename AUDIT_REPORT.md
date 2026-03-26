# FULL SYSTEM ZERO-MERCY AUDIT — HVAC Pro Diagnostic Tool (AI IAQ)

**Date:** March 26, 2026  
**Auditor:** System Audit Agent  
**Scope:** Complete codebase and runtime environment

---

## 1. SYSTEM MAP

```
┌─────────────────────────────────────────────────────────────────┐
│                      CLIENT (React/Vite)                        │
│  Pages: Dashboard, Sessions, Customers, Monitoring, Gauges,     │
│         Diagnostics, Reports, Alerts, Brain, Settings, LiveView │
│  Libs:  BLE (Testo/Fieldpiece/Sauermann/Arduino), Offline,     │
│         WebSocket, HVAC Calculations                            │
│  State: TanStack Query + IndexedDB offline cache                │
└───────────────────────────┬─────────────────────────────────────┘
                            │ HTTP / WebSocket
┌───────────────────────────▼─────────────────────────────────────┐
│                    SERVER (Express.js)                           │
│  Auth:    Passport-like / bcrypt / express-session / PG Store   │
│  Routes:  ~50+ REST endpoints                                   │
│  Storage: Drizzle ORM → PostgreSQL (20 tables)                  │
│  AI:      Gemini 1.5 Flash (diagnostics, classification, brain) │
│  Jobs:    Cloud Polling (60s), Heartbeat (3m), Cleanup (6h),    │
│           Self-Ping (2m prod)                                   │
│  Integrations: Shelly Cloud, Arduino Cloud, Jobber, Google Maps │
│  Engines: Predictive Engine, Commissioning Engine, Brain Memory │
│  PDF:     jsPDF report generation                               │
│  WS:     Live gauges, WebRTC signaling, predictive alerts       │
└───────────────────────────┬─────────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────────┐
│                    HARDWARE / IoT                                │
│  Shelly Devices → Webhook push + Cloud polling                  │
│  Arduino R4 Hub → POST /api/arduino/readings                    │
│  ESP32 CYD Thermostat → POST /api/arduino/readings              │
│  BLE Instruments → Client-side via Capacitor BLE                │
│  SDS011 Air Quality → CYD Serial2                               │
└─────────────────────────────────────────────────────────────────┘
```

### Storage Systems
| Store | Type | Purpose |
|-------|------|---------|
| PostgreSQL (20 tables) | Primary DB | All persistent data |
| PG Session Store | DB | Express sessions |
| IndexedDB (browser) | Client cache | Offline reads + write queue |
| In-memory Maps | Server cache | Weather cache, AI state cache, Jobber tokens |
| app_settings table | DB | Jobber tokens, system config |
| public/jobber-pdfs/ | Filesystem | Generated PDF reports for Jobber |

---

## 2. HEALTH REPORT

| Subsystem | Status | Notes |
|-----------|--------|-------|
| **Authentication (login/session/middleware)** | WORKING | bcrypt + PG sessions, admin auto-seed, role checking |
| **Customer CRUD** | WORKING | Full create/read/update/delete with DB storage |
| **Equipment CRUD** | WORKING | Linked to customers, full lifecycle |
| **Session Management** | WORKING | Create/update/delete with cascading cleanup |
| **Readings Capture** | WORKING | Manual entry + auto from IoT devices |
| **Diagnostic Engine (server)** | WORKING | Runs on reading submission, stores results |
| **Report Generation (JSON)** | WORKING | Creates structured reports from sessions |
| **PDF Generation** | WORKING | jsPDF with gauges, maps, tables, branding |
| **Shelly Cloud Polling** | WORKING | 60s interval, processes + stores readings |
| **Shelly Webhook Ingestion** | WORKING | Receives push data, stores, triggers analysis |
| **Arduino Cloud Integration** | WORKING | Discovery, provisioning, polling |
| **Predictive Engine** | WORKING | State detection, baseline drift, alert generation |
| **Commissioning Engine** | WORKING | Long-term drift analysis with baseline merging |
| **Brain Memory System** | WORKING | Capture, store, keyword-search retrieval, AI injection |
| **WebSocket (live gauges)** | WORKING | Real-time broadcast, session-scoped |
| **WebSocket (WebRTC signaling)** | WORKING | Offer/answer/ICE exchange |
| **WebSocket (predictive alerts)** | WORKING | Push to connected clients |
| **Jobber Integration** | WORKING | OAuth, job search, PDF attachment |
| **Offline Cache (reads)** | WORKING | IndexedDB GET caching with staleness |
| **Offline Queue (writes)** | WORKING | Queue + auto-sync on reconnect |
| **BLE Testo** | PARTIAL | Code exists, requires Capacitor native; no browser fallback |
| **BLE Fieldpiece** | PARTIAL | Same as Testo — native-only |
| **BLE Sauermann** | PARTIAL | Same as Testo — native-only |
| **BLE Arduino Setup** | PARTIAL | Same — native-only for initial provisioning |
| **Google Maps/Static Map** | PARTIAL | Depends on GOOGLE_MAPS_API_KEY env var; silently omits if missing |
| **Address Autocomplete** | PARTIAL | Same dependency on Google API key |
| **ESP32 CYD → Server Data Flow** | PARTIAL | Data POSTed and stored, but PM2.5/PM10 not mapped into sensorData correctly |
| **CYD Thermostat Control** | PARTIAL | UI shows thermostat state, but no server→CYD command path exists |
| **Diagnostic Logic (client vs server)** | REDUNDANT | Duplicated in server/routes.ts AND client/src/lib/hvac-diagnostics.ts with divergent thresholds |
| **Seed Database** | COSMETIC | Gated by !REPL_ID — never runs on Replit, only works in rare local dev |
| **isPrivateIp/isPrivateSubnet** | UNUSED | Defined in shared/hvac-calculations.ts, imported but never called |
| **Device Heartbeat Monitor** | WORKING | 3-minute interval marks stale devices offline |
| **DB Cleanup Job** | WORKING | 6-hour interval, removes old readings |
| **Self-Ping Keep-Alive** | WORKING | Production only, 2-minute interval |
| **Filter Orders** | WORKING | CRUD with DB storage, WebSocket push |
| **Airflow Readings** | WORKING | Separate table, linked to sessions/customers |
| **Session Images** | WORKING | Store/retrieve for sessions |
| **User Management (admin)** | WORKING | Create/delete/update technicians |
| **Shared Session (customer view)** | WORKING | Token-based public read access |
| **Weather Integration** | WORKING | Open-Meteo API with caching |
| **AI State Classification** | WORKING | Gemini-based HVAC state detection |

---

## 3. INTERCONNECTION REPORT

| Handoff | Status |
|---------|--------|
| Client Auth → Server Session → DB | SUCCEEDS |
| Client Form → POST Reading → Server Diagnostics → DB | SUCCEEDS |
| Client Form → POST Session → DB | SUCCEEDS |
| Shelly Webhook → Server Processing → DB → Predictive Engine → Alert → WebSocket → Client | SUCCEEDS |
| Shelly Cloud Poll → DB → Predictive Engine → Alert | SUCCEEDS |
| Arduino Cloud Poll → DB → AI Classification | SUCCEEDS |
| CYD POST → /api/arduino/readings → DB (shellyReadings) | SUCCEEDS |
| CYD POST → sensorData mapping → Frontend charts | PARTIAL (pm25/pm10 as top-level fields not mapped into sensorData array) |
| Server → CYD control commands | FAILS (no command endpoint or polling for commands) |
| Session Complete → Brain Memory Capture | SUCCEEDS |
| Brain Memory → AI Prompt Injection → Gemini Analysis | SUCCEEDS |
| Report Generate → PDF → Jobber Upload | SUCCEEDS |
| Client Offline Write → IndexedDB Queue → Online Sync → Server | SUCCEEDS |
| Client HVAC Diagnostics ↔ Server HVAC Diagnostics | PARTIAL (duplicated logic, potential divergence) |
| BLE Instrument → Client State → Reading Submission | PARTIAL (native-only, no web fallback) |
| Google Maps API → Static Map in PDF | PARTIAL (silently skips if no API key) |

---

## 4. FAILURE REPORT

### ISSUE 1: CYD Thermostat PM2.5/PM10 Data Not Mapped to Frontend Charts

**CLASSIFICATION:** PARTIAL  
**SEVERITY:** MEDIUM

**WHY THIS LABEL APPLIES:** Data is stored in the database but the frontend chart rendering system cannot access it because the server expects sensor data in a `sensors` array format, while the CYD sends `pm25` and `pm10` as top-level JSON fields.

**ROOT CAUSE:** Schema mismatch between CYD sketch POST payload and server-side sensor data parser. The `/api/arduino/readings` endpoint maps `sensors[]` array items into `sensorData` JSONB, but the CYD sends `{pm25: x, pm10: y}` at the top level.

**OLD LOOP:**
- Trigger: CYD 60-second sync timer
- Writer: CYD POST to /api/arduino/readings with `{pm25, pm10, temperature, humidity}`
- Source: shellyReadings.sensorData
- Reader: Frontend DeviceMonitor charts
- Consumer: User viewing IAQ data on web dashboard
- Failure point: Server does not extract top-level pm25/pm10 into sensorData JSONB

**PROOF:** Code inspection — CYD sketch line ~1017 sends `doc["pm25"]`, server routes.ts sensor mapping only processes `sensors[]` array.

---

### ISSUE 2: No Server → CYD Command Path

**CLASSIFICATION:** BROKEN  
**SEVERITY:** MEDIUM

**WHY THIS LABEL APPLIES:** The CYD thermostat can POST readings to the server, but there is no mechanism for the server to send setpoint changes, mode changes, or any commands back to the CYD. The CYD does not poll for commands, and no push mechanism exists.

**ROOT CAUSE:** One-way data flow by design omission. No command queue table or long-polling endpoint exists for CYD devices.

**OLD LOOP:**
- Trigger: User changes setpoint on web dashboard
- Writer: N/A
- Source: N/A
- Reader: CYD
- Consumer: CYD thermostat relay logic
- Failure point: No command delivery mechanism exists

---

### ISSUE 3: Duplicated Diagnostic Logic with Potential Divergence

**CLASSIFICATION:** REDUNDANT  
**SEVERITY:** MEDIUM

**WHY THIS LABEL APPLIES:** Server-side `runServerDiagnostics` in routes.ts and client-side `runDiagnostics` in hvac-diagnostics.ts both perform the same diagnostic checks (superheat, subcooling, compression ratio, temp split) with independently maintained threshold values and message formatting. If one is updated, the other must be manually kept in sync. There is no guarantee they produce identical results.

**ROOT CAUSE:** Architecture decision to run diagnostics on both sides without a shared diagnostic runner. The shared `hvac-calculations.ts` contains the math primitives, but the diagnostic evaluation layer is duplicated.

**OLD LOOP:**
- Trigger: Reading submission
- Writer: Server runs diagnostics, stores results
- Source: diagnostic_results table
- Reader: Client fetches results
- Consumer: User sees diagnostic status
- Failure point: Client also runs its own diagnostics locally — results may differ from server

---

### ISSUE 4: BLE Integrations Are Native-Only

**CLASSIFICATION:** PARTIAL  
**SEVERITY:** LOW

**WHY THIS LABEL APPLIES:** All four BLE modules (Testo, Fieldpiece, Sauermann, Arduino) require `@capacitor-community/bluetooth-le` and a native mobile environment. In the web browser (which is the primary development/testing environment), BLE functions are gated behind `Capacitor.isNativePlatform()` checks. There is no simulation, mock, or web-based fallback. This is by design for hardware integration, but it means 100% of BLE functionality is untestable in the browser.

**ROOT CAUSE:** Hardware dependency — BLE requires native platform access. This is expected behavior, not a code defect.

---

### ISSUE 5: Seed Database Never Runs on Replit

**CLASSIFICATION:** COSMETIC  
**SEVERITY:** LOW

**WHY THIS LABEL APPLIES:** The `seedDatabase()` function checks `if (process.env.REPL_ID !== undefined) return;` — since Replit always sets REPL_ID, the seed function never executes. New users on Replit will always see an empty database with no sample data.

**ROOT CAUSE:** Environment guard is too broad. It prevents seeding in ALL Replit environments, not just production.

---

### ISSUE 6: Google Maps Integration Silently Degrades

**CLASSIFICATION:** PARTIAL  
**SEVERITY:** LOW

**WHY THIS LABEL APPLIES:** If `GOOGLE_MAPS_API_KEY` is not set, the static map in PDF reports and address autocomplete both silently fail/skip. No error is shown to the user. The PDF simply omits the map section. Address autocomplete returns empty results.

**ROOT CAUSE:** Silent fallback by design. The features are optional but there is no indicator to the user that they're unavailable.

---

### ISSUE 7: Top-Level Startup Error Handling Gap

**CLASSIFICATION:** PARTIAL  
**SEVERITY:** LOW

**WHY THIS LABEL APPLIES:** The async startup IIFE in server/index.ts wraps `seedDatabase` and `ensureAdminExists` in try/catch, but `setupAuth`, `registerRoutes`, and `setupVite` are not individually wrapped. A failure in any of these would produce an unhandled promise rejection rather than a clean error message.

**ROOT CAUSE:** Inconsistent error handling in startup sequence.

---

### ISSUE 8: isPrivateIp/isPrivateSubnet Dead Code

**CLASSIFICATION:** UNUSED  
**SEVERITY:** LOW

**WHY THIS LABEL APPLIES:** These functions exist in shared/hvac-calculations.ts, are imported by server/routes.ts, but are never called anywhere in the codebase.

**ROOT CAUSE:** Leftover from planned but unimplemented local network device discovery feature.

---

## 5. SOURCE-OF-TRUTH REPORT

| Data | Store 1 | Store 2 | Mismatch Risk | Canonical |
|------|---------|---------|---------------|-----------|
| Diagnostic results | diagnostic_results table (server-computed) | Client-side runDiagnostics (locally computed) | HIGH — different threshold logic | Server (DB) should be canonical |
| Device latest state | shellyDevices.lastStatus (DB) | In-memory weatherCache/aiStateCache | LOW — cache is read-through | DB is canonical |
| Jobber OAuth tokens | app_settings table (DB) | In-memory tokenCache | LOW — memory is populated from DB on startup | DB is canonical |
| Offline writes | IndexedDB queue (client) | Server DB (after sync) | MEDIUM — queue could have stale/conflicting writes if server state changed | Server DB is canonical; queue is transient |
| CYD sensor data | shellyReadings.sensorData (DB) | CYD thermostat local display | LOW — CYD is source device | DB is archive, CYD is live |

---

## 6. FIX PRIORITY LIST

| Priority | Issue | Fix | Effort |
|----------|-------|-----|--------|
| 1 | CYD PM2.5/PM10 data not mapped to sensorData | Update /api/arduino/readings to extract top-level pm25/pm10 into sensorData JSONB | Small — ~10 lines server-side |
| 2 | Duplicated diagnostic logic | Move diagnostic evaluation to shared/ so server and client use identical logic | Medium — refactor, test both sides |
| 3 | CYD → Server one-way only | Add command queue table + CYD polls for pending commands on each sync | Medium — new table, endpoint, CYD code |
| 4 | Startup error handling gaps | Wrap entire startup sequence in try/catch with clean error logging | Small — ~5 lines |
| 5 | Dead code cleanup | Remove isPrivateIp/isPrivateSubnet or implement planned feature | Trivial |
| 6 | Seed database on Replit dev | Change guard to check NODE_ENV only, not REPL_ID | Trivial |
| 7 | Google Maps missing indicator | Show UI badge when GOOGLE_MAPS_API_KEY is not configured | Small |

---

## 7. FINAL VERDICT

This system is **substantially coherent and functional**. The core data loops — authentication, session/reading/diagnostic management, IoT device ingestion (Shelly + Arduino), predictive analysis, AI brain memory, PDF report generation, Jobber integration, WebSocket real-time updates, and offline support — all trace from writer to reader to consumer with verified downstream consumption. The architecture is well-structured with clear separation between shared calculations, server storage, and client presentation.

The primary weaknesses are: (1) the CYD thermostat's IAQ data is stored but not properly surfaced in the frontend due to a payload format mismatch, (2) diagnostic evaluation logic is duplicated between server and client with divergence risk, and (3) there is no bidirectional command path from server to CYD. None of these are systemic architectural failures — they are integration gaps that can be closed with targeted fixes. The BLE integrations are native-only by necessity, which is appropriate for hardware tooling. The remaining issues (dead code, seed logic, silent Google Maps degradation) are minor cleanup items. Overall, this is a production-capable system with real data flowing through real loops, not a cosmetic prototype.
