# HVAC Pro Diagnostic Tool

## Overview
The HVAC Pro Diagnostic Tool is an application designed to assist HVAC technicians in diagnosing system issues, logging measurement data, and generating professional reports. It supports data import from Testo Smart instruments and performs various diagnostic algorithms (superheat, subcooling, temperature split, compression ratio, static pressure, airflow). The project aims to provide a comprehensive, efficient, and user-friendly solution for HVAC diagnostics, enhancing accuracy and professionalism in the field through live monitoring, remote viewing, and AI-powered equipment nameplate scanning.

## User Preferences
I prefer clear and concise communication. For explanations, prioritize practical implications and actionable insights. When making changes, please outline the proposed modifications and their rationale before proceeding, especially for architectural decisions or significant code refactors. I favor an iterative development approach, focusing on delivering functional increments. Ensure that any new features are well-integrated and do not negatively impact existing functionalities.

## System Architecture
The application follows a client-server architecture.
- **Frontend**: Built with React + TypeScript, Vite, Shadcn UI, TailwindCSS, wouter for routing, and TanStack Query for data management.
- **Backend**: Implemented using Express.js, interacting with a PostgreSQL database via Drizzle ORM.
- **Database**: PostgreSQL stores users, test sessions, readings, diagnostic results, and reports.
- **UI/UX**: Features a dark/light theme, professional report generation (matching MeasureQuick's format), intuitive dashboards for session management, and live monitoring. Customer cards display operating grades and problem tags.
- **Technical Implementations**:
    - **Diagnostics Engine**: Calculates superheat, subcooling, compression ratio, temperature split, static pressure, airflow, voltage ranges, psychrometric values (wet bulb, dew point, enthalpy, humidity ratio, specific volume, grains of moisture), and capacity (Sensible BTU/h, Total BTU/h, Latent BTU/h, Sensible Heat Ratio, Grains Removed). Includes a Quick Check mode for psychrometric pressure estimates.
    - **Cross-parameter Correlation**: Analyzes multiple readings for root-cause diagnosis, providing structured recommendations.
    - **Testo Integration**: Supports multiple data import methods (App-to-App, file/paste, direct BLE via Capacitor for native apps). Handles BLE probe placement and auto-CFM calculation. Recalculates manifold data values from raw pressures.
    - **Live Viewing**: Uses WebSockets for real-time streaming of session data and live camera feeds.
    - **Shelly IoT Integration**: Connects with Shelly Plus 1PM and Add-On devices for power metering and sensor data, mapping them to HVAC measurements. Includes Comfort Monitor management.
    - **Modular Test Types**: Sessions support selectable test categories (Refrigeration, Temperature/IAQ, Airflow, Static Pressure, Electrical), filtering relevant data for forms, gauges, and reports.
    - **Testo 510i Static Pressure**: Integrates 510i BLE data for supply/return static pressure measurements, performing unit conversions and auto-calculating total static pressure.
    - **Airflow Balancing**: Allows per-register duct measurement with FPM input, duct size, server-side CFM calculation, and running total CFM.
    - **Equipment Nameplate Scanning**: Leverages Gemini 2.5 Flash vision AI to extract equipment data from photos and auto-populate session fields.
    - **Customer Management**: Automates customer/equipment record creation, warranty lookups, and service history tracking.
    - **Authentication**: Session-based login system with bcrypt password hashing (`server/auth.ts`). Admin can manage technician accounts in Settings. Sessions auto-link to the logged-in technician (`technicianId`/`technicianName` server-enforced). Auth middleware validates user existence on every request. Public routes: `/api/auth/*`, `/api/monitoring/*`, `/api/shelly/webhook`, `/api/filter-orders`. Login page at root when unauthenticated. Default admin: `admin/admin123`.
    - **Security**: Employs `trust proxy`, standard security headers, WebSocket authorization, and server-side API key access.
    - **Predictive Maintenance Engine**: A 10-step analysis pipeline triggered by Shelly data, performing calibration, operating state determination, derived value calculation, sensor health evaluation, threshold checks, baseline drift analysis, sudden change detection, runtime effects, and health score calculation. Supports temperature-only mode for state inference. Tracks fault categories and generates alerts. Manages baselines and equipment configuration.
    - **AI Commissioning & Trend Analysis**: Allows saving test session readings as commissioning baselines. Each new baseline deactivates previous baselines for the same customer/equipment (atomic transaction). Session detail shows "Active Baseline" badge and "Update Baseline" button when a baseline exists. After report generation, a dialog prompts the tech to save/update the baseline before navigating to the report. Report detail shows "Baseline Report" badge for sessions that are the active baseline. API: `GET /api/commissioning/session/:sessionId` returns active baseline (or null). Gemini AI analyzes current readings against baselines or industry standards, providing grades, trends, observations, health assessments, and recommendations. AI also classifies system state automatically from monitoring data.
    - **AI Brain (Knowledge Base)**: Proprietary HVAC diagnostic knowledge base stored in `brain_memories` table. Auto-captures session readings, diagnostic issues, and tech notes when sessions complete. Feeds relevant past cases into Gemini AI prompts for context-aware diagnostics. Brain page (`/brain`) shows stats, searchable memory list, category filters, and system breakdowns. Memory data is fully owned and exportable. Brain engine in `server/brain.ts`, API routes at `/api/brain/*`.
    - **Jobber Integration**: Provides OAuth2 flow for authentication and uses the GraphQL API to search jobs, push formatted diagnostic notes from reports, and attach PDF reports to job notes via `jobNoteAddAttachment`. Sessions can optionally store a Jobber Job # for auto-search when sending reports.
    - **Offline Mode**: Uses IndexedDB for local data caching and a write queue. GET requests fall back to cached data when offline. POST/PATCH requests are queued and auto-synced when connectivity returns. Visual indicator shows offline status and pending sync count. Auto-sync runs on reconnect and every 30s.
    - **UI Enhancements** (`client/src/components/ui-enhancements.tsx`): Shared component library providing AnimatedNumber (count-up), FadeIn/StaggeredList (entrance animations), SwipeableCard (touch swipe actions), SkeletonCard (loading placeholders), ProgressTimeline (step visualization), FloatingActionButton (FAB), PulseIndicator (live status dots), UpdateDot (red notification dots), and HapticButton (vibration feedback). Used across Dashboard, Sessions, Session Detail, Diagnostics, Reports, Customers, and Settings pages. Pull-to-refresh on Sessions and Customers via touch handlers. Onboarding tour in Settings (dismissible, persisted in localStorage).

## External Dependencies
- **PostgreSQL**: Primary database.
- **Open-Meteo API**: Fetches atmospheric data based on geolocation.
- **Testo Smart App**: Integrates via App-to-App protocol or data file parsing.
- **Shelly Plus 1PM / Plus Add-On**: Hardware integration for power metering and sensor readings, supporting local RPC polling, remote monitoring, and Shelly Cloud API.
- **Arduino UNO R4 WiFi / Arduino IoT Cloud**: Dual-mode integration for CT clamp current sensing and full sensor suite (DS18B20, DHT22, BMP280, MPXV7002DP static pressure), supporting direct WiFi POSTs or Arduino Cloud API. MPXV7002DP differential pressure sensor reads static pressure in inWC (inches of water column) and kPa. Auto-zero calibration at startup (128 samples, stores voltage offset per channel). Remote recalibration via server command (POST `/api/arduino/recalibrate/:deviceId`, delivered on next readings POST, arduino_r4 only).
- **Gemini 2.5 Flash Vision AI**: Accessed via Replit AI Integrations for equipment nameplate scanning.
- **jsPDF**: Server-side library for generating PDF reports.
- **Google Maps (Static API)**: Displays customer locations.
- **STUN Server**: `stun.l.google.com:19302` for WebRTC live camera functionality.
- **recharts**: React charting library for monitoring trend charts.
- **Jobber GraphQL API**: Used for job search and note creation within the Jobber platform.