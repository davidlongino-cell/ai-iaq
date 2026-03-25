import { db } from "./db";
import {
  commissioningBaselines,
  testSessions,
  readings,
  predictiveAlerts,
  shellyDevices,
  equipment,
  customers,
} from "@shared/schema";
import { eq, and, desc, isNotNull } from "drizzle-orm";
import { capturePredictiveAlertMemory } from "./brain";
import { calculateSuperheat, calculateSubcooling, PT_TABLES } from "@shared/hvac-calculations";

interface EffectiveReference {
  outdoor_total_amps: number | null;
  compressor_amps: number | null;
  condenser_fan_amps: number | null;
  indoor_blower_amps: number | null;
  line_voltage: number | null;
  capacitor_actual_mfd: number | null;
  capacitor_rated_mfd: number | null;
  contactor_voltage_drop: number | null;
  supply_air_f: number | null;
  return_air_f: number | null;
  delta_t_f: number | null;
  return_static_inwc: number | null;
  supply_static_inwc: number | null;
  total_static_inwc: number | null;
  filter_pressure_drop_inwc: number | null;
  suction_line_temp_f: number | null;
  liquid_line_temp_f: number | null;
  suction_pressure_psig: number | null;
  liquid_pressure_psig: number | null;
  superheat_f: number | null;
  subcooling_f: number | null;
  compressor_discharge_temp_f: number | null;
  indoor_return_rh: number | null;
  outdoor_db_f: number | null;
  tonnage: number | null;
  seer_rating: string | null;
  refrigerant_type: string | null;
  operating_mode: string | null;
  compressor_type: string | null;
  reference_source: string;
  reference_date: string;
}

interface LiveSnapshot {
  outdoor_total_amps: number | null;
  supply_air_f: number | null;
  return_air_f: number | null;
  delta_t_f: number | null;
  return_static_inwc: number | null;
  supply_static_inwc: number | null;
  total_static_inwc: number | null;
  suction_line_temp_f: number | null;
  liquid_line_temp_f: number | null;
  compressor_discharge_temp_f: number | null;
  return_rh: number | null;
  outdoor_db_f: number | null;
  runtime_minutes_last_cycle: number | null;
  cycle_count_today: number | null;
  outdoor_unit_running: boolean;
}

interface RecommendedPart {
  part: string;
  priority: "high" | "medium" | "low";
  confidence: number;
  reason: string;
}

interface CommissioningProblem {
  code: string;
  title: string;
  confidence: number;
  severity: string;
  evidence: string[];
  recommendation: string;
  recommendedParts: RecommendedPart[];
}

interface CommissioningAnalysisResult {
  healthScore: number;
  problems: CommissioningProblem[];
  recommendedParts: RecommendedPart[];
  driftSummary: Record<string, any>;
  effectiveReference: EffectiveReference | null;
  referenceSource: string;
  referenceDate: string;
  analysisTimestamp: string;
}

const REFRIGERANT_DISCHARGE_THRESHOLDS: Record<string, number> = {
  "R-410A": 220,
  "R-22": 210,
  "R-32": 225,
  "R-454B": 220,
  "R-407C": 215,
  "R-134a": 200,
  "R-427A": 215,
  "R-438A": 215,
};

function safePctDiff(current: number | null, baseline: number | null): number | null {
  if (current == null || baseline == null || baseline === 0) return null;
  return ((current - baseline) / Math.abs(baseline)) * 100.0;
}

function safeDiff(current: number | null, baseline: number | null): number | null {
  if (current == null || baseline == null) return null;
  return current - baseline;
}

function clampConfidence(score: number): number {
  return Math.round(Math.max(0, Math.min(score, 0.99)) * 100) / 100;
}

function buildEffectiveReferenceFromBaseline(baseline: any): EffectiveReference {
  return {
    outdoor_total_amps: baseline.condenserAmperage,
    compressor_amps: baseline.compressorAmps,
    condenser_fan_amps: baseline.condenserFanAmps,
    indoor_blower_amps: baseline.indoorBlowerAmps,
    line_voltage: baseline.condenserVoltage,
    capacitor_actual_mfd: baseline.capacitorActualMfd,
    capacitor_rated_mfd: baseline.capacitorRatedMfd,
    contactor_voltage_drop: baseline.contactorVoltageDrop,
    supply_air_f: baseline.supplyTemp,
    return_air_f: baseline.returnTemp,
    delta_t_f: baseline.tempSplit,
    return_static_inwc: baseline.returnStaticPressure,
    supply_static_inwc: baseline.supplyStaticPressure,
    total_static_inwc: baseline.totalStaticPressure,
    filter_pressure_drop_inwc: baseline.filterPressureDrop,
    suction_line_temp_f: baseline.suctionLineTemp,
    liquid_line_temp_f: baseline.liquidLineTemp,
    suction_pressure_psig: baseline.lowPressure,
    liquid_pressure_psig: baseline.highPressure,
    superheat_f: baseline.superheat,
    subcooling_f: baseline.subcooling,
    compressor_discharge_temp_f: baseline.dischargeLineTemp,
    indoor_return_rh: baseline.returnRh,
    outdoor_db_f: baseline.outdoorTemp,
    tonnage: baseline.tonnage,
    seer_rating: baseline.seerRating,
    refrigerant_type: baseline.refrigerantType,
    operating_mode: baseline.operatingMode,
    compressor_type: baseline.compressorType ?? "standard",
    reference_source: "original_baseline",
    reference_date: baseline.createdAt?.toISOString?.() ?? new Date().toISOString(),
  };
}

async function mergeEffectiveReference(
  customerId: string,
  equipmentId: string | null,
  baseline: any
): Promise<EffectiveReference> {
  const effective = buildEffectiveReferenceFromBaseline(baseline);

  const comfortVisitTypes = ["comfort_visit", "commissioning"];
  let latestVisitReading: any = null;
  let latestVisitDate: string | null = null;

  const visitSessions = await db
    .select()
    .from(testSessions)
    .where(
      and(
        eq(testSessions.customerId, customerId),
        eq(testSessions.status, "completed")
      )
    )
    .orderBy(desc(testSessions.completedAt))
    .limit(20);

  const relevantSessions = visitSessions.filter(
    (s) => comfortVisitTypes.includes(s.visitType)
  );

  let equipmentMatchedSessions = relevantSessions;
  if (equipmentId) {
    const equip = await db.select().from(equipment).where(eq(equipment.id, equipmentId)).limit(1);
    if (equip.length > 0) {
      const equipInfo = equip[0];
      equipmentMatchedSessions = relevantSessions.filter((s) => {
        if (s.outdoorUnitMake && equipInfo.make) {
          return s.outdoorUnitMake.toLowerCase() === equipInfo.make.toLowerCase();
        }
        return true;
      });
      if (equipmentMatchedSessions.length === 0) {
        equipmentMatchedSessions = relevantSessions;
      }
    }
  }

  for (const session of equipmentMatchedSessions) {
    const sessionReadings = await db
      .select()
      .from(readings)
      .where(eq(readings.sessionId, session.id))
      .orderBy(desc(readings.timestamp))
      .limit(1);

    if (sessionReadings.length > 0) {
      latestVisitReading = sessionReadings[0];
      latestVisitDate = session.completedAt?.toISOString() ?? session.createdAt.toISOString();
      break;
    }
  }

  if (!latestVisitReading) return effective;

  const r = latestVisitReading;

  const overlayMap: Array<[keyof EffectiveReference, any]> = [
    ["outdoor_total_amps", r.condenserAmperage],
    ["compressor_amps", r.compressorAmps],
    ["condenser_fan_amps", r.condenserFanAmps],
    ["indoor_blower_amps", r.indoorBlowerAmps],
    ["line_voltage", r.condenserVoltage],
    ["capacitor_actual_mfd", r.capacitorActualMfd],
    ["capacitor_rated_mfd", r.capacitorRatedMfd],
    ["contactor_voltage_drop", r.contactorVoltageDrop],
    ["supply_air_f", r.supplyTemp],
    ["return_air_f", r.returnTemp],
    ["delta_t_f", r.returnTemp != null && r.supplyTemp != null ? r.returnTemp - r.supplyTemp : null],
    ["return_static_inwc", r.returnStaticPressure],
    ["supply_static_inwc", r.supplyStaticPressure],
    ["total_static_inwc", r.totalExternalStaticPressure],
    ["filter_pressure_drop_inwc", r.filterPressureDrop],
    ["suction_line_temp_f", r.suctionLineTemp],
    ["liquid_line_temp_f", r.liquidLineTemp],
    ["suction_pressure_psig", r.lowPressure],
    ["liquid_pressure_psig", r.highPressure],
    ["superheat_f", r.superheat],
    ["subcooling_f", r.subcooling],
    ["compressor_discharge_temp_f", r.dischargeLineTemp],
    ["indoor_return_rh", r.returnRh ?? r.indoorHumidity],
    ["outdoor_db_f", r.outdoorAirTemp],
  ];

  for (const [key, value] of overlayMap) {
    if (value != null) {
      (effective as any)[key] = value;
    }
  }

  effective.reference_source = "latest_comfort_visit";
  effective.reference_date = latestVisitDate ?? effective.reference_date;

  return effective;
}

function buildComparisons(
  live: LiveSnapshot,
  effective: EffectiveReference
): Record<string, { current: number | null; reference: number | null; pct_diff: number | null; abs_diff: number | null }> {
  const compareMap: Record<string, keyof EffectiveReference> = {
    outdoor_total_amps: "outdoor_total_amps",
    supply_air_f: "supply_air_f",
    return_air_f: "return_air_f",
    delta_t_f: "delta_t_f",
    return_static_inwc: "return_static_inwc",
    supply_static_inwc: "supply_static_inwc",
    total_static_inwc: "total_static_inwc",
    suction_line_temp_f: "suction_line_temp_f",
    liquid_line_temp_f: "liquid_line_temp_f",
    compressor_discharge_temp_f: "compressor_discharge_temp_f",
    return_rh: "indoor_return_rh",
  };

  const result: Record<string, any> = {};

  for (const [liveKey, refKey] of Object.entries(compareMap)) {
    const current = (live as any)[liveKey] ?? null;
    const ref = (effective as any)[refKey] ?? null;
    result[liveKey] = {
      current,
      reference: ref,
      pct_diff: safePctDiff(current, ref),
      abs_diff: safeDiff(current, ref),
    };
  }

  return result;
}

function predictIssues(
  live: LiveSnapshot,
  effective: EffectiveReference,
  recentHistory: LiveSnapshot[]
): { problems: CommissioningProblem[]; healthScore: number; driftSummary: Record<string, any> } {
  const problems: CommissioningProblem[] = [];
  let healthScore = 100;

  const isInverter = (effective.compressor_type ?? "standard").toLowerCase() === "inverter";

  const INV_PCT_RELAX = isInverter ? 1.5 : 1.0;
  const INV_ABS_RELAX = isInverter ? 1.4 : 1.0;
  const INV_DELTA_T_MIN = isInverter ? 8 : 12;
  const INV_DISCHARGE_OFFSET = isInverter ? -15 : 0;
  const INV_AMP_FLOOR = isInverter ? 0.4 : 1.0;

  const comparisons = buildComparisons(live, effective);

  const meanOfRecent = (key: string, count = 10): number | null => {
    const vals = recentHistory
      .slice(-count)
      .map((h) => (h as any)[key])
      .filter((v: any) => v != null) as number[];
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  };

  const stdOfRecent = (key: string, count = 10): number | null => {
    const vals = recentHistory
      .slice(-count)
      .map((h) => (h as any)[key])
      .filter((v: any) => v != null) as number[];
    if (vals.length < 2) return null;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (vals.length - 1);
    return Math.sqrt(variance);
  };

  const tspPct = comparisons.total_static_inwc?.pct_diff ?? null;
  const dtPct = comparisons.delta_t_f?.pct_diff ?? null;
  const rhPct = comparisons.return_rh?.pct_diff ?? null;
  const ampsPct = comparisons.outdoor_total_amps?.pct_diff ?? null;
  const liquidPct = comparisons.liquid_line_temp_f?.pct_diff ?? null;
  const dischargePct = comparisons.compressor_discharge_temp_f?.pct_diff ?? null;
  const suctionPct = comparisons.suction_line_temp_f?.pct_diff ?? null;
  const runtime = live.runtime_minutes_last_cycle;
  const recentRuntime = meanOfRecent("runtime_minutes_last_cycle", 10);
  const recentAmps = meanOfRecent("outdoor_total_amps", 10);

  const recentDeltaT = meanOfRecent("delta_t_f", 7);
  const deltaTTrend = (recentDeltaT != null && effective.delta_t_f != null)
    ? recentDeltaT - effective.delta_t_f
    : null;

  const refType = effective.refrigerant_type ?? "R-410A";
  const dischargeThreshold = REFRIGERANT_DISCHARGE_THRESHOLDS[refType] ?? 220;

  // ===== Issue 1: Airflow Restriction =====
  {
    const evidence: string[] = [];
    let score = 0;

    if (tspPct != null && tspPct > 15 * INV_PCT_RELAX) {
      score += 0.35;
      evidence.push(`Total static is ${tspPct.toFixed(1)}% above reference`);
    }
    if (dtPct != null && dtPct < -10 * INV_PCT_RELAX) {
      score += 0.20;
      evidence.push(`Delta-T is ${Math.abs(dtPct).toFixed(1)}% below reference${isInverter ? " (inverter — part-load expected)" : ""}`);
    }
    if (rhPct != null && rhPct > 10 * INV_PCT_RELAX) {
      score += 0.15;
      evidence.push(`Return humidity is ${rhPct.toFixed(1)}% above reference`);
    }
    if (runtime != null && recentRuntime != null && runtime > recentRuntime * 1.15) {
      score += isInverter ? 0.05 : 0.15;
      evidence.push("Last cycle runtime is elevated versus recent average");
    }
    if (live.outdoor_unit_running && live.supply_air_f != null && live.return_air_f != null) {
      if (live.return_air_f - live.supply_air_f < INV_DELTA_T_MIN) {
        score += 0.10;
        evidence.push(`Delivered cooling split appears weak${isInverter ? " (inverter may be at part load)" : ""}`);
      }
    }

    if (score >= 0.45) {
      const sev = score >= 0.70 ? "high" : "medium";
      problems.push({
        code: "AIRFLOW_RESTRICTION",
        title: "Potential airflow restriction",
        confidence: clampConfidence(score),
        severity: sev,
        evidence,
        recommendation: "Check filter, evaporator coil, blower wheel, duct restriction, and static profile.",
        recommendedParts: [
          { part: "air_filter", priority: "high", confidence: 0.95, reason: "Rising total static pressure" },
          { part: "evaporator_coil_cleaning", priority: "medium", confidence: 0.80, reason: "Possible coil restriction" },
          { part: "blower_wheel_cleaning", priority: "low", confidence: 0.60, reason: "Reduced airflow may indicate buildup" },
        ],
      });
      healthScore -= sev === "high" ? 18 : 10;
    }
  }

  // ===== Derived virtual fields (no extra hardware needed) =====
  const approach_f = (live.liquid_line_temp_f != null && live.outdoor_db_f != null)
    ? live.liquid_line_temp_f - live.outdoor_db_f
    : null;
  const approachRef = (effective.liquid_line_temp_f != null && effective.outdoor_db_f != null)
    ? effective.liquid_line_temp_f - effective.outdoor_db_f
    : null;

  let estimatedSuperheat_f: number | null = null;
  if (effective.superheat_f != null) {
    estimatedSuperheat_f = effective.superheat_f;
  } else if (effective.suction_pressure_psig != null && live.suction_line_temp_f != null) {
    if (refType in PT_TABLES) {
      estimatedSuperheat_f = calculateSuperheat(effective.suction_pressure_psig, live.suction_line_temp_f, refType);
    }
  }
  if (estimatedSuperheat_f == null && live.suction_line_temp_f != null && live.return_air_f != null) {
    estimatedSuperheat_f = live.suction_line_temp_f - (live.return_air_f - 20);
  }

  let estimatedSuperheatRef: number | null = null;
  if (effective.superheat_f != null) {
    estimatedSuperheatRef = effective.superheat_f;
  } else if (effective.suction_pressure_psig != null && effective.suction_line_temp_f != null) {
    if (refType in PT_TABLES) {
      estimatedSuperheatRef = calculateSuperheat(effective.suction_pressure_psig, effective.suction_line_temp_f, refType);
    }
  }
  if (estimatedSuperheatRef == null && effective.suction_line_temp_f != null && effective.return_air_f != null) {
    estimatedSuperheatRef = effective.suction_line_temp_f - (effective.return_air_f - 20);
  }

  // ===== Issue 2: Condenser Fouling =====
  {
    const evidence: string[] = [];
    let score = 0;

    if (ampsPct != null && ampsPct > 10 * INV_PCT_RELAX) {
      score += 0.20;
      evidence.push(`Outdoor amps are ${ampsPct.toFixed(1)}% above reference${isInverter ? " (inverter — amps vary with speed)" : ""}`);
    }
    if (liquidPct != null && liquidPct > 8 * INV_PCT_RELAX) {
      score += 0.20;
      evidence.push(`Liquid line temp is ${liquidPct.toFixed(1)}% above reference`);
    }
    if (dischargePct != null && dischargePct > 8 * INV_PCT_RELAX) {
      score += 0.20;
      evidence.push(`Discharge temp is ${dischargePct.toFixed(1)}% above reference`);
    }
    if (approach_f != null && approachRef != null && approach_f > approachRef + 5) {
      score += 0.25;
      evidence.push(`Condenser approach is ${approach_f.toFixed(1)}°F (was ${approachRef.toFixed(1)}°F at baseline) — rising approach = degraded heat rejection`);
    } else if (approach_f != null && approach_f > 25) {
      score += 0.15;
      evidence.push(`Condenser approach is ${approach_f.toFixed(1)}°F — elevated above typical range`);
    }
    if (runtime != null && recentRuntime != null && runtime > recentRuntime * 1.15) {
      score += 0.10;
      evidence.push("Cycle runtime is increasing");
    }

    if (score >= 0.45) {
      const sev = score >= 0.70 ? "high" : "medium";
      problems.push({
        code: "CONDENSER_HEAT_REJECTION",
        title: "Potential condenser coil fouling or condenser fan issue",
        confidence: clampConfidence(score),
        severity: sev,
        evidence,
        recommendation: "Inspect condenser coil cleanliness, condenser fan performance, fan capacitor, and outdoor airflow.",
        recommendedParts: [
          { part: "condenser_coil_cleaning", priority: "high", confidence: 0.88, reason: "High approach temperature / elevated liquid line" },
          { part: "condenser_fan_motor", priority: "medium", confidence: 0.65, reason: "Possible fan performance degradation" },
          { part: "condenser_fan_capacitor", priority: "medium", confidence: 0.70, reason: "Fan capacitor may be weakening" },
        ],
      });
      healthScore -= sev === "high" ? 18 : 10;
    }
  }

  // ===== Issue 3: Capacitor / Electrical Degradation =====
  {
    const evidence: string[] = [];
    let score = 0;

    const capActual = effective.capacitor_actual_mfd;
    const capRated = effective.capacitor_rated_mfd;
    if (capActual != null && capRated != null && capRated > 0) {
      const capPctOfRated = (capActual / capRated) * 100;
      if (capPctOfRated < 94) {
        score += 0.40;
        evidence.push(`Last verified capacitor value is ${capPctOfRated.toFixed(1)}% of rating`);
      }
    }

    const voltageDrop = effective.contactor_voltage_drop;
    if (voltageDrop != null && voltageDrop > 1.0) {
      score += 0.20;
      evidence.push(`Last verified contactor voltage drop was ${voltageDrop.toFixed(2)}V`);
    }

    const ampsStd = stdOfRecent("outdoor_total_amps", 10);
    if (ampsStd != null && recentAmps != null && ampsStd > recentAmps * 0.10) {
      score += 0.20;
      evidence.push("Outdoor amp draw is unstable across recent samples");
    }

    if (live.cycle_count_today != null && live.cycle_count_today > 8) {
      score += 0.10;
      evidence.push("Cycle count today is elevated");
    }

    if (score >= 0.45) {
      const sev = score >= 0.70 ? "high" : "medium";
      problems.push({
        code: "ELECTRICAL_DEGRADATION",
        title: "Potential capacitor or contactor degradation",
        confidence: clampConfidence(score),
        severity: sev,
        evidence,
        recommendation: "Test run capacitor under load, inspect contactor faces, and verify voltage at compressor and fan.",
        recommendedParts: [
          { part: "run_capacitor", priority: "high", confidence: 0.90, reason: "Capacitor value below rated or amp instability" },
          { part: "contactor", priority: "medium", confidence: 0.75, reason: "Voltage drop or electrical stress pattern" },
        ],
      });
      healthScore -= sev === "high" ? 14 : 8;
    }
  }

  // ===== Issue 4: Refrigerant Performance Drift =====
  {
    const evidence: string[] = [];
    let score = 0;

    if (suctionPct != null && Math.abs(suctionPct) > 10 * INV_PCT_RELAX) {
      score += 0.20;
      evidence.push(`Suction line temp has drifted ${suctionPct.toFixed(1)}% from reference${isInverter ? " (inverter — expect wider range at part load)" : ""}`);
    }
    if (liquidPct != null && Math.abs(liquidPct) > 10 * INV_PCT_RELAX) {
      score += 0.20;
      evidence.push(`Liquid line temp has drifted ${liquidPct.toFixed(1)}% from reference`);
    }
    if (estimatedSuperheat_f != null && estimatedSuperheatRef != null) {
      const shDrift = estimatedSuperheat_f - estimatedSuperheatRef;
      if (Math.abs(shDrift) > 5 * INV_ABS_RELAX) {
        score += 0.20;
        evidence.push(`Estimated superheat proxy is ${estimatedSuperheat_f.toFixed(1)}°F (was ${estimatedSuperheatRef.toFixed(1)}°F at baseline) — ${shDrift > 0 ? "rising" : "falling"} indicates charge or metering shift`);
      }
    } else if (estimatedSuperheat_f != null && (estimatedSuperheat_f > 20 || estimatedSuperheat_f < 2)) {
      score += 0.10;
      evidence.push(`Estimated superheat proxy is ${estimatedSuperheat_f.toFixed(1)}°F — outside normal range`);
    }
    if (deltaTTrend != null && deltaTTrend < -3 * INV_ABS_RELAX) {
      score += 0.20;
      evidence.push(`Delta-T trend is declining: recent avg ${recentDeltaT!.toFixed(1)}°F vs baseline ${effective.delta_t_f!.toFixed(1)}°F (${deltaTTrend.toFixed(1)}°F drift)${isInverter ? " (inverter — part-load reduces split)" : ""}`);
    } else if (dtPct != null && dtPct < -12 * INV_PCT_RELAX) {
      score += 0.15;
      evidence.push("Cooling split is below expected reference");
    }
    if (ampsPct != null && Math.abs(ampsPct) > 8 * INV_PCT_RELAX) {
      score += isInverter ? 0.05 : 0.10;
      evidence.push(`Outdoor electrical loading has shifted from reference${isInverter ? " (inverter — normal speed variation)" : ""}`);
    }
    if (effective.superheat_f != null || effective.subcooling_f != null) {
      score += 0.05;
      evidence.push("Reference includes verified refrigerant-side measurements");
    }

    if (score >= 0.45) {
      const sev = score >= 0.70 ? "high" : "medium";
      problems.push({
        code: "REFRIGERANT_PERFORMANCE_DRIFT",
        title: "Potential refrigerant-side performance drift",
        confidence: clampConfidence(score),
        severity: sev,
        evidence,
        recommendation: "Perform leak search first — verify system holds charge before adding refrigerant. Check all brazed joints, service valves, coil headers, and Schrader cores. Confirm superheat/subcooling against manufacturer targets after verifying no leak.",
        recommendedParts: [
          { part: "leak_search", priority: "high", confidence: 0.90, reason: "Must rule out leak before recharging — electronic leak detector + bubble solution on all joints" },
          { part: "leak_repair", priority: "high", confidence: 0.75, reason: "If leak confirmed: braze repair, replace Schrader cores, or replace leaking component" },
          { part: "refrigerant_recharge", priority: "medium", confidence: 0.85, reason: "Recharge only after system verified leak-free and holding vacuum" },
          { part: "txv_metering_device", priority: "low", confidence: 0.50, reason: "Inspect metering device if charge is correct but superheat/subcooling still off" },
        ],
      });
      healthScore -= sev === "high" ? 16 : 9;
    }
  }

  // ===== Issue 5: Compressor Stress =====
  {
    const evidence: string[] = [];
    let score = 0;

    const adjDischargeThreshold = dischargeThreshold + INV_DISCHARGE_OFFSET;
    if (live.compressor_discharge_temp_f != null && live.compressor_discharge_temp_f > adjDischargeThreshold) {
      score += 0.35;
      evidence.push(`Discharge temp ${live.compressor_discharge_temp_f.toFixed(0)}°F exceeds ${refType} threshold of ${adjDischargeThreshold}°F${isInverter ? " (inverter-adjusted)" : ""}`);
    } else if (dischargePct != null && dischargePct > 10 * INV_PCT_RELAX) {
      score += 0.25;
      evidence.push(`Discharge temperature is ${dischargePct.toFixed(1)}% above reference`);
    }
    if (ampsPct != null && ampsPct > 12 * INV_PCT_RELAX) {
      score += 0.20;
      evidence.push(`Compressor/outdoor loading appears ${ampsPct.toFixed(1)}% high${isInverter ? " (inverter — amps scale with speed)" : ""}`);
    }
    if (live.cycle_count_today != null && live.cycle_count_today > (isInverter ? 6 : 10)) {
      score += isInverter ? 0.20 : 0.10;
      evidence.push(`Short cycling trend is elevated${isInverter ? " — inverter systems should run long continuous cycles" : ""}`);
    }
    if (runtime != null && runtime < 5 && (live.cycle_count_today ?? 0) > (isInverter ? 5 : 8)) {
      score += isInverter ? 0.25 : 0.15;
      evidence.push(`Frequent short cycles may be stressing compressor${isInverter ? " — inverter should modulate, not cycle" : ""}`);
    }

    if (score >= 0.45) {
      const sev = score >= 0.75 ? "high" : "medium";
      problems.push({
        code: "COMPRESSOR_STRESS",
        title: "Potential compressor stress condition",
        confidence: clampConfidence(score),
        severity: sev,
        evidence,
        recommendation: "Inspect for short cycling cause, verify airflow and charge, and check compressor temperature and amp trend.",
        recommendedParts: [
          { part: "run_capacitor", priority: "high", confidence: 0.90, reason: "High discharge temp and elevated amps" },
          { part: "contactor", priority: "medium", confidence: 0.75, reason: "Electrical stress on compressor circuit" },
          { part: "hard_start_kit", priority: "medium", confidence: 0.70, reason: "Short cycling may benefit from start assist" },
        ],
      });
      healthScore -= sev === "high" ? 20 : 11;
    }
  }

  // ===== Issue 6: Humidity / Latent Degradation =====
  {
    const evidence: string[] = [];
    let score = 0;

    if (rhPct != null && rhPct > 12 * INV_PCT_RELAX) {
      score += 0.30;
      evidence.push(`Return humidity is ${rhPct.toFixed(1)}% above reference`);
    }
    if (dtPct != null && dtPct < -8 * INV_PCT_RELAX) {
      score += 0.10;
      evidence.push(`Cooling split is weaker than reference${isInverter ? " (inverter at part load)" : ""}`);
    }
    if (runtime != null && recentRuntime != null && runtime > recentRuntime * 1.15) {
      score += 0.15;
      evidence.push("Runtime is increasing while humidity remains elevated");
    }
    if (live.return_rh != null && live.return_rh > 60) {
      score += 0.20;
      evidence.push("Indoor humidity is above preferred comfort threshold");
    }

    if (score >= 0.45) {
      const sev = score >= 0.70 ? "high" : "medium";
      problems.push({
        code: "LATENT_PERFORMANCE",
        title: "Potential humidity / latent capacity degradation",
        confidence: clampConfidence(score),
        severity: sev,
        evidence,
        recommendation: "Inspect blower speed setting, coil condition, drain, and evaluate latent load versus sensible ratio.",
        recommendedParts: [
          { part: "evaporator_coil_cleaning", priority: "high", confidence: 0.80, reason: "Coil condition affects latent capacity" },
          { part: "condensate_drain_clearing", priority: "medium", confidence: 0.75, reason: "Blocked drain can affect humidity removal" },
          { part: "blower_motor_speed_adjustment", priority: "low", confidence: 0.60, reason: "Blower speed may need reduction for better dehumidification" },
        ],
      });
      healthScore -= sev === "high" ? 15 : 8;
    }
  }

  // ===== Issue 7: IAQ Degradation =====
  {
    const evidence: string[] = [];
    let score = 0;

    if (rhPct != null && rhPct > 15) {
      score += 0.25;
      evidence.push(`Indoor humidity has risen ${rhPct.toFixed(1)}% above reference`);
    }
    if (tspPct != null && tspPct > 20) {
      score += 0.15;
      evidence.push("High static pressure may indicate restricted ventilation");
    }
    if (runtime != null && recentRuntime != null && runtime > recentRuntime * 1.20) {
      score += 0.15;
      evidence.push("Extended runtimes reducing effective fresh air exchange");
    }
    if (live.return_rh != null && live.return_rh > 65) {
      score += 0.20;
      evidence.push("Indoor humidity is in mold-risk range");
    }
    if (dtPct != null && Math.abs(dtPct) > 15) {
      score += 0.10;
      evidence.push("Temperature performance has shifted significantly from reference");
    }

    if (score >= 0.45) {
      const sev = score >= 0.70 ? "high" : "medium";
      problems.push({
        code: "IAQ_DEGRADATION",
        title: "Potential indoor air quality degradation",
        confidence: clampConfidence(score),
        severity: sev,
        evidence,
        recommendation: "Check filter condition, ventilation rate, humidity control, and consider IAQ testing.",
        recommendedParts: [
          { part: "air_filter", priority: "high", confidence: 0.90, reason: "Filter condition directly impacts IAQ" },
          { part: "uv_light_system", priority: "low", confidence: 0.50, reason: "Consider UV-C for persistent IAQ issues" },
        ],
      });
      healthScore -= sev === "high" ? 12 : 7;
    }
  }

  const driftSummary = {
    comparisons,
    derived: {
      approach_f,
      approach_ref_f: approachRef,
      estimated_superheat_f: estimatedSuperheat_f,
      estimated_superheat_ref_f: estimatedSuperheatRef,
      delta_t_trend: deltaTTrend,
      delta_t_recent_avg: recentDeltaT,
      delta_t_baseline: effective.delta_t_f,
      discharge_threshold_f: dischargeThreshold,
      refrigerant_type: refType,
      compressor_type: effective.compressor_type ?? "standard",
      is_inverter: isInverter,
    },
    reference_source: effective.reference_source,
    reference_date: effective.reference_date,
  };

  const allParts: RecommendedPart[] = [];
  for (const p of problems) {
    for (const rp of p.recommendedParts) {
      const existing = allParts.find(e => e.part === rp.part);
      if (existing) {
        if (rp.confidence > existing.confidence) {
          existing.confidence = rp.confidence;
          existing.reason = rp.reason;
        }
        if (rp.priority === "high" || (rp.priority === "medium" && existing.priority === "low")) {
          existing.priority = rp.priority;
        }
      } else {
        allParts.push({ ...rp });
      }
    }
  }
  allParts.sort((a, b) => {
    const pri = { high: 0, medium: 1, low: 2 };
    return (pri[a.priority] - pri[b.priority]) || (b.confidence - a.confidence);
  });

  return { problems, healthScore: Math.max(healthScore, 0), recommendedParts: allParts, driftSummary };
}

export async function runCommissioningAnalysis(
  deviceId: string,
  liveData: {
    return_air_temp_f: number | null;
    supply_air_temp_f: number | null;
    suction_line_temp_f: number | null;
    liquid_line_temp_f: number | null;
    return_air_rh: number | null;
    total_static_inwc: number | null;
    supply_static_inwc: number | null;
    return_static_inwc: number | null;
    outdoor_temp_f: number | null;
    operating_state: string;
    apower: number | null;
    current: number | null;
    discharge_temp_f?: number | null;
    runtime_minutes?: number | null;
    cycle_count?: number | null;
  },
  customerId: string | null,
  recentSnapshots?: LiveSnapshot[]
): Promise<CommissioningAnalysisResult | null> {
  if (!customerId) return null;

  const [baseline] = await db
    .select()
    .from(commissioningBaselines)
    .where(
      and(
        eq(commissioningBaselines.customerId, customerId),
        eq(commissioningBaselines.isActive, "true")
      )
    )
    .orderBy(desc(commissioningBaselines.createdAt))
    .limit(1);

  if (!baseline) return null;

  const device = await db
    .select()
    .from(shellyDevices)
    .where(eq(shellyDevices.id, deviceId))
    .limit(1);

  const equipmentId = device[0]?.equipmentId ?? baseline.equipmentId ?? null;

  const effective = await mergeEffectiveReference(customerId, equipmentId, baseline);

  const deltaT =
    liveData.return_air_temp_f != null && liveData.supply_air_temp_f != null
      ? liveData.return_air_temp_f - liveData.supply_air_temp_f
      : null;

  const isRunning =
    liveData.operating_state === "cooling" ||
    liveData.operating_state === "heating" ||
    (liveData.apower != null && liveData.apower > 100);

  const live: LiveSnapshot = {
    outdoor_total_amps: liveData.current ?? (liveData.apower != null ? liveData.apower / 240 : null),
    supply_air_f: liveData.supply_air_temp_f,
    return_air_f: liveData.return_air_temp_f,
    delta_t_f: deltaT,
    return_static_inwc: liveData.return_static_inwc,
    supply_static_inwc: liveData.supply_static_inwc,
    total_static_inwc: liveData.total_static_inwc,
    suction_line_temp_f: liveData.suction_line_temp_f,
    liquid_line_temp_f: liveData.liquid_line_temp_f,
    compressor_discharge_temp_f: liveData.discharge_temp_f ?? null,
    return_rh: liveData.return_air_rh,
    outdoor_db_f: liveData.outdoor_temp_f,
    runtime_minutes_last_cycle: liveData.runtime_minutes ?? null,
    cycle_count_today: liveData.cycle_count ?? null,
    outdoor_unit_running: isRunning,
  };

  const history = recentSnapshots ?? [];

  const { problems, healthScore, recommendedParts, driftSummary } = predictIssues(live, effective, history);

  if (problems.length > 0) {
    await storeCommissioningAlerts(deviceId, customerId, problems, effective);
  }

  return {
    healthScore,
    problems,
    recommendedParts,
    driftSummary,
    effectiveReference: effective,
    referenceSource: effective.reference_source,
    referenceDate: effective.reference_date,
    analysisTimestamp: new Date().toISOString(),
  };
}

async function storeCommissioningAlerts(
  deviceId: string,
  customerId: string,
  problems: CommissioningProblem[],
  effective: EffectiveReference
): Promise<void> {
  const recent = await db
    .select({ alertName: predictiveAlerts.alertName })
    .from(predictiveAlerts)
    .where(
      and(
        eq(predictiveAlerts.deviceId, deviceId),
        eq(predictiveAlerts.resolved, "false")
      )
    );

  const recentNames = new Set(recent.map((r) => r.alertName));

  const [device] = await db.select({ name: shellyDevices.name }).from(shellyDevices).where(eq(shellyDevices.id, deviceId)).limit(1);
  const [customer] = customerId ? await db.select({ name: customers.name }).from(customers).where(eq(customers.id, customerId)).limit(1) : [null];
  const deviceName = device?.name ?? deviceId;
  const customerName = customer?.name ?? null;

  let equipMake: string | undefined;
  let equipModel: string | undefined;
  if (customerId) {
    const [equip] = await db.select({ make: equipment.make, model: equipment.model })
      .from(equipment).where(eq(equipment.customerId, customerId)).limit(1);
    equipMake = equip?.make ?? undefined;
    equipModel = equip?.model ?? undefined;
  }

  for (const problem of problems) {
    const alertName = `commissioning_${problem.code.toLowerCase()}`;
    if (recentNames.has(alertName)) continue;

    await db.insert(predictiveAlerts).values({
      deviceId,
      customerId,
      severity: problem.severity,
      category: "commissioning_drift",
      alertName,
      title: problem.title,
      message: `[${(problem.confidence * 100).toFixed(0)}% confidence] ${problem.evidence.join("; ")}`,
      rawValues: { evidence: problem.evidence, confidence: problem.confidence },
      derivedValues: { code: problem.code },
      baselineComparison: {
        reference_source: effective.reference_source,
        reference_date: effective.reference_date,
      },
      recommendedAction: problem.recommendation,
    });

    capturePredictiveAlertMemory({
      deviceId,
      deviceName,
      customerId,
      customerName,
      alertCode: problem.code,
      alertTitle: problem.title,
      confidence: problem.confidence,
      severity: problem.severity,
      evidence: problem.evidence,
      recommendation: problem.recommendation,
      category: "commissioning_drift",
      systemType: effective.refrigerant_type ? `refrigerant:${effective.refrigerant_type}` : undefined,
      equipmentMake: equipMake,
      equipmentModel: equipModel,
    }).catch(err => console.error("[Brain] Async predictive alert capture failed:", err));
  }
}

export async function getCommissioningAnalysisForCustomer(
  customerId: string
): Promise<{ hasBaseline: boolean; baseline: any | null; missingFields: string[] }> {
  const [baseline] = await db
    .select()
    .from(commissioningBaselines)
    .where(
      and(
        eq(commissioningBaselines.customerId, customerId),
        eq(commissioningBaselines.isActive, "true")
      )
    )
    .orderBy(desc(commissioningBaselines.createdAt))
    .limit(1);

  if (!baseline) {
    return { hasBaseline: false, baseline: null, missingFields: [] };
  }

  const criticalFields: Array<{ key: keyof typeof baseline; label: string }> = [
    { key: "tempSplit", label: "Temperature Split" },
    { key: "returnTemp", label: "Return Air Temp" },
    { key: "supplyTemp", label: "Supply Air Temp" },
    { key: "totalStaticPressure", label: "Total Static Pressure" },
    { key: "condenserAmperage", label: "Condenser Amperage" },
    { key: "capacitorActualMfd", label: "Capacitor Actual MFD" },
    { key: "capacitorRatedMfd", label: "Capacitor Rated MFD" },
    { key: "suctionLineTemp", label: "Suction Line Temp" },
    { key: "liquidLineTemp", label: "Liquid Line Temp" },
    { key: "superheat", label: "Superheat" },
    { key: "subcooling", label: "Subcooling" },
    { key: "returnRh", label: "Return Humidity" },
  ];

  const missingFields = criticalFields
    .filter((f) => baseline[f.key] == null)
    .map((f) => f.label);

  return { hasBaseline: true, baseline, missingFields };
}
