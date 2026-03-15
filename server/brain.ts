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
