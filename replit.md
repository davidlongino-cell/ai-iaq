# HVAC Pro Diagnostic Tool

## Overview
The HVAC Pro Diagnostic Tool is an application designed to provide HVAC technicians with a comprehensive, efficient, and user-friendly solution for diagnosing system issues, logging measurement data, and generating professional reports. It supports data acquisition from various instruments, performs advanced diagnostic algorithms, and offers features like live monitoring, remote viewing, and AI-powered equipment nameplate scanning. The project aims to enhance accuracy and professionalism in the HVAC field.

## User Preferences
I prefer clear and concise communication. For explanations, prioritize practical implications and actionable insights. When making changes, please outline the proposed modifications and their rationale before proceeding, especially for architectural decisions or significant code refactors. I favor an iterative development approach, focusing on delivering functional increments. Ensure that any new features are well-integrated and do not negatively impact existing functionalities.

## System Architecture
The application employs a client-server architecture.
- **Frontend**: Developed with React + TypeScript, Vite, Shadcn UI, TailwindCSS, wouter for routing, and TanStack Query for data management.
- **Backend**: Implemented using Express.js, interacting with a PostgreSQL database via Drizzle ORM.
- **Database**: PostgreSQL is used to store user, test session, reading, diagnostic result, and report data.
- **UI/UX**: Features a dark/light theme, professional report generation, intuitive dashboards for session management, and live monitoring. Customer cards display operating grades and problem tags. UI enhancements include animated components, entrance animations, swipeable cards, loading placeholders, and haptic feedback.
- **Technical Implementations**:
    - **Diagnostics Engine**: Calculates key HVAC parameters like superheat, subcooling, compression ratio, temperature split, static pressure, airflow, voltage ranges, psychrometric values, and capacity. Includes a Quick Check mode.
    - **Cross-parameter Correlation**: Analyzes multiple readings for root-cause diagnosis and provides structured recommendations.
    - **Instrument Integrations**: Supports data import from Testo Smart instruments (App-to-App, file/paste, direct BLE via Capacitor), Fieldpiece Job Link wireless instruments (BLE for SMAN manifolds, wireless probes, psychrometers, anemometers, clamp meters), and Sauermann BLE combustion analyzers (Si-CA, Si-PM, Si-AQ).
    - **Live Viewing**: Utilizes WebSockets for real-time streaming of session data and live camera feeds.
    - **Shelly IoT Integration**: Connects with Shelly Plus 1PM and Add-On devices for power metering and sensor data, including Comfort Monitor management.
    - **Modular Test Types**: Sessions support selectable test categories (e.g., Refrigeration, Combustion Analysis) to filter relevant data.
    - **Airflow Balancing**: Allows per-register duct measurement with FPM input, duct size, and server-side CFM calculation.
    - **Equipment Nameplate Scanning**: Leverages Gemini 2.5 Flash vision AI to extract equipment data from photos.
    - **Customer Management**: Automates customer/equipment record creation, warranty lookups, and service history tracking.
    - **Authentication**: Session-based login system with bcrypt password hashing and admin technician account management.
    - **Predictive Maintenance Engine**: A 10-step analysis pipeline triggered by Shelly data, performing calibration, operating state determination, threshold checks, baseline drift analysis, and health score calculation. Tracks fault categories and generates alerts.
    - **Predictive Commissioning Engine**: A 7-category weighted confidence scoring engine comparing live Shelly readings against commissioning baselines, with dynamic adjustment for inverter/variable-speed systems.
    - **AI Commissioning & Trend Analysis**: Allows saving test session readings as commissioning baselines. Gemini AI analyzes readings against baselines or industry standards, providing grades, trends, observations, and recommendations.
    - **AI Brain (Knowledge Base)**: Proprietary HVAC diagnostic knowledge base (`brain_memories` table) that auto-captures session readings, issues, and tech notes. Feeds past cases into Gemini AI prompts for context-aware diagnostics and auto-captures predictive feedback loop memories.
    - **Jobber Integration**: OAuth2 authentication and GraphQL API for searching jobs, pushing diagnostic notes, and attaching PDF reports.
    - **Offline Mode**: Uses IndexedDB for local data caching and a write queue for POST/PATCH requests, with auto-sync on connectivity return.

## External Dependencies
- **PostgreSQL**: Primary data store.
- **Open-Meteo API**: Fetches atmospheric data.
- **Testo Smart App**: Data integration.
- **Shelly Plus 1PM / Plus Add-On**: Hardware for power metering and sensor readings.
- **Arduino UNO R4 WiFi / Arduino IoT Cloud**: For CT clamp current sensing and full sensor suites (DS18B20, DHT22, BMP280, MPXV7002DP static pressure).
- **Gemini 2.5 Flash Vision AI**: Used for equipment nameplate scanning.
- **jsPDF**: Server-side PDF report generation.
- **Google Maps (Static API)**: Displays customer locations.
- **STUN Server**: `stun.l.google.com:19302` for WebRTC live camera.
- **recharts**: React charting library.
- **Jobber GraphQL API**: Integrates with the Jobber platform.