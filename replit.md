# HVAC Pro Diagnostic Tool

## Overview
The HVAC Pro Diagnostic Tool is an application designed to assist HVAC technicians in diagnosing system issues, logging measurement data, and generating professional reports. Inspired by MeasureQuick, it supports data import from Testo Smart instruments and performs various diagnostic algorithms (superheat, subcooling, temperature split, compression ratio, static pressure, airflow). The project aims to provide a comprehensive, efficient, and user-friendly solution for HVAC diagnostics, enhancing accuracy and professionalism in the field. Key capabilities include live monitoring, remote viewing, and AI-powered equipment nameplate scanning.

## User Preferences
I prefer clear and concise communication. For explanations, prioritize practical implications and actionable insights. When making changes, please outline the proposed modifications and their rationale before proceeding, especially for architectural decisions or significant code refactors. I favor an iterative development approach, focusing on delivering functional increments. Ensure that any new features are well-integrated and do not negatively impact existing functionalities.

## System Architecture
The application follows a client-server architecture.
- **Frontend**: Built with React + TypeScript, utilizing Vite for fast development, Shadcn UI and TailwindCSS for a modern and responsive user interface, wouter for routing, and TanStack Query for data management.
- **Backend**: Implemented using Express.js, interacting with a PostgreSQL database via Drizzle ORM.
- **Database**: PostgreSQL is used to store various data including users, test sessions, readings, diagnostic results, and reports.
- **UI/UX**: Features a dark/light theme, professional report generation matching MeasureQuick's format, and intuitive dashboards for session management and live monitoring. Customer cards display operating grades and problem tags for quick identification of issues.
- **Technical Implementations**:
    - **Diagnostics Engine**: Calculates superheat, subcooling, compression ratio, temperature split, static pressure, airflow, and voltage ranges. It includes psychrometric calculations (wet bulb, dew point, enthalpy, humidity ratio, specific volume, grains of moisture) and capacity calculations (Sensible BTU/h, Total BTU/h, Latent BTU/h, Sensible Heat Ratio, Grains Removed). Quick Check mode generates psychrometric pressure estimates: evaporator temp from supply dew point - 2°F (or supply temp - 35°F fallback), condensing temp from outdoor + 18°F approach, then uses `getSatPressure` PT reverse lookup to estimate suction/head pressures and estimated superheat/subcooling when clamp-on line temps are available.
    - **Cross-parameter Correlation**: An engine analyzes multiple readings for root-cause diagnosis, providing structured and prioritized recommendations with detailed action steps.
    - **Testo Integration**: Supports multiple data import methods including official App-to-App protocol, file/paste import (TJF, JSON, CSV), and direct Bluetooth Low Energy (BLE) communication via Capacitor for native apps. BLE probe placement toggle (Return/Supply/Outdoor) routes 605i hygrometer temp+RH and anemometer velocity data to the correct side with lock support. Opening dimensions (W×H in inches) entered for return and supply allow auto-CFM calculation from velocity (CFM = FPM × area in sq ft). Manifold data (557, 550, 552, etc.) always recalculates sat temps, superheat, and subcooling from raw pressures using the SESSION's refrigerant PT chart — never trusts the Testo's own calculated values, which may use a different refrigerant profile. Live auto-apply pushes mapped probe readings to form fields every 2s polling cycle without manual button clicks.
    - **Live Viewing**: Utilizes WebSockets for real-time streaming of session data and live camera feeds from the technician's device to remote viewers.
    - **Shelly IoT Integration**: Connects with Shelly Plus 1PM and Add-On devices to gather power metering and sensor data, mapping them to HVAC measurement points. Comfort Monitor management on customer detail pages with scan/test/add/poll/delete workflow.
    - **Modular Test Types**: Sessions support selectable test categories (Refrigeration, Temperature/IAQ, Airflow, Static Pressure, Electrical). The readings form, session detail gauges, and generated reports all filter to show only relevant sections. Only selecting "Temperature" triggers Quick Check mode. Techs can combine multiple type-specific reports into a "Master Report" under a customer.
    - **Testo 510i Static Pressure**: Supply/return side toggle with lock buttons; 510i BLE data routes to correct side with Pa/hPa/mbar/kPa→inH₂O conversion (bypasses PSI manifold logic); auto-calculates total. Supply, return, and total static gauges on session detail; fields included in reports and PDFs. Detection uses model ID ("510"/"512"), data key names (DifferentialPressure/StaticPressure), and pressure unit (Pa/hPa/mbar/inH₂O) as fallbacks — any non-manifold device with diff-pressure units is treated as a manometer, never a manifold.
    - **Airflow Balancing**: Per-register duct measurement with FPM input (from Testo 410 anemometer), duct size (round diameter or rectangular W×H), server-side CFM calculation, running total CFM, and per-customer storage. Accessible as an "Airflow" tab in session detail.
    - **Equipment Nameplate Scanning**: Leverages Gemini 2.5 Flash vision AI via Replit AI Integrations to extract equipment data from nameplate photos, auto-populating session fields like refrigerant type, tonnage, and SEER rating.
    - **Customer Management**: Automates customer and equipment record creation upon session completion, provides warranty lookups, and tracks service history.
    - **Security**: Employs `trust proxy`, standard security headers, WebSocket authorization, and server-side access for all API keys.

## External Dependencies
- **PostgreSQL**: Primary database for all application data.
- **Open-Meteo API**: Used to fetch atmospheric pressure, elevation, temperature, humidity, and dew point based on geolocation (no API key required).
- **Testo Smart App**: Integrates via App-to-App protocol or by parsing exported data files (TJF, JSON, CSV).
- **Shelly Plus 1PM / Plus Add-On**: Hardware integration for power metering and external sensor readings. Supports both local RPC polling (on-site via native app) and remote monitoring via a deployed Shelly script that pushes data to our server every 60 seconds + checks for pending relay commands. Webhooks for event-based push. Command queue pattern for remote relay control. No Shelly Cloud account or Shelly app required — everything configured through HVAC Pro during on-site setup.
- **Gemini 2.5 Flash Vision AI**: Accessed via Replit AI Integrations for equipment nameplate scanning.
- **jsPDF**: Server-side library for generating professional PDF reports.
- **Google Maps (Static API)**: Used for displaying customer locations on detail pages (API key required, accessed server-side).
- **STUN Server**: `stun.l.google.com:19302` for WebRTC live camera functionality.
- **recharts**: React charting library for Shelly monitoring trend charts (power, voltage, current, temperature).

## Predictive Maintenance Engine
- **Engine**: `server/predictive-engine.ts` — 8-step analysis pipeline triggered on each Shelly push (fire-and-forget, throttled to 5-min intervals). Steps: collect raw values → apply calibration → determine operating state → calculate derived values → evaluate sensor health → evaluate hard thresholds → evaluate baseline drift → calculate health score.
- **Operating States**: off, fan_only, cooling, heatpump_heating, aux_heat, aux_heat_expected, defrost_or_mixed_heat, fault_unknown. Infers cooling from delta-T when no explicit cool_call/compressor_call signals are available.
- **Fault Categories**: sensor, airflow, electric_heat, cooling, humidity, refrigeration. Health score: starts 100, deducts critical=-30, high=-20, medium=-10, low=-5, floor 0.
- **DB Tables**: `predictive_baselines` (learned normals per mode), `predictive_alerts` (generated alerts with deduplication), `predictive_snapshots` (derived values per cycle).
- **Equipment Config**: Per-device JSONB on `shelly_devices` — voltage_nominal, heat_strip_stages, CT calibration (volts_to_amps_multiplier + offset_amps), temperature offsets, humidity offset, custom thresholds.
- **Baseline Learning**: Rolling average updates during clean cooling/aux_heat operation. Safety guard: no baseline updates when recent high-severity alerts exist.
- **API Routes**: `/api/predictive/alerts/*`, `/api/predictive/baselines/:deviceId`, `/api/predictive/snapshots/:deviceId`, `/api/predictive/health/:deviceId`, `PATCH /api/shelly/devices/:id/equipment-config`.
- **Cleanup**: Old snapshots (>30 days) and resolved alerts (>90 days) cleaned up alongside readings every 6h.

## Key Pages
- `/alerts` — Predictive Maintenance Alerts Dashboard with severity/category filters, sort by severity or time, resolve buttons.
- `/monitoring` — Customer monitoring cards with health score badges from connected Shelly devices.
- `/monitoring/:deviceId` — Device Monitor Detail page with predictive health section (health score ring, active alerts, derived values, learned baselines), plus 1h/6h/24h/7d/30d trend charts for power, voltage, current, device temp, and external sensors. Mini 24h sparkline charts also appear on the customer profile Comfort Monitor cards.
- Customer Detail pages show a Predictive Alerts section with active alerts for all customer devices.