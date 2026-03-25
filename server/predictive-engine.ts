import { db } from "./db";
import { shellyDevices, predictiveBaselines, predictiveAlerts, predictiveSnapshots } from "@shared/schema";
import { eq, and, desc, gte } from "drizzle-orm";
import { calcDewPoint, calcEnthalpy } from "@shared/hvac-calculations";
import { broadcastPredictiveAlert } from "./websocket";

const DEFAULT_THRESHOLDS: Record<string, number> = {
  heat_strip_on_threshold_a: 5,
  heat_strip_stage1_min_a: 15,
  heat_strip_stage2_min_a: 35,
  cooling_delta_t_low_f: 10,
  cooling_delta_t_normal_low_f: 16,
  cooling_delta_t_normal_high_f: 22,
  heating_delta_t_low_f: 20,
  heating_delta_t_normal_low_f: 25,
  heating_delta_t_normal_high_f: 60,
  high_supply_temp_f: 140,
  very_high_supply_temp_f: 160,
  critical_supply_temp_f: 160,
  low_return_rh_pct: 20,
  high_return_rh_pct: 65,
  sensor_stuck_minutes: 30,
  abnormal_runtime_minutes: 90,
  cooling_split_low_f: 10,
  cooling_split_normal_low_f: 16,
  cooling_split_normal_high_f: 22,
  heating_split_low_f: 15,
  heating_split_normal_low_f: 25,
  heating_split_normal_high_f: 60,
  coil_freeze_supply_temp_f: 45,
  coil_freeze_suction_temp_f: 34,
  state_off_deadband_f: 3,
  state_cooling_split_trigger_f: 8,
  state_heating_split_trigger_f: 15,
};

const RECOMMENDED_ACTIONS: Record<string, string> = {
  sensor_offline: "Check sensor wiring, addressing, power, and communication.",
  sensor_stuck: "Inspect sensor placement, attachment, and update frequency.",
  sensor_out_of_range: "Verify sensor reading against known ambient conditions and check wiring.",
  sensor_disagreement: "Inspect sensor placement and confirm proper probe attachment.",
  aux_heat_not_energizing: "Check breaker, sequencer, relay, strip continuity, and control call.",
  partial_heat_strip_failure: "Check staged strip relays, fuses, and one failed heater bank.",
  heat_strip_stuck_on: "Inspect sequencer/relay for welded contacts or control fault.",
  airflow_low_during_strip_heat: "Inspect filter, blower wheel, blower speed tap, evaporator cleanliness, and static pressure.",
  heat_output_mismatch: "Verify airflow and compare strip current to expected output.",
  poor_cooling_capacity: "Check airflow first, then inspect refrigerant-side performance.",
  degrading_cooling_trend: "Compare performance to prior healthy cycles and inspect filter and coil.",
  poor_dehumidification: "Check blower speed, runtime behavior, and latent load conditions.",
  possible_low_charge_or_capacity_loss: "Verify airflow first, then inspect refrigerant circuit performance.",
  possible_restriction_or_high_head_behavior: "Inspect outdoor airflow, metering behavior, and liquid-line temperature trends.",
  very_high_supply_temp: "Check airflow immediately and inspect for overheating or control failure.",
  coil_freeze_risk: "Check airflow immediately, then inspect evaporator and refrigerant conditions.",
  weak_heating_output: "Inspect heating source performance, sequencing, and delivered airflow.",
  heating_performance_declining: "Compare current temperature rise to historical operation and inspect system heat delivery.",
  long_runtime_low_effect: "Inspect thermostat demand, airflow, coil condition, and system capacity.",
  sudden_airflow_change: "Inspect recent changes in filter condition, blower settings, duct condition, or panel position.",
  high_supply_temp: "Inspect airflow and verify unit is not overheating.",
  critical_supply_temp: "Inspect system immediately for dangerous overheating or control failure.",
  possible_floodback_or_freeze_risk: "Inspect evaporator condition, airflow, and suction-side behavior.",
  possible_low_airflow: "Inspect filter, blower wheel, blower speed, evaporator cleanliness, and static pressure.",
};

const SEVERITY_PENALTY: Record<string, number> = {
  critical: 30,
  high: 20,
  medium: 10,
  low: 5,
};

interface RawValues {
  return_air_temp_f: number | null;
  supply_air_temp_f: number | null;
  suction_line_temp_f: number | null;
  liquid_line_temp_f: number | null;
  return_air_rh: number | null;
  total_static_inwc: number | null;
  supply_static_inwc: number | null;
  return_static_inwc: number | null;
  heat_strip_current_a: number;
  blower_call: boolean;
  cool_call: boolean;
  heat_call: boolean;
  compressor_call: boolean;
  outdoor_temp_f: number | null;
  indoor_temp_f: number | null;
  filter_runtime_hours: number | null;
  has_thermostat_signals: boolean;
  has_power_data: boolean;
}

interface DerivedValues {
  operating_state: string;
  delta_t_air_f: number | null;
  cooling_split_f: number | null;
  heating_split_f: number | null;
  delta_t_rate_of_change_f_per_min: number | null;
  supply_rate_of_change_f_per_min: number | null;
  return_rate_of_change_f_per_min: number | null;
  return_air_dewpoint_f: number | null;
  return_air_enthalpy_est: number | null;
  supply_air_dewpoint_f: number | null;
  supply_air_enthalpy_est: number | null;
  heat_strip_current_a: number;
  heat_strip_kw_est: number;
  heat_strip_btu_est: number;
  heat_strip_stage_est: string;
  cfm_est_heat_mode: number | null;
  suction_line_vs_return_delta_f: number | null;
  liquid_line_vs_supply_delta_f: number | null;
  health_score: number;
}

interface AlertData {
  alert_id: string;
  severity: string;
  category: string;
  title: string;
  message: string;
  raw_values: Record<string, any>;
  derived_values: Record<string, any>;
  baseline_comparison: Record<string, any>;
  recommended_action: string;
}

interface EquipmentConfig {
  voltage_nominal?: number;
  calibration?: {
    heat_strip_current?: { volts_to_amps_multiplier: number; offset_amps: number };
    temperature_offsets_f?: Record<string, number>;
    humidity_offset_pct?: number;
  };
  thresholds?: Record<string, number>;
  baseline?: {
    cooling?: Record<string, number>;
    aux_heat?: Record<string, number>;
    heating?: Record<string, number>;
  };
}

const lastSnapshotTime = new Map<string, number>();
const SNAPSHOT_THROTTLE_MS = 5 * 60 * 1000;
const previousDeltaT = new Map<string, { value: number; time: number }>();
const previousSupply = new Map<string, { value: number; time: number }>();
const previousReturn = new Map<string, { value: number; time: number }>();
const sensorHistory = new Map<string, Map<string, { value: number; since: number }>>();
const coolingSplitRingBuffer = new Map<string, number[]>();
const RING_BUFFER_SIZE = 10;
const cycleData = new Map<string, { state: string; startTime: number; startReturnTemp: number; alerted: boolean }>();

function getThreshold(config: EquipmentConfig, key: string): number {
  return config.thresholds?.[key] ?? DEFAULT_THRESHOLDS[key] ?? 0;
}

function collectRawValues(
  pushData: any,
  sensorRoles: Record<string, string> | null,
  config: EquipmentConfig
): RawValues {
  const sensors: Array<{ id: number; type: string; tC: number | null; tF: number | null; rh: number | null }> =
    pushData.sensors || [];

  const allSensors: Array<any> = pushData.sensors || [];
  const roleToSensor = new Map<string, any>();
  if (sensorRoles) {
    for (const [sensorKey, role] of Object.entries(sensorRoles)) {
      const sensor = allSensors.find((s: any) => {
        const typeKey = s.type === "static_pressure" ? `static_pressure:${s.id}` : `${s.type === "temperature" ? "temperature" : "humidity"}:${s.id}`;
        return typeKey === sensorKey || `temperature:${s.id}` === sensorKey;
      });
      if (sensor) roleToSensor.set(role, sensor);
    }
  }

  let return_air_temp_f = roleToSensor.get("return")?.tF ?? null;
  let supply_air_temp_f = roleToSensor.get("supply")?.tF ?? null;
  let suction_line_temp_f = roleToSensor.get("suction")?.tF ?? null;
  let liquid_line_temp_f = roleToSensor.get("liquid")?.tF ?? null;
  let return_air_rh = roleToSensor.get("humidity")?.rh ?? null;
  let total_static_inwc = roleToSensor.get("total_static")?.inWC ?? null;
  let supply_static_inwc = roleToSensor.get("supply_static")?.inWC ?? null;
  let return_static_inwc = roleToSensor.get("return_static")?.inWC ?? null;

  if (total_static_inwc == null) {
    const staticSensor = sensors.find((s: any) => s.type === "static_pressure" && s.inWC != null);
    if (staticSensor) total_static_inwc = (staticSensor as any).inWC;
  }

  const cal = config.calibration;
  if (cal?.temperature_offsets_f) {
    if (return_air_temp_f != null && cal.temperature_offsets_f.return_air_temp_f)
      return_air_temp_f += cal.temperature_offsets_f.return_air_temp_f;
    if (supply_air_temp_f != null && cal.temperature_offsets_f.supply_air_temp_f)
      supply_air_temp_f += cal.temperature_offsets_f.supply_air_temp_f;
    if (suction_line_temp_f != null && cal.temperature_offsets_f.suction_line_temp_f)
      suction_line_temp_f += cal.temperature_offsets_f.suction_line_temp_f;
    if (liquid_line_temp_f != null && cal.temperature_offsets_f.liquid_line_temp_f)
      liquid_line_temp_f += cal.temperature_offsets_f.liquid_line_temp_f;
  }
  if (cal?.humidity_offset_pct && return_air_rh != null) {
    return_air_rh += cal.humidity_offset_pct;
  }

  let heat_strip_current_a = 0;
  if (cal?.heat_strip_current) {
    const volts = pushData.heat_strip_current_signal_v ?? 0;
    heat_strip_current_a =
      volts * cal.heat_strip_current.volts_to_amps_multiplier + cal.heat_strip_current.offset_amps;
  } else if (pushData.current != null) {
    heat_strip_current_a = pushData.current;
  } else if (pushData.apower != null) {
    heat_strip_current_a = pushData.apower / (config.voltage_nominal || 240);
  }

  const relayOn = pushData.relayOn ?? false;
  const apower = pushData.apower ?? 0;
  const onThreshold = getThreshold(config, "heat_strip_on_threshold_a");

  const explicitCool = pushData.cool_call ?? null;
  const explicitHeat = pushData.heat_call ?? null;
  const explicitCompressor = pushData.compressor_call ?? null;
  const explicitBlower = pushData.blower_call ?? null;

  const hasThermostatSignals = explicitCool !== null || explicitHeat !== null || explicitCompressor !== null || explicitBlower !== null;
  const hasPowerData = (pushData.current != null && pushData.current > 0) || (pushData.apower != null && pushData.apower > 50) || heat_strip_current_a > onThreshold;

  const cool_call = explicitCool ?? false;
  const compressor_call = explicitCompressor ?? cool_call;
  const blower_call = explicitBlower ?? (relayOn || apower > 50 || cool_call || compressor_call);

  const delta_t = (return_air_temp_f != null && supply_air_temp_f != null)
    ? return_air_temp_f - supply_air_temp_f : null;
  const inferCooling = !cool_call && !compressor_call && blower_call && delta_t != null && delta_t > 10 && heat_strip_current_a <= onThreshold;

  const hasStaticPressure = total_static_inwc != null && Math.abs(total_static_inwc) > 0.05;
  const inferBlowerFromStatic = hasStaticPressure && !blower_call;

  return {
    return_air_temp_f,
    supply_air_temp_f,
    suction_line_temp_f,
    liquid_line_temp_f,
    return_air_rh,
    total_static_inwc,
    supply_static_inwc,
    return_static_inwc,
    heat_strip_current_a: Math.max(0, heat_strip_current_a),
    blower_call: blower_call || inferCooling || inferBlowerFromStatic,
    cool_call: cool_call || inferCooling,
    heat_call: heat_strip_current_a > onThreshold || (explicitHeat ?? false),
    compressor_call: compressor_call || inferCooling,
    outdoor_temp_f: pushData.outdoor_temp_f ?? null,
    indoor_temp_f: pushData.indoor_temp_f ?? null,
    filter_runtime_hours: pushData.filter_runtime_hours ?? null,
    has_thermostat_signals: hasThermostatSignals,
    has_power_data: hasPowerData || hasStaticPressure,
  };
}

const shortCycleHistory = new Map<string, { transitions: number[]; lastState: string }>();
const SHORT_CYCLE_WINDOW_MS = 30 * 60 * 1000;
const SHORT_CYCLE_THRESHOLD = 6;

function trackShortCycling(deviceId: string, state: string): boolean {
  const now = Date.now();
  if (!shortCycleHistory.has(deviceId)) {
    shortCycleHistory.set(deviceId, { transitions: [], lastState: state });
    return false;
  }
  const history = shortCycleHistory.get(deviceId)!;
  if (history.lastState !== state) {
    history.transitions.push(now);
    history.lastState = state;
    history.transitions = history.transitions.filter(t => now - t < SHORT_CYCLE_WINDOW_MS);
  }
  return history.transitions.length >= SHORT_CYCLE_THRESHOLD;
}

function determineOperatingState(raw: RawValues, config: EquipmentConfig): string {
  const heatCurrent = raw.heat_strip_current_a;
  const onThreshold = getThreshold(config, "heat_strip_on_threshold_a");

  const blower = raw.blower_call;
  const cool = raw.cool_call;
  const heat = raw.heat_call;
  const compressor = raw.compressor_call;

  if (!blower && !cool && !heat && !compressor) {
    if (raw.return_air_temp_f != null && raw.supply_air_temp_f != null) {
      const dt = Math.abs(raw.supply_air_temp_f - raw.return_air_temp_f);
      const deadband = getThreshold(config, "state_off_deadband_f");
      if (dt > deadband && raw.total_static_inwc != null && Math.abs(raw.total_static_inwc) > 0.05) {
        return "fan_only";
      }
    }
    return "off";
  }
  if (blower && !cool && !heat && !compressor) return "fan_only";
  if (blower && cool && compressor) return "cooling";
  if (blower && heat && compressor && heatCurrent > onThreshold) return "defrost_or_mixed_heat";
  if (blower && heat && compressor && heatCurrent <= onThreshold) return "heatpump_heating";
  if (blower && compressor && !cool && !heat) {
    if (raw.return_air_temp_f != null && raw.supply_air_temp_f != null) {
      return raw.supply_air_temp_f > raw.return_air_temp_f ? "heatpump_heating" : "cooling";
    }
    return "compressor_only";
  }
  if (blower && heat && heatCurrent > onThreshold && !compressor) return "aux_heat";
  if (blower && heat && heatCurrent <= onThreshold) return "aux_heat_expected";
  return "fault_unknown";
}

function inferStateTempOnly(raw: RawValues, config: EquipmentConfig): string {
  const ra = raw.return_air_temp_f;
  const sa = raw.supply_air_temp_f;
  const suction = raw.suction_line_temp_f;
  const liquid = raw.liquid_line_temp_f;
  const hasStaticPressure = raw.total_static_inwc != null && Math.abs(raw.total_static_inwc) > 0.05;

  if (ra == null || sa == null) {
    if (suction != null && ra != null && suction < (ra - 8)) return "cooling";
    return hasStaticPressure ? "fan_only" : "unknown";
  }

  const dt = sa - ra;
  const deadband = getThreshold(config, "state_off_deadband_f");
  const coolTrigger = getThreshold(config, "state_cooling_split_trigger_f");
  const heatTrigger = getThreshold(config, "state_heating_split_trigger_f");

  if ((ra - sa) >= coolTrigger) return "cooling";
  if ((sa - ra) >= heatTrigger) return "heating";

  if (suction != null && suction < (ra - 8)) return "cooling";
  if (liquid != null && sa != null && liquid > sa + 15) return "cooling";

  const halfCool = coolTrigger * 0.5;
  const halfHeat = heatTrigger * 0.5;
  if ((ra - sa) >= halfCool && (ra - sa) < coolTrigger) {
    return hasStaticPressure ? "cooling" : "possible_cooling";
  }
  if ((sa - ra) >= halfHeat && (sa - ra) < heatTrigger) {
    return hasStaticPressure ? "heating" : "possible_heating";
  }

  if (Math.abs(dt) < deadband) {
    return hasStaticPressure ? "fan_only" : "off_or_fan_only";
  }

  return hasStaticPressure ? "fan_only" : "unknown";
}

const HEATING_STATES = new Set(["heating", "aux_heat", "aux_heat_expected", "heatpump_heating", "defrost_or_mixed_heat", "electric_heat_or_aux"]);

function isHeatingState(state: string): boolean {
  return HEATING_STATES.has(state);
}

function calculateDerivedValues(
  raw: RawValues,
  config: EquipmentConfig,
  deviceId: string
): DerivedValues {
  let state: string;
  if (raw.has_thermostat_signals || raw.has_power_data) {
    state = determineOperatingState(raw, config);
  } else {
    state = inferStateTempOnly(raw, config);
  }

  const voltage = config.voltage_nominal ?? 240;
  const heatCurrent = raw.heat_strip_current_a;

  const delta_t_air_f =
    raw.return_air_temp_f != null && raw.supply_air_temp_f != null
      ? raw.supply_air_temp_f - raw.return_air_temp_f
      : null;

  const cooling_split_f =
    raw.return_air_temp_f != null && raw.supply_air_temp_f != null
      ? raw.return_air_temp_f - raw.supply_air_temp_f
      : null;

  const heating_split_f =
    raw.return_air_temp_f != null && raw.supply_air_temp_f != null
      ? raw.supply_air_temp_f - raw.return_air_temp_f
      : null;

  const heat_strip_kw_est = (voltage * heatCurrent) / 1000;
  const heat_strip_btu_est = heat_strip_kw_est * 3412;

  let heat_strip_stage_est = "off";
  if (heatCurrent >= getThreshold(config, "heat_strip_stage2_min_a")) {
    heat_strip_stage_est = "stage_2";
  } else if (heatCurrent >= getThreshold(config, "heat_strip_stage1_min_a")) {
    heat_strip_stage_est = "stage_1";
  }

  let cfm_est_heat_mode: number | null = null;
  if (state === "aux_heat" && delta_t_air_f && delta_t_air_f > 0) {
    cfm_est_heat_mode = heat_strip_btu_est / (1.08 * delta_t_air_f);
  } else if (state === "cooling" && cooling_split_f != null && cooling_split_f > 5
    && raw.return_air_temp_f != null && raw.supply_air_temp_f != null
    && raw.return_air_rh != null && raw.return_air_rh > 0) {
    try {
      const returnEnthalpy = calcEnthalpy(raw.return_air_temp_f, raw.return_air_rh);
      const supplyRh = 90;
      const supplyEnthalpy = calcEnthalpy(raw.supply_air_temp_f, supplyRh);
      const enthalpyDiff = returnEnthalpy - supplyEnthalpy;
      if (enthalpyDiff > 2) {
        const tonnageEst = config?.thresholds?.tonnage ?? 3;
        const totalBtu = tonnageEst * 12000;
        cfm_est_heat_mode = totalBtu / (4.5 * enthalpyDiff);
      }
    } catch {}
  } else if ((state === "heatpump_heating" || state === "heating") && heating_split_f != null && heating_split_f > 5) {
    const tonnageEst = config?.thresholds?.tonnage ?? 3;
    const heatBtu = tonnageEst * 12000;
    cfm_est_heat_mode = heatBtu / (1.08 * heating_split_f);
  }

  let suction_line_vs_return_delta_f: number | null = null;
  if (raw.suction_line_temp_f != null && raw.return_air_temp_f != null) {
    suction_line_vs_return_delta_f = raw.return_air_temp_f - raw.suction_line_temp_f;
  }

  let liquid_line_vs_supply_delta_f: number | null = null;
  if (raw.liquid_line_temp_f != null && raw.supply_air_temp_f != null) {
    liquid_line_vs_supply_delta_f = raw.liquid_line_temp_f - raw.supply_air_temp_f;
  }

  let return_air_dewpoint_f: number | null = null;
  if (raw.return_air_temp_f != null && raw.return_air_rh != null && raw.return_air_rh > 0) {
    try { return_air_dewpoint_f = calcDewPoint(raw.return_air_temp_f, raw.return_air_rh); } catch {}
  }

  let return_air_enthalpy_est: number | null = null;
  if (raw.return_air_temp_f != null && raw.return_air_rh != null && raw.return_air_rh > 0) {
    try { return_air_enthalpy_est = calcEnthalpy(raw.return_air_temp_f, raw.return_air_rh); } catch {}
  }

  let supply_air_dewpoint_f: number | null = null;
  let supply_air_enthalpy_est: number | null = null;
  if (raw.supply_air_temp_f != null && raw.return_air_rh != null && raw.return_air_rh > 0) {
    const estimatedSupplyRh = Math.min(95, raw.return_air_rh + 15);
    try { supply_air_dewpoint_f = calcDewPoint(raw.supply_air_temp_f, estimatedSupplyRh); } catch {}
    try { supply_air_enthalpy_est = calcEnthalpy(raw.supply_air_temp_f, estimatedSupplyRh); } catch {}
  }

  const now = Date.now();

  let delta_t_rate_of_change_f_per_min: number | null = null;
  const prevDt = previousDeltaT.get(deviceId);
  if (prevDt && delta_t_air_f != null) {
    const elapsedMin = (now - prevDt.time) / 60000;
    if (elapsedMin > 0.5) {
      delta_t_rate_of_change_f_per_min = (delta_t_air_f - prevDt.value) / elapsedMin;
    }
  }
  if (delta_t_air_f != null) {
    previousDeltaT.set(deviceId, { value: delta_t_air_f, time: now });
  }

  let supply_rate_of_change_f_per_min: number | null = null;
  const prevSupply = previousSupply.get(deviceId);
  if (prevSupply && raw.supply_air_temp_f != null) {
    const elapsedMin = (now - prevSupply.time) / 60000;
    if (elapsedMin > 0.5) {
      supply_rate_of_change_f_per_min = (raw.supply_air_temp_f - prevSupply.value) / elapsedMin;
    }
  }
  if (raw.supply_air_temp_f != null) {
    previousSupply.set(deviceId, { value: raw.supply_air_temp_f, time: now });
  }

  let return_rate_of_change_f_per_min: number | null = null;
  const prevReturn = previousReturn.get(deviceId);
  if (prevReturn && raw.return_air_temp_f != null) {
    const elapsedMin = (now - prevReturn.time) / 60000;
    if (elapsedMin > 0.5) {
      return_rate_of_change_f_per_min = (raw.return_air_temp_f - prevReturn.value) / elapsedMin;
    }
  }
  if (raw.return_air_temp_f != null) {
    previousReturn.set(deviceId, { value: raw.return_air_temp_f, time: now });
  }

  return {
    operating_state: state,
    delta_t_air_f,
    cooling_split_f,
    heating_split_f,
    delta_t_rate_of_change_f_per_min,
    supply_rate_of_change_f_per_min,
    return_rate_of_change_f_per_min,
    return_air_dewpoint_f,
    return_air_enthalpy_est,
    supply_air_dewpoint_f,
    supply_air_enthalpy_est,
    heat_strip_current_a: heatCurrent,
    heat_strip_kw_est,
    heat_strip_btu_est,
    heat_strip_stage_est,
    cfm_est_heat_mode,
    suction_line_vs_return_delta_f,
    liquid_line_vs_supply_delta_f,
    health_score: 100,
  };
}

function buildAlert(
  alertId: string,
  severity: string,
  category: string,
  title: string,
  message: string,
  raw: RawValues,
  derived: DerivedValues,
  baselineData?: Record<string, any>
): AlertData {
  return {
    alert_id: alertId,
    severity,
    category,
    title,
    message,
    raw_values: { ...raw },
    derived_values: { ...derived },
    baseline_comparison: baselineData || {},
    recommended_action: RECOMMENDED_ACTIONS[alertId] || "Inspect system operation and compare against baseline.",
  };
}

function evaluateSensorHealth(
  raw: RawValues,
  derived: DerivedValues,
  deviceId: string,
  config: EquipmentConfig
): AlertData[] {
  const alerts: AlertData[] = [];

  const criticalKeys: (keyof RawValues)[] = ["return_air_temp_f", "supply_air_temp_f"];
  for (const key of criticalKeys) {
    if (raw[key] == null) {
      alerts.push(buildAlert("sensor_offline", "high", "sensor", `Sensor offline: ${key}`, `No value available for ${key}.`, raw, derived));
    }
  }

  const tempKeys = ["return_air_temp_f", "supply_air_temp_f", "suction_line_temp_f", "liquid_line_temp_f"] as const;
  for (const key of tempKeys) {
    const val = raw[key] as number | null;
    if (val != null && (val < -40 || val > 250)) {
      alerts.push(buildAlert("sensor_out_of_range", "high", "sensor", `Sensor out of range: ${key}`, `${key} has an implausible reading of ${val.toFixed(1)}°F.`, raw, derived));
    }
  }

  if (raw.return_air_temp_f != null && raw.supply_air_temp_f != null && raw.suction_line_temp_f != null && raw.liquid_line_temp_f != null) {
    if (raw.liquid_line_temp_f < raw.suction_line_temp_f - 20) {
      alerts.push(buildAlert("sensor_disagreement", "medium", "sensor", "Sensor disagreement", "Pipe temperature relationships are inconsistent with expected physics.", raw, derived));
    }
  }

  const stuckMinutes = getThreshold(config, "sensor_stuck_minutes");
  const stuckKeys = ["return_air_temp_f", "supply_air_temp_f", "suction_line_temp_f", "liquid_line_temp_f", "return_air_rh"] as const;
  const now = Date.now();

  if (!sensorHistory.has(deviceId)) sensorHistory.set(deviceId, new Map());
  const deviceHistory = sensorHistory.get(deviceId)!;

  if (derived.operating_state !== "off" && derived.operating_state !== "fan_only" && derived.operating_state !== "off_or_fan_only") {
    for (const key of stuckKeys) {
      const val = raw[key as keyof RawValues] as number | null;
      if (val == null) continue;
      const prev = deviceHistory.get(key);
      if (prev) {
        if (Math.abs(val - prev.value) < 0.3) {
          const stuckDuration = (now - prev.since) / 60000;
          if (stuckDuration >= stuckMinutes) {
            alerts.push(buildAlert("sensor_stuck", "medium", "sensor", `Sensor may be stuck: ${key}`, `${key} has not changed meaningfully for ${Math.round(stuckDuration)} minutes during active operation.`, raw, derived));
          }
        } else {
          deviceHistory.set(key, { value: val, since: now });
        }
      } else {
        deviceHistory.set(key, { value: val, since: now });
      }
    }
  }

  return alerts;
}

function evaluateHardThresholds(raw: RawValues, derived: DerivedValues, config: EquipmentConfig): AlertData[] {
  const alerts: AlertData[] = [];
  const state = derived.operating_state;
  const dt = derived.delta_t_air_f;
  const amps = derived.heat_strip_current_a;
  const coolingSplit = derived.cooling_split_f;
  const heatingSplit = derived.heating_split_f;

  if (raw.heat_call && (state === "aux_heat_expected" || state === "aux_heat") && amps < getThreshold(config, "heat_strip_on_threshold_a")) {
    alerts.push(buildAlert("aux_heat_not_energizing", "high", "electric_heat", "Auxiliary heat not energizing", "Heat call exists, but strip current is too low to indicate energizing.", raw, derived));
  }

  if (raw.heat_call && amps > getThreshold(config, "heat_strip_stage1_min_a") && amps < getThreshold(config, "heat_strip_stage2_min_a")) {
    alerts.push(buildAlert("partial_heat_strip_failure", "high", "electric_heat", "Possible partial heat strip failure", "Current suggests only part of the expected strip load is active.", raw, derived));
  }

  if (state === "off" || state === "fan_only" || state === "cooling" || state === "off_or_fan_only") {
    if (amps > getThreshold(config, "heat_strip_on_threshold_a")) {
      alerts.push(buildAlert("heat_strip_stuck_on", "critical", "electric_heat", "Heat strips may be stuck on", "Strip current is present without a heat call.", raw, derived));
    }
  }

  if (state === "aux_heat" && dt != null && dt > getThreshold(config, "heating_delta_t_normal_high_f")) {
    alerts.push(buildAlert("airflow_low_during_strip_heat", "high", "airflow", "Low airflow suspected during strip heat", "Temperature rise is too high for normal strip heat operation.", raw, derived));
  }

  if (state === "cooling" && coolingSplit != null && coolingSplit < getThreshold(config, "cooling_split_low_f")) {
    alerts.push(buildAlert("poor_cooling_capacity", "high", "cooling", "Poor cooling capacity", "Cooling split is below expected threshold.", raw, derived));
  }

  if (state === "cooling" && raw.suction_line_temp_f != null) {
    if (raw.suction_line_temp_f < getThreshold(config, "coil_freeze_suction_temp_f") ||
        (raw.supply_air_temp_f != null && raw.supply_air_temp_f < getThreshold(config, "coil_freeze_supply_temp_f"))) {
      alerts.push(buildAlert("coil_freeze_risk", "high", "cooling", "Freeze risk detected", "Suction or supply temperature suggests coil freeze risk.", raw, derived));
    }
  }
  if (state === "cooling" && raw.suction_line_temp_f == null && raw.supply_air_temp_f != null && raw.supply_air_temp_f < getThreshold(config, "coil_freeze_supply_temp_f")) {
    alerts.push(buildAlert("coil_freeze_risk", "high", "cooling", "Freeze risk detected", "Supply temperature suggests coil freeze risk.", raw, derived));
  }

  if (isHeatingState(state) && heatingSplit != null && heatingSplit < getThreshold(config, "heating_split_low_f")) {
    alerts.push(buildAlert("weak_heating_output", "high", "heating", "Weak heating output", "Heating split is below expected threshold.", raw, derived));
  }

  if (isHeatingState(state) && heatingSplit != null && heatingSplit > getThreshold(config, "heating_split_normal_high_f")) {
    alerts.push(buildAlert("possible_low_airflow", "high", "airflow", "Possible low airflow", "Heating temperature rise is too high.", raw, derived));
  }

  if (state === "cooling" && raw.return_air_rh != null && raw.return_air_rh > getThreshold(config, "high_return_rh_pct")) {
    alerts.push(buildAlert("poor_dehumidification", "medium", "humidity", "Poor dehumidification suspected", "Cooling is active, but return humidity remains elevated.", raw, derived));
  }

  if (raw.supply_air_temp_f != null && raw.supply_air_temp_f > getThreshold(config, "critical_supply_temp_f")) {
    alerts.push(buildAlert("critical_supply_temp", "critical", "safety", "Critical supply temperature", "Supply air temperature is dangerously high.", raw, derived));
  } else if (raw.supply_air_temp_f != null && raw.supply_air_temp_f > getThreshold(config, "high_supply_temp_f")) {
    alerts.push(buildAlert("high_supply_temp", "high", "safety", "High supply temperature", "Supply air temperature is above normal safe range.", raw, derived));
  }

  return alerts;
}

function evaluateBaselineDrift(
  raw: RawValues,
  derived: DerivedValues,
  config: EquipmentConfig
): AlertData[] {
  const alerts: AlertData[] = [];
  const baseline = config.baseline;
  if (!baseline) return alerts;
  const state = derived.operating_state;

  const isInverter = (config.thresholds?.compressor_type_inverter === 1);
  const stdMultiplier = isInverter ? 2.5 : 2.0;
  const suctionThreshold = isInverter ? 12 : 8;
  const liquidThreshold = isInverter ? 15 : 10;

  if (state === "cooling" && baseline.cooling) {
    const avg = baseline.cooling.cooling_split_avg_f ?? baseline.cooling.delta_t_air_f_avg;
    const std = baseline.cooling.cooling_split_stddev_f ?? baseline.cooling.delta_t_air_f_stddev;
    let current = derived.cooling_split_f;

    let outdoorTempAdjustment = 0;
    if (raw.outdoor_temp_f != null && baseline.cooling.outdoor_temp_f_avg != null) {
      const outdoorDelta = raw.outdoor_temp_f - baseline.cooling.outdoor_temp_f_avg;
      outdoorTempAdjustment = outdoorDelta * 0.15;
    }

    if (avg != null && std != null && current != null) {
      const adjustedAvg = avg - outdoorTempAdjustment;
      const effectiveStd = Math.max(std, isInverter ? 2.0 : 1.0);
      if (current < adjustedAvg - stdMultiplier * effectiveStd) {
        alerts.push(buildAlert("degrading_cooling_trend", "medium", "cooling", "Cooling performance drifting below baseline", `Cooling split is trending below normal learned performance${outdoorTempAdjustment !== 0 ? " (adjusted for outdoor temperature)" : ""}.`, raw, derived, { baseline_avg: avg, baseline_stddev: std, outdoor_temp_adjustment: outdoorTempAdjustment }));
      }
    }

    const suctionAvg = baseline.cooling.suction_line_temp_f_avg ?? baseline.cooling.suction_line_temp_avg_f;
    const suction = raw.suction_line_temp_f;
    if (suctionAvg != null && suction != null && suction > suctionAvg + suctionThreshold) {
      alerts.push(buildAlert("possible_low_charge_or_capacity_loss", "medium", "refrigeration", "Possible low charge or capacity loss", "Suction line temperature is warmer than normal baseline during cooling.", raw, derived, { baseline_suction_line_temp_f: suctionAvg }));
    }

    if (suctionAvg != null && suction != null && suction < suctionAvg - suctionThreshold) {
      alerts.push(buildAlert("possible_floodback_or_freeze_risk", "high", "refrigeration", "Possible floodback or freeze risk", "Suction line temperature is abnormally low compared with baseline.", raw, derived, { baseline_suction_line_temp_f: suctionAvg }));
    }

    const liquidAvg = baseline.cooling.liquid_line_temp_f_avg ?? baseline.cooling.liquid_line_temp_avg_f;
    const liquid = raw.liquid_line_temp_f;
    if (liquidAvg != null && liquid != null && liquid > liquidAvg + liquidThreshold) {
      alerts.push(buildAlert("possible_restriction_or_high_head_behavior", "medium", "refrigeration", "Possible restriction or elevated head behavior", "Liquid line temperature is significantly above baseline.", raw, derived, { baseline_liquid_line_temp_f: liquidAvg }));
    }
  }

  if (state === "aux_heat" && baseline.aux_heat) {
    const avg = baseline.aux_heat.delta_t_air_f_avg;
    const std = baseline.aux_heat.delta_t_air_f_stddev;
    const current = derived.delta_t_air_f;

    if (avg != null && std != null && current != null) {
      const effectiveStd = Math.max(std, 1.0);
      if (current > avg + stdMultiplier * effectiveStd) {
        alerts.push(buildAlert("heat_output_mismatch", "high", "airflow", "Aux heat temperature rise above baseline", "Temperature rise is much higher than established baseline, indicating likely airflow loss.", raw, derived, { baseline_avg: avg, baseline_stddev: std }));
      }
    }
  }

  if ((state === "heating" || state === "heatpump_heating") && baseline.heating) {
    const avg = baseline.heating.heating_split_avg_f;
    const std = baseline.heating.heating_split_stddev_f;
    const current = derived.heating_split_f;

    if (avg != null && std != null && current != null) {
      const effectiveStd = Math.max(std, isInverter ? 2.0 : 1.0);
      if (current < avg - stdMultiplier * effectiveStd) {
        alerts.push(buildAlert("heating_performance_declining", "medium", "heating", "Heating performance declining", "Heating split is below learned baseline.", raw, derived, { baseline_avg: avg, baseline_stddev: std }));
      }

      if (current > avg + stdMultiplier * effectiveStd) {
        alerts.push(buildAlert("possible_low_airflow", "high", "airflow", "Low airflow inferred from heating split", "Heating split is above learned baseline.", raw, derived, { baseline_avg: avg, baseline_stddev: std }));
      }
    }
  }

  return alerts;
}

const previousSuddenChangeState = new Map<string, string>();

function evaluateSuddenChange(
  raw: RawValues,
  derived: DerivedValues,
  deviceId: string,
  config?: EquipmentConfig
): AlertData[] {
  const alerts: AlertData[] = [];
  const state = derived.operating_state;

  if (state !== "cooling") {
    const prevState = previousSuddenChangeState.get(deviceId);
    if (prevState === "cooling") {
      coolingSplitRingBuffer.delete(deviceId);
    }
    previousSuddenChangeState.set(deviceId, state);
    return alerts;
  }
  previousSuddenChangeState.set(deviceId, state);

  const current = derived.cooling_split_f;
  if (current == null) return alerts;

  if (!coolingSplitRingBuffer.has(deviceId)) coolingSplitRingBuffer.set(deviceId, []);
  const buffer = coolingSplitRingBuffer.get(deviceId)!;

  if (buffer.length >= RING_BUFFER_SIZE) {
    const avg = buffer.reduce((a, b) => a + b, 0) / buffer.length;
    const std = buffer.length > 1
      ? Math.sqrt(buffer.reduce((sum, v) => sum + (v - avg) ** 2, 0) / (buffer.length - 1))
      : 0;
    const isInverter = config?.thresholds?.compressor_type_inverter === 1;
    const suddenThreshold = isInverter ? Math.max(8, 2.5 * std) : Math.max(6, 2 * std);
    if (Math.abs(current - avg) > suddenThreshold) {
      alerts.push(buildAlert("sudden_airflow_change", "medium", "airflow", "System behavior changed suddenly", `Temperature split changed sharply compared with recent history${isInverter ? " (inverter system — wider threshold applied)" : ""}.`, raw, derived, { recent_average: Math.round(avg * 10) / 10, recent_std: Math.round(std * 10) / 10 }));
    }
  }

  buffer.push(current);
  if (buffer.length > RING_BUFFER_SIZE) buffer.shift();

  return alerts;
}

function evaluateRuntimeEffects(
  raw: RawValues,
  derived: DerivedValues,
  deviceId: string
): AlertData[] {
  const alerts: AlertData[] = [];
  const state = derived.operating_state;
  const now = Date.now();
  const prev = cycleData.get(deviceId);

  if (state === "cooling" || isHeatingState(state)) {
    if (!prev || prev.state !== state) {
      cycleData.set(deviceId, {
        state,
        startTime: now,
        startReturnTemp: raw.return_air_temp_f ?? 0,
        alerted: false,
      });
    } else if (!prev.alerted && state === "cooling") {
      const runtimeMinutes = (now - prev.startTime) / 60000;
      if (runtimeMinutes > 45 && raw.return_air_temp_f != null) {
        const returnDrop = prev.startReturnTemp - raw.return_air_temp_f;
        if (returnDrop < 1.5) {
          alerts.push(buildAlert("long_runtime_low_effect", "medium", "cooling", "Long runtime with weak cooling effect", "System has been cooling for an extended period with little return-air temperature reduction.", raw, derived));
          prev.alerted = true;
        }
      }
    }
  } else {
    if (prev) cycleData.delete(deviceId);
  }

  return alerts;
}

function calculateHealthScore(alerts: AlertData[]): number {
  let score = 100;
  for (const alert of alerts) {
    score -= SEVERITY_PENALTY[alert.severity] ?? 0;
  }
  return Math.max(score, 0);
}

async function maybeUpdateBaselines(
  deviceId: string,
  raw: RawValues,
  derived: DerivedValues,
  alerts: AlertData[]
): Promise<void> {
  const state = derived.operating_state;
  const isActiveHeating = isHeatingState(state);
  if (state !== "cooling" && !isActiveHeating) return;

  const hasHighSeverity = alerts.some((a) => a.severity === "critical" || a.severity === "high");
  if (hasHighSeverity) return;

  if (state === "cooling") {
    await updateBaselineForMode(deviceId, "cooling", derived, raw);
  }

  if (state === "aux_heat") {
    await updateBaselineForMode(deviceId, "aux_heat", derived, raw);
  }

  if (state === "heating" || state === "heatpump_heating") {
    await updateBaselineForMode(deviceId, "heating", derived, raw);
  }
}

async function updateBaselineForMode(
  deviceId: string,
  mode: string,
  derived: DerivedValues,
  raw: RawValues
): Promise<void> {
  const [existing] = await db.select().from(predictiveBaselines).where(and(eq(predictiveBaselines.deviceId, deviceId), eq(predictiveBaselines.mode, mode)));

  if (!existing) {
    const values: Record<string, any> = {
      deviceId,
      mode,
      sampleCount: 1,
    };

    if (mode === "cooling") {
      values.deltaTAirFAvg = derived.cooling_split_f;
      values.deltaTAirFStddev = 0;
      values.suctionLineTempFAvg = raw.suction_line_temp_f;
      values.liquidLineTempFAvg = raw.liquid_line_temp_f;
    } else if (mode === "aux_heat") {
      values.deltaTAirFAvg = derived.delta_t_air_f;
      values.deltaTAirFStddev = 0;
      values.heatStripCurrentAAvg = derived.heat_strip_current_a;
      values.cfmEstHeatModeAvg = derived.cfm_est_heat_mode;
    } else if (mode === "heating") {
      values.deltaTAirFAvg = derived.heating_split_f;
      values.deltaTAirFStddev = 0;
    }

    if (values.deltaTAirFAvg != null) {
      await db.insert(predictiveBaselines).values(values);
    }
    return;
  }

  const n = (existing.sampleCount ?? 0) + 1;
  const updates: Record<string, any> = { sampleCount: n, updatedAt: new Date() };

  const currentValue = mode === "cooling" ? derived.cooling_split_f :
                       mode === "heating" ? derived.heating_split_f :
                       derived.delta_t_air_f;

  if (currentValue != null && existing.deltaTAirFAvg != null) {
    const oldAvg = existing.deltaTAirFAvg;
    const newAvg = oldAvg + (currentValue - oldAvg) / n;
    updates.deltaTAirFAvg = newAvg;
    if (n >= 5) {
      const oldStd = existing.deltaTAirFStddev ?? 0;
      const diff = Math.abs(currentValue - newAvg);
      updates.deltaTAirFStddev = oldStd + (diff - oldStd) / n;
    }
  }

  if (mode === "cooling") {
    if (raw.suction_line_temp_f != null) {
      const oldS = existing.suctionLineTempFAvg;
      if (oldS != null) {
        updates.suctionLineTempFAvg = oldS + (raw.suction_line_temp_f - oldS) / n;
      } else {
        updates.suctionLineTempFAvg = raw.suction_line_temp_f;
      }
    }
    if (raw.liquid_line_temp_f != null) {
      const oldL = existing.liquidLineTempFAvg;
      if (oldL != null) {
        updates.liquidLineTempFAvg = oldL + (raw.liquid_line_temp_f - oldL) / n;
      } else {
        updates.liquidLineTempFAvg = raw.liquid_line_temp_f;
      }
    }
  }

  if (mode === "aux_heat") {
    if (derived.cfm_est_heat_mode != null && existing.cfmEstHeatModeAvg != null) {
      updates.cfmEstHeatModeAvg = existing.cfmEstHeatModeAvg + (derived.cfm_est_heat_mode - existing.cfmEstHeatModeAvg) / n;
    }
    if (existing.heatStripCurrentAAvg != null) {
      updates.heatStripCurrentAAvg = existing.heatStripCurrentAAvg + (derived.heat_strip_current_a - existing.heatStripCurrentAAvg) / n;
    }
  }

  await db.update(predictiveBaselines).set(updates).where(eq(predictiveBaselines.id, existing.id));
}

async function deduplicateAndStoreAlerts(
  deviceId: string,
  customerId: string | null,
  alerts: AlertData[]
): Promise<void> {
  if (alerts.length === 0) return;

  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recent = await db.select({ alertName: predictiveAlerts.alertName })
    .from(predictiveAlerts)
    .where(and(
      eq(predictiveAlerts.deviceId, deviceId),
      eq(predictiveAlerts.resolved, "false"),
      gte(predictiveAlerts.createdAt, oneHourAgo)
    ));

  const recentNames = new Set(recent.map((r) => r.alertName));

  for (const alert of alerts) {
    if (recentNames.has(alert.alert_id)) continue;
    await db.insert(predictiveAlerts).values({
      deviceId,
      customerId,
      severity: alert.severity,
      category: alert.category,
      alertName: alert.alert_id,
      title: alert.title,
      message: alert.message,
      rawValues: alert.raw_values,
      derivedValues: alert.derived_values,
      baselineComparison: alert.baseline_comparison,
      recommendedAction: alert.recommended_action,
    });
    broadcastPredictiveAlert({
      deviceId,
      customerId,
      severity: alert.severity,
      category: alert.category,
      alertName: alert.alert_id,
      title: alert.title,
      message: alert.message,
    });
  }
}

async function logSnapshot(deviceId: string, derived: DerivedValues, alertCount: number): Promise<void> {
  const now = Date.now();
  const last = lastSnapshotTime.get(deviceId) || 0;
  if (now - last < SNAPSHOT_THROTTLE_MS) return;
  lastSnapshotTime.set(deviceId, now);

  await db.insert(predictiveSnapshots).values({
    deviceId,
    systemMode: derived.operating_state,
    deltaTAirF: derived.delta_t_air_f,
    deltaTRateOfChange: derived.delta_t_rate_of_change_f_per_min,
    coolingSplitF: derived.cooling_split_f,
    heatingSplitF: derived.heating_split_f,
    supplyRateOfChange: derived.supply_rate_of_change_f_per_min,
    returnRateOfChange: derived.return_rate_of_change_f_per_min,
    returnAirDewpointF: derived.return_air_dewpoint_f,
    returnAirEnthalpyEst: derived.return_air_enthalpy_est,
    heatStripKwEst: derived.heat_strip_kw_est,
    heatStripBtuEst: derived.heat_strip_btu_est,
    heatStripStageEst: derived.heat_strip_stage_est,
    cfmEstHeatMode: derived.cfm_est_heat_mode,
    suctionReturnDeltaF: derived.suction_line_vs_return_delta_f,
    liquidSupplyDeltaF: derived.liquid_line_vs_supply_delta_f,
    healthScore: derived.health_score,
    activeAlertCount: alertCount,
  });
}

export async function runPredictiveAnalysis(
  deviceId: string,
  pushData: any,
  sensorRoles: Record<string, string> | null,
  equipmentConfig: EquipmentConfig | null,
  customerId: string | null
): Promise<void> {
  const config: EquipmentConfig = equipmentConfig || {};

  if (config.baseline == null) {
    const baselines = await db.select().from(predictiveBaselines).where(eq(predictiveBaselines.deviceId, deviceId));
    if (baselines.length > 0) {
      config.baseline = {};
      for (const b of baselines) {
        const data: Record<string, number> = {};
        if (b.deltaTAirFAvg != null) {
          if (b.mode === "cooling") {
            data.cooling_split_avg_f = b.deltaTAirFAvg;
          } else if (b.mode === "heating") {
            data.heating_split_avg_f = b.deltaTAirFAvg;
          } else {
            data.delta_t_air_f_avg = b.deltaTAirFAvg;
          }
        }
        if (b.deltaTAirFStddev != null) {
          if (b.mode === "cooling") {
            data.cooling_split_stddev_f = b.deltaTAirFStddev;
          } else if (b.mode === "heating") {
            data.heating_split_stddev_f = b.deltaTAirFStddev;
          } else {
            data.delta_t_air_f_stddev = b.deltaTAirFStddev;
          }
        }
        if (b.suctionLineTempFAvg != null) data.suction_line_temp_avg_f = b.suctionLineTempFAvg;
        if (b.liquidLineTempFAvg != null) data.liquid_line_temp_avg_f = b.liquidLineTempFAvg;
        if (b.runtimeToSatisfyAvgMin != null) data.runtime_to_satisfy_avg_min = b.runtimeToSatisfyAvgMin;
        if (b.returnAirRhAvg != null) data.return_air_rh_avg = b.returnAirRhAvg;
        if (b.heatStripCurrentAAvg != null) data.heat_strip_current_a_avg = b.heatStripCurrentAAvg;
        if (b.cfmEstHeatModeAvg != null) data.cfm_est_heat_mode_avg = b.cfmEstHeatModeAvg;
        if (b.mode === "cooling") config.baseline.cooling = data;
        if (b.mode === "aux_heat") config.baseline.aux_heat = data;
        if (b.mode === "heating") config.baseline.heating = data;
      }
    }
  }

  const raw = collectRawValues(pushData, sensorRoles, config);
  const derived = calculateDerivedValues(raw, config, deviceId);

  const alerts: AlertData[] = [];
  alerts.push(...evaluateSensorHealth(raw, derived, deviceId, config));
  alerts.push(...evaluateHardThresholds(raw, derived, config));
  alerts.push(...evaluateBaselineDrift(raw, derived, config));
  alerts.push(...evaluateSuddenChange(raw, derived, deviceId, config));
  alerts.push(...evaluateRuntimeEffects(raw, derived, deviceId));

  const isShortCycling = trackShortCycling(deviceId, derived.operating_state);
  if (isShortCycling) {
    alerts.push(buildAlert("short_cycling_detected", "high", "compressor", "Short cycling detected", "System is cycling on and off frequently, which stresses the compressor and reduces efficiency.", raw, derived));
  }

  const healthScore = calculateHealthScore(alerts);
  derived.health_score = healthScore;

  await db.update(shellyDevices).set({ healthScore }).where(eq(shellyDevices.id, deviceId));
  await deduplicateAndStoreAlerts(deviceId, customerId, alerts);
  await logSnapshot(deviceId, derived, alerts.length);
  await maybeUpdateBaselines(deviceId, raw, derived, alerts).catch((err) => {
    console.error(`[predictive] baseline update error for ${deviceId}:`, err.message);
  });
}
