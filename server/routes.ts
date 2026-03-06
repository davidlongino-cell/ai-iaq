import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { insertTestSessionSchema, insertReadingSchema, insertSessionImageSchema } from "@shared/schema";
import { execSync } from "child_process";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { setupWebSocket, broadcastToSession, authorizeSession, revokeSession } from "./websocket";

function calculateSuperheat(lowPressure: number, suctionLineTemp: number, refrigerant: string): number | null {
  const satTemp = getSatTemp(lowPressure, refrigerant);
  if (satTemp === null) return null;
  return Math.round((suctionLineTemp - satTemp) * 10) / 10;
}

function calculateSubcooling(highPressure: number, liquidLineTemp: number, refrigerant: string): number | null {
  const satTemp = getSatTemp(highPressure, refrigerant);
  if (satTemp === null) return null;
  return Math.round((satTemp - liquidLineTemp) * 10) / 10;
}

function getSatTemp(pressure: number, refrigerant: string): number | null {
  const tables: Record<string, { p: number; t: number }[]> = {
    "R-410A": [
      { p: 50, t: -10 }, { p: 75, t: 8 }, { p: 100, t: 21 }, { p: 118, t: 30 },
      { p: 127, t: 33.4 }, { p: 130, t: 34 }, { p: 150, t: 40 }, { p: 175, t: 48 },
      { p: 200, t: 55 }, { p: 250, t: 67 }, { p: 300, t: 77 }, { p: 310, t: 78.5 },
      { p: 350, t: 86 }, { p: 400, t: 94 }, { p: 450, t: 101 }, { p: 500, t: 108 },
    ],
    "R-22": [
      { p: 30, t: -5 }, { p: 40, t: 8 }, { p: 50, t: 18 }, { p: 60, t: 26 },
      { p: 69, t: 33 }, { p: 80, t: 40 }, { p: 100, t: 51 }, { p: 120, t: 61 },
      { p: 150, t: 73 }, { p: 175, t: 82 }, { p: 200, t: 90 }, { p: 250, t: 104 },
      { p: 300, t: 116 },
    ],
    "R-407C": [
      { p: 30, t: -8 }, { p: 50, t: 12 }, { p: 70, t: 28 }, { p: 90, t: 40 },
      { p: 110, t: 50 }, { p: 130, t: 58 }, { p: 160, t: 68 }, { p: 200, t: 80 },
      { p: 250, t: 93 }, { p: 300, t: 104 },
    ],
    "R-134a": [
      { p: 10, t: -10 }, { p: 20, t: 15 }, { p: 30, t: 32 }, { p: 40, t: 45 },
      { p: 50, t: 55 }, { p: 60, t: 64 }, { p: 80, t: 78 }, { p: 100, t: 90 },
      { p: 120, t: 100 }, { p: 150, t: 113 },
    ],
    "R-32": [
      { p: 30, t: -22 }, { p: 40, t: -11 }, { p: 50, t: -2 }, { p: 60, t: 5 },
      { p: 70, t: 11 }, { p: 80, t: 17 }, { p: 90, t: 22 }, { p: 100, t: 27 },
      { p: 110, t: 31 }, { p: 120, t: 35 }, { p: 130, t: 39 }, { p: 140, t: 42 },
      { p: 150, t: 45 }, { p: 175, t: 53 }, { p: 200, t: 60 }, { p: 225, t: 66 },
      { p: 250, t: 72 }, { p: 275, t: 77 }, { p: 300, t: 82 }, { p: 325, t: 87 },
      { p: 350, t: 91 }, { p: 400, t: 99 }, { p: 450, t: 106 }, { p: 500, t: 113 },
    ],
    "R-404A": [
      { p: 20, t: -25 }, { p: 40, t: -2 }, { p: 60, t: 14 }, { p: 80, t: 26 },
      { p: 100, t: 36 }, { p: 120, t: 44 }, { p: 150, t: 55 }, { p: 175, t: 62 },
      { p: 200, t: 69 }, { p: 250, t: 80 }, { p: 300, t: 90 },
    ],
    "R-407A": [
      { p: 30, t: -10 }, { p: 50, t: 10 }, { p: 70, t: 25 }, { p: 90, t: 37 },
      { p: 110, t: 47 }, { p: 130, t: 55 }, { p: 160, t: 66 }, { p: 200, t: 78 },
      { p: 250, t: 91 }, { p: 300, t: 102 },
    ],
    "R-290": [
      { p: 30, t: -20 }, { p: 50, t: 2 }, { p: 70, t: 18 }, { p: 90, t: 31 },
      { p: 110, t: 42 }, { p: 130, t: 51 }, { p: 150, t: 59 }, { p: 175, t: 68 },
      { p: 200, t: 76 },
    ],
    "R-422D": [
      { p: 30, t: -8 }, { p: 50, t: 14 }, { p: 70, t: 30 }, { p: 90, t: 42 },
      { p: 110, t: 52 }, { p: 130, t: 60 }, { p: 160, t: 71 }, { p: 200, t: 83 },
      { p: 250, t: 96 }, { p: 300, t: 107 },
    ],
    "R-427A": [
      { p: 25, t: -10 }, { p: 50, t: 15 }, { p: 70, t: 29 }, { p: 90, t: 40 },
      { p: 110, t: 49 }, { p: 130, t: 57 }, { p: 160, t: 67 }, { p: 200, t: 79 },
      { p: 250, t: 92 }, { p: 300, t: 103 },
    ],
    "R-438A": [
      { p: 25, t: -12 }, { p: 50, t: 13 }, { p: 70, t: 27 }, { p: 90, t: 38 },
      { p: 110, t: 47 }, { p: 130, t: 55 }, { p: 160, t: 66 }, { p: 200, t: 78 },
      { p: 250, t: 91 }, { p: 300, t: 102 },
    ],
    "R-448A": [
      { p: 30, t: -12 }, { p: 50, t: 8 }, { p: 75, t: 24 }, { p: 100, t: 36 },
      { p: 125, t: 46 }, { p: 150, t: 54 }, { p: 175, t: 62 }, { p: 200, t: 68 },
      { p: 250, t: 80 }, { p: 300, t: 90 },
    ],
    "R-449A": [
      { p: 30, t: -12 }, { p: 50, t: 8 }, { p: 75, t: 24 }, { p: 100, t: 36 },
      { p: 125, t: 46 }, { p: 150, t: 55 }, { p: 175, t: 62 }, { p: 200, t: 69 },
      { p: 250, t: 80 }, { p: 300, t: 90 },
    ],
    "R-452B": [
      { p: 50, t: -12 }, { p: 75, t: 5 }, { p: 100, t: 18 }, { p: 125, t: 29 },
      { p: 150, t: 38 }, { p: 175, t: 46 }, { p: 200, t: 53 }, { p: 250, t: 65 },
      { p: 300, t: 76 }, { p: 350, t: 85 }, { p: 400, t: 93 },
    ],
    "R-454B": [
      { p: 50, t: -12 }, { p: 75, t: 5 }, { p: 100, t: 19 }, { p: 125, t: 30 },
      { p: 150, t: 39 }, { p: 175, t: 47 }, { p: 200, t: 54 }, { p: 250, t: 66 },
      { p: 300, t: 76 }, { p: 350, t: 85 }, { p: 400, t: 94 },
    ],
    "R-507A": [
      { p: 20, t: -25 }, { p: 40, t: -3 }, { p: 60, t: 13 }, { p: 80, t: 25 },
      { p: 100, t: 35 }, { p: 120, t: 43 }, { p: 150, t: 54 }, { p: 175, t: 61 },
      { p: 200, t: 68 }, { p: 250, t: 79 }, { p: 300, t: 89 },
    ],
    "R-513A": [
      { p: 10, t: -12 }, { p: 20, t: 13 }, { p: 30, t: 30 }, { p: 40, t: 43 },
      { p: 50, t: 53 }, { p: 60, t: 62 }, { p: 80, t: 76 }, { p: 100, t: 88 },
      { p: 120, t: 98 }, { p: 150, t: 111 },
    ],
    "R-1234yf": [
      { p: 10, t: -8 }, { p: 20, t: 18 }, { p: 30, t: 35 }, { p: 40, t: 48 },
      { p: 50, t: 58 }, { p: 60, t: 67 }, { p: 80, t: 81 }, { p: 100, t: 93 },
      { p: 120, t: 103 },
    ],
    "R-1234ze": [
      { p: 10, t: -2 }, { p: 15, t: 14 }, { p: 20, t: 26 }, { p: 30, t: 44 },
      { p: 40, t: 57 }, { p: 50, t: 68 }, { p: 60, t: 77 }, { p: 80, t: 92 },
      { p: 100, t: 105 },
    ],
    "R-123": [
      { p: 2, t: 10 }, { p: 3, t: 30 }, { p: 5, t: 52 }, { p: 7, t: 68 },
      { p: 10, t: 86 }, { p: 15, t: 105 }, { p: 20, t: 120 },
    ],
    "R-744 (CO2)": [
      { p: 200, t: -20 }, { p: 300, t: 5 }, { p: 400, t: 23 }, { p: 500, t: 37 },
      { p: 600, t: 49 }, { p: 700, t: 59 }, { p: 800, t: 68 }, { p: 900, t: 76 },
      { p: 1000, t: 83 }, { p: 1100, t: 88 },
    ],
  };
  const table = tables[refrigerant];
  if (!table) return null;
  if (pressure <= table[0].p) return table[0].t;
  if (pressure >= table[table.length - 1].p) return table[table.length - 1].t;
  for (let i = 0; i < table.length - 1; i++) {
    if (pressure >= table[i].p && pressure <= table[i + 1].p) {
      const r = (pressure - table[i].p) / (table[i + 1].p - table[i].p);
      return Math.round((table[i].t + r * (table[i + 1].t - table[i].t)) * 10) / 10;
    }
  }
  return null;
}

function runServerDiagnostics(reading: any, refrigerant: string, systemType: string, session: any) {
  const checks: any[] = [];
  const isTXV = session.meteringDevice === "TXV" || session.meteringDevice === "EEV";

  if (reading.lowPressure != null && reading.suctionLineTemp != null) {
    const sh = calculateSuperheat(reading.lowPressure, reading.suctionLineTemp, refrigerant);
    if (sh !== null) {
      const targetMin = isTXV ? 5 : 8;
      const targetMax = isTXV ? 15 : 20;
      let status = "pass", message = "Superheat is within normal range", severity = "info";
      if (sh < 3) { status = "fail"; severity = "critical"; message = "Superheat dangerously low - risk of liquid slugging compressor."; }
      else if (sh < targetMin) { status = "warning"; severity = "warning"; message = "Superheat slightly low."; }
      else if (sh > targetMax + 5) { status = "fail"; severity = "critical"; message = "Superheat too high - possible undercharge."; }
      else if (sh > targetMax) { status = "warning"; severity = "warning"; message = "Superheat slightly high."; }
      checks.push({ category: "Refrigerant Charge", parameter: "Superheat", value: sh, unit: "°F", status, targetMin, targetMax, message, severity });
    }
  }

  if (reading.highPressure != null && reading.liquidLineTemp != null) {
    const sc = calculateSubcooling(reading.highPressure, reading.liquidLineTemp, refrigerant);
    if (sc !== null) {
      let status = "pass", message = "Subcooling is within normal range", severity = "info";
      if (sc < 3) { status = "fail"; severity = "critical"; message = "Subcooling too low - possible undercharge."; }
      else if (sc < 5) { status = "warning"; severity = "warning"; message = "Subcooling slightly low."; }
      else if (sc > 18) { status = "fail"; severity = "critical"; message = "Subcooling too high - possible overcharge."; }
      else if (sc > 14) { status = "warning"; severity = "warning"; message = "Subcooling slightly high."; }
      checks.push({ category: "Refrigerant Charge", parameter: "Subcooling", value: sc, unit: "°F", status, targetMin: 5, targetMax: 14, message, severity });
    }
  }

  if (reading.lowPressure != null && reading.highPressure != null) {
    const atm = reading.atmosphericPressure || 14.696;
    const cr = Math.round(((reading.highPressure + atm) / (reading.lowPressure + atm)) * 10) / 10;
    let status = "pass", message = "Compression ratio is within normal range", severity = "info";
    if (cr > 4.0) { status = "fail"; severity = "critical"; message = "Compression ratio too high."; }
    else if (cr > 3.5) { status = "warning"; severity = "warning"; message = "Compression ratio elevated."; }
    checks.push({ category: "Compressor", parameter: "Compression Ratio", value: cr, unit: ":1", status, targetMin: 2.0, targetMax: 3.5, message, severity });
  }

  if (reading.returnTemp != null && reading.supplyTemp != null) {
    const dt = Math.round((reading.returnTemp - reading.supplyTemp) * 10) / 10;
    let status = "pass", message = "Temperature split is within normal range", severity = "info";
    if (dt < 14) { status = "fail"; severity = "critical"; message = "Temperature split too low."; }
    else if (dt > 22) { status = "fail"; severity = "critical"; message = "Temperature split too high."; }
    else if (dt < 16 || dt > 20) { status = "warning"; severity = "warning"; message = dt < 16 ? "Temp split slightly low." : "Temp split slightly high."; }
    checks.push({ category: "Air Distribution", parameter: "Temperature Split", value: dt, unit: "°F", status, targetMin: 16, targetMax: 20, message, severity });
  }

  if (reading.totalExternalStaticPressure != null) {
    const sp = reading.totalExternalStaticPressure;
    let status = "pass", message = "Static pressure is within normal range", severity = "info";
    if (sp > 0.8) { status = "fail"; severity = "critical"; message = "Static pressure too high."; }
    else if (sp > 0.5) { status = "warning"; severity = "warning"; message = "Static pressure elevated."; }
    checks.push({ category: "Air Distribution", parameter: "Total External Static Pressure", value: sp, unit: "inH2O", status, targetMin: 0.2, targetMax: 0.5, message, severity });
  }

  if (reading.dischargeLineTemp != null) {
    let status = "pass", message = "Discharge temperature is normal", severity = "info";
    if (reading.dischargeLineTemp > 250) { status = "fail"; severity = "critical"; message = "Discharge temp dangerously high."; }
    else if (reading.dischargeLineTemp > 225) { status = "warning"; severity = "warning"; message = "Discharge temp elevated."; }
    checks.push({ category: "Compressor", parameter: "Discharge Line Temp", value: reading.dischargeLineTemp, unit: "°F", status, targetMin: 140, targetMax: 225, message, severity });
  }

  if (reading.condenserVoltage != null) {
    let status = "pass", message = "Condenser voltage in range", severity = "info";
    if (reading.condenserVoltage < 207 || reading.condenserVoltage > 253) { status = "fail"; severity = "critical"; message = "Voltage out of range."; }
    else if (reading.condenserVoltage < 215 || reading.condenserVoltage > 245) { status = "warning"; severity = "warning"; message = "Voltage approaching limits."; }
    checks.push({ category: "Electrical System", parameter: "Condenser Voltage", value: reading.condenserVoltage, unit: "V", status, targetMin: 207, targetMax: 253, message, severity });
  }

  if (reading.airflowEstimated != null && session.nominalTonnage) {
    const cfmPerTon = reading.airflowEstimated / session.nominalTonnage;
    let status = "pass", message = `Airflow: ${Math.round(cfmPerTon)} CFM/ton`, severity = "info";
    if (cfmPerTon < 300) { status = "fail"; severity = "critical"; message = `Low airflow: ${Math.round(cfmPerTon)} CFM/ton.`; }
    else if (cfmPerTon < 350) { status = "warning"; severity = "warning"; message = `Airflow slightly low: ${Math.round(cfmPerTon)} CFM/ton.`; }
    checks.push({ category: "Air Distribution", parameter: "Estimated Airflow", value: reading.airflowEstimated, unit: "SCFM", status, targetMin: 350 * session.nominalTonnage, targetMax: 400 * session.nominalTonnage, message, severity });
  }

  return checks;
}

function generateRecommendations(checks: any[]): string[] {
  const recs: string[] = [];
  for (const c of checks) {
    if (c.status !== "fail" && c.status !== "warning") continue;
    if (c.parameter === "Superheat" && c.value < 5) {
      recs.push("Check refrigerant charge - system may be overcharged");
      recs.push("Verify metering device operation");
    }
    if (c.parameter === "Superheat" && c.value > 20) {
      recs.push("Check refrigerant charge - system may be undercharged");
      recs.push("Inspect for refrigerant leaks");
    }
    if (c.parameter === "Subcooling" && c.value < 5) {
      recs.push("System likely low on refrigerant");
      recs.push("Check condenser coil for restrictions");
    }
    if (c.parameter === "Subcooling" && c.value > 14) {
      recs.push("System may be overcharged");
      recs.push("Check for liquid line restriction");
    }
    if (c.parameter === "Temperature Split") {
      recs.push("Check evaporator coil condition");
      recs.push("Verify blower speed and airflow");
    }
    if (c.parameter.includes("Static Pressure")) {
      recs.push("Inspect and replace air filter");
      recs.push("Check ductwork for restrictions");
    }
    if (c.parameter === "Compression Ratio") {
      recs.push("Check condenser airflow and coil cleanliness");
      recs.push("Verify refrigerant charge levels");
    }
    if (c.parameter.includes("Voltage")) {
      recs.push("Check electrical connections and wire sizing");
    }
  }
  return [...new Set(recs)];
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  setupWebSocket(httpServer);

  const allSessions = await storage.getSessions();
  for (const s of allSessions) {
    if (s.shareToken) {
      authorizeSession(s.id);
    }
  }

  app.get("/api/ios-files/:filename", (req, res) => {
    const allowed: Record<string, string> = {
      "AppDelegate.swift": path.join(process.cwd(), "ios/App/App/AppDelegate.swift"),
      "Info.plist": path.join(process.cwd(), "ios/App/App/Info.plist"),
      "capacitor.config.json": path.join(process.cwd(), "ios/App/App/capacitor.config.json"),
    };
    const filePath = allowed[req.params.filename];
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).send("File not found");
    }
    res.type("text/plain").send(fs.readFileSync(filePath, "utf-8"));
  });

  app.get("/api/sessions", async (_req, res) => {
    const sessions = await storage.getSessions();
    res.json(sessions);
  });

  app.get("/api/sessions/:id", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });
    res.json(session);
  });

  app.post("/api/sessions", async (req, res) => {
    const parsed = insertTestSessionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });
    const session = await storage.createSession(parsed.data);
    res.status(201).json(session);
  });

  app.patch("/api/sessions/:id", async (req, res) => {
    const session = await storage.updateSession(req.params.id, req.body);
    if (!session) return res.status(404).json({ message: "Session not found" });
    broadcastToSession(req.params.id, { type: "session_update", session });
    res.json(session);
  });

  app.post("/api/sessions/:id/share", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });
    const token = session.shareToken || crypto.randomBytes(16).toString("hex");
    if (!session.shareToken) {
      await storage.updateSession(req.params.id, { shareToken: token });
    }
    authorizeSession(session.id);
    res.json({ shareToken: token });
  });

  app.delete("/api/sessions/:id/share", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });
    await storage.updateSession(req.params.id, { shareToken: null });
    revokeSession(session.id);
    res.json({ success: true });
  });

  app.get("/api/shared/:token", async (req, res) => {
    const session = await storage.getSessionByShareToken(req.params.token);
    if (!session) return res.status(404).json({ message: "Shared session not found" });
    authorizeSession(session.id);
    const readings = await storage.getReadingsBySession(session.id);
    const diagnostics = await storage.getDiagnosticsBySession(session.id);
    res.json({ session, readings, diagnostics });
  });

  app.get("/api/sessions/:id/readings", async (req, res) => {
    const readings = await storage.getReadingsBySession(req.params.id);
    res.json(readings);
  });

  app.get("/api/sessions/:id/diagnostics", async (req, res) => {
    const diagnostics = await storage.getDiagnosticsBySession(req.params.id);
    res.json(diagnostics);
  });

  app.post("/api/readings", async (req, res) => {
    const body = req.body;
    const session = await storage.getSession(body.sessionId);
    if (!session) return res.status(404).json({ message: "Session not found" });

    if (body.lowPressure != null && body.suctionLineTemp != null && body.superheat == null) {
      const sh = calculateSuperheat(body.lowPressure, body.suctionLineTemp, session.refrigerantType);
      if (sh !== null) body.superheat = sh;
    }
    if (body.highPressure != null && body.liquidLineTemp != null && body.subcooling == null) {
      const sc = calculateSubcooling(body.highPressure, body.liquidLineTemp, session.refrigerantType);
      if (sc !== null) body.subcooling = sc;
    }
    if (body.lowPressure != null && body.highPressure != null && body.compressionRatio == null) {
      const atm = body.atmosphericPressure || 14.696;
      body.compressionRatio = Math.round(((body.highPressure + atm) / (body.lowPressure + atm)) * 10) / 10;
    }

    const parsed = insertReadingSchema.safeParse(body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });

    const reading = await storage.createReading(parsed.data);

    await storage.deleteDiagnosticsBySession(session.id);
    const checks = runServerDiagnostics(reading, session.refrigerantType, session.systemType, session);
    for (const check of checks) {
      await storage.createDiagnosticResult({
        sessionId: session.id,
        readingId: reading.id,
        category: check.category,
        parameter: check.parameter,
        value: check.value,
        unit: check.unit,
        status: check.status,
        targetMin: check.targetMin,
        targetMax: check.targetMax,
        message: check.message,
        severity: check.severity,
      });
    }

    broadcastToSession(session.id, {
      type: "reading_update",
      reading,
      diagnostics: checks,
    });

    res.status(201).json(reading);
  });

  app.get("/api/diagnostics/recent", async (_req, res) => {
    const diagnostics = await storage.getRecentDiagnostics(50);
    res.json(diagnostics);
  });

  app.get("/api/reports", async (_req, res) => {
    const reps = await storage.getReports();
    res.json(reps);
  });

  app.get("/api/reports/:id", async (req, res) => {
    const report = await storage.getReport(req.params.id);
    if (!report) return res.status(404).json({ message: "Report not found" });
    res.json(report);
  });

  app.patch("/api/reports/:id", async (req, res) => {
    const report = await storage.getReport(req.params.id);
    if (!report) return res.status(404).json({ message: "Report not found" });

    const { title, summary, readingsSummary, performanceCalcs, recommendations } = req.body;
    const updateData: any = {};
    if (title !== undefined) updateData.title = title;
    if (summary !== undefined) updateData.summary = summary;
    if (readingsSummary !== undefined) updateData.readingsSummary = readingsSummary;
    if (performanceCalcs !== undefined) updateData.performanceCalcs = performanceCalcs;
    if (recommendations !== undefined) updateData.recommendations = recommendations;

    const updated = await storage.updateReport(req.params.id, updateData);
    res.json(updated);
  });

  app.delete("/api/reports/:id", async (req, res) => {
    await storage.deleteReport(req.params.id);
    res.json({ message: "Report deleted" });
  });

  app.post("/api/sessions/:id/report", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });

    const latestReading = await storage.getLatestReading(session.id);
    if (!latestReading) return res.status(400).json({ message: "No readings to generate report" });

    const diagnostics = await storage.getDiagnosticsBySession(session.id);
    const overallStatus = diagnostics.some(d => d.status === "fail") ? "fail"
      : diagnostics.some(d => d.status === "warning") ? "warning" : "pass";

    const recommendations = generateRecommendations(diagnostics);

    const tons = session.nominalTonnage || 3;
    const btu = tons * 12000;
    const isTXV = session.meteringDevice === "TXV" || session.meteringDevice === "EEV"
      || session.meteringDevice === "TXV (Thermostatic Expansion Valve)" || session.meteringDevice === "EEV (Electronic Expansion Valve)";
    const superheatTargetMin = isTXV ? 5 : 8;
    const superheatTargetMax = isTXV ? 15 : 20;
    const superheatTarget = Math.round((superheatTargetMin + superheatTargetMax) / 2 * 10) / 10;
    const subcoolingTarget = isTXV ? 10 : 10;

    let tempSplitTarget = null;
    let tempSplitActual = null;
    if (latestReading.returnTemp != null && latestReading.outdoorAirTemp != null) {
      const base = 20 - (latestReading.outdoorAirTemp - 80) * 0.1;
      tempSplitTarget = Math.round(base * 10) / 10;
    }
    if (latestReading.returnTemp != null && latestReading.supplyTemp != null) {
      tempSplitActual = Math.round((latestReading.returnTemp - latestReading.supplyTemp) * 10) / 10;
    }

    let totalPower = null;
    const cp = latestReading.condenserPower ?? (latestReading.condenserVoltage && latestReading.condenserAmperage && latestReading.condenserPowerFactor
      ? latestReading.condenserVoltage * latestReading.condenserAmperage * latestReading.condenserPowerFactor : null);
    const ap = latestReading.ahuPower ?? (latestReading.ahuVoltage && latestReading.ahuAmperage && latestReading.ahuPowerFactor
      ? latestReading.ahuVoltage * latestReading.ahuAmperage * latestReading.ahuPowerFactor : null);
    if (cp != null || ap != null) totalPower = (cp || 0) + (ap || 0);

    let fanEfficacy = null;
    if (latestReading.airflowEstimated != null && ap != null && ap > 0) {
      fanEfficacy = Math.round((latestReading.airflowEstimated / ap) * 10) / 10;
    }

    let sensibleCapacity = null;
    let dehumidification = null;
    if (latestReading.returnTemp != null && latestReading.supplyTemp != null && latestReading.airflowEstimated != null) {
      sensibleCapacity = Math.round(1.08 * latestReading.airflowEstimated * (latestReading.returnTemp - latestReading.supplyTemp));
    }
    if (latestReading.returnWetBulb != null && latestReading.supplyWetBulb != null) {
      dehumidification = latestReading.returnWetBulb > latestReading.supplyWetBulb ? "Yes" : "No";
    }

    const normalizedBtu = Math.round(tons * 12000 * (latestReading.outdoorAirTemp != null ? (1 - (latestReading.outdoorAirTemp - 95) * 0.01) : 1));
    const normalizedTons = Math.round(normalizedBtu / 12000 * 10) / 10;

    let sensibleHeatRatio = null;
    if (sensibleCapacity != null && btu > 0) {
      sensibleHeatRatio = Math.round((sensibleCapacity / btu) * 100) / 100;
    }

    let filterFaceVelocity = null;

    const report = await storage.createReport({
      sessionId: session.id,
      title: `A/C System Test - ${session.name}`,
      summary: `${session.systemType} system using ${session.refrigerantType}. ${diagnostics.length} diagnostic checks performed.`,
      overallStatus,
      diagnosticData: diagnostics.map(d => ({
        category: d.category, parameter: d.parameter, value: d.value,
        unit: d.unit, status: d.status, targetMin: d.targetMin, targetMax: d.targetMax,
        message: d.message,
      })),
      readingsSummary: {
        lowPressure: latestReading.lowPressure,
        highPressure: latestReading.highPressure,
        lowSatTemp: latestReading.lowPressure ? getSatTemp(latestReading.lowPressure, session.refrigerantType) : null,
        highSatTemp: latestReading.highPressure ? getSatTemp(latestReading.highPressure, session.refrigerantType) : null,
        suctionLineTemp: latestReading.suctionLineTemp,
        liquidLineTemp: latestReading.liquidLineTemp,
        dischargeLineTemp: latestReading.dischargeLineTemp,
        outdoorAirTemp: latestReading.outdoorAirTemp,
        superheat: latestReading.superheat,
        superheatTarget,
        subcooling: latestReading.subcooling,
        subcoolingTarget,
        compressionRatio: latestReading.compressionRatio,
        returnTemp: latestReading.returnTemp,
        returnRh: latestReading.returnRh,
        returnWetBulb: latestReading.returnWetBulb,
        supplyTemp: latestReading.supplyTemp,
        supplyRh: latestReading.supplyRh,
        supplyWetBulb: latestReading.supplyWetBulb,
        airflowEstimated: latestReading.airflowEstimated,
        totalExternalStaticPressure: latestReading.totalExternalStaticPressure,
        condenserVoltage: latestReading.condenserVoltage,
        condenserAmperage: latestReading.condenserAmperage,
        condenserPowerFactor: latestReading.condenserPowerFactor,
        condenserPower: latestReading.condenserPower,
        ahuVoltage: latestReading.ahuVoltage,
        ahuAmperage: latestReading.ahuAmperage,
        ahuPowerFactor: latestReading.ahuPowerFactor,
        ahuPower: latestReading.ahuPower,
        atmosphericPressure: latestReading.atmosphericPressure,
        elevation: latestReading.elevation,
        weatherTemp: latestReading.weatherTemp,
        weatherHumidity: latestReading.weatherHumidity,
        dewPoint: latestReading.dewPoint,
      },
      recommendations,
      performanceCalcs: {
        nominalCapacityTons: tons,
        nominalCapacityBtu: btu,
        normalizedCapacityTons: normalizedTons,
        normalizedCapacityBtu: normalizedBtu,
        sensibleCapacity,
        sensibleHeatRatio,
        dehumidification,
        tempSplitTarget,
        tempSplitActual,
        totalPower: totalPower ? Math.round(totalPower) : null,
        eer: totalPower && totalPower > 0 ? Math.round((btu / totalPower) * 10) / 10 : null,
        approxSeer: totalPower && totalPower > 0 ? Math.round((btu / totalPower) * 1.12 * 10) / 10 : null,
        fanEfficacy,
        filterFaceVelocity,
      },
    });

    res.status(201).json(report);
  });

  app.get("/api/reports/:id/pdf", async (req, res) => {
    const report = await storage.getReport(req.params.id);
    if (!report) return res.status(404).json({ message: "Report not found" });

    const session = await storage.getSession(report.sessionId);
    const rs = (report.readingsSummary as any) || {};
    const pc = (report.performanceCalcs as any) || {};
    const diagnosticData = (report.diagnosticData as any[]) || [];
    const recommendations = (report.recommendations as string[]) || [];

    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "letter" });
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    const marginL = 40;
    const marginR = 40;
    const contentW = pw - marginL - marginR;
    let y = 40;

    const checkPage = (needed: number) => {
      if (y + needed > ph - 50) {
        doc.addPage();
        y = 40;
      }
    };

    const fmt = (v: any) => v != null && v !== "" ? String(v) : "--";

    const drawSectionHeader = (title: string) => {
      checkPage(30);
      doc.setFillColor(30, 64, 120);
      doc.rect(marginL, y, contentW, 20, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(255, 255, 255);
      doc.text(title, marginL + 8, y + 14);
      y += 26;
      doc.setTextColor(0, 0, 0);
    };

    const drawDataRow = (label: string, value: string, indent = 0) => {
      checkPage(14);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(80, 80, 80);
      doc.text(label, marginL + 8 + indent, y);
      doc.setTextColor(0, 0, 0);
      doc.setFont("helvetica", "bold");
      doc.text(value, marginL + contentW - 8, y, { align: "right" });
      y += 13;
    };

    const drawSubHeader = (title: string) => {
      checkPage(18);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(100, 100, 100);
      doc.text(title.toUpperCase(), marginL + 8, y);
      y += 12;
      doc.setTextColor(0, 0, 0);
    };

    const drawSeparator = () => {
      checkPage(8);
      doc.setDrawColor(200, 200, 200);
      doc.setLineWidth(0.5);
      doc.line(marginL + 8, y, marginL + contentW - 8, y);
      y += 6;
    };

    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(30, 64, 120);
    doc.text("HVAC Pro Diagnostic Report", marginL, y + 5);
    y += 10;
    doc.setFontSize(9);
    doc.setTextColor(100, 100, 100);
    doc.setFont("helvetica", "normal");
    doc.text(report.title, marginL, y + 10);
    y += 14;
    doc.text(new Date(report.createdAt).toLocaleString(), marginL, y + 4);
    y += 16;

    doc.setDrawColor(30, 64, 120);
    doc.setLineWidth(2);
    doc.line(marginL, y, marginL + contentW, y);
    y += 12;

    if (session) {
      const infoItems: [string, string][] = [];
      if (session.customerName) infoItems.push(["Customer", session.customerName]);
      if (session.customerAddress) infoItems.push(["Address", session.customerAddress]);
      if (session.technicianName) infoItems.push(["Technician", session.technicianName]);
      if (session.equipmentInfo) infoItems.push(["Equipment", session.equipmentInfo]);
      if (infoItems.length > 0) {
        for (const [lbl, val] of infoItems) {
          drawDataRow(lbl + ":", val);
        }
        y += 4;
      }
    }

    const colW = (contentW - 12) / 3;
    const colStarts = [marginL, marginL + colW + 6, marginL + colW * 2 + 12];

    const drawThreeColumns = (cols: { title: string; rows: [string, string][] }[]) => {
      const maxRows = Math.max(...cols.map(c => c.rows.length));
      const headerH = 22;
      const rowH = 13;
      const neededH = headerH + maxRows * rowH + 10;
      checkPage(neededH);

      for (let ci = 0; ci < cols.length; ci++) {
        const cx = colStarts[ci];
        doc.setFillColor(30, 64, 120);
        doc.rect(cx, y, colW, 18, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(255, 255, 255);
        doc.text(cols[ci].title, cx + 6, y + 12);
      }
      doc.setTextColor(0, 0, 0);
      let ry = y + headerH;

      for (let ri = 0; ri < maxRows; ri++) {
        if (ri % 2 === 0) {
          for (let ci = 0; ci < cols.length; ci++) {
            doc.setFillColor(245, 247, 250);
            doc.rect(colStarts[ci], ry - 9, colW, rowH, "F");
          }
        }
        for (let ci = 0; ci < cols.length; ci++) {
          const col = cols[ci];
          if (ri < col.rows.length) {
            const [lbl, val] = col.rows[ri];
            doc.setFont("helvetica", "normal");
            doc.setFontSize(7.5);
            doc.setTextColor(80, 80, 80);
            doc.text(lbl, colStarts[ci] + 4, ry);
            doc.setTextColor(0, 0, 0);
            doc.setFont("helvetica", "bold");
            doc.text(val, colStarts[ci] + colW - 4, ry, { align: "right" });
          }
        }
        ry += rowH;
      }
      y = ry + 6;
    };

    drawThreeColumns([
      {
        title: "Outdoor Measurements",
        rows: [
          ["Low Pressure (PSIG/°F)", rs.lowPressure != null ? `${fmt(rs.lowPressure)} / ${fmt(rs.lowSatTemp)}` : "--"],
          ["High Pressure (PSIG/°F)", rs.highPressure != null ? `${fmt(rs.highPressure)} / ${fmt(rs.highSatTemp)}` : "--"],
          ["Suction Line Temp (°F)", fmt(rs.suctionLineTemp)],
          ["Liquid Line Temp (°F)", fmt(rs.liquidLineTemp)],
          ["Discharge Line Temp (°F)", fmt(rs.dischargeLineTemp)],
          ["Outdoor Air Temp (°F)", fmt(rs.outdoorAirTemp)],
          ["Superheat Target (°F)", fmt(rs.superheatTarget)],
          ["Superheat (°F)", fmt(rs.superheat)],
          ["Subcooling Target (°F)", fmt(rs.subcoolingTarget)],
          ["Subcooling (°F)", fmt(rs.subcooling)],
          ["Compression Ratio", fmt(rs.compressionRatio)],
          ["Condenser Voltage", fmt(rs.condenserVoltage)],
          ["Condenser Amperage", fmt(rs.condenserAmperage)],
          ["Condenser Power Factor", fmt(rs.condenserPowerFactor)],
          ["Condenser Power (W)", fmt(rs.condenserPower)],
        ],
      },
      {
        title: "Indoor Measurements",
        rows: [
          ["Return Temp (°F)", fmt(rs.returnTemp)],
          ["Return %RH", fmt(rs.returnRh)],
          ["Return Wet Bulb (°F)", fmt(rs.returnWetBulb)],
          ["Supply Temp (°F)", fmt(rs.supplyTemp)],
          ["Supply %RH", fmt(rs.supplyRh)],
          ["Supply Wet Bulb (°F)", fmt(rs.supplyWetBulb)],
          ["Airflow, Estimated (SCFM)", rs.airflowEstimated ? rs.airflowEstimated.toLocaleString() : "--"],
          ["Total Ext. Static Pres (inH2O)", fmt(rs.totalExternalStaticPressure)],
          ["AHU Voltage", fmt(rs.ahuVoltage)],
          ["AHU Amperage", fmt(rs.ahuAmperage)],
          ["AHU Power Factor", fmt(rs.ahuPowerFactor)],
          ["AHU Power (W)", fmt(rs.ahuPower)],
        ],
      },
      {
        title: "System Profile & Weather Data",
        rows: [
          ...(session ? [
            ["System Type", session.systemType] as [string, string],
            ["Nominal Tonnage", fmt(session.nominalTonnage)] as [string, string],
            ["Refrigerant", session.refrigerantType] as [string, string],
            ["Nom. Airflow (SCFM/Ton)", fmt(session.nominalAirflow ?? 400)] as [string, string],
            ["SEER", fmt(session.seerRating)] as [string, string],
            ["Metering Device", fmt(session.meteringDevice)] as [string, string],
          ] : []),
          ["Atmospheric Pressure (PSIA)", fmt(rs.atmosphericPressure)],
          ["Elevation (ft)", fmt(rs.elevation)],
          ["Temperature (°F)", fmt(rs.weatherTemp)],
          ["Humidity (%)", fmt(rs.weatherHumidity)],
          ["Dew Point (°F)", fmt(rs.dewPoint)],
        ],
      },
    ]);

    drawThreeColumns([
      {
        title: "Capacity Calculations",
        rows: [
          ["Nominal", pc.nominalCapacityTons ? `${pc.nominalCapacityTons} Tons / ${pc.nominalCapacityBtu?.toLocaleString()} Btu/h` : "--"],
          ["Normalized", pc.normalizedCapacityTons ? `${pc.normalizedCapacityTons} Tons / ${pc.normalizedCapacityBtu?.toLocaleString()} Btu/h` : "--"],
          ["Sensible", pc.sensibleCapacity ? `${pc.sensibleCapacity.toLocaleString()} Btu/h` : "--"],
          ["Sensible Heat Ratio", fmt(pc.sensibleHeatRatio)],
        ],
      },
      {
        title: "Air-side Performance",
        rows: [
          ["Temp Split Target", pc.tempSplitTarget ? `${pc.tempSplitTarget}°F` : "--"],
          ["Temp Split", pc.tempSplitActual ? `${pc.tempSplitActual}°F` : "--"],
          ["Dehumidification", fmt(pc.dehumidification)],
        ],
      },
      {
        title: "System Efficiency",
        rows: [
          ["Fan Efficacy", fmt(pc.fanEfficacy)],
          ["Total Power", pc.totalPower ? `${pc.totalPower} W` : "--"],
          ["EER", fmt(pc.eer)],
          ["~SEER", fmt(pc.approxSeer)],
          ["Fltr. Face Velocity", pc.filterFaceVelocity ? `${pc.filterFaceVelocity} FPM` : "--"],
        ],
      },
    ]);

    if (diagnosticData.length > 0) {
      drawSectionHeader("Diagnostic Results");

      const catOrder = ["Refrigerant Charge", "Compressor", "Air Distribution", "Electrical System", "Environment"];
      const grouped: Record<string, any[]> = {};
      for (const d of diagnosticData) {
        if (!grouped[d.category]) grouped[d.category] = [];
        grouped[d.category].push(d);
      }

      for (const cat of catOrder) {
        const items = grouped[cat];
        if (!items || items.length === 0) continue;
        drawSubHeader(cat);
        for (const d of items) {
          checkPage(14);
          const statusIcon = d.status === "pass" ? "✓" : d.status === "warning" ? "⚠" : "✗";
          const statusColor: [number, number, number] = d.status === "pass" ? [34, 139, 34] : d.status === "warning" ? [200, 150, 0] : [200, 0, 0];
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8.5);
          doc.setTextColor(...statusColor);
          doc.text(statusIcon, marginL + 8, y);
          doc.setTextColor(0, 0, 0);
          doc.text(d.parameter, marginL + 22, y);
          const valStr = d.value != null ? `${d.value} ${d.unit || ""}`.trim() : "";
          doc.setFont("helvetica", "bold");
          doc.text(valStr, marginL + contentW - 8, y, { align: "right" });
          y += 13;
        }
        y += 4;
      }
    }

    if (recommendations.length > 0) {
      drawSectionHeader("Recommendations");
      for (const rec of recommendations) {
        checkPage(20);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(0, 0, 0);
        const lines = doc.splitTextToSize(`• ${rec}`, contentW - 20);
        for (const line of lines) {
          checkPage(12);
          doc.text(line, marginL + 8, y);
          y += 12;
        }
        y += 2;
      }
    }

    checkPage(40);
    y += 10;
    doc.setDrawColor(180, 180, 180);
    doc.setLineWidth(0.5);
    doc.line(marginL, y, marginL + contentW, y);
    y += 12;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.setTextColor(140, 140, 140);
    const disclaimer = "DISCLAIMER: THIS REPORT WAS PREPARED BY YOUR SERVICE TECHNICIAN WHO IS SOLELY RESPONSIBLE FOR ITS CONTENT. THIS REPORT IS PROVIDED \"AS-IS\" EXCLUDING ALL WARRANTIES EXPRESSED OR IMPLIED INCLUDING WITHOUT LIMITATION THE WARRANTY OF MERCHANTABILITY.";
    const discLines = doc.splitTextToSize(disclaimer, contentW - 16);
    for (const dl of discLines) {
      doc.text(dl, marginL + 8, y);
      y += 8;
    }

    const pdfBuffer = doc.output("arraybuffer");
    const fileName = `HVAC_Pro_Report_${new Date(report.createdAt).toISOString().slice(0, 10)}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(Buffer.from(pdfBuffer));
  });

  app.get("/api/sessions/:id/images", async (req, res) => {
    const images = await storage.getImagesBySession(req.params.id);
    const withoutData = images.map(img => ({
      id: img.id,
      sessionId: img.sessionId,
      fileName: img.fileName,
      fileType: img.fileType,
      source: img.source,
      label: img.label,
      createdAt: img.createdAt,
    }));
    res.json(withoutData);
  });

  app.get("/api/images/:id/data", async (req, res) => {
    const { sessionImages: siTable } = await import("@shared/schema");
    const { eq: eqOp } = await import("drizzle-orm");
    const { db: database } = await import("./db");
    const [img] = await database.select().from(siTable).where(eqOp(siTable.id, req.params.id));
    if (!img) return res.status(404).json({ message: "Image not found" });
    const buffer = Buffer.from(img.imageData, "base64");
    res.type(img.fileType === "png" ? "image/png" : "image/jpeg");
    res.send(buffer);
  });

  app.post("/api/sessions/:id/images", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });
    const { fileName, fileType, imageData, source, label } = req.body;
    if (!fileName || !fileType || !imageData) {
      return res.status(400).json({ message: "Missing fileName, fileType, or imageData" });
    }
    const image = await storage.createImage({
      sessionId: req.params.id,
      fileName,
      fileType,
      imageData,
      source: source || "testo",
      label: label || null,
    });
    res.status(201).json({ id: image.id, fileName: image.fileName, createdAt: image.createdAt });
  });

  app.delete("/api/images/:id", async (req, res) => {
    await storage.deleteImage(req.params.id);
    res.status(204).send();
  });

  app.get("/api/testo/callback", (req, res) => {
    const json = req.query.json as string;
    if (!json) {
      res.status(400).json({ error: "Missing json parameter" });
      return;
    }
    res.redirect(`/readings?testo_json=${encodeURIComponent(json)}`);
  });

  app.get("/api/testo/live", async (req, res) => {
    const ip = req.query.ip as string;
    if (!ip || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
      res.status(400).json({ error: "Invalid IP address" });
      return;
    }
    const octets = ip.split(".").map(Number);
    const isPrivate =
      (octets[0] === 10) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168) ||
      (octets[0] === 127);
    if (!isPrivate) {
      res.status(403).json({ error: "Only private/local network IP addresses are allowed (192.168.x.x, 10.x.x.x, 172.16-31.x.x)" });
      return;
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(`http://${ip}:54000/api/data/live`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!response.ok) {
        res.status(502).json({ error: `Testo app returned ${response.status}` });
        return;
      }
      const data = await response.json();
      res.json(data);
    } catch (err: any) {
      if (err.name === "AbortError") {
        res.status(504).json({ error: "Connection timed out. Make sure the Testo Smart app is running and your phone is on the same network." });
      } else {
        res.status(502).json({ error: `Cannot reach Testo app: ${err.message}` });
      }
    }
  });

  app.get("/api/testo/discover", async (req, res) => {
    const subnet = req.query.subnet as string || "192.168.1";
    const parts = subnet.split(".");
    if (parts.length !== 3 || parts.some(p => isNaN(Number(p)))) {
      res.status(400).json({ error: "Invalid subnet. Use format like 192.168.1" });
      return;
    }
    const firstOctet = Number(parts[0]);
    const secondOctet = Number(parts[1]);
    const isPrivate =
      (firstOctet === 10) ||
      (firstOctet === 172 && secondOctet >= 16 && secondOctet <= 31) ||
      (firstOctet === 192 && secondOctet === 168);
    if (!isPrivate) {
      res.status(403).json({ error: "Only private subnets allowed" });
      return;
    }

    const results: { ip: string; devices: Record<string, any> }[] = [];
    const scanRange = Array.from({ length: 254 }, (_, i) => `${subnet}.${i + 1}`);
    const batchSize = 50;

    for (let i = 0; i < scanRange.length; i += batchSize) {
      const batch = scanRange.slice(i, i + batchSize);
      const promises = batch.map(async (ip) => {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 1500);
          const response = await fetch(`http://${ip}:54000/api/data/live`, {
            signal: controller.signal,
          });
          clearTimeout(timeout);
          if (response.ok) {
            const data = await response.json();
            results.push({ ip, devices: data });
          }
        } catch {
        }
      });
      await Promise.all(promises);
    }

    res.json({ found: results });
  });

  app.get("/api/download/android-project", (_req, res) => {
    try {
      const androidDir = path.resolve(process.cwd(), "android");
      if (!fs.existsSync(androidDir)) {
        return res.status(404).json({ error: "Android project not found" });
      }
      const tarPath = "/tmp/hvac-pro-android-project.tar.gz";
      try { fs.unlinkSync(tarPath); } catch {}
      execSync(`tar czf ${tarPath} -C ${process.cwd()} android/ capacitor.config.ts`);
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Disposition", "attachment; filename=hvac-pro-android-project.tar.gz");
      res.setHeader("Content-Length", fs.statSync(tarPath).size.toString());
      const stream = fs.createReadStream(tarPath);
      stream.pipe(res);
      stream.on("end", () => { try { fs.unlinkSync(tarPath); } catch {} });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to create download: " + e.message });
    }
  });

  app.get("/api/download/ios-project", (_req, res) => {
    try {
      const iosDir = path.resolve(process.cwd(), "ios");
      if (!fs.existsSync(iosDir)) {
        return res.status(404).json({ error: "iOS project not found" });
      }
      const tarPath = "/tmp/hvac-pro-ios-project.tar.gz";
      try { fs.unlinkSync(tarPath); } catch {}
      execSync(`tar czf ${tarPath} -C ${process.cwd()} ios/ capacitor.config.ts`);
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Disposition", "attachment; filename=hvac-pro-ios-project.tar.gz");
      res.setHeader("Content-Length", fs.statSync(tarPath).size.toString());
      const stream = fs.createReadStream(tarPath);
      stream.pipe(res);
      stream.on("end", () => { try { fs.unlinkSync(tarPath); } catch {} });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to create download: " + e.message });
    }
  });

  app.get("/api/download/full-project", (_req, res) => {
    try {
      const cwd = process.cwd();
      const buildDir = path.resolve(cwd, "dist/public");
      if (!fs.existsSync(buildDir)) {
        try { execSync("npm run build", { cwd }); } catch {}
      }
      const tarPath = "/tmp/hvac-pro-full-project.tar.gz";
      try { fs.unlinkSync(tarPath); } catch {}
      const dirs = ["android/", "ios/", "capacitor.config.ts", "package.json", "package-lock.json", "client/", "server/", "shared/", "tsconfig.json", "vite.config.ts", "drizzle.config.ts", "theme.json"];
      if (fs.existsSync(path.resolve(cwd, "dist/public"))) dirs.push("dist/public/");
      if (fs.existsSync(path.resolve(cwd, "script"))) dirs.push("script/");
      const existing = dirs.filter(d => fs.existsSync(path.resolve(cwd, d)));
      execSync(`tar czf ${tarPath} -C ${cwd} ${existing.join(" ")}`);
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Disposition", "attachment; filename=hvac-pro-full-project.tar.gz");
      res.setHeader("Content-Length", fs.statSync(tarPath).size.toString());
      const stream = fs.createReadStream(tarPath);
      stream.pipe(res);
      stream.on("end", () => { try { fs.unlinkSync(tarPath); } catch {} });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to create download: " + e.message });
    }
  });

  return httpServer;
}
