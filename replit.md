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
5. **Report Generation** - Professional reports matching MeasureQuick format with all measurements, performance calcs, and recommendations
6. **Dark/Light Theme** - Full theme support

## Data Model
- `test_sessions`: System type, refrigerant, tonnage, metering device, customer info
- `readings`: All measurement fields (pressures, temps, humidity, electrical, weather)
- `diagnostic_results`: Categorized diagnostic checks with pass/warning/fail status
- `reports`: Generated reports with JSONB for diagnostic data, readings summary, recommendations, performance calcs

## Diagnostic Algorithms
- Superheat/Subcooling calculation from P-T charts (R-410A, R-22, R-407C, R-134a)
- Compression ratio calculation
- Temperature split analysis with target calculation
- Static pressure evaluation
- Airflow CFM/ton analysis
- Discharge temperature monitoring
- Voltage range checks

## Testo Integration
Uses URI scheme `testosmartprobes://` for mobile app integration. Web app accepts base64-encoded JSON data from Testo callback.

## File Structure
- `shared/schema.ts` - All data models and Zod schemas
- `server/routes.ts` - API endpoints
- `server/storage.ts` - Database CRUD via Drizzle
- `server/db.ts` - Database connection
- `server/seed.ts` - Seed data for demo
- `client/src/lib/hvac-diagnostics.ts` - Frontend diagnostic engine
- `client/src/pages/` - Dashboard, Sessions, Readings, Diagnostics, Reports, Settings
- `client/src/components/` - Reusable components (StatusBadge, GaugeDisplay, AppSidebar, ThemeProvider)
