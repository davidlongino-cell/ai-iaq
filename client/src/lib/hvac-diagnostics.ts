import type { Reading } from "@shared/schema";
import {
  calcDewPoint,
  calcWetBulb,
  calcEnthalpy,
  calcHumidityRatio,
  calcSpecificVolume,
  getSatTemp,
  calculateSuperheat,
  calculateSubcooling,
  PT_TABLES,
  SUPPORTED_REFRIGERANTS,
} from "@shared/hvac-calculations";
export {
  calcDewPoint,
  calcWetBulb,
  calcEnthalpy,
  calcHumidityRatio,
  calcSpecificVolume,
  getSatTemp,
  calculateSuperheat,
  calculateSubcooling,
  PT_TABLES,
  SUPPORTED_REFRIGERANTS,
};

export interface DiagnosticCheck {
  category: string;
  parameter: string;
  value: number | null;
  unit: string;
  status: "pass" | "warning" | "fail" | "info";
  targetMin: number | null;
  targetMax: number | null;
  message: string;
  severity: "info" | "warning" | "critical";
}

export interface PerformanceCalcs {
  nominalCapacityBtu: number | null;
  nominalCapacityTons: number | null;
  tempSplitTarget: number | null;
  tempSplitActual: number | null;
  fanEfficacy: number | null;
  totalPower: number | null;
  eer: number | null;
  approxSeer: number | null;
  sensibleHeatRatio: number | null;
  filterFaceVelocity: number | null;
}

export function calculateCompressionRatio(highPressure: number, lowPressure: number, atmosphericPressure: number = 14.696): number {
  const highAbsolute = highPressure + atmosphericPressure;
  const lowAbsolute = lowPressure + atmosphericPressure;
  if (lowAbsolute <= 0) return 0;
  return Math.round((highAbsolute / lowAbsolute) * 10) / 10;
}

export function calculateTempSplitTarget(
  returnTemp: number,
  returnRh: number | null,
  outdoorTemp: number
): number {
  const baseTarget = 20;
  const outdoorAdjust = (outdoorTemp - 80) * 0.1;
  const humidityAdjust = returnRh != null ? (returnRh - 50) * 0.05 : 0;
  return Math.round((baseTarget - outdoorAdjust + humidityAdjust) * 10) / 10;
}

export function calculateAirflow(
  nominalTonnage: number,
  cfmPerTon: number = 400
): number {
  return Math.round(nominalTonnage * cfmPerTon);
}

export function calculatePerformance(
  reading: Partial<Reading>,
  nominalTonnage: number | null,
  nominalAirflow: number | null
): PerformanceCalcs {
  const tons = nominalTonnage || 3;
  const btu = tons * 12000;
  const cfmPerTon = nominalAirflow || 400;

  let tempSplitTarget: number | null = null;
  let tempSplitActual: number | null = null;

  if (reading.returnTemp != null && reading.outdoorAirTemp != null) {
    tempSplitTarget = calculateTempSplitTarget(
      reading.returnTemp,
      reading.returnRh ?? null,
      reading.outdoorAirTemp
    );
  }
  if (reading.returnTemp != null && reading.supplyTemp != null) {
    tempSplitActual = Math.round((reading.returnTemp - reading.supplyTemp) * 10) / 10;
  }

  let totalPower: number | null = null;
  const condenserPower = reading.condenserPower ?? (
    reading.condenserVoltage && reading.condenserAmperage && reading.condenserPowerFactor
      ? reading.condenserVoltage * reading.condenserAmperage * reading.condenserPowerFactor
      : null
  );
  const ahuPower = reading.ahuPower ?? (
    reading.ahuVoltage && reading.ahuAmperage && reading.ahuPowerFactor
      ? reading.ahuVoltage * reading.ahuAmperage * reading.ahuPowerFactor
      : null
  );
  if (condenserPower != null || ahuPower != null) {
    totalPower = (condenserPower || 0) + (ahuPower || 0);
  }

  let eer: number | null = null;
  if (totalPower != null && totalPower > 0) {
    eer = Math.round((btu / totalPower) * 10) / 10;
  }

  return {
    nominalCapacityBtu: btu,
    nominalCapacityTons: tons,
    tempSplitTarget,
    tempSplitActual,
    fanEfficacy: null,
    totalPower: totalPower ? Math.round(totalPower) : null,
    eer,
    approxSeer: eer ? Math.round(eer * 1.12 * 10) / 10 : null,
    sensibleHeatRatio: null,
    filterFaceVelocity: null,
  };
}

export function runDiagnostics(
  reading: Partial<Reading>,
  refrigerant: string,
  systemType: string,
  nominalTonnage: number | null,
  nominalAirflow: number | null,
  meteringDevice: string | null
): DiagnosticCheck[] {
  const checks: DiagnosticCheck[] = [];
  const isTXV = meteringDevice === "TXV" || meteringDevice === "EEV";

  if (reading.lowPressure != null && reading.suctionLineTemp != null) {
    const sh = calculateSuperheat(reading.lowPressure, reading.suctionLineTemp, refrigerant);
    if (sh !== null) {
      let status: DiagnosticCheck["status"] = "pass";
      let message = "Superheat is within normal range";
      let severity: DiagnosticCheck["severity"] = "info";
      const targetMin = isTXV ? 5 : 8;
      const targetMax = isTXV ? 15 : 20;
      if (sh < 3) {
        status = "fail"; severity = "critical";
        message = "Superheat dangerously low - risk of liquid slugging compressor. Check for overcharge or metering device failure.";
      } else if (sh < targetMin) {
        status = "warning"; severity = "warning";
        message = "Superheat slightly low - monitor for potential overcharge.";
      } else if (sh > targetMax + 5) {
        status = "fail"; severity = "critical";
        message = "Superheat too high - possible undercharge, restriction, or metering device issue.";
      } else if (sh > targetMax) {
        status = "warning"; severity = "warning";
        message = "Superheat slightly high - check charge and airflow.";
      }
      checks.push({ category: "Refrigerant Charge", parameter: "Superheat", value: sh, unit: "°F", status, targetMin, targetMax, message, severity });
    }
    const satTemp = getSatTemp(reading.lowPressure, refrigerant);
    if (satTemp !== null) {
      checks.push({
        category: "Refrigerant Charge", parameter: "Low Side Saturation Temp",
        value: satTemp, unit: "°F", status: "info", targetMin: null, targetMax: null,
        message: `Low pressure ${reading.lowPressure} PSIG = ${satTemp}°F saturation`, severity: "info"
      });
    }
  }

  if (reading.highPressure != null && reading.liquidLineTemp != null) {
    const sc = calculateSubcooling(reading.highPressure, reading.liquidLineTemp, refrigerant);
    if (sc !== null) {
      let status: DiagnosticCheck["status"] = "pass";
      let message = "Subcooling is within normal range";
      let severity: DiagnosticCheck["severity"] = "info";
      if (sc < 3) {
        status = "fail"; severity = "critical";
        message = "Subcooling too low - possible undercharge or condenser restriction.";
      } else if (sc < 5) {
        status = "warning"; severity = "warning";
        message = "Subcooling slightly low.";
      } else if (sc > 18) {
        status = "fail"; severity = "critical";
        message = "Subcooling too high - possible overcharge or liquid line restriction.";
      } else if (sc > 14) {
        status = "warning"; severity = "warning";
        message = "Subcooling slightly high.";
      }
      checks.push({ category: "Refrigerant Charge", parameter: "Subcooling", value: sc, unit: "°F", status, targetMin: 5, targetMax: 14, message, severity });
    }
    const satTemp = getSatTemp(reading.highPressure, refrigerant);
    if (satTemp !== null) {
      checks.push({
        category: "Refrigerant Charge", parameter: "High Side Saturation Temp",
        value: satTemp, unit: "°F", status: "info", targetMin: null, targetMax: null,
        message: `High pressure ${reading.highPressure} PSIG = ${satTemp}°F saturation`, severity: "info"
      });
    }
  }

  if (reading.lowPressure != null && reading.highPressure != null) {
    const cr = calculateCompressionRatio(reading.highPressure, reading.lowPressure, reading.atmosphericPressure ?? 14.696);
    let status: DiagnosticCheck["status"] = "pass";
    let message = "Compression ratio is within normal range";
    let severity: DiagnosticCheck["severity"] = "info";
    if (cr > 4.0) {
      status = "fail"; severity = "critical";
      message = "Compression ratio too high - excessive compressor stress.";
    } else if (cr > 3.5) {
      status = "warning"; severity = "warning";
      message = "Compression ratio elevated - monitor closely.";
    } else if (cr < 1.5) {
      status = "warning"; severity = "warning";
      message = "Compression ratio very low - check system operation.";
    }
    checks.push({ category: "Compressor", parameter: "Compression Ratio", value: cr, unit: ":1", status, targetMin: 2.0, targetMax: 3.5, message, severity });
  }

  if (reading.returnTemp != null && reading.supplyTemp != null) {
    const dt = Math.round((reading.returnTemp - reading.supplyTemp) * 10) / 10;
    let targetSplit: number | null = null;
    if (reading.outdoorAirTemp != null) {
      targetSplit = calculateTempSplitTarget(reading.returnTemp, reading.returnRh ?? null, reading.outdoorAirTemp);
    }
    const targetMin = 14;
    const targetMax = 22;
    let status: DiagnosticCheck["status"] = "pass";
    let message = "Temperature split is within normal range";
    let severity: DiagnosticCheck["severity"] = "info";
    if (dt < targetMin) {
      status = "fail"; severity = "critical";
      message = "Temperature split too low - check airflow, refrigerant charge, or coil condition.";
    } else if (dt > targetMax) {
      status = "fail"; severity = "critical";
      message = "Temperature split too high - possible low airflow or dirty filter.";
    } else if (dt < 16 || dt > 20) {
      status = "warning"; severity = "warning";
      message = dt < 16 ? "Temperature split slightly low." : "Temperature split slightly high.";
    }
    checks.push({
      category: "Air Distribution",
      parameter: "Temperature Split",
      value: dt, unit: "°F", status, targetMin, targetMax,
      message: targetSplit != null ? `${message} Target: ${targetSplit}°F` : message,
      severity
    });
  }

  if (reading.totalExternalStaticPressure != null) {
    const sp = reading.totalExternalStaticPressure;
    let status: DiagnosticCheck["status"] = "pass";
    let message = "Static pressure is within normal range";
    let severity: DiagnosticCheck["severity"] = "info";
    if (sp > 0.8) {
      status = "fail"; severity = "critical";
      message = "Static pressure too high - check for restrictions, dirty filter, or undersized ductwork.";
    } else if (sp > 0.5) {
      status = "warning"; severity = "warning";
      message = "Static pressure elevated.";
    } else if (sp < 0.1) {
      status = "warning"; severity = "warning";
      message = "Static pressure very low - possible duct leak.";
    }
    checks.push({ category: "Air Distribution", parameter: "Total External Static Pressure", value: sp, unit: "inH2O", status, targetMin: 0.2, targetMax: 0.5, message, severity });
  }

  if (reading.dischargeLineTemp != null) {
    let status: DiagnosticCheck["status"] = "pass";
    let message = "Discharge temperature is normal";
    let severity: DiagnosticCheck["severity"] = "info";
    if (reading.dischargeLineTemp > 250) {
      status = "fail"; severity = "critical";
      message = "Discharge temperature dangerously high - immediate attention needed.";
    } else if (reading.dischargeLineTemp > 225) {
      status = "warning"; severity = "warning";
      message = "Discharge temperature elevated - monitor closely.";
    }
    checks.push({ category: "Compressor", parameter: "Discharge Line Temp", value: reading.dischargeLineTemp, unit: "°F", status, targetMin: 140, targetMax: 225, message, severity });
  }

  if (reading.condenserVoltage != null) {
    let status: DiagnosticCheck["status"] = "pass";
    let message = "Condenser voltage in range";
    let severity: DiagnosticCheck["severity"] = "info";
    if (reading.condenserVoltage < 207 || reading.condenserVoltage > 253) {
      status = "fail"; severity = "critical";
      message = "Voltage out of utilization range (207-253V for 230V nominal).";
    } else if (reading.condenserVoltage < 215 || reading.condenserVoltage > 245) {
      status = "warning"; severity = "warning";
      message = "Voltage approaching limits.";
    }
    checks.push({ category: "Electrical System", parameter: "Condenser Voltage", value: reading.condenserVoltage, unit: "V", status, targetMin: 207, targetMax: 253, message, severity });
  }

  if (reading.ahuVoltage != null) {
    let status: DiagnosticCheck["status"] = "pass";
    let message = "AHU voltage in range";
    let severity: DiagnosticCheck["severity"] = "info";
    if (reading.ahuVoltage < 108 && reading.ahuVoltage > 10) {
      status = "fail"; severity = "critical";
      message = "AHU voltage too low.";
    } else if (reading.ahuVoltage > 132) {
      status = "fail"; severity = "critical";
      message = "AHU voltage too high.";
    }
    checks.push({ category: "Electrical System", parameter: "AHU Voltage", value: reading.ahuVoltage, unit: "V", status, targetMin: 108, targetMax: 132, message, severity });
  }

  if (reading.outdoorAirTemp != null) {
    checks.push({ category: "Environment", parameter: "Outdoor Air Temp", value: reading.outdoorAirTemp, unit: "°F", status: "info", targetMin: null, targetMax: null, message: `Outdoor temperature: ${reading.outdoorAirTemp}°F`, severity: "info" });
  }

  if (reading.airflowEstimated != null) {
    const tons = nominalTonnage || 3;
    const cfmPerTon = reading.airflowEstimated / tons;
    let status: DiagnosticCheck["status"] = "pass";
    let message = `Airflow: ${reading.airflowEstimated} CFM (${Math.round(cfmPerTon)} CFM/ton)`;
    let severity: DiagnosticCheck["severity"] = "info";
    if (cfmPerTon < 300) {
      status = "fail"; severity = "critical";
      message = `Low airflow: ${Math.round(cfmPerTon)} CFM/ton. Target 350-400 CFM/ton.`;
    } else if (cfmPerTon < 350) {
      status = "warning"; severity = "warning";
      message = `Airflow slightly low: ${Math.round(cfmPerTon)} CFM/ton.`;
    } else if (cfmPerTon > 500) {
      status = "warning"; severity = "warning";
      message = `Airflow high: ${Math.round(cfmPerTon)} CFM/ton. May reduce dehumidification.`;
    }
    checks.push({ category: "Air Distribution", parameter: "Estimated Airflow", value: reading.airflowEstimated, unit: "SCFM", status, targetMin: 350 * tons, targetMax: 400 * tons, message, severity });
  }

  return checks;
}

export interface PotentialCause {
  cause: string;
  action: string;
}

export function getPotentialCauses(check: DiagnosticCheck, allChecks: DiagnosticCheck[]): PotentialCause[] {
  if (check.status === "pass" || check.status === "info") return [];
  const causes: PotentialCause[] = [];
  const get = (param: string) => allChecks.find(c => c.parameter === param);
  const sh = get("Superheat");
  const sc = get("Subcooling");

  switch (check.parameter) {
    case "Superheat":
      if (check.value !== null && check.value > (check.targetMax ?? 20)) {
        if (sc && sc.value !== null && sc.value < (sc.targetMin ?? 5)) {
          causes.push({ cause: "Low refrigerant charge (undercharged)", action: "Perform leak search on all brazed joints, service valves, and evaporator coil. Weigh in refrigerant per manufacturer specs." });
        }
        causes.push(
          { cause: "Metering device restriction or failure", action: "Check for icing at the metering device inlet. On piston systems, verify correct orifice size. On TXV, check sensing bulb contact and insulation." },
          { cause: "Restricted or plugged liquid line filter-drier", action: "Measure temperature drop across filter-drier — more than 2°F indicates restriction. Replace if needed." },
          { cause: "Low evaporator airflow", action: "Check air filter, evaporator coil cleanliness, blower speed, ductwork for restrictions, and return grille sizing." },
          { cause: "Kinked or restricted liquid line", action: "Inspect liquid line for kinks, dents, or crushed sections between condenser and metering device." },
        );
      } else if (check.value !== null && check.value < (check.targetMin ?? 5)) {
        causes.push(
          { cause: "System overcharged", action: "Recover excess refrigerant and weigh charge to manufacturer specifications." },
          { cause: "TXV sensing bulb issue", action: "Verify sensing bulb has good thermal contact at 4 or 8 o'clock position on suction line and is properly insulated." },
          { cause: "Metering device stuck open / overfeeding", action: "On TXV systems, check for stuck-open valve or incorrect superheat setting. On piston systems, verify piston size matches unit." },
          { cause: "Excessive evaporator airflow", action: "Check blower speed setting — may be set too high for cooling mode." },
        );
      }
      break;

    case "Subcooling":
      if (check.value !== null && check.value > (check.targetMax ?? 14)) {
        causes.push(
          { cause: "System overcharged with refrigerant", action: "Recover excess refrigerant and weigh charge to manufacturer specifications." },
          { cause: "Liquid line restriction (filter-drier, kinked line)", action: "Check temperature drop across filter-drier. Inspect liquid line for kinks or damage." },
          { cause: "Non-condensable gas (air) in the system", action: "Recover refrigerant, pull deep vacuum (below 500 microns), and recharge." },
          { cause: "Condenser fan running too fast or overcooling", action: "Verify condenser fan motor speed and CFM match manufacturer specs." },
        );
      } else if (check.value !== null && check.value < (check.targetMin ?? 5)) {
        if (sh && sh.value !== null && sh.value > (sh.targetMax ?? 20)) {
          causes.push({ cause: "Low refrigerant charge (undercharged)", action: "Perform leak search and weigh in refrigerant to manufacturer specs." });
        }
        causes.push(
          { cause: "Dirty or restricted condenser coil", action: "Wash condenser coil with approved coil cleaner. Remove debris, vegetation, and obstructions within 2 feet." },
          { cause: "Condenser fan motor failure or low speed", action: "Verify fan motor operation, correct rotation, and proper CFM. Check capacitor." },
          { cause: "High ambient temperature reducing condenser performance", action: "On days above 95°F, reduced subcooling may be expected. Recheck on a cooler day." },
          { cause: "Refrigerant leak", action: "Perform electronic leak detection on all brazed joints, Schrader valves, and the evaporator coil." },
        );
      }
      break;

    case "Compression Ratio":
      if (check.value !== null && check.value > (check.targetMax ?? 3.5)) {
        causes.push(
          { cause: "Dirty or blocked condenser coil (high head pressure)", action: "Clean condenser coil and ensure adequate airflow clearance around the unit." },
          { cause: "Condenser fan not operating properly", action: "Check fan motor, capacitor, blade condition, and correct rotation direction." },
          { cause: "Low evaporator airflow (low suction pressure)", action: "Check air filter, evaporator coil, blower operation, and ductwork." },
          { cause: "Low refrigerant charge", action: "Check charge level — low charge drops suction pressure and increases compression ratio." },
          { cause: "Non-condensable gas in the system", action: "Recover, evacuate below 500 microns, and recharge." },
        );
      } else if (check.value !== null && check.value < (check.targetMin ?? 2.0)) {
        causes.push(
          { cause: "Compressor valve failure or weak compressor", action: "Check compressor amperage vs RLA. Perform a pump-down test to verify valve integrity." },
          { cause: "Metering device stuck open", action: "Inspect TXV or check piston for wear/damage." },
        );
      }
      break;

    case "Temperature Split":
      if (check.value !== null && check.value > (check.targetMax ?? 22)) {
        causes.push(
          { cause: "Dirty or clogged air filter", action: "Replace air filter. Use appropriate MERV rating (8-11 for residential)." },
          { cause: "Dirty or iced evaporator coil", action: "Inspect and clean evaporator coil. If iced, check charge and airflow." },
          { cause: "Blower motor speed set too low", action: "Verify blower is on correct speed tap for cooling mode. Check capacitor if PSC motor." },
          { cause: "Restricted ductwork or closed registers", action: "Check for crushed flex duct, closed dampers, blocked supply registers, and undersized return grille." },
          { cause: "Dirty blower wheel", action: "Inspect blower wheel for buildup — even a thin layer significantly reduces airflow." },
        );
      } else if (check.value !== null && check.value < (check.targetMin ?? 14)) {
        causes.push(
          { cause: "Low refrigerant charge", action: "Check superheat and subcooling to confirm. Perform leak search if needed." },
          { cause: "Blower speed set too high for cooling", action: "Reduce blower speed to achieve 350-400 CFM per ton." },
          { cause: "Dirty condenser reducing system capacity", action: "Clean condenser coil and verify fan operation." },
          { cause: "Compressor not running at full capacity", action: "Check compressor amperage vs RLA. Verify start/run capacitors. Check for scroll compressor unloading." },
          { cause: "Duct leakage bringing in unconditioned air", action: "Inspect ductwork for disconnected joints especially in unconditioned spaces." },
        );
      }
      break;

    case "Total External Static Pressure":
      if (check.value !== null && check.value > (check.targetMax ?? 0.5)) {
        causes.push(
          { cause: "Dirty or restrictive air filter", action: "Replace filter. Consider upgrading to an appropriate MERV rating that balances filtration and airflow." },
          { cause: "Undersized ductwork", action: "Measure individual supply and return static to isolate restriction. Design for ≤0.08 inH₂O per 100 ft." },
          { cause: "Closed dampers or blocked registers", action: "Check all supply registers and zone dampers are open." },
          { cause: "Undersized return air grille", action: "Return grille should be sized for ≤0.03 inH₂O per 100 CFM. Add return if needed." },
          { cause: "Collapsed or disconnected flex duct", action: "Inspect flex duct runs for kinks, sags, or compression. Support every 4 feet." },
        );
      } else if (check.value !== null && check.value < 0.1) {
        causes.push(
          { cause: "Significant duct leakage", action: "Inspect ductwork for disconnected joints, especially in unconditioned spaces. Perform duct blaster test." },
          { cause: "Disconnected duct run", action: "Trace all supply and return runs. Check attic, crawlspace, and wall cavities." },
          { cause: "Static pressure probe placement issue", action: "Verify probes are in correct locations per ACCA standards." },
        );
      }
      break;

    case "Discharge Line Temp":
      if (check.value !== null && check.value > (check.targetMax ?? 225)) {
        causes.push(
          { cause: "High superheat (undercharge or restricted metering)", action: "Check superheat — high suction superheat is the most common cause of high discharge temps." },
          { cause: "Dirty condenser coil (poor heat rejection)", action: "Clean condenser coil and verify fan operation. Clear obstructions." },
          { cause: "High compression ratio", action: "Address the root cause of high compression ratio (see compression ratio diagnostics)." },
          { cause: "Non-condensable gas in the system", action: "Recover, evacuate below 500 microns, and recharge." },
          { cause: "Compressor valve wear", action: "Aging compressor valves can cause high discharge temps. Check amperage and perform pump-down test." },
        );
      }
      break;

    case "Condenser Voltage":
      if (check.value !== null && check.value < 215) {
        causes.push(
          { cause: "Undersized wire gauge for circuit length", action: "Verify wire gauge meets NEC requirements for the circuit distance and amperage." },
          { cause: "Loose connections at disconnect or contactor", action: "Tighten all connections. Check for signs of arcing or heat damage." },
          { cause: "Utility supply voltage low", action: "Measure voltage at the main panel. Contact utility if consistently below 230V." },
          { cause: "Shared circuit with high-draw loads", action: "Verify condenser has a dedicated circuit per manufacturer requirements." },
        );
      } else if (check.value !== null && check.value > 245) {
        causes.push(
          { cause: "Utility supply voltage high", action: "Measure at main panel. Contact utility if consistently above 250V." },
          { cause: "Transformer tap settings incorrect", action: "Check and adjust transformer tap settings if applicable." },
        );
      }
      break;

    case "AHU Voltage":
      if (check.value !== null && check.value < 108) {
        causes.push(
          { cause: "Undersized wire gauge or long circuit run", action: "Verify wire gauge meets NEC requirements for the circuit distance." },
          { cause: "Loose wiring connections", action: "Check connections at panel, junction boxes, and air handler terminals." },
          { cause: "Utility supply voltage issue", action: "Measure voltage at the main panel under load conditions." },
        );
      } else if (check.value !== null && check.value > 132) {
        causes.push(
          { cause: "Utility supply voltage high", action: "Check main panel voltage. Contact utility if excessive." },
          { cause: "Incorrect transformer tap", action: "Verify transformer is on correct tap for actual supply voltage." },
        );
      }
      break;

    case "Estimated Airflow": {
      const tons = check.targetMin != null ? check.targetMin / 350 : 3;
      const cfmPerTon = check.value != null ? check.value / tons : null;
      if (cfmPerTon != null && cfmPerTon < 350) {
        causes.push(
          { cause: "Dirty or restrictive air filter", action: "Replace filter. Standard 1\" filters should be changed monthly during peak season." },
          { cause: "Dirty evaporator coil", action: "Inspect and clean evaporator coil with approved coil cleaner." },
          { cause: "Blower motor on wrong speed tap", action: "Verify blower is on correct cooling speed per manufacturer wiring diagram." },
          { cause: "Ductwork undersized or restricted", action: "Check total external static pressure. Design for ≤0.08 inH₂O per 100 ft equivalent length." },
          { cause: "Weak blower motor or bad capacitor", action: "Check motor amperage and capacitor with a meter. Replace if out of spec." },
        );
      } else if (cfmPerTon != null && cfmPerTon > 500) {
        causes.push(
          { cause: "Blower speed set too high", action: "Reduce blower speed to achieve 350-400 CFM per ton for proper dehumidification." },
          { cause: "Ductwork modifications increased airflow", action: "Rebalance system or adjust blower speed after duct modifications." },
        );
      }
      break;
    }
  }

  return causes;
}

export function getOverallStatus(checks: DiagnosticCheck[]): "pass" | "warning" | "fail" {
  if (checks.some((c) => c.status === "fail")) return "fail";
  if (checks.some((c) => c.status === "warning")) return "warning";
  return "pass";
}

export interface HvacRecommendation {
  priority: "critical" | "high" | "medium" | "low";
  category: string;
  title: string;
  detail: string;
  rootCause: string;
}

export function generateRecommendations(checks: DiagnosticCheck[]): string[] {
  const structured = generateStructuredRecommendations(checks);
  return structured.map(r => r.detail);
}

export function generateStructuredRecommendations(checks: DiagnosticCheck[]): HvacRecommendation[] {
  const recs: HvacRecommendation[] = [];
  const get = (param: string) => checks.find(c => c.parameter === param);

  const sh = get("Superheat");
  const sc = get("Subcooling");
  const cr = get("Compression Ratio");
  const dt = get("Temperature Split");
  const esp = get("Total External Static Pressure");
  const dlt = get("Discharge Line Temp");
  const cv = get("Condenser Voltage");
  const av = get("AHU Voltage");
  const af = get("Estimated Airflow");

  const shVal = sh?.value ?? null;
  const scVal = sc?.value ?? null;
  const crVal = cr?.value ?? null;
  const dtVal = dt?.value ?? null;
  const espVal = esp?.value ?? null;
  const dltVal = dlt?.value ?? null;
  const afVal = af?.value ?? null;

  const shHigh = sh && (sh.status === "fail" || sh.status === "warning") && shVal !== null && shVal > 15;
  const shLow = sh && (sh.status === "fail" || sh.status === "warning") && shVal !== null && shVal < 5;
  const scHigh = sc && (sc.status === "fail" || sc.status === "warning") && scVal !== null && scVal > 14;
  const scLow = sc && (sc.status === "fail" || sc.status === "warning") && scVal !== null && scVal < 5;
  const crHigh = cr && (cr.status === "fail" || cr.status === "warning") && crVal !== null && crVal > 3.5;
  const espHigh = esp && (esp.status === "fail" || esp.status === "warning") && espVal !== null && espVal > 0.5;
  const dtLow = dt && (dt.status === "fail" || dt.status === "warning") && dtVal !== null && dtVal < 14;
  const dtHigh = dt && (dt.status === "fail" || dt.status === "warning") && dtVal !== null && dtVal > 22;
  const dltHigh = dlt && (dlt.status === "fail" || dlt.status === "warning") && dltVal !== null && dltVal > 225;
  const afLow = af && (af.status === "fail" || af.status === "warning") && afVal !== null;

  if (shHigh && scLow) {
    recs.push({
      priority: "critical", category: "Refrigerant Charge",
      title: "System Undercharged",
      detail: `High superheat (${shVal}°F) combined with low subcooling (${scVal}°F) is a classic indicator of insufficient refrigerant charge. Perform a leak search on all brazed joints, service valves, and the evaporator coil. If no leaks are found, weigh in refrigerant per manufacturer specifications.`,
      rootCause: "Insufficient refrigerant in the system reduces both evaporator flooding and liquid in the condenser."
    });
  } else if (shLow && scHigh) {
    recs.push({
      priority: "critical", category: "Refrigerant Charge",
      title: "System Overcharged",
      detail: `Low superheat (${shVal}°F) and high subcooling (${scVal}°F) indicate excessive refrigerant charge. Risk of liquid slugging the compressor. Recover excess refrigerant and weigh charge to manufacturer specs. If a TXV system, also verify the TXV sensing bulb is properly insulated and mounted at 4 or 8 o'clock on the suction line.`,
      rootCause: "Excess refrigerant floods the evaporator and backs up liquid in the condenser."
    });
  } else if (shHigh && !scLow) {
    if (espHigh || afLow) {
      recs.push({
        priority: "critical", category: "Airflow",
        title: "Low Evaporator Airflow Causing High Superheat",
        detail: `High superheat (${shVal}°F) with ${espHigh ? `elevated static pressure (${espVal} inH₂O)` : "low airflow"} suggests restricted airflow across the evaporator is the root cause rather than charge. Check: dirty/restrictive air filter, dirty evaporator coil, closed/blocked supply registers, undersized return grille, collapsed flex duct, or blower running at incorrect speed. Correct airflow first, then reassess superheat.`,
        rootCause: "Reduced airflow means less heat transfer to the refrigerant, starving the evaporator and raising superheat."
      });
    } else {
      recs.push({
        priority: "high", category: "Refrigerant Charge",
        title: "Elevated Superheat",
        detail: `Superheat reading of ${shVal}°F is above the target range. Possible causes: low refrigerant charge, metering device restriction (check for icing at the metering device inlet), or a partially blocked liquid line filter-drier. On piston systems, verify correct piston orifice size for the outdoor unit tonnage and refrigerant type.`,
        rootCause: "Insufficient refrigerant flow through the metering device relative to the heat load."
      });
    }
  } else if (shLow && !scHigh) {
    recs.push({
      priority: "high", category: "Refrigerant Charge",
      title: "Low Superheat - Compressor Flood Risk",
      detail: `Superheat of ${shVal}°F risks liquid refrigerant reaching the compressor. On TXV systems: check that the sensing bulb has good thermal contact with the suction line and is properly insulated. On piston systems: verify correct piston size, check for overcharge, and confirm airflow is not excessive. Monitor compressor amperage for signs of liquid slugging.`,
      rootCause: "Too much refrigerant boiling in the evaporator, often from metering device overfeeding or excessive airflow."
    });
  }

  if (scHigh && !shLow) {
    recs.push({
      priority: "high", category: "Refrigerant Charge",
      title: "High Subcooling - Possible Liquid Line Restriction",
      detail: `Subcooling of ${scVal}°F exceeds the target range. If superheat is also high, the system is likely undercharged with a liquid line restriction. Check the filter-drier for a temperature drop across it (more than 2°F indicates restriction). Also check for kinked liquid line, closed service valve, or a non-condensable gas (air) in the system. If the system was recently overcharged, recover to manufacturer specs.`,
      rootCause: "Liquid refrigerant is being backed up in the condenser, either from restriction downstream or excess charge."
    });
  } else if (scLow && !shHigh) {
    recs.push({
      priority: "high", category: "Condenser",
      title: "Low Subcooling - Condenser Issue",
      detail: `Subcooling of ${scVal}°F is below target. Check condenser for: dirty coils (wash if needed), restricted airflow (debris, vegetation within 2 feet), condenser fan motor running at correct speed, and correct fan rotation. On hot days above 95°F, reduced subcooling may be partially due to high ambient. Also verify refrigerant charge level.`,
      rootCause: "Insufficient heat rejection at the condenser allows refrigerant to leave without adequate liquid subcooling."
    });
  }

  if (crHigh) {
    recs.push({
      priority: "high", category: "Compressor",
      title: "Excessive Compression Ratio",
      detail: `Compression ratio of ${crVal}:1 exceeds normal range (2.0-3.5:1). This increases compressor wear, reduces efficiency, and elevates discharge temperatures. Check: condenser coil cleanliness, condenser fan operation, adequate airflow clearance around the unit, and evaporator airflow. High compression ratios reduce compressor oil viscosity and can lead to premature failure.`,
      rootCause: "Large pressure differential between suction and discharge, typically from poor heat rejection or low suction pressure."
    });
  }

  if (dltHigh) {
    const additionalContext = crHigh
      ? " The high compression ratio is likely contributing to elevated discharge temperatures."
      : "";
    recs.push({
      priority: "critical", category: "Compressor",
      title: "High Discharge Temperature",
      detail: `Discharge line temperature of ${dltVal}°F exceeds safe limits. ${dltVal! > 250 ? "IMMEDIATE ACTION REQUIRED - risk of compressor oil breakdown and thermal damage." : "Monitor closely."} Check: low superheat causing liquid slugging (no), high superheat from undercharge or restricted airflow, dirty condenser, failed condenser fan, non-condensables in system, or compressor valve wear.${additionalContext} Discharge temps above 225°F accelerate oil carbonization and reduce compressor lifespan.`,
      rootCause: "Heat of compression plus superheat exceeds the condenser's ability to reject heat."
    });
  }

  if (dtHigh) {
    recs.push({
      priority: "high", category: "Air Distribution",
      title: "Temperature Split Too High",
      detail: `Temperature split of ${dtVal}°F exceeds the normal 14-22°F range, indicating insufficient airflow across the evaporator coil. Check: dirty air filter, dirty or iced evaporator coil, blower motor speed setting (should be on correct tap for cooling), blower wheel buildup, closed or blocked supply registers, crushed flex duct, and return grille sizing. ${espHigh ? `The elevated static pressure (${espVal} inH₂O) confirms airflow restriction.` : "Measure total external static pressure to confirm."}`,
      rootCause: "Low airflow causes the air to stay in contact with the coil longer, creating an excessive temperature drop."
    });
  } else if (dtLow) {
    const chargeProblem = shHigh ? " The elevated superheat suggests a charge issue may be contributing." : "";
    recs.push({
      priority: "high", category: "Air Distribution",
      title: "Temperature Split Too Low",
      detail: `Temperature split of ${dtVal}°F is below the normal 14-22°F range, indicating reduced cooling capacity. Possible causes: low refrigerant charge, excessive airflow (blower set too high), dirty condenser reducing system capacity, or compressor not running at full capacity.${chargeProblem} On multi-speed systems, verify the blower is set to the correct cooling speed tap.`,
      rootCause: "The system is not removing enough heat from the air passing over the evaporator."
    });
  }

  if (espHigh && !dtHigh) {
    recs.push({
      priority: "high", category: "Air Distribution",
      title: "High Static Pressure",
      detail: `Total external static pressure of ${espVal} inH₂O exceeds the recommended 0.5 inH₂O maximum. This reduces airflow and system efficiency. Check: dirty/restrictive air filter (upgrade to appropriate MERV rating), undersized ductwork, excessive duct length or fittings, closed dampers, and undersized return grille. Consider measuring individual supply and return static to isolate the restriction. Ductwork should be designed for no more than 0.08 inH₂O per 100 ft of equivalent length.`,
      rootCause: "Airflow restriction in the duct system forces the blower to work against excessive resistance."
    });
  }

  if (espVal !== null && espVal < 0.1 && esp?.status !== "pass") {
    recs.push({
      priority: "medium", category: "Air Distribution",
      title: "Very Low Static Pressure - Possible Duct Leak",
      detail: `Total external static pressure of ${espVal} inH₂O is unusually low. This often indicates significant duct leakage, a disconnected duct run, or the static pressure probe placement needs adjustment. Inspect ductwork for disconnected joints, especially in unconditioned spaces (attic, crawlspace). Duct leakage testing (duct blaster) is recommended. Typical duct leakage rates are 25-40% in older systems.`,
      rootCause: "Air is escaping the duct system before reaching the conditioned space."
    });
  }

  if (cv && (cv.status === "fail" || cv.status === "warning") && cv.value !== null) {
    const v = cv.value;
    const low = v < 215;
    recs.push({
      priority: v < 207 || v > 253 ? "critical" : "medium",
      category: "Electrical",
      title: `Condenser Voltage ${low ? "Low" : "High"}`,
      detail: `Condenser voltage of ${v}V is ${low ? "below" : "above"} the acceptable ±10% range for 230V nominal (207-253V). ${low ? "Low voltage increases amperage draw, causes motor overheating, and can damage the compressor. Check: wire gauge adequate for the circuit length, loose connections at the disconnect or contactor, utility supply voltage, and shared circuits with other high-draw loads." : "High voltage can damage capacitors and control boards. Check: utility supply, transformer taps, and main panel voltage."} Measure voltage under load at the contactor to get accurate readings.`,
      rootCause: low ? "Insufficient voltage supply due to undersized wiring, loose connections, or utility issues." : "Excessive supply voltage from utility or transformer settings."
    });
  }

  if (av && (av.status === "fail" || av.status === "warning") && av.value !== null) {
    const v = av.value;
    recs.push({
      priority: v < 108 || v > 132 ? "critical" : "medium",
      category: "Electrical",
      title: `AHU Voltage ${v < 120 ? "Low" : "High"}`,
      detail: `Air handler voltage of ${v}V is outside the acceptable ±10% range for 120V nominal (108-132V). Check electrical connections, circuit breaker, wire gauge for the run length, and verify the transformer output if the AHU uses a step-down transformer. Incorrect voltage affects blower motor speed and can damage ECM motor controllers.`,
      rootCause: "Voltage irregularity at the air handler affecting motor performance."
    });
  }

  if (afLow && af?.value !== null) {
    const alreadyCoveredByDt = dtHigh && espHigh;
    if (!alreadyCoveredByDt) {
      recs.push({
        priority: "high", category: "Air Distribution",
        title: "Low System Airflow",
        detail: `Estimated airflow is below the recommended 350-400 CFM per ton for cooling. Low airflow reduces capacity, lowers evaporator temperatures (risk of coil icing), and increases humidity in the space. Check: filter condition, blower speed setting, duct sizing, return grille area (minimum 2 sq ft per ton), and supply register restrictions. On ECM motors, verify the motor is ramping to the correct speed.`,
        rootCause: "Airflow through the system is insufficient for proper heat exchange at the evaporator."
      });
    }
  }

  if (shHigh && dltHigh && crHigh) {
    recs.push({
      priority: "critical", category: "System",
      title: "Compressor Operating Under Severe Stress",
      detail: "The combination of high superheat, high discharge temperature, and high compression ratio indicates the compressor is operating well outside its envelope. Immediate service is needed. Prioritize: (1) check condenser fan and coil, (2) check refrigerant charge, (3) verify evaporator airflow. Continued operation risks compressor failure.",
      rootCause: "Multiple system failures compounding to create extreme compressor operating conditions."
    });
  }

  if (espHigh && shHigh && dtHigh) {
    recs.push({
      priority: "critical", category: "System",
      title: "Airflow Restriction Affecting Entire System",
      detail: "High static pressure, high superheat, and high temperature split all point to a severe airflow restriction as the primary issue. The evaporator cannot transfer adequate heat to the refrigerant due to low airflow. Fix the airflow problem FIRST (filter, coil, ductwork) before adjusting refrigerant charge.",
      rootCause: "Restricted airflow is the root cause cascading into charge symptoms."
    });
  }

  if (checks.every(c => c.status === "pass" || c.status === "info")) {
    recs.push({
      priority: "low", category: "System",
      title: "System Operating Normally",
      detail: "All measured parameters are within acceptable ranges. The system appears to be operating as designed. Recommend documenting these baseline readings for future comparison. Schedule preventive maintenance per manufacturer recommendations.",
      rootCause: "No issues detected."
    });
  }

  recs.sort((a, b) => {
    const order = { critical: 0, high: 1, medium: 2, low: 3 };
    return order[a.priority] - order[b.priority];
  });

  return recs;
}

function barToPsig(bar: number): number {
  return Math.round((bar * 14.5038 - 14.696) * 100) / 100;
}

function celsiusToFahrenheit(c: number): number {
  return Math.round((c * 9 / 5 + 32) * 100) / 100;
}

function kelvinToDeltaF(k: number): number {
  return Math.round(k * 9 / 5 * 100) / 100;
}

export interface TestoImportResult {
  reading: Partial<Reading>;
  devices: string[];
  refrigerant: string | null;
  fieldCount: number;
}

function parseTjfFormat(parsed: any): TestoImportResult | null {
  if (!parsed.channels || !Array.isArray(parsed.channels)) return null;

  const reading: Partial<Reading> = {};
  const devices: string[] = [];
  let refrigerant: string | null = null;

  if (parsed.device && Array.isArray(parsed.device)) {
    for (const d of parsed.device) {
      if (d.name) devices.push(d.name);
    }
  }

  if (parsed.properties && Array.isArray(parsed.properties)) {
    for (const prop of parsed.properties) {
      if (prop.name === "refrigerant" && prop.values?.[0]?.value) {
        refrigerant = prop.values[0].value;
      }
      if (prop.name === "outdoorDryBulb" && prop.values?.[0]?.value != null) {
        const val = parseFloat(prop.values[0].value);
        if (!isNaN(val)) {
          const desc = prop.values?.[0]?.description || "";
          reading.outdoorAirTemp = desc.includes("°F") ? val : celsiusToFahrenheit(val);
        }
      }
      if (prop.name === "returnAirWetBulb" && prop.values?.[0]?.value != null) {
        const val = parseFloat(prop.values[0].value);
        if (!isNaN(val)) {
          const desc = prop.values?.[0]?.description || "";
          reading.returnWetBulb = desc.includes("°F") ? val : celsiusToFahrenheit(val);
        }
      }
    }
  }

  for (const channel of parsed.channels) {
    const lastValue = channel.values?.[channel.values.length - 1];
    if (!lastValue) continue;

    const val = parseFloat(lastValue.value);
    if (isNaN(val)) continue;

    const unitName = (channel.unit?.name || "").toLowerCase();
    const channelName = (channel.name || "").toLowerCase();
    const channelType = (channel.type || "").toLowerCase();
    const valueType = lastValue.additionalData?.find((d: any) => d.name === "valueType")?.description || "";
    const isBar = unitName.includes("bar");
    const isPsi = unitName.includes("psi");
    const isCelsius = unitName === "°c";
    const isFahrenheit = unitName === "°f";
    const isKelvin = unitName === "k";
    const isRh = unitName.includes("%") || unitName.includes("rh");
    const isDewPoint = channelName.includes("dew") || channelName.includes("td") || channelType.includes("dew");
    const isHumidity = isRh || channelName.includes("humid") || channelName.includes("rh") || channelType.includes("humid") || channelType.includes("rh");
    const isTemp = isCelsius || isFahrenheit;
    const isPa = unitName.includes("pa") && !unitName.includes("psi");
    const isInWc = unitName.includes("inwc") || unitName.includes("in.wc") || unitName.includes("\"wc") || unitName.includes("iwg");

    const tempF = isCelsius ? celsiusToFahrenheit(val) : val;

    switch (valueType) {
      case "ND":
        reading.lowPressure = isBar ? barToPsig(val) : isPsi ? val : barToPsig(val);
        break;
      case "HD":
        reading.highPressure = isBar ? barToPsig(val) : isPsi ? val : barToPsig(val);
        break;
      case "to":
        break;
      case "tc":
        break;
      case "toh":
        if (isTemp) reading.suctionLineTemp = tempF;
        break;
      case "tcu":
        if (isTemp) reading.liquidLineTemp = tempF;
        break;
      default: {
        if (isKelvin && valueType === "") {
          if (!reading.superheat) {
            reading.superheat = kelvinToDeltaF(val);
          } else if (!reading.subcooling) {
            reading.subcooling = kelvinToDeltaF(Math.abs(val));
          }
        }

        if (isDewPoint && isTemp) {
          if (!reading.dewPoint) reading.dewPoint = tempF;
        } else if (isHumidity && !isDewPoint) {
          const rhVal = isRh ? val : val;
          if (!reading.returnRh) reading.returnRh = rhVal;
          else if (!reading.supplyRh) reading.supplyRh = rhVal;
        } else if (isTemp && valueType === "") {
          if (!reading.returnTemp) reading.returnTemp = tempF;
          else if (!reading.supplyTemp) reading.supplyTemp = tempF;
          else if (!reading.outdoorAirTemp) reading.outdoorAirTemp = tempF;
        }

        if (isPa || isInWc) {
          const pressInWc = isPa ? val * 0.00401865 : val;
          if (!reading.totalExternalStaticPressure) reading.totalExternalStaticPressure = pressInWc;
        }

        break;
      }
    }
  }

  const fieldCount = Object.keys(reading).length;
  return fieldCount > 0 ? { reading, devices, refrigerant, fieldCount } : null;
}

export function parseTestoJson(data: string): Partial<Reading> | null {
  let parsed: any = null;

  try {
    const jsonStr = atob(data);
    parsed = JSON.parse(jsonStr);
  } catch {}

  if (!parsed) {
    try {
      parsed = JSON.parse(data);
    } catch {
      return null;
    }
  }

  const tjfResult = parseTjfFormat(parsed);
  if (tjfResult) return tjfResult.reading;

  const reading: Partial<Reading> = {};
  const fieldMap: Record<string, keyof Reading> = {
    lowPressure: "lowPressure", low_pressure: "lowPressure",
    highPressure: "highPressure", high_pressure: "highPressure",
    suctionLineTemp: "suctionLineTemp", suction_line_temp: "suctionLineTemp",
    liquidLineTemp: "liquidLineTemp", liquid_line_temp: "liquidLineTemp",
    dischargeLineTemp: "dischargeLineTemp", discharge_line_temp: "dischargeLineTemp",
    outdoorAirTemp: "outdoorAirTemp", outdoor_air_temp: "outdoorAirTemp",
    returnTemp: "returnTemp", return_temp: "returnTemp",
    returnRh: "returnRh", return_rh: "returnRh",
    returnWetBulb: "returnWetBulb", return_wet_bulb: "returnWetBulb",
    supplyTemp: "supplyTemp", supply_temp: "supplyTemp",
    supplyRh: "supplyRh", supply_rh: "supplyRh",
    supplyWetBulb: "supplyWetBulb", supply_wet_bulb: "supplyWetBulb",
    condenserVoltage: "condenserVoltage", condenser_voltage: "condenserVoltage",
    condenserAmperage: "condenserAmperage", condenser_amperage: "condenserAmperage",
    ahuVoltage: "ahuVoltage", ahu_voltage: "ahuVoltage",
    ahuAmperage: "ahuAmperage", ahu_amperage: "ahuAmperage",
    atmosphericPressure: "atmosphericPressure", atmospheric_pressure: "atmosphericPressure",
    elevation: "elevation",
    weatherTemp: "weatherTemp", weather_temp: "weatherTemp",
    weatherHumidity: "weatherHumidity", weather_humidity: "weatherHumidity",
    dewPoint: "dewPoint", dew_point: "dewPoint",
    totalExternalStaticPressure: "totalExternalStaticPressure",
    airflowEstimated: "airflowEstimated", airflow_estimated: "airflowEstimated",
  };
  for (const [jsonKey, schemaKey] of Object.entries(fieldMap)) {
    if (parsed[jsonKey] != null) {
      const val = parseFloat(parsed[jsonKey]);
      if (!isNaN(val)) (reading as any)[schemaKey] = val;
    }
  }

  return Object.keys(reading).length > 0 ? reading : null;
}

export function parseTestoTjf(data: string): TestoImportResult | null {
  let parsed: any = null;

  try {
    const jsonStr = atob(data);
    parsed = JSON.parse(jsonStr);
  } catch {}

  if (!parsed) {
    try {
      parsed = JSON.parse(data);
    } catch {
      return null;
    }
  }

  return parseTjfFormat(parsed);
}

export function parseTestoCsv(csvText: string): Partial<Reading> | null {
  const lines = csvText.trim().split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length < 2) return null;

  const reading: Partial<Reading> = {};

  const isThermalImage = lines.some((l, i) => i < 5 && l.toLowerCase().includes("thermal image"));
  if (isThermalImage) {
    const allTemps: number[] = [];
    for (const line of lines) {
      if (line.toLowerCase().includes("thermal image") || line.trim().length === 0) continue;
      const vals = line.split(",").map(v => parseFloat(v.trim())).filter(v => !isNaN(v) && v > -50 && v < 300);
      allTemps.push(...vals);
    }
    if (allTemps.length > 0) {
      const avg = allTemps.reduce((a, b) => a + b, 0) / allTemps.length;
      const min = Math.min(...allTemps);
      const max = Math.max(...allTemps);
      reading.returnTemp = Math.round(avg * 10) / 10;
      (reading as any).__thermalImage = true;
      (reading as any).__thermalMin = Math.round(min * 10) / 10;
      (reading as any).__thermalMax = Math.round(max * 10) / 10;
      (reading as any).__thermalAvg = Math.round(avg * 10) / 10;
      (reading as any).__thermalPixels = allTemps.length;
      return reading;
    }
    return null;
  }

  let headerIdx = 0;
  for (let i = 0; i < Math.min(lines.length, 10); i++) {
    const line = lines[i].toLowerCase();
    if (line.includes("temp") || line.includes("press") || line.includes("humid") || line.includes("channel") || line.includes("time") || line.includes("date")) {
      headerIdx = i;
      break;
    }
  }

  const headerLine = lines[headerIdx];
  const sep = headerLine.includes("\t") ? "\t" : headerLine.includes(";") ? ";" : ",";
  const headers = headerLine.split(sep).map(h => h.trim().replace(/^"|"$/g, "").toLowerCase());

  let lastDataIdx = lines.length - 1;
  while (lastDataIdx > headerIdx) {
    const testLine = lines[lastDataIdx].trim();
    if (testLine.length > 0 && !testLine.toLowerCase().startsWith("average") && !testLine.toLowerCase().startsWith("min") && !testLine.toLowerCase().startsWith("max")) {
      break;
    }
    lastDataIdx--;
  }
  if (lastDataIdx <= headerIdx) return null;
  const values = lines[lastDataIdx].split(sep).map(v => v.trim().replace(/^"|"$/g, ""));

  const colMap: Record<string, keyof Reading> = {};
  let tempColumns: { idx: number; header: string }[] = [];

  for (let i = 0; i < headers.length; i++) {
    const h = headers[i];
    if ((h.includes("low") || h.includes("lp") || h.includes("suction")) && h.includes("press"))
      colMap[String(i)] = "lowPressure";
    else if ((h.includes("high") || h.includes("hp") || h.includes("discharge") || h.includes("liquid")) && h.includes("press"))
      colMap[String(i)] = "highPressure";
    else if (h.includes("suction") && h.includes("temp"))
      colMap[String(i)] = "suctionLineTemp";
    else if (h.includes("liquid") && h.includes("temp"))
      colMap[String(i)] = "liquidLineTemp";
    else if (h.includes("discharge") && h.includes("temp"))
      colMap[String(i)] = "dischargeLineTemp";
    else if ((h.includes("outdoor") || h.includes("ambient") || h.includes("oat")) && h.includes("temp"))
      colMap[String(i)] = "outdoorAirTemp";
    else if (h.includes("supply") && h.includes("temp"))
      colMap[String(i)] = "supplyTemp";
    else if (h.includes("return") && h.includes("temp"))
      colMap[String(i)] = "returnTemp";
    else if (h.includes("return") && (h.includes("rh") || h.includes("humid")))
      colMap[String(i)] = "returnRh";
    else if (h.includes("supply") && (h.includes("rh") || h.includes("humid")))
      colMap[String(i)] = "supplyRh";
    else if (h.includes("dew") && h.includes("point"))
      colMap[String(i)] = "dewPoint";
    else if (h.includes("static") && h.includes("press"))
      colMap[String(i)] = "totalExternalStaticPressure";
    else if (h.includes("airflow") || h.includes("cfm") || h.includes("scfm"))
      colMap[String(i)] = "airflowEstimated";
    else if (h.includes("volt") && !h.includes("ahu") && !h.includes("air handler"))
      colMap[String(i)] = "condenserVoltage";
    else if (h.includes("amp") && !h.includes("ahu") && !h.includes("air handler"))
      colMap[String(i)] = "condenserAmperage";
    else if (h.includes("humidity") && !h.includes("return") && !h.includes("supply"))
      colMap[String(i)] = "weatherHumidity";
    else if (h.includes("elevation") || h.includes("altitude"))
      colMap[String(i)] = "elevation";
    else if ((h.includes("atm") || h.includes("baro")) && h.includes("press"))
      colMap[String(i)] = "atmosphericPressure";
    else if (h.includes("dew"))
      colMap[String(i)] = "dewPoint";
    else if (h.includes("humid") || h.includes("%rh") || h.includes("rh"))
      colMap[String(i)] = "returnRh";

    if (h.includes("temp") || h.includes("°f") || h.includes("°c") || h.includes("surface")) {
      tempColumns.push({ idx: i, header: h });
    }
  }

  if (tempColumns.length > 0 && Object.keys(colMap).filter(k => colMap[k]?.includes("Temp")).length === 0) {
    if (tempColumns.length === 1) {
      colMap[String(tempColumns[0].idx)] = "outdoorAirTemp";
    } else if (tempColumns.length >= 2) {
      const s = tempColumns.find(t => t.header.includes("s ") || t.header.includes("supply") || t.header.match(/\bs\b/) || t.header.includes("surface s"));
      const r = tempColumns.find(t => t.header.includes("r ") || t.header.includes("return") || t.header.match(/\br\b/) || t.header.includes("surface r"));
      if (s && r) {
        colMap[String(s.idx)] = "supplyTemp";
        colMap[String(r.idx)] = "returnTemp";
      } else {
        colMap[String(tempColumns[0].idx)] = "supplyTemp";
        colMap[String(tempColumns[1].idx)] = "returnTemp";
      }
      for (let t = 2; t < tempColumns.length; t++) {
        if (!colMap[String(tempColumns[t].idx)]) {
          colMap[String(tempColumns[t].idx)] = "outdoorAirTemp";
          break;
        }
      }
    }
  }

  for (const [idx, field] of Object.entries(colMap)) {
    const rawVal = values[parseInt(idx)];
    if (!rawVal) continue;
    const cleaned = rawVal.replace(/[^0-9.\-]/g, "");
    const val = parseFloat(cleaned);
    if (!isNaN(val)) (reading as any)[field] = val;
  }

  if (Object.keys(reading).length === 0) {
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const parts = lines[i].split(sep).map(v => v.trim().replace(/^"|"$/g, ""));
      for (let j = 0; j < parts.length; j++) {
        const cleaned = parts[j].replace(/[^0-9.\-]/g, "");
        const val = parseFloat(cleaned);
        if (!isNaN(val) && val > -100 && val < 500) {
          if (!reading.supplyTemp) { reading.supplyTemp = val; continue; }
          if (!reading.returnTemp) { reading.returnTemp = val; continue; }
          if (!reading.outdoorAirTemp) { reading.outdoorAirTemp = val; break; }
        }
      }
      if (reading.supplyTemp || reading.returnTemp) break;
    }
  }

  return Object.keys(reading).length > 0 ? reading : null;
}
