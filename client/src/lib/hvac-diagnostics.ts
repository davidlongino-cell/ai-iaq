import type { Reading } from "@shared/schema";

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

const PT_TABLES: Record<string, { p: number; t: number }[]> = {
  "R-410A": [
    { p: 50, t: -10 }, { p: 75, t: 8 }, { p: 100, t: 21 },
    { p: 118, t: 30 }, { p: 127, t: 33.4 }, { p: 130, t: 34 },
    { p: 150, t: 40 }, { p: 175, t: 48 }, { p: 200, t: 55 },
    { p: 250, t: 67 }, { p: 300, t: 77 }, { p: 310, t: 78.5 },
    { p: 350, t: 86 }, { p: 400, t: 94 }, { p: 450, t: 101 },
    { p: 500, t: 108 },
  ],
  "R-22": [
    { p: 30, t: -5 }, { p: 40, t: 8 }, { p: 50, t: 18 },
    { p: 60, t: 26 }, { p: 69, t: 33 }, { p: 80, t: 40 },
    { p: 100, t: 51 }, { p: 120, t: 61 }, { p: 150, t: 73 },
    { p: 175, t: 82 }, { p: 200, t: 90 }, { p: 250, t: 104 },
    { p: 300, t: 116 },
  ],
  "R-407C": [
    { p: 30, t: -8 }, { p: 50, t: 12 }, { p: 70, t: 28 },
    { p: 90, t: 40 }, { p: 110, t: 50 }, { p: 130, t: 58 },
    { p: 160, t: 68 }, { p: 200, t: 80 }, { p: 250, t: 93 },
    { p: 300, t: 104 },
  ],
  "R-134a": [
    { p: 10, t: -10 }, { p: 20, t: 15 }, { p: 30, t: 32 },
    { p: 40, t: 45 }, { p: 50, t: 55 }, { p: 60, t: 64 },
    { p: 80, t: 78 }, { p: 100, t: 90 }, { p: 120, t: 100 },
    { p: 150, t: 113 },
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

const REFRIGERANT_PT: Record<string, { satTempAtPressure: (psi: number) => number }> = {};
for (const [ref, table] of Object.entries(PT_TABLES)) {
  REFRIGERANT_PT[ref] = {
    satTempAtPressure: (psi: number) => interp(table, psi),
  };
}

function interp(table: { p: number; t: number }[], pressure: number): number {
  if (pressure <= table[0].p) return table[0].t;
  if (pressure >= table[table.length - 1].p) return table[table.length - 1].t;
  for (let i = 0; i < table.length - 1; i++) {
    if (pressure >= table[i].p && pressure <= table[i + 1].p) {
      const r = (pressure - table[i].p) / (table[i + 1].p - table[i].p);
      return table[i].t + r * (table[i + 1].t - table[i].t);
    }
  }
  return table[0].t;
}

export function getSatTemp(pressure: number, refrigerant: string): number | null {
  const props = REFRIGERANT_PT[refrigerant];
  if (!props) return null;
  return Math.round(props.satTempAtPressure(pressure) * 10) / 10;
}

export function calculateSuperheat(
  lowPressure: number,
  suctionLineTemp: number,
  refrigerant: string
): number | null {
  const satTemp = getSatTemp(lowPressure, refrigerant);
  if (satTemp === null) return null;
  return Math.round((suctionLineTemp - satTemp) * 10) / 10;
}

export function calculateSubcooling(
  highPressure: number,
  liquidLineTemp: number,
  refrigerant: string
): number | null {
  const satTemp = getSatTemp(highPressure, refrigerant);
  if (satTemp === null) return null;
  return Math.round((satTemp - liquidLineTemp) * 10) / 10;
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

export function getOverallStatus(checks: DiagnosticCheck[]): "pass" | "warning" | "fail" {
  if (checks.some((c) => c.status === "fail")) return "fail";
  if (checks.some((c) => c.status === "warning")) return "warning";
  return "pass";
}

export function generateRecommendations(checks: DiagnosticCheck[]): string[] {
  const recs: string[] = [];
  for (const check of checks) {
    if (check.status === "fail" || check.status === "warning") {
      if (check.parameter === "Superheat" && check.value !== null) {
        if (check.value < 5) {
          recs.push("Check refrigerant charge - system may be overcharged");
          recs.push("Verify metering device operation (TXV/piston)");
          recs.push("Check for restricted return airflow");
        } else if (check.value > 20) {
          recs.push("Check refrigerant charge - system may be undercharged");
          recs.push("Inspect for refrigerant leaks");
          recs.push("Check metering device for restrictions");
        }
      }
      if (check.parameter === "Subcooling" && check.value !== null) {
        if (check.value < 5) {
          recs.push("System likely low on refrigerant charge");
          recs.push("Check condenser coil for airflow restrictions");
        } else if (check.value > 14) {
          recs.push("System may be overcharged");
          recs.push("Check for liquid line restriction");
        }
      }
      if (check.parameter === "Temperature Split") {
        recs.push("Check evaporator coil for ice/dirt buildup");
        recs.push("Verify blower speed and airflow");
      }
      if (check.parameter === "Total External Static Pressure" && check.value !== null && check.value > 0.5) {
        recs.push("Inspect and replace air filter if dirty");
        recs.push("Check for duct restrictions or undersized ductwork");
      }
      if (check.parameter === "Compression Ratio" && check.value !== null && check.value > 3.5) {
        recs.push("High compression ratio indicates system stress");
        recs.push("Check condenser airflow and coil cleanliness");
        recs.push("Verify refrigerant charge levels");
      }
      if (check.parameter === "Discharge Line Temp" && check.value !== null && check.value > 225) {
        recs.push("Check compressor valves and operation");
        recs.push("Verify condenser airflow and coil cleanliness");
      }
      if (check.parameter.includes("Voltage")) {
        recs.push("Check electrical connections and wire sizing");
        recs.push("Verify utility voltage at disconnect");
      }
    }
  }
  return [...new Set(recs)];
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
