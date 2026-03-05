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
Uses Testo's official App2App interface with URI scheme `testosmartprobes://start?bundleid=[bundleid]&userinfo=0`. 
- **Mobile**: "Launch Testo Smart App" button opens the Testo app; callback returns base64 TJF JSON via `testoapp+[bundleid]://data?json=[base64]`
- **File Upload**: Accepts TJF (.tjf), JSON, and CSV files exported from Testo Smart app
- **Paste**: Accepts raw TJF JSON, plain JSON, or base64-encoded data
- **TJF Parser**: Handles Testo JSON Format v1.0.2 — channels with valueType (ND=low pressure, HD=high pressure, toh=superheat temp, tcu=subcooling temp), units (bar→PSIG, °C→°F auto-conversion), device info, refrigerant type, outdoor dry bulb, return air wet bulb
- **Backend callback**: `GET /api/testo/callback?json=[base64]` redirects to readings page with data

## File Structure
- `shared/schema.ts` - All data models and Zod schemas
- `server/routes.ts` - API endpoints
- `server/storage.ts` - Database CRUD via Drizzle
- `server/db.ts` - Database connection
- `server/seed.ts` - Seed data for demo
- `client/src/lib/hvac-diagnostics.ts` - Frontend diagnostic engine
- `client/src/pages/` - Dashboard, Sessions, Readings, Diagnostics, Reports, Settings
- `client/src/components/` - Reusable components (StatusBadge, GaugeDisplay, AppSidebar, ThemeProvider)
