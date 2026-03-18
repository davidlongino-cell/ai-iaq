import { storage } from "./storage";
import type { TestSession, Reading, DiagnosticResult } from "@shared/schema";
import type { InsertBrainMemory } from "@shared/schema";

export async function captureSessionMemory(session: TestSession): Promise<void> {
  try {
    const sessionReadings = await storage.getReadingsBySession(session.id);
    const diagnostics = await storage.getDiagnosticsBySession(session.id);

    if (sessionReadings.length === 0 && diagnostics.length === 0) return;

    let customer = null;
    if (session.customerId) {
      customer = await storage.getCustomer(session.customerId);
    }

    const latestReading = sessionReadings[sessionReadings.length - 1];

    if (latestReading) {
      await captureReadingMemory(session, latestReading, diagnostics, customer?.name ?? null);
    }

    if (diagnostics.length > 0) {
      await captureDiagnosticMemory(session, diagnostics, latestReading, customer?.name ?? null);
    }

    if (session.notes && session.notes.trim().length > 5) {
      await captureTechNoteMemory(session, latestReading, customer?.name ?? null);
    }

    console.log(`[Brain] Captured ${diagnostics.length} diagnostics + reading data from session ${session.id} (${session.name})`);
  } catch (err) {
    console.error(`[Brain] Failed to capture memory for session ${session.id}:`, err);
  }
}

async function captureReadingMemory(
  session: TestSession,
  reading: Reading,
  diagnostics: DiagnosticResult[],
  customerName: string | null,
): Promise<void> {
  const failDiags = diagnostics.filter(d => d.status === "fail");
  const warnDiags = diagnostics.filter(d => d.status === "warning");

  const parts: string[] = [];
  parts.push(`${session.systemType} system using ${session.refrigerantType}`);
  if (session.outdoorMake || session.outdoorModel) {
    parts.push(`Equipment: ${[session.outdoorMake, session.outdoorModel].filter(Boolean).join(" ")}`);
  }
  if (reading.lowPressure != null) parts.push(`Low pressure: ${reading.lowPressure} PSI`);
  if (reading.highPressure != null) parts.push(`High pressure: ${reading.highPressure} PSI`);
  if (reading.superheat != null) parts.push(`Superheat: ${reading.superheat}°F`);
  if (reading.subcooling != null) parts.push(`Subcooling: ${reading.subcooling}°F`);
  if (reading.suctionLineTemp != null) parts.push(`Suction line: ${reading.suctionLineTemp}°F`);
  if (reading.liquidLineTemp != null) parts.push(`Liquid line: ${reading.liquidLineTemp}°F`);
  if (reading.returnAirTemp != null && reading.supplyAirTemp != null) {
    parts.push(`Delta T: ${Math.abs(reading.returnAirTemp - reading.supplyAirTemp).toFixed(1)}°F`);
  }
  if (reading.condenserVoltage != null) parts.push(`Voltage: ${reading.condenserVoltage}V`);
  if (reading.condenserAmperage != null) parts.push(`Amperage: ${reading.condenserAmperage}A`);

  if (failDiags.length > 0) {
    parts.push(`FAILURES: ${failDiags.map(d => `${d.parameter}: ${d.message}`).join("; ")}`);
  }
  if (warnDiags.length > 0) {
    parts.push(`WARNINGS: ${warnDiags.map(d => `${d.parameter}: ${d.message}`).join("; ")}`);
  }

  const tags: string[] = ["reading"];
  if (failDiags.length > 0) tags.push("failure");
  if (warnDiags.length > 0) tags.push("warning");
  if (reading.superheat != null && (reading.superheat > 20 || reading.superheat < 5)) tags.push("abnormal-superheat");
  if (reading.subcooling != null && (reading.subcooling > 18 || reading.subcooling < 3)) tags.push("abnormal-subcooling");

  await storage.createBrainMemory({
    sessionId: session.id,
    customerId: session.customerId,
    category: "session_reading",
    source: "auto_capture",
    summary: parts.join(". "),
    context: {
      reading: {
        lowPressure: reading.lowPressure,
        highPressure: reading.highPressure,
        superheat: reading.superheat,
        subcooling: reading.subcooling,
        suctionLineTemp: reading.suctionLineTemp,
        liquidLineTemp: reading.liquidLineTemp,
        returnAirTemp: reading.returnAirTemp,
        supplyAirTemp: reading.supplyAirTemp,
        condenserVoltage: reading.condenserVoltage,
        condenserAmperage: reading.condenserAmperage,
        dischargeLineTemp: reading.dischargeLineTemp,
        outdoorAirTemp: reading.outdoorAirTemp,
      },
      diagnosticCount: diagnostics.length,
      failCount: failDiags.length,
      warnCount: warnDiags.length,
      customerName,
      sessionName: session.name,
    },
    systemType: session.systemType,
    refrigerantType: session.refrigerantType,
    equipmentMake: session.outdoorMake,
    equipmentModel: session.outdoorModel,
    tags,
  });
}

async function captureDiagnosticMemory(
  session: TestSession,
  diagnostics: DiagnosticResult[],
  reading: Reading | null,
  customerName: string | null,
): Promise<void> {
  const issues = diagnostics.filter(d => d.status === "fail" || d.status === "warning");
  if (issues.length === 0) return;

  const summary = issues.map(d =>
    `${d.status.toUpperCase()} — ${d.parameter} (${d.category}): ${d.message}. Value: ${d.value}, Target: ${d.targetMin}–${d.targetMax}`
  ).join(" | ");

  const tags = [
    "diagnostic",
    ...new Set(issues.map(d => d.category?.toLowerCase()).filter(Boolean)),
    ...new Set(issues.map(d => d.status)),
  ];

  await storage.createBrainMemory({
    sessionId: session.id,
    customerId: session.customerId,
    category: "diagnostic_issue",
    source: "auto_capture",
    summary: `${session.systemType} ${session.refrigerantType}: ${summary}`,
    context: {
      diagnostics: issues.map(d => ({
        parameter: d.parameter,
        category: d.category,
        status: d.status,
        value: d.value,
        targetMin: d.targetMin,
        targetMax: d.targetMax,
        message: d.message,
      })),
      customerName,
      sessionName: session.name,
    },
    systemType: session.systemType,
    refrigerantType: session.refrigerantType,
    equipmentMake: session.outdoorMake,
    equipmentModel: session.outdoorModel,
    tags,
  });
}

async function captureTechNoteMemory(
  session: TestSession,
  reading: Reading | null,
  customerName: string | null,
): Promise<void> {
  await storage.createBrainMemory({
    sessionId: session.id,
    customerId: session.customerId,
    category: "tech_note",
    source: "auto_capture",
    summary: `Tech note on ${session.systemType} ${session.refrigerantType}: ${session.notes}`,
    context: {
      notes: session.notes,
      customerName,
      sessionName: session.name,
      hasReading: reading != null,
    },
    systemType: session.systemType,
    refrigerantType: session.refrigerantType,
    equipmentMake: session.outdoorMake,
    equipmentModel: session.outdoorModel,
    tags: ["tech_note", "human_input"],
  });
}

export async function captureMonitoringMemory(data: {
  customerId: string;
  customerName: string;
  deviceName: string;
  state: string;
  insight: string;
  power: number | null;
  voltage: number | null;
  sensors: Array<{ label: string; value: string; unit: string }>;
  systemType?: string;
  equipmentMake?: string;
  equipmentModel?: string;
}): Promise<void> {
  try {
    const sensorStr = data.sensors.map(s => `${s.label}: ${s.value}${s.unit}`).join(", ");
    const summary = `Live monitoring — ${data.customerName} — ${data.deviceName}: State=${data.state}. ${data.insight}. Sensors: ${sensorStr}. Power: ${data.power ?? "N/A"}W, Voltage: ${data.voltage ?? "N/A"}V`;

    await storage.createBrainMemory({
      customerId: data.customerId,
      category: "live_monitoring",
      source: "auto_capture",
      summary,
      context: {
        deviceName: data.deviceName,
        state: data.state,
        insight: data.insight,
        power: data.power,
        voltage: data.voltage,
        sensors: data.sensors,
        customerName: data.customerName,
      },
      systemType: data.systemType ?? null,
      equipmentMake: data.equipmentMake ?? null,
      equipmentModel: data.equipmentModel ?? null,
      tags: ["monitoring", "live", data.state],
    });

    console.log(`[Brain] Captured monitoring memory for ${data.customerName} — ${data.deviceName}`);
  } catch (err) {
    console.error(`[Brain] Failed to capture monitoring memory:`, err);
  }
}

export async function capturePredictiveAlertMemory(data: {
  deviceId: string;
  deviceName: string;
  customerId: string | null;
  customerName: string | null;
  alertCode: string;
  alertTitle: string;
  confidence: number;
  severity: string;
  evidence: string[];
  recommendation: string;
  category: string;
  systemType?: string;
  equipmentMake?: string;
  equipmentModel?: string;
}): Promise<void> {
  try {
    const evidenceStr = data.evidence.join("; ");
    const summary = `PREDICTIVE ALERT — ${data.customerName ?? "Unknown"} — ${data.deviceName}: ${data.alertTitle} [${(data.confidence * 100).toFixed(0)}% confidence, ${data.severity}]. Evidence: ${evidenceStr}. Action: ${data.recommendation}`;

    await storage.createBrainMemory({
      customerId: data.customerId,
      category: "predictive_alert",
      source: "auto_capture",
      summary,
      context: {
        deviceId: data.deviceId,
        deviceName: data.deviceName,
        alertCode: data.alertCode,
        confidence: data.confidence,
        severity: data.severity,
        evidence: data.evidence,
        recommendation: data.recommendation,
        alertCategory: data.category,
        customerName: data.customerName,
      },
      systemType: data.systemType ?? null,
      equipmentMake: data.equipmentMake ?? null,
      equipmentModel: data.equipmentModel ?? null,
      tags: ["predictive", "alert", data.severity, data.alertCode.toLowerCase(), data.category],
    });

    console.log(`[Brain] Captured predictive alert memory: ${data.alertCode} for ${data.customerName ?? data.deviceId}`);
  } catch (err) {
    console.error(`[Brain] Failed to capture predictive alert memory:`, err);
  }
}

export async function captureAlertResolutionMemory(data: {
  alertId: string;
  deviceId: string;
  deviceName: string;
  customerId: string | null;
  customerName: string | null;
  alertCode: string;
  alertTitle: string;
  originalSeverity: string;
  originalConfidence: number;
  originalEvidence: string[];
  resolutionNotes: string;
  resolvedBy: string | null;
  linkedSessionId: string | null;
  systemType?: string;
  equipmentMake?: string;
  equipmentModel?: string;
}): Promise<void> {
  try {
    const parts: string[] = [];
    parts.push(`ALERT RESOLVED — ${data.customerName ?? "Unknown"} — ${data.deviceName}`);
    parts.push(`Original prediction: ${data.alertTitle} [${(data.originalConfidence * 100).toFixed(0)}% confidence, ${data.originalSeverity}]`);
    parts.push(`Evidence was: ${data.originalEvidence.join("; ")}`);
    parts.push(`Tech finding: ${data.resolutionNotes}`);
    if (data.resolvedBy) parts.push(`Resolved by: ${data.resolvedBy}`);

    const tags: string[] = ["resolution", "predictive", data.alertCode.toLowerCase(), data.originalSeverity];

    const notesLower = data.resolutionNotes.toLowerCase();
    if (notesLower.includes("false") || notesLower.includes("no issue") || notesLower.includes("normal")) {
      tags.push("false_positive");
    }
    if (notesLower.includes("confirmed") || notesLower.includes("found") || notesLower.includes("replaced") || notesLower.includes("repaired")) {
      tags.push("confirmed_prediction");
    }

    await storage.createBrainMemory({
      sessionId: data.linkedSessionId,
      customerId: data.customerId,
      category: "alert_resolution",
      source: "tech_input",
      summary: parts.join(". "),
      context: {
        alertId: data.alertId,
        deviceId: data.deviceId,
        deviceName: data.deviceName,
        alertCode: data.alertCode,
        originalConfidence: data.originalConfidence,
        originalSeverity: data.originalSeverity,
        originalEvidence: data.originalEvidence,
        resolutionNotes: data.resolutionNotes,
        resolvedBy: data.resolvedBy,
        linkedSessionId: data.linkedSessionId,
        customerName: data.customerName,
      },
      systemType: data.systemType ?? null,
      equipmentMake: data.equipmentMake ?? null,
      equipmentModel: data.equipmentModel ?? null,
      tags,
    });

    console.log(`[Brain] Captured alert resolution: ${data.alertCode} — ${data.resolutionNotes.substring(0, 50)}`);
  } catch (err) {
    console.error(`[Brain] Failed to capture alert resolution memory:`, err);
  }
}

export async function capturePredictionRepairCorrelation(data: {
  sessionId: string;
  customerId: string;
  customerName: string | null;
  sessionName: string;
  visitType: string;
  technicianName: string | null;
  activeAlerts: Array<{
    id: string;
    alertCode: string;
    title: string;
    confidence: number;
    severity: string;
    evidence: string[];
    recommendation: string;
    createdAt: Date;
  }>;
  sessionNotes: string | null;
  systemType?: string;
  equipmentMake?: string;
  equipmentModel?: string;
}): Promise<void> {
  try {
    if (data.activeAlerts.length === 0) return;

    const alertSummaries = data.activeAlerts.map(a =>
      `${a.title} [${(a.confidence * 100).toFixed(0)}% confidence, ${a.severity}] — predicted ${new Date(a.createdAt).toLocaleDateString()}`
    ).join(" | ");

    const parts: string[] = [];
    parts.push(`PREDICTION→REPAIR CORRELATION — ${data.customerName ?? "Unknown"}`);
    parts.push(`Visit: ${data.visitType} session "${data.sessionName}"`);
    parts.push(`Active predictions at time of visit: ${alertSummaries}`);
    if (data.sessionNotes) {
      parts.push(`Tech notes from repair: ${data.sessionNotes}`);
    }
    if (data.technicianName) {
      parts.push(`Technician: ${data.technicianName}`);
    }

    await storage.createBrainMemory({
      sessionId: data.sessionId,
      customerId: data.customerId,
      category: "prediction_correlation",
      source: "auto_capture",
      summary: parts.join(". "),
      context: {
        sessionId: data.sessionId,
        visitType: data.visitType,
        sessionName: data.sessionName,
        technicianName: data.technicianName,
        activeAlerts: data.activeAlerts.map(a => ({
          alertCode: a.alertCode,
          title: a.title,
          confidence: a.confidence,
          severity: a.severity,
          evidence: a.evidence,
          recommendation: a.recommendation,
          predictedAt: a.createdAt.toISOString(),
        })),
        sessionNotes: data.sessionNotes,
        customerName: data.customerName,
      },
      systemType: data.systemType ?? null,
      equipmentMake: data.equipmentMake ?? null,
      equipmentModel: data.equipmentModel ?? null,
      tags: ["prediction_correlation", "repair", data.visitType, ...data.activeAlerts.map(a => a.alertCode.toLowerCase())],
    });

    console.log(`[Brain] Captured prediction→repair correlation: ${data.activeAlerts.length} predictions linked to session ${data.sessionName}`);
  } catch (err) {
    console.error(`[Brain] Failed to capture prediction correlation:`, err);
  }
}

export async function getRelevantMemories(params: {
  systemType?: string;
  refrigerantType?: string;
  equipmentMake?: string;
  symptoms?: string[];
  limit?: number;
}): Promise<string> {
  const limit = params.limit ?? 5;
  const memories = await storage.getBrainMemories({
    systemType: params.systemType ?? undefined,
    refrigerantType: params.refrigerantType ?? undefined,
    limit: limit * 3,
  });

  if (memories.length === 0) return "";

  let relevant = memories;

  if (params.equipmentMake) {
    const makeMatches = memories.filter(m =>
      m.equipmentMake?.toLowerCase().includes(params.equipmentMake!.toLowerCase())
    );
    if (makeMatches.length > 0) relevant = makeMatches;
  }

  if (params.symptoms && params.symptoms.length > 0) {
    const symptomLower = params.symptoms.map(s => s.toLowerCase());
    const scored = relevant.map(m => {
      const text = m.summary.toLowerCase();
      const matchCount = symptomLower.filter(s => text.includes(s)).length;
      return { memory: m, score: matchCount };
    }).sort((a, b) => b.score - a.score);
    relevant = scored.slice(0, limit).map(s => s.memory);
  } else {
    relevant = relevant.slice(0, limit);
  }

  if (relevant.length === 0) return "";

  const formatted = relevant.map((m, i) =>
    `[Memory ${i + 1} — ${m.category} — ${new Date(m.createdAt).toLocaleDateString()}]\n${m.summary}`
  ).join("\n\n");

  return `\n\n--- BRAIN MEMORY (Past cases from your diagnostic history) ---\n${formatted}\n--- END BRAIN MEMORY ---\n`;
}
