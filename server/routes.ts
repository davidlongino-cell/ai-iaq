import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { insertTestSessionSchema, insertReadingSchema, insertCustomerSchema, insertEquipmentSchema, sessionImages, shellyDevices, shellyReadings, shellyCommands, insertShellyDeviceSchema, predictiveAlerts, predictiveBaselines, predictiveSnapshots, commissioningBaselines, customers, equipment, users } from "@shared/schema";
import { execSync } from "child_process";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { setupWebSocket, broadcastToSession, authorizeSession, revokeSession } from "./websocket";
import { requireAuth, requireAdmin } from "./auth";
import { ai } from "./replit_integrations/image/client";
import {
  getSatTemp, getSatPressure, calculateSuperheat, calculateSubcooling,
  calcWetBulb, calcDewPoint, calcEnthalpy, calcHumidityRatio, calcSpecificVolume,
  isPrivateIp, isPrivateSubnet, SUPPORTED_REFRIGERANTS, PT_TABLES,
} from "@shared/hvac-calculations";
import { eq, and, desc, gte, sql, isNull } from "drizzle-orm";
import { db } from "./db";
import { pollShellyDevice, pollAndUpdateDevice, pollAllActiveDevices, scanNetworkForShelly, getDeviceReadings, getCustomerReadings, cleanupOldReadings, getShellyAddonStatus, enableShellyAddon, rebootShellyDevice, configureShellyWebhook, processWebhookData, deployShellyScript, processStatusPush, getPendingCommands, queueCommand, getServerDeviceStatus, checkShellyFirmware, updateShellyFirmware } from "./shelly";
import { discoverCloudDevices, getCloudDeviceStatus, pollDeviceViaCloud, cloudControlRelay, isCloudConfigured, autoLinkAllDevices } from "./shelly-cloud";
import { captureSessionMemory, captureMonitoringMemory, getRelevantMemories, captureAlertResolutionMemory, capturePredictionRepairCorrelation } from "./brain";


function runQuickCheckServerDiagnostics(reading: any, systemType: string, session: any) {
  const checks: any[] = [];

  if (reading.returnTemp != null && reading.supplyTemp != null) {
    const dt = Math.round((reading.returnTemp - reading.supplyTemp) * 10) / 10;
    let status = "pass", message = "Temperature split is within normal range", severity = "info";
    if (dt < 10) { status = "fail"; severity = "critical"; message = "Temperature split dangerously low."; }
    else if (dt < 14) { status = "warning"; severity = "warning"; message = "Temperature split below normal."; }
    else if (dt > 25) { status = "fail"; severity = "critical"; message = "Temperature split very high."; }
    else if (dt > 22) { status = "warning"; severity = "warning"; message = "Temperature split slightly high."; }
    checks.push({ category: "Air Performance", parameter: "Temperature Split", value: dt, unit: "°F", status, targetMin: 14, targetMax: 22, message, severity });
  }

  if (reading.returnRh != null) {
    let status = "pass", message = "Indoor humidity within comfortable range", severity = "info";
    if (reading.returnRh > 65) { status = "fail"; severity = "critical"; message = "Indoor humidity very high."; }
    else if (reading.returnRh > 55) { status = "warning"; severity = "warning"; message = "Indoor humidity slightly elevated."; }
    else if (reading.returnRh < 30) { status = "warning"; severity = "warning"; message = "Indoor humidity low."; }
    checks.push({ category: "Air Quality", parameter: "Indoor Humidity", value: reading.returnRh, unit: "%RH", status, targetMin: 35, targetMax: 55, message, severity });
  }

  if (reading.suctionLineTemp != null && reading.returnTemp != null) {
    const suctionDelta = Math.round((reading.returnTemp - reading.suctionLineTemp) * 10) / 10;
    let status = "pass", message = "Suction line temp consistent with normal operation", severity = "info";
    if (reading.suctionLineTemp > reading.returnTemp) {
      status = "fail"; severity = "critical"; message = "Suction line warmer than return air — system may not be running.";
    } else if (suctionDelta < 15) {
      status = "warning"; severity = "warning"; message = "Suction line close to return air — possible low charge.";
    } else if (suctionDelta > 45) {
      status = "warning"; severity = "warning"; message = "Suction line very cold — possible overcharge, check for ice.";
    }
    checks.push({ category: "Line Temps", parameter: "Suction Line vs Return Air", value: reading.suctionLineTemp, unit: "°F", status, targetMin: reading.returnTemp - 40, targetMax: reading.returnTemp - 15, message, severity });
  }

  if (reading.liquidLineTemp != null && reading.outdoorAirTemp != null) {
    const liquidDelta = Math.round((reading.liquidLineTemp - reading.outdoorAirTemp) * 10) / 10;
    let status = "pass", message = "Liquid line temp consistent with normal condenser operation", severity = "info";
    if (liquidDelta > 30) { status = "fail"; severity = "critical"; message = "Liquid line much hotter than outdoor — possible dirty condenser or overcharge."; }
    else if (liquidDelta > 20) { status = "warning"; severity = "warning"; message = "Liquid line elevated — condenser may need cleaning."; }
    else if (liquidDelta < 5) { status = "warning"; severity = "warning"; message = "Liquid line very close to outdoor temp — possible undercharge."; }
    else if (reading.liquidLineTemp < reading.outdoorAirTemp) { status = "fail"; severity = "critical"; message = "Liquid line cooler than outdoor — abnormal."; }
    checks.push({ category: "Line Temps", parameter: "Liquid Line vs Outdoor Temp", value: reading.liquidLineTemp, unit: "°F", status, targetMin: reading.outdoorAirTemp + 5, targetMax: reading.outdoorAirTemp + 20, message, severity });
  }

  if (reading.totalExternalStaticPressure != null) {
    const sp = reading.totalExternalStaticPressure;
    let status = "pass", message = "Static pressure is within normal range", severity = "info";
    if (sp > 0.8) { status = "fail"; severity = "critical"; message = "Static pressure too high."; }
    else if (sp > 0.5) { status = "warning"; severity = "warning"; message = "Static pressure elevated."; }
    checks.push({ category: "Air Distribution", parameter: "Total External Static Pressure", value: sp, unit: "inH2O", status, targetMin: 0.2, targetMax: 0.5, message, severity });
  }

  if (reading.outdoorAirTemp != null) {
    checks.push({ category: "Environment", parameter: "Outdoor Air Temp", value: reading.outdoorAirTemp, unit: "°F", status: "info", targetMin: null, targetMax: null, message: `Outdoor temperature: ${reading.outdoorAirTemp}°F`, severity: "info" });
  }

  if (reading.weatherHumidity != null) {
    checks.push({ category: "Environment", parameter: "Outdoor Humidity", value: reading.weatherHumidity, unit: "%RH", status: "info", targetMin: null, targetMax: null, message: `Outdoor humidity: ${reading.weatherHumidity}%`, severity: "info" });
  }

  if (reading.atmosphericPressure != null) {
    checks.push({ category: "Environment", parameter: "Barometric Pressure", value: reading.atmosphericPressure, unit: "PSIA", status: "info", targetMin: null, targetMax: null, message: `Atmospheric pressure: ${reading.atmosphericPressure} PSIA`, severity: "info" });
  }

  const hasNoGauges = reading.lowPressure == null && reading.highPressure == null;
  if (hasNoGauges) {
    let estEvapTemp: number | null = null;
    let estCondTemp: number | null = null;

    if (reading.supplyTemp != null && reading.supplyRh != null) {
      const supplyDewPt = calcDewPoint(reading.supplyTemp, reading.supplyRh);
      estEvapTemp = Math.round((supplyDewPt - 2) * 10) / 10;
    } else if (reading.supplyTemp != null) {
      estEvapTemp = Math.round((reading.supplyTemp - 35) * 10) / 10;
    }

    if (reading.outdoorAirTemp != null) {
      estCondTemp = Math.round((reading.outdoorAirTemp + 18) * 10) / 10;
    }

    const refrigerant = session.refrigerantType || "R-410A";
    if (estEvapTemp != null) {
      const estLowPressure = getSatPressure(estEvapTemp, refrigerant);
      if (estLowPressure != null) {
        checks.push({ category: "Psychrometric Estimates", parameter: "Est. Evaporator Temp", value: estEvapTemp, unit: "°F", status: "info", targetMin: 35, targetMax: 45, message: `Estimated evaporator temperature: ${estEvapTemp}°F (from supply air psychrometrics)`, severity: "info" });
        checks.push({ category: "Psychrometric Estimates", parameter: "Est. Low Pressure", value: estLowPressure, unit: "PSIG", status: "info", targetMin: null, targetMax: null, message: `Estimated suction pressure: ~${estLowPressure} PSIG ${refrigerant} (verify with gauges)`, severity: "info" });

        if (reading.suctionLineTemp != null) {
          const estSH = Math.round((reading.suctionLineTemp - estEvapTemp) * 10) / 10;
          let shStatus = "info", shMessage = `Estimated superheat: ~${estSH}°F (verify with gauges)`, shSeverity = "info";
          if (estSH < 3) { shStatus = "warning"; shSeverity = "warning"; shMessage = `Estimated superheat very low (~${estSH}°F) — possible flooding risk. Verify with gauges.`; }
          else if (estSH > 25) { shStatus = "warning"; shSeverity = "warning"; shMessage = `Estimated superheat high (~${estSH}°F) — possible low charge. Verify with gauges.`; }
          checks.push({ category: "Psychrometric Estimates", parameter: "Est. Superheat", value: estSH, unit: "°F", status: shStatus, targetMin: 5, targetMax: 20, message: shMessage, severity: shSeverity });
        }
      }
    }

    if (estCondTemp != null) {
      const estHighPressure = getSatPressure(estCondTemp, refrigerant);
      if (estHighPressure != null) {
        checks.push({ category: "Psychrometric Estimates", parameter: "Est. Condensing Temp", value: estCondTemp, unit: "°F", status: "info", targetMin: null, targetMax: null, message: `Estimated condensing temperature: ${estCondTemp}°F (outdoor + 18°F approach)`, severity: "info" });
        checks.push({ category: "Psychrometric Estimates", parameter: "Est. High Pressure", value: estHighPressure, unit: "PSIG", status: "info", targetMin: null, targetMax: null, message: `Estimated head pressure: ~${estHighPressure} PSIG ${refrigerant} (verify with gauges)`, severity: "info" });

        if (reading.liquidLineTemp != null) {
          const estSC = Math.round((estCondTemp - reading.liquidLineTemp) * 10) / 10;
          let scStatus = "info", scMessage = `Estimated subcooling: ~${estSC}°F (verify with gauges)`, scSeverity = "info";
          if (estSC < 3) { scStatus = "warning"; scSeverity = "warning"; scMessage = `Estimated subcooling very low (~${estSC}°F) — possible undercharge. Verify with gauges.`; }
          else if (estSC > 18) { scStatus = "warning"; scSeverity = "warning"; scMessage = `Estimated subcooling high (~${estSC}°F) — possible overcharge or restriction. Verify with gauges.`; }
          checks.push({ category: "Psychrometric Estimates", parameter: "Est. Subcooling", value: estSC, unit: "°F", status: scStatus, targetMin: 5, targetMax: 14, message: scMessage, severity: scSeverity });
        }
      }
    }
  }

  if (reading.returnTemp != null && reading.returnRh != null) {
    const returnEnthalpy = calcEnthalpy(reading.returnTemp, reading.returnRh);
    checks.push({ category: "Psychrometrics", parameter: "Return Air Enthalpy", value: Math.round(returnEnthalpy * 10) / 10, unit: "BTU/lb", status: "info", targetMin: null, targetMax: null, message: `Return air total heat content: ${returnEnthalpy.toFixed(1)} BTU/lb`, severity: "info" });

    const returnWB = calcWetBulb(reading.returnTemp, reading.returnRh);
    checks.push({ category: "Psychrometrics", parameter: "Return Wet Bulb", value: Math.round(returnWB * 10) / 10, unit: "°F", status: "info", targetMin: null, targetMax: null, message: `Return air wet bulb: ${returnWB.toFixed(1)}°F`, severity: "info" });

    const returnDP = calcDewPoint(reading.returnTemp, reading.returnRh);
    let dpStatus = "info", dpMessage = `Indoor dew point: ${returnDP.toFixed(1)}°F`, dpSeverity = "info";
    if (returnDP > 65) { dpStatus = "warning"; dpSeverity = "warning"; dpMessage = `Dew point high (${returnDP.toFixed(1)}°F) — muggy conditions, mold risk.`; }
    else if (returnDP > 60) { dpStatus = "warning"; dpSeverity = "warning"; dpMessage = `Dew point elevated (${returnDP.toFixed(1)}°F) — space may feel humid.`; }
    checks.push({ category: "Air Quality", parameter: "Indoor Dew Point", value: Math.round(returnDP * 10) / 10, unit: "°F", status: dpStatus, targetMin: 40, targetMax: 60, message: dpMessage, severity: dpSeverity });

    if (reading.supplyTemp != null && reading.supplyRh != null) {
      const supplyEnthalpy = calcEnthalpy(reading.supplyTemp, reading.supplyRh);
      checks.push({ category: "Psychrometrics", parameter: "Supply Air Enthalpy", value: Math.round(supplyEnthalpy * 10) / 10, unit: "BTU/lb", status: "info", targetMin: null, targetMax: null, message: `Supply air total heat content: ${supplyEnthalpy.toFixed(1)} BTU/lb`, severity: "info" });

      const enthalpyDelta = Math.round((returnEnthalpy - supplyEnthalpy) * 10) / 10;
      let edStatus = "pass", edMessage = "Enthalpy difference within normal range", edSeverity = "info";
      if (enthalpyDelta < 5) { edStatus = "fail"; edSeverity = "critical"; edMessage = "Very low enthalpy difference — system not removing significant heat or moisture."; }
      else if (enthalpyDelta < 8) { edStatus = "warning"; edSeverity = "warning"; edMessage = "Low enthalpy difference — reduced total cooling capacity."; }
      else if (enthalpyDelta > 20) { edStatus = "warning"; edSeverity = "warning"; edMessage = "High enthalpy difference — possible low airflow concentrating cooling."; }
      checks.push({ category: "Psychrometrics", parameter: "Enthalpy Difference (ΔH)", value: enthalpyDelta, unit: "BTU/lb", status: edStatus, targetMin: 8, targetMax: 18, message: edMessage, severity: edSeverity });
    }
  }

  return checks;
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
  const get = (param: string) => checks.find((c: any) => c.parameter === param);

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

  const isBad = (c: any) => c && (c.status === "fail" || c.status === "warning");
  const shHigh = isBad(sh) && shVal !== null && shVal > 15;
  const shLow = isBad(sh) && shVal !== null && shVal < 5;
  const scHigh = isBad(sc) && scVal !== null && scVal > 14;
  const scLow = isBad(sc) && scVal !== null && scVal < 5;
  const crHigh = isBad(cr) && crVal !== null && crVal > 3.5;
  const espHigh = isBad(esp) && espVal !== null && espVal > 0.5;
  const dtLow = isBad(dt) && dtVal !== null && dtVal < 14;
  const dtHigh = isBad(dt) && dtVal !== null && dtVal > 22;
  const dltHigh = isBad(dlt) && dltVal !== null && dltVal > 225;
  const afLow = isBad(af);

  if (shHigh && scLow) {
    recs.push(`High superheat (${shVal}°F) combined with low subcooling (${scVal}°F) is a classic indicator of insufficient refrigerant charge. Perform a leak search on all brazed joints, service valves, and the evaporator coil. If no leaks are found, weigh in refrigerant per manufacturer specifications.`);
  } else if (shLow && scHigh) {
    recs.push(`Low superheat (${shVal}°F) and high subcooling (${scVal}°F) indicate excessive refrigerant charge. Risk of liquid slugging the compressor. Recover excess refrigerant and weigh charge to manufacturer specs. If a TXV system, verify the TXV sensing bulb is properly insulated and mounted at 4 or 8 o'clock on the suction line.`);
  } else if (shHigh) {
    if (espHigh || afLow) {
      recs.push(`High superheat (${shVal}°F) with ${espHigh ? `elevated static pressure (${espVal} inH₂O)` : "low airflow"} suggests restricted airflow across the evaporator. Check: dirty air filter, dirty evaporator coil, closed supply registers, undersized return grille, collapsed flex duct, or incorrect blower speed. Correct airflow first, then reassess superheat.`);
    } else {
      recs.push(`Superheat reading of ${shVal}°F is above the target range. Possible causes: low refrigerant charge, metering device restriction, or partially blocked liquid line filter-drier. On piston systems, verify correct piston orifice size.`);
    }
  } else if (shLow) {
    recs.push(`Superheat of ${shVal}°F risks liquid refrigerant reaching the compressor. On TXV systems: check sensing bulb contact and insulation. On piston systems: verify correct piston size and check for overcharge. Monitor compressor amperage for signs of liquid slugging.`);
  }

  if (scHigh && !shLow) {
    recs.push(`Subcooling of ${scVal}°F exceeds target. Check filter-drier for temperature drop (>2°F = restriction). Also check for kinked liquid line, closed service valve, or non-condensables in the system.`);
  } else if (scLow && !shHigh) {
    recs.push(`Subcooling of ${scVal}°F is below target. Check condenser for dirty coils, restricted airflow, debris within 2 feet, and correct fan rotation. Verify refrigerant charge.`);
  }

  if (crHigh) {
    recs.push(`Compression ratio of ${crVal}:1 exceeds normal range (2.0-3.5:1). Check condenser coil cleanliness, condenser fan operation, and evaporator airflow. High compression ratios reduce compressor oil viscosity and can lead to premature failure.`);
  }

  if (dltHigh) {
    recs.push(`Discharge line temperature of ${dltVal}°F exceeds safe limits. ${dltVal! > 250 ? "IMMEDIATE ACTION REQUIRED - risk of compressor oil breakdown." : "Monitor closely."} Check: refrigerant charge, condenser airflow, condenser fan, non-condensables, and compressor valve wear. Temps above 225°F accelerate oil carbonization.`);
  }

  if (dtHigh) {
    recs.push(`Temperature split of ${dtVal}°F exceeds normal range (14-22°F), indicating insufficient airflow. Check: dirty air filter, dirty/iced evaporator coil, blower speed setting, blower wheel buildup, closed supply registers, crushed flex duct, and return grille sizing.`);
  } else if (dtLow) {
    recs.push(`Temperature split of ${dtVal}°F is below normal range (14-22°F), indicating reduced cooling capacity. Possible causes: low refrigerant charge, excessive airflow (blower set too high), dirty condenser, or compressor not running at full capacity.`);
  }

  if (espHigh && !dtHigh) {
    recs.push(`Total external static pressure of ${espVal} inH₂O exceeds 0.5 inH₂O maximum. Check: dirty air filter, undersized ductwork, excessive duct length, closed dampers, and undersized return grille.`);
  }

  if (isBad(cv) && cv.value !== null) {
    const low = cv.value < 215;
    recs.push(`Condenser voltage of ${cv.value}V is ${low ? "below" : "above"} acceptable range. ${low ? "Low voltage increases amperage draw and causes motor overheating. Check wire gauge, loose connections, and shared circuits." : "High voltage can damage capacitors and control boards. Check utility supply and transformer taps."}`);
  }

  if (isBad(av) && av.value !== null) {
    recs.push(`Air handler voltage of ${av.value}V is outside acceptable range. Check electrical connections, circuit breaker, wire gauge, and transformer output. Incorrect voltage affects blower motor speed and can damage ECM controllers.`);
  }

  if (afLow && !dtHigh && !espHigh) {
    recs.push("Estimated airflow is below 350-400 CFM/ton target. Low airflow reduces capacity, risks coil icing, and increases indoor humidity. Check filter, blower speed, duct sizing, and return grille area (min 2 sq ft per ton).");
  }

  if (shHigh && dltHigh && crHigh) {
    recs.push("CRITICAL: High superheat + high discharge temp + high compression ratio = compressor operating under severe stress. Immediate service needed. Prioritize: (1) condenser fan/coil, (2) refrigerant charge, (3) evaporator airflow. Continued operation risks compressor failure.");
  }

  if (espHigh && shHigh && dtHigh) {
    recs.push("CRITICAL: High static pressure + high superheat + high temp split all point to severe airflow restriction as the primary issue. Fix airflow FIRST (filter, coil, ductwork) before adjusting refrigerant charge.");
  }

  if (checks.every((c: any) => c.status === "pass" || c.status === "info")) {
    recs.push("All measured parameters are within acceptable ranges. System is operating as designed. Document these baseline readings for future comparison.");
  }

  recs.push("Recommend enrolling this customer in a Preventive Maintenance Plan. Regular scheduled maintenance (bi-annual for most systems) catches developing issues early, extends equipment lifespan, maintains manufacturer warranty compliance, and ensures peak efficiency — saving the customer money on energy bills and costly emergency repairs.");

  return recs;
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  setupWebSocket(httpServer);

  const publicPaths = ["/api/auth/", "/api/monitoring/", "/api/shelly/webhook", "/api/filter-orders", "/api/shared/", "/api/esp32/", "/api/arduino/readings"];
  app.use("/api", (req: Request, res: Response, next: NextFunction) => {
    if (publicPaths.some(p => req.path.startsWith(p.replace("/api", "")))) return next();
    if (req.path.startsWith("/live/")) return next();
    requireAuth(req, res, next);
  });

  app.get("/api/auth/users", requireAdmin, async (_req: Request, res: Response) => {
    const allUsers = await db.select({
      id: users.id,
      username: users.username,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      createdAt: users.createdAt,
    }).from(users);
    res.json(allUsers);
  });

  app.post("/api/auth/users", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { username, password, displayName, email, role } = req.body;
      if (!username || !password) {
        return res.status(400).json({ error: "Username and password required" });
      }
      const hashed = await bcrypt.hash(password, 10);
      const [newUser] = await db.insert(users).values({
        username: username.toLowerCase().trim(),
        password: hashed,
        displayName: displayName || username,
        email: email || null,
        role: role || "technician",
      }).returning();
      res.json({ id: newUser.id, username: newUser.username, displayName: newUser.displayName, role: newUser.role });
    } catch (err: any) {
      if (err.message?.includes("duplicate")) {
        return res.status(400).json({ error: "Username already exists" });
      }
      res.status(500).json({ error: "Failed to create user" });
    }
  });

  app.delete("/api/auth/users/:id", requireAdmin, async (req: Request, res: Response) => {
    const { id } = req.params;
    if (id === req.session.userId) {
      return res.status(400).json({ error: "Cannot delete your own account" });
    }
    await db.delete(users).where(eq(users.id, id));
    res.json({ ok: true });
  });

  app.patch("/api/auth/users/:id", requireAdmin, async (req: Request, res: Response) => {
    const { id } = req.params;
    const { displayName, email, role, password } = req.body;
    const updates: any = {};
    if (displayName !== undefined) updates.displayName = displayName;
    if (email !== undefined) updates.email = email;
    if (role !== undefined) updates.role = role;
    if (password) updates.password = await bcrypt.hash(password, 10);
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: "No fields to update" });
    }
    await db.update(users).set(updates).where(eq(users.id, id));
    res.json({ ok: true });
  });

  try {
    const arduinoDevices = await db.select().from(shellyDevices)
      .where(
        and(
          eq(shellyDevices.cloudEnabled, "true"),
          sql`${shellyDevices.deviceType} IN ('arduino_r4', 'arduino_cloud')`
        )
      );
    for (const dev of arduinoDevices) {
      await db.update(shellyDevices)
        .set({ cloudEnabled: "false", cloudDeviceId: null, cloudServer: null })
        .where(eq(shellyDevices.id, dev.id));
      console.log(`[startup] Removed cloud-link from Arduino device: ${dev.name} (${dev.id})`);
    }

    const allArduino = await db.select().from(shellyDevices)
      .where(sql`${shellyDevices.deviceType} IN ('arduino_r4', 'arduino_cloud')`);
    for (const dev of allArduino) {
      const ls = dev.lastStatus as any;
      if (ls?.sensors && Array.isArray(ls.sensors)) {
        const hasShellySensors = ls.sensors.some((s: any) => s.id >= 100 && s.id <= 104 && s.type === "temperature");
        if (hasShellySensors) {
          const cleanedStatus = { ...ls, sensors: [], online: false, lastPollAt: new Date().toISOString() };
          await db.update(shellyDevices)
            .set({ lastStatus: cleanedStatus })
            .where(eq(shellyDevices.id, dev.id));
          console.log(`[startup] Cleared corrupted Shelly sensor data from Arduino device: ${dev.name} (${dev.id})`);
        }
      }
    }
  } catch (e: any) {
    console.error("[startup] Arduino cloud cleanup error:", e.message);
  }

  const jobberPdfDir = path.join(process.cwd(), "public", "jobber-pdfs");
  if (!fs.existsSync(jobberPdfDir)) {
    fs.mkdirSync(jobberPdfDir, { recursive: true });
  }
  app.use("/jobber-pdfs", (await import("express")).default.static(jobberPdfDir));

  const allSessions = await storage.getSessions();
  for (const s of allSessions) {
    if (s.shareToken) {
      authorizeSession(s.id);
    }
  }

  app.get("/api/static-map", async (req, res) => {
    const address = req.query.address as string;
    if (!address) return res.status(400).json({ message: "address is required" });
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) return res.status(500).json({ message: "Maps API key not configured" });
    try {
      const mapUrl = `https://maps.googleapis.com/maps/api/staticmap?center=${encodeURIComponent(address)}&zoom=15&size=600x200&scale=2&markers=color:red|${encodeURIComponent(address)}&key=${apiKey}`;
      const response = await fetch(mapUrl);
      if (!response.ok) return res.status(502).json({ message: "Map image fetch failed" });
      res.setHeader("Content-Type", response.headers.get("content-type") || "image/png");
      res.setHeader("Cache-Control", "public, max-age=86400");
      const buffer = Buffer.from(await response.arrayBuffer());
      res.send(buffer);
    } catch {
      res.status(500).json({ message: "Failed to fetch map" });
    }
  });

  app.get("/api/turn-credentials", (_req, res) => {
    const turnApiKey = process.env.METERED_TURN_API_KEY;
    if (turnApiKey) {
      fetch(`https://hvacpro.metered.live/api/v1/turn/credentials?apiKey=${turnApiKey}`)
        .then(r => r.json())
        .then(servers => res.json({ iceServers: servers }))
        .catch(() => res.json({ iceServers: [] }));
    } else {
      res.json({
        iceServers: [
          { urls: "turn:openrelay.metered.ca:80", username: "openrelayproject", credential: "openrelayproject" },
          { urls: "turn:openrelay.metered.ca:443", username: "openrelayproject", credential: "openrelayproject" },
          { urls: "turns:openrelay.metered.ca:443", username: "openrelayproject", credential: "openrelayproject" },
        ]
      });
    }
  });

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

  app.get("/api/dashboard/summary", async (_req, res) => {
    try {
      const [sessions, diagnostics] = await Promise.all([
        storage.getSessions(),
        storage.getRecentDiagnostics(50),
      ]);
      const activeSessions = sessions.filter(s => s.status === "active").length;
      const completedSessions = sessions.filter(s => s.status === "completed").length;
      const warnings = diagnostics.filter(d => d.status === "warning").length;
      const failures = diagnostics.filter(d => d.status === "fail").length;
      const recentSessions = sessions.slice(0, 5).map(s => ({
        id: s.id,
        name: s.name,
        status: s.status,
        systemType: s.systemType,
        refrigerantType: s.refrigerantType,
      }));
      const recentDiagnostics = diagnostics.slice(0, 6).map(d => ({
        id: d.id,
        sessionId: d.sessionId,
        parameter: d.parameter,
        category: d.category,
        value: d.value,
        unit: d.unit,
        status: d.status,
      }));
      res.json({
        activeSessions,
        completedSessions,
        warnings,
        failures,
        recentSessions,
        recentDiagnostics,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/sessions", async (req, res) => {
    const sessions = await storage.getSessions();
    if (req.query.slim === "true") {
      const slim = sessions.map(s => ({
        id: s.id,
        name: s.name,
        status: s.status,
        systemType: s.systemType,
        refrigerantType: s.refrigerantType,
        sessionMode: s.sessionMode,
        customerName: s.customerName,
        customerId: s.customerId,
        createdAt: s.createdAt,
      }));
      return res.json(slim);
    }
    res.json(sessions);
  });

  app.get("/api/sessions/active-jobs", async (req, res) => {
    try {
      const sessions = await storage.getSessions();
      const activeSessions = sessions.filter(s => s.status === "active");
      const results = await Promise.all(
        activeSessions.map(async (session) => {
          const readings = await storage.getReadingsBySession(session.id);
          const latestReading = readings.length > 0 ? readings[readings.length - 1] : null;
          return {
            id: session.id,
            name: session.name,
            status: session.status,
            systemType: session.systemType,
            refrigerantType: session.refrigerantType,
            customerName: session.customerName,
            customerId: session.customerId,
            createdAt: session.createdAt,
            shareToken: session.shareToken,
            readingCount: readings.length,
            latestReading,
          };
        })
      );
      res.json(results);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/sessions/:id", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });
    res.json(session);
  });

  app.post("/api/sessions", async (req, res) => {
    const parsed = insertTestSessionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });
    const sessionData = { ...parsed.data };
    if (req.session?.userId) {
      sessionData.technicianName = req.session.displayName || req.session.username;
      sessionData.technicianId = req.session.userId;
    }
    const session = await storage.createSession(sessionData);
    res.status(201).json(session);
  });

  app.delete("/api/sessions/:id", async (req, res) => {
    try {
      await storage.deleteSession(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/sessions/:id", async (req, res) => {
    const beforeSession = await storage.getSession(req.params.id);
    const session = await storage.updateSession(req.params.id, req.body);
    if (!session) return res.status(404).json({ message: "Session not found" });

    if (req.body.status === "completed" && beforeSession?.status !== "completed" && session.customerName) {
      try {
        let customerId = session.customerId;
        if (!customerId) {
          const allCustomers = await storage.getCustomers();
          const existing = allCustomers.find(c => c.name.toLowerCase().trim() === session.customerName!.toLowerCase().trim());
          if (existing) {
            customerId = existing.id;
          } else {
            const newCustomer = await storage.createCustomer({
              name: session.customerName,
              address: session.customerAddress || undefined,
            });
            customerId = newCustomer.id;
          }
          await storage.updateSession(session.id, { customerId });
        }

        if (session.outdoorUnitMake || session.outdoorUnitModel) {
          const existingEquip = await storage.getEquipmentByCustomer(customerId);
          const alreadyExists = existingEquip.some(e =>
            e.serial && session.outdoorUnitSerial && e.serial === session.outdoorUnitSerial
          );
          if (!alreadyExists) {
            await storage.createEquipment({
              customerId,
              unitType: "outdoor",
              make: session.outdoorUnitMake || undefined,
              model: session.outdoorUnitModel || undefined,
              serial: session.outdoorUnitSerial || undefined,
              specs: session.outdoorUnitSpecs || undefined,
            });
          }
        }
        if (session.indoorUnitMake || session.indoorUnitModel) {
          const existingEquip = await storage.getEquipmentByCustomer(customerId);
          const alreadyExists = existingEquip.some(e =>
            e.serial && session.indoorUnitSerial && e.serial === session.indoorUnitSerial
          );
          if (!alreadyExists) {
            await storage.createEquipment({
              customerId,
              unitType: "indoor",
              make: session.indoorUnitMake || undefined,
              model: session.indoorUnitModel || undefined,
              serial: session.indoorUnitSerial || undefined,
              specs: session.indoorUnitSpecs || undefined,
            });
          }
        }
      } catch (err) {
        console.error("Auto-link customer/equipment error:", err);
      }

      captureSessionMemory(session).catch(err =>
        console.error("[Brain] Async memory capture failed:", err)
      );

      if (customerId && (session.visitType === "service_call" || session.visitType === "emergency")) {
        (async () => {
          try {
            const activeAlerts = await db.select().from(predictiveAlerts)
              .where(and(
                eq(predictiveAlerts.customerId, customerId!),
                eq(predictiveAlerts.resolved, "false")
              ));

            if (activeAlerts.length > 0) {
              await capturePredictionRepairCorrelation({
                sessionId: session.id,
                customerId: customerId!,
                customerName: session.customerName ?? null,
                sessionName: session.name || "Untitled Session",
                visitType: session.visitType ?? "service_call",
                technicianName: session.technicianName ?? null,
                activeAlerts: activeAlerts.map(a => ({
                  id: a.id,
                  alertCode: (a.derivedValues as any)?.code ?? a.alertName,
                  title: a.title,
                  confidence: (a.rawValues as any)?.confidence ?? 0,
                  severity: a.severity,
                  evidence: (a.rawValues as any)?.evidence ?? [],
                  recommendation: a.recommendedAction ?? "",
                  createdAt: a.createdAt,
                })),
                sessionNotes: session.notes ?? null,
                systemType: session.systemType ?? undefined,
                equipmentMake: session.outdoorUnitMake ?? undefined,
                equipmentModel: session.outdoorUnitModel ?? undefined,
              });
              console.log(`[Brain] Found ${activeAlerts.length} active predictive alerts for customer ${customerId} — correlation captured`);
            }
          } catch (err) {
            console.error("[Brain] Prediction correlation capture failed:", err);
          }
        })();
      }
    }

    broadcastToSession(req.params.id, { type: "session_update", session });
    res.json(session);
  });

  app.post("/api/sessions/:id/scan-equipment", async (req, res) => {
    try {
      const session = await storage.getSession(req.params.id);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const { imageBase64, unitType } = req.body;
      if (!imageBase64 || !unitType) {
        return res.status(400).json({ message: "imageBase64 and unitType (outdoor|indoor) are required" });
      }
      if (unitType !== "outdoor" && unitType !== "indoor") {
        return res.status(400).json({ message: "unitType must be 'outdoor' or 'indoor'" });
      }
      if (typeof imageBase64 !== "string") {
        return res.status(400).json({ message: "imageBase64 must be a string" });
      }
      const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
      if (imageBase64.length > MAX_IMAGE_SIZE) {
        return res.status(413).json({ message: "Image too large. Maximum size is 10MB." });
      }

      const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");

      const prompt = `You are an expert HVAC technician. Analyze this photo of an HVAC ${unitType} unit nameplate/data plate.

Extract the following information:
- manufacturer (brand name)
- modelNumber (full model number exactly as printed)
- serialNumber (full serial number exactly as printed)
- refrigerantType (e.g. R-410A, R-22, R-32)
- tonnage (nominal cooling capacity in tons, decode from model number if visible)
- seerRating (SEER or SEER2 rating if visible)
- voltage (rated voltage)
- minCircuitAmpacity (MCA if visible)
- maxFuseSize (MOCP/max fuse if visible)
- rla (rated load amps if visible)
- lra (locked rotor amps if visible)
- yearManufactured (decode from serial number if possible)

Return ONLY valid JSON with these fields. Use null for any field you cannot determine. Do not include any explanation or markdown formatting.

Example response:
{"manufacturer":"Carrier","modelNumber":"24ACC636A003","serialNumber":"2419E12345","refrigerantType":"R-410A","tonnage":3,"seerRating":"16","voltage":"208/230","minCircuitAmpacity":"20","maxFuseSize":"30","rla":"12.5","lra":"65","yearManufactured":"2024"}`;

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{
          role: "user",
          parts: [
            { text: prompt },
            { inlineData: { mimeType: "image/jpeg", data: base64Data } }
          ]
        }]
      });

      const text = response.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return res.status(422).json({ message: "Could not extract equipment data from image", raw: text });
      }

      const equipmentData = JSON.parse(jsonMatch[0]);

      const updateData: Record<string, any> = {};
      const prefix = unitType === "outdoor" ? "outdoorUnit" : "indoorUnit";
      if (equipmentData.manufacturer) updateData[`${prefix}Make`] = equipmentData.manufacturer;
      if (equipmentData.modelNumber) updateData[`${prefix}Model`] = equipmentData.modelNumber;
      if (equipmentData.serialNumber) updateData[`${prefix}Serial`] = equipmentData.serialNumber;

      const specs: Record<string, any> = {};
      for (const key of ["refrigerantType", "tonnage", "seerRating", "voltage", "minCircuitAmpacity", "maxFuseSize", "rla", "lra", "yearManufactured"]) {
        if (equipmentData[key] != null) specs[key] = equipmentData[key];
      }
      if (Object.keys(specs).length > 0) updateData[`${prefix}Specs`] = specs;

      if (equipmentData.refrigerantType && unitType === "outdoor") {
        const normalizedRef = equipmentData.refrigerantType.toUpperCase().replace(/\s+/g, "");
        const matchedRef = ["R-22","R-32","R-134a","R-290","R-404A","R-407A","R-407C","R-410A","R-422D","R-427A","R-438A","R-448A","R-449A","R-452B","R-454B","R-507A","R-513A","R-1234yf","R-1234ze"].find(
          r => r.toUpperCase().replace(/\s+/g, "") === normalizedRef
        );
        if (matchedRef) updateData.refrigerantType = matchedRef;
      }
      if (equipmentData.tonnage && unitType === "outdoor") {
        const ton = parseFloat(equipmentData.tonnage);
        if (!isNaN(ton)) updateData.nominalTonnage = ton;
      }
      if (equipmentData.seerRating && unitType === "outdoor") {
        const seerVal = String(equipmentData.seerRating).replace(/[^0-9.]/g, "");
        if (seerVal) updateData.seerRating = seerVal;
      }

      const updatedSession = await storage.updateSession(req.params.id, updateData);
      broadcastToSession(req.params.id, { type: "session_update", session: updatedSession });

      res.json({ equipmentData, updatedSession });
    } catch (err: any) {
      console.error("Equipment scan error:", err);
      res.status(500).json({ message: "Failed to analyze equipment photo", error: err.message });
    }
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

    const filterAlertKeywords = ["dirty air filter", "air filter", "restricted airflow", "check filter"];
    const filterNeeded = diagnostics.some(d =>
      d.message && filterAlertKeywords.some(kw => d.message!.toLowerCase().includes(kw))
    );

    const failCount = diagnostics.filter(d => d.status === "fail").length;
    const warnCount = diagnostics.filter(d => d.status === "warning").length;
    const overallStatus = failCount > 0 ? "fail" : warnCount > 0 ? "warning" : "pass";

    let customer = null;
    if (session.customerId) {
      customer = await storage.getCustomer(session.customerId);
    }

    const filterOrders = await storage.getFilterOrdersBySession(session.id);
    const pendingFilterOrder = filterOrders.find(o => o.status === "pending");

    res.json({
      session,
      readings,
      diagnostics,
      filterNeeded,
      filterAlreadyOrdered: !!pendingFilterOrder,
      overallStatus,
      failCount,
      warnCount,
      customer: customer ? { name: customer.name, address: customer.address, phone: customer.phone, email: customer.email } : null,
    });
  });

  app.post("/api/shared/:token/filter-order", async (req, res) => {
    const session = await storage.getSessionByShareToken(req.params.token);
    if (!session) return res.status(404).json({ message: "Session not found" });

    const existing = await storage.getFilterOrdersBySession(session.id);
    const hasPending = existing.find(o => o.status === "pending");
    if (hasPending) {
      return res.json({ message: "Filter order already pending", order: hasPending });
    }

    let customer = null;
    if (session.customerId) {
      customer = await storage.getCustomer(session.customerId);
    }

    const order = await storage.createFilterOrder({
      sessionId: session.id,
      customerId: session.customerId || undefined,
      customerName: customer?.name || session.customerName || undefined,
      customerAddress: customer?.address || session.customerAddress || undefined,
      customerPhone: customer?.phone || undefined,
      customerEmail: customer?.email || undefined,
      filterSize: req.body?.filterSize || undefined,
      status: "pending",
      source: "esp32_display",
      notes: req.body?.notes || undefined,
    });

    broadcastToSession(session.id, { type: "filter_order", order });

    res.json({ message: "Filter order submitted", order });
  });

  app.get("/api/filter-orders", async (req, res) => {
    const orders = await storage.getFilterOrders();
    res.json(orders);
  });

  app.patch("/api/filter-orders/:id", async (req, res) => {
    const order = await storage.updateFilterOrder(req.params.id, req.body);
    if (!order) return res.status(404).json({ message: "Order not found" });

    if (order.sessionId) {
      broadcastToSession(order.sessionId, {
        type: "filter_order_status",
        status: order.status,
        orderId: order.id,
      });
    }

    res.json(order);
  });

  app.get("/api/shared/:token/monitoring", async (req, res) => {
    try {
      const session = await storage.getSessionByShareToken(req.params.token);
      if (!session) return res.status(404).json({ message: "Session not found" });

      if (!session.customerId) {
        return res.json({ message: "No customer linked", devices: [] });
      }

      const customer = await storage.getCustomer(session.customerId);
      const devices = await db.select().from(shellyDevices)
        .where(eq(shellyDevices.customerId, session.customerId));

      const onlineDevices = devices.filter(d => d.isActive === "true" && d.lastStatus && (d.lastStatus as any).online);

      const monitoringData = onlineDevices.map(dev => {
        const status = dev.lastStatus as any;
        const roles = (dev.sensorRoles || {}) as Record<string, string>;

        let supplyTemp: number | null = null;
        let returnTemp: number | null = null;
        let suctionLineTemp: number | null = null;
        let liquidLineTemp: number | null = null;
        let humidity: number | null = null;
        let outdoorTemp: number | null = null;

        if (status?.sensors) {
          for (const sensor of status.sensors) {
            const sensorKey = `temperature:${sensor.id}`;
            const role = roles[sensorKey];
            if (role === "supply" && sensor.tF != null) supplyTemp = sensor.tF;
            else if (role === "return" && sensor.tF != null) returnTemp = sensor.tF;
            else if (role === "suction" && sensor.tF != null) suctionLineTemp = sensor.tF;
            else if (role === "liquid" && sensor.tF != null) liquidLineTemp = sensor.tF;
            else if (role === "outdoor" && sensor.tF != null) outdoorTemp = sensor.tF;

            if (sensor.rh != null && humidity == null) humidity = sensor.rh;
          }
        }

        const tempSplit = (returnTemp != null && supplyTemp != null)
          ? Math.round((Math.abs(supplyTemp - returnTemp)) * 10) / 10
          : null;

        return {
          deviceId: dev.id,
          name: dev.name,
          deviceType: dev.deviceType,
          online: true,
          voltage: status?.voltage || null,
          power: status?.apower || null,
          current: status?.current || null,
          supplyTemp,
          returnTemp,
          suctionLineTemp,
          liquidLineTemp,
          humidity,
          outdoorTemp,
          tempSplit,
          lastPollAt: status?.lastPollAt || null,
        };
      });

      const filterAlertKeywords = ["dirty air filter", "air filter", "restricted airflow", "check filter"];
      const diagnostics = await storage.getDiagnosticsBySession(session.id);
      let filterNeeded = diagnostics.some(d =>
        d.message && filterAlertKeywords.some(kw => d.message!.toLowerCase().includes(kw))
      );

      const demoMode = req.query.demo as string;
      if (demoMode === "filter") filterNeeded = true;

      const filterOrders = await storage.getFilterOrdersBySession(session.id);
      const pendingFilterOrder = filterOrders.find(o => o.status === "pending");

      const hasIssues = monitoringData.some(d => {
        if (d.tempSplit != null && (d.tempSplit < 10 || d.tempSplit > 30)) return true;
        return false;
      });

      let weather = null;
      if (customer && customer.latitude && customer.longitude) {
        try {
          const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${customer.latitude}&longitude=${customer.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto&forecast_days=1`;
          const weatherRes = await fetch(weatherUrl);
          if (weatherRes.ok) {
            const wd = await weatherRes.json() as any;
            weather = {
              temperature: wd.current?.temperature_2m ?? null,
              feelsLike: wd.current?.apparent_temperature ?? null,
              humidity: wd.current?.relative_humidity_2m ?? null,
              windSpeed: wd.current?.wind_speed_10m ?? null,
              weatherCode: wd.current?.weather_code ?? 0,
              high: wd.daily?.temperature_2m_max?.[0] ?? null,
              low: wd.daily?.temperature_2m_min?.[0] ?? null,
            };
          }
        } catch (e) {
          console.log("[Weather] Failed to fetch:", (e as Error).message);
        }
      }

      res.json({
        customer: customer ? { name: customer.name, address: customer.address } : null,
        sessionId: session.id,
        devices: monitoringData,
        overallStatus: hasIssues || (demoMode === "filter") ? "warning" : "pass",
        filterNeeded,
        filterAlreadyOrdered: !!pendingFilterOrder,
        weather,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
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

    if (body.lowPressure != null) body.lowPressure = Number(body.lowPressure);
    if (body.highPressure != null) body.highPressure = Number(body.highPressure);
    if (body.suctionLineTemp != null) body.suctionLineTemp = Number(body.suctionLineTemp);
    if (body.liquidLineTemp != null) body.liquidLineTemp = Number(body.liquidLineTemp);

    const refrigerant = session.refrigerantType;
    const hasPTData = refrigerant in PT_TABLES;

    const ptWarnings: string[] = [];
    if (body.lowPressure != null && body.suctionLineTemp != null && body.superheat == null) {
      if (hasPTData) {
        const sh = calculateSuperheat(body.lowPressure, body.suctionLineTemp, refrigerant);
        if (sh !== null) body.superheat = sh;
      } else {
        ptWarnings.push(`Superheat not calculated: no PT data for refrigerant ${refrigerant}`);
      }
    }
    if (body.highPressure != null && body.liquidLineTemp != null && body.subcooling == null) {
      if (hasPTData) {
        const sc = calculateSubcooling(body.highPressure, body.liquidLineTemp, refrigerant);
        if (sc !== null) body.subcooling = sc;
      } else {
        ptWarnings.push(`Subcooling not calculated: no PT data for refrigerant ${refrigerant}`);
      }
    }
    if (body.lowPressure != null && body.highPressure != null && body.compressionRatio == null) {
      const lp = Number(body.lowPressure);
      const hp = Number(body.highPressure);
      if (!isNaN(lp) && !isNaN(hp) && lp > 0) {
        const atm = body.atmosphericPressure || 14.696;
        body.compressionRatio = Math.round(((hp + atm) / (lp + atm)) * 10) / 10;
      }
    }

    const parsed = insertReadingSchema.safeParse(body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });

    if (session.status === "completed") {
      await storage.updateSession(session.id, { status: "active", completedAt: null });
      broadcastToSession(session.id, { type: "session_update", session: { ...session, status: "active", completedAt: null } });
    }

    const reading = await storage.createReading(parsed.data);

    await storage.deleteDiagnosticsBySession(session.id);
    const isQuickCheck = body.readingType === "quick_check";
    const checks = isQuickCheck
      ? runQuickCheckServerDiagnostics(reading, session.systemType, session)
      : runServerDiagnostics(reading, session.refrigerantType, session.systemType, session);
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

    const response: Record<string, unknown> = { ...reading };
    if (ptWarnings.length > 0) {
      response.warnings = ptWarnings;
    }
    res.status(201).json(response);
  });

  app.patch("/api/readings/:id", async (req, res) => {
    const existing = await storage.getReading(req.params.id);
    if (!existing) return res.status(404).json({ message: "Reading not found" });

    const session = await storage.getSession(existing.sessionId);
    if (!session) return res.status(404).json({ message: "Session not found" });

    const body = { ...req.body };
    delete body.id;
    delete body.sessionId;
    delete body.timestamp;

    if (body.lowPressure != null && body.suctionLineTemp != null) {
      const sh = calculateSuperheat(body.lowPressure, body.suctionLineTemp, session.refrigerantType);
      if (sh !== null) body.superheat = sh;
    }
    if (body.highPressure != null && body.liquidLineTemp != null) {
      const sc = calculateSubcooling(body.highPressure, body.liquidLineTemp, session.refrigerantType);
      if (sc !== null) body.subcooling = sc;
    }
    if (body.lowPressure != null && body.highPressure != null) {
      const atm = body.atmosphericPressure || existing.atmosphericPressure || 14.696;
      body.compressionRatio = Math.round(((body.highPressure + atm) / (body.lowPressure + atm)) * 10) / 10;
    }

    const updated = await storage.updateReading(req.params.id, body);
    if (!updated) return res.status(500).json({ message: "Failed to update reading" });

    await storage.deleteDiagnosticsBySession(session.id);
    const isQuickCheck = (updated.readingType || existing.readingType) === "quick_check";
    const checks = isQuickCheck
      ? runQuickCheckServerDiagnostics(updated, session.systemType, session)
      : runServerDiagnostics(updated, session.refrigerantType, session.systemType, session);
    for (const check of checks) {
      await storage.createDiagnosticResult({
        sessionId: session.id,
        readingId: updated.id,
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
      reading: updated,
      diagnostics: checks,
    });

    res.json(updated);
  });

  app.delete("/api/readings/:id", async (req, res) => {
    const existing = await storage.getReading(req.params.id);
    if (!existing) return res.status(404).json({ message: "Reading not found" });
    await storage.deleteReading(req.params.id);
    res.json({ message: "Reading deleted" });
  });

  app.get("/api/diagnostics/recent", async (_req, res) => {
    const diagnostics = await storage.getRecentDiagnostics(50);
    res.json(diagnostics);
  });

  app.get("/api/address-autocomplete", async (req, res) => {
    const input = req.query.input as string;
    if (!input || input.length < 3) return res.json([]);
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) return res.json([]);
    try {
      const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(input)}&types=address&components=country:us&key=${apiKey}`;
      const response = await fetch(url);
      const data = await response.json() as any;
      if (data.predictions) {
        res.json(data.predictions.map((p: any) => ({
          description: p.description,
          placeId: p.place_id,
        })));
      } else {
        res.json([]);
      }
    } catch {
      res.json([]);
    }
  });

  app.get("/api/geocode-weather", async (req, res) => {
    const address = req.query.address as string;
    if (!address) return res.status(400).json({ message: "Address required" });
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) return res.status(500).json({ message: "Google Maps API not configured" });
    try {
      const geocodeUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${apiKey}`;
      const geoRes = await fetch(geocodeUrl);
      const geoData = await geoRes.json() as any;
      if (!geoData.results?.length) {
        return res.status(404).json({ message: "Address not found" });
      }
      const { lat, lng } = geoData.results[0].geometry.location;
      res.json({ latitude: lat, longitude: lng });
    } catch {
      res.status(500).json({ message: "Geocoding failed" });
    }
  });

  app.get("/api/search", async (req, res) => {
    const q = ((req.query.q as string) || "").toLowerCase().trim();
    if (!q || q.length < 2) return res.json({ customers: [], sessions: [], equipment: [] });

    const [allCustomers, allSessions, allReports] = await Promise.all([
      storage.getCustomers(),
      storage.getSessions(),
      storage.getReports(),
    ]);

    const customers = allCustomers.filter(c =>
      c.name.toLowerCase().includes(q) ||
      (c.address || "").toLowerCase().includes(q) ||
      (c.phone || "").includes(q) ||
      (c.email || "").toLowerCase().includes(q)
    ).slice(0, 5).map(c => ({ id: c.id, name: c.name, address: c.address, type: "customer" as const }));

    const sessions = allSessions.filter(s =>
      (s.name || "").toLowerCase().includes(q) ||
      (s.customerName || "").toLowerCase().includes(q) ||
      (s.customerAddress || "").toLowerCase().includes(q) ||
      (s.outdoorUnitMake || "").toLowerCase().includes(q) ||
      (s.outdoorUnitModel || "").toLowerCase().includes(q) ||
      (s.outdoorUnitSerial || "").toLowerCase().includes(q) ||
      (s.indoorUnitMake || "").toLowerCase().includes(q) ||
      (s.indoorUnitModel || "").toLowerCase().includes(q) ||
      (s.indoorUnitSerial || "").toLowerCase().includes(q) ||
      (s.systemType || "").toLowerCase().includes(q) ||
      (s.refrigerantType || "").toLowerCase().includes(q)
    ).slice(0, 5).map(s => ({ id: s.id, name: s.name, customerName: s.customerName, status: s.status, type: "session" as const }));

    const reports = allReports.filter(r =>
      (r.title || "").toLowerCase().includes(q) ||
      (r.summary || "").toLowerCase().includes(q)
    ).slice(0, 3).map(r => ({ id: r.id, title: r.title, type: "report" as const }));

    res.json({ customers, sessions, reports });
  });

  app.get("/api/customers/monitoring", async (_req, res) => {
    try {
      const [allCustomers, allSessions, allReports] = await Promise.all([
        storage.getCustomers(),
        storage.getSessions(),
        storage.getReports(),
      ]);

      const monitoringData = await Promise.all(allCustomers.map(async (customer) => {
        const custSessions = allSessions.filter(s => s.customerId === customer.id);
        const custSessionIds = new Set(custSessions.map(s => s.id));
        const custReports = allReports.filter(r => custSessionIds.has(r.sessionId));
        const custEquipment = await storage.getEquipmentByCustomer(customer.id);

        const latestReport = custReports.length > 0
          ? custReports.reduce((a, b) => new Date(a.createdAt!) > new Date(b.createdAt!) ? a : b)
          : null;

        let operatingGrade: number | null = null;
        let gradeBreakdown: Record<string, { score: number; value: number | null; status: string }> = {};
        let assumedConditions: Record<string, number | null> = {};

        if (latestReport) {
          const diags = (latestReport.diagnosticData as any[]) || [];
          const perf = (latestReport.performanceCalcs as any) || {};
          const readings = (latestReport.readingsSummary as any) || {};

          const superheatDiag = diags.find((d: any) => d.parameter === "Superheat");
          const subcoolingDiag = diags.find((d: any) => d.parameter === "Subcooling");
          const tempSplitDiag = diags.find((d: any) => d.parameter === "Temperature Split");
          const staticPressureDiag = diags.find((d: any) => d.parameter === "Total External Static Pressure");

          const gradeFromDiag = (diag: any): number => {
            if (!diag) return 0;
            if (diag.status === "pass") return 2;
            if (diag.status === "warning") return 1;
            return 0;
          };

          const superheatScore = gradeFromDiag(superheatDiag);
          const subcoolingScore = gradeFromDiag(subcoolingDiag);
          const tempSplitScore = gradeFromDiag(tempSplitDiag);
          const staticPressureScore = gradeFromDiag(staticPressureDiag);

          let eerScore = 0;
          const eer = perf.eer;
          const seer = perf.approxSeer;
          const efficiencyValue = seer || eer;
          if (efficiencyValue) {
            if (efficiencyValue >= 14) eerScore = 2;
            else if (efficiencyValue >= 10) eerScore = 1.5;
            else if (efficiencyValue >= 8) eerScore = 1;
            else eerScore = 0.5;
          }

          const rawScore = superheatScore + subcoolingScore + tempSplitScore + staticPressureScore + eerScore;
          operatingGrade = Math.round(rawScore);
          if (operatingGrade > 10) operatingGrade = 10;
          if (operatingGrade < 1) operatingGrade = 1;

          gradeBreakdown = {
            superheat: { score: superheatScore, value: readings.superheat ?? null, status: superheatDiag?.status || "unknown" },
            subcooling: { score: subcoolingScore, value: readings.subcooling ?? null, status: subcoolingDiag?.status || "unknown" },
            temperatureSplit: { score: tempSplitScore, value: perf.tempSplitActual ?? null, status: tempSplitDiag?.status || "unknown" },
            staticPressure: { score: staticPressureScore, value: readings.totalExternalStaticPressure ?? null, status: staticPressureDiag?.status || "unknown" },
            efficiency: { score: eerScore, value: efficiencyValue ?? null, status: eerScore >= 2 ? "pass" : eerScore >= 1 ? "warning" : "fail" },
          };

          assumedConditions = {
            superheat: readings.superheat ?? null,
            subcooling: readings.subcooling ?? null,
            temperatureSplit: perf.tempSplitActual ?? null,
            staticPressure: readings.totalExternalStaticPressure ?? null,
            efficiency: efficiencyValue ?? null,
          };
        }

        const completedSessions = custSessions.filter(s => s.status === "completed").length;
        const activeSessions = custSessions.filter(s => s.status === "active");
        const lastServiceDate = custSessions.length > 0
          ? custSessions.reduce((a, b) => new Date(a.createdAt!) > new Date(b.createdAt!) ? a : b).createdAt
          : null;

        let connectionStatus: "online" | "low_wifi" | "offline" = "offline";
        let lastReadingAge: number | null = null;
        if (activeSessions.length > 0) {
          const activeSessionIds = activeSessions.map(s => s.id);
          let latestReadingTime: Date | null = null;
          for (const sid of activeSessionIds) {
            const latestReading = await storage.getLatestReading(sid);
            if (latestReading && latestReading.timestamp) {
              const t = new Date(latestReading.timestamp);
              if (!latestReadingTime || t > latestReadingTime) latestReadingTime = t;
            }
          }
          if (latestReadingTime) {
            lastReadingAge = Date.now() - latestReadingTime.getTime();
            const fiveMin = 5 * 60 * 1000;
            const thirtyMin = 30 * 60 * 1000;
            if (lastReadingAge < fiveMin) {
              connectionStatus = "online";
            } else if (lastReadingAge < thirtyMin) {
              connectionStatus = "low_wifi";
            } else {
              connectionStatus = "offline";
            }
          } else {
            connectionStatus = "low_wifi";
          }
        }

        const custDevices = await db.select().from(shellyDevices).where(eq(shellyDevices.customerId, customer.id));
        const hasRemoteMonitoring = custDevices.some(d => d.webhookConfigured === "true" || d.cloudEnabled === "true");
        const shellyLive = custDevices.map(dev => {
          const ls = dev.lastStatus as any;
          return {
            deviceId: dev.id,
            name: dev.name,
            deviceType: dev.deviceType,
            sensorRoles: dev.sensorRoles || {},
            sensors: ls?.sensors || [],
            online: ls?.online === true,
            apower: ls?.apower ?? null,
            voltage: ls?.voltage ?? null,
            healthScore: dev.healthScore ?? 100,
            remoteEnabled: dev.webhookConfigured === "true" || dev.cloudEnabled === "true",
            aiState: ls?.aiState ?? null,
            ctClamp: ls?.ctClamp ?? null,
            isActive: dev.isActive !== "false",
          };
        });

        return {
          customer,
          equipment: custEquipment,
          totalSessions: custSessions.length,
          completedSessions,
          activeSessions: activeSessions.length,
          totalReports: custReports.length,
          lastServiceDate,
          latestReportStatus: latestReport?.overallStatus || null,
          operatingGrade,
          gradeBreakdown,
          assumedConditions,
          connectionStatus,
          lastReadingAge,
          latestDiagnostics: latestReport ? (latestReport.diagnosticData as any[]) || [] : [],
          latestRecommendations: latestReport ? (latestReport.recommendations as string[]) || [] : [],
          shellyDevices: shellyLive,
          hasRemoteMonitoring,
        };
      }));

      res.json(monitoringData);
    } catch (err) {
      console.error("Monitoring endpoint error:", err);
      res.status(500).json({ message: "Failed to load monitoring data" });
    }
  });

  app.get("/api/esp32/customers", async (req, res) => {
    try {
      const q = ((req.query.q as string) || "").toLowerCase().trim();
      const allCustomers = await storage.getCustomers();
      const filtered = q.length > 0
        ? allCustomers.filter(c => c.name.toLowerCase().includes(q))
        : allCustomers;
      const results = filtered.slice(0, 8).map(c => ({
        id: c.id,
        name: c.name,
        address: c.address || "",
      }));
      res.json(results);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/esp32/setup", async (req, res) => {
    try {
      const { customerId } = req.body;
      if (!customerId) return res.status(400).json({ message: "customerId required" });

      const customer = await storage.getCustomer(customerId);
      if (!customer) return res.status(404).json({ message: "Customer not found" });

      const sessions = await storage.getSessionsByCustomer(customerId);
      let session = sessions.find(s => s.shareToken && s.status === "active");

      if (!session) {
        session = sessions.find(s => s.status === "active");
      }

      if (!session) {
        session = await storage.createSession({
          name: `${customer.name} Monitor`,
          status: "active",
          systemType: "",
          refrigerantType: "",
          customerId,
        });
      }

      let token = session.shareToken;
      if (!token) {
        token = crypto.randomBytes(16).toString("hex");
        await storage.updateSession(session.id, { shareToken: token });
        authorizeSession(session.id);
      }

      res.json({
        shareToken: token,
        sessionId: session.id,
        customerName: customer.name,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/customers", async (_req, res) => {
    const custs = await storage.getCustomers();
    res.json(custs);
  });

  app.get("/api/customers/:id", async (req, res) => {
    const customer = await storage.getCustomer(req.params.id);
    if (!customer) return res.status(404).json({ message: "Customer not found" });
    res.json(customer);
  });

  app.post("/api/customers", async (req, res) => {
    try {
      const parsed = insertCustomerSchema.parse(req.body);
      const customer = await storage.createCustomer(parsed);
      res.status(201).json(customer);
    } catch (err: any) {
      res.status(400).json({ message: err.message || "Invalid customer data" });
    }
  });

  app.patch("/api/customers/:id", async (req, res) => {
    const updated = await storage.updateCustomer(req.params.id, req.body);
    if (!updated) return res.status(404).json({ message: "Customer not found" });
    res.json(updated);
  });

  app.delete("/api/customers/:id", async (req, res) => {
    await storage.deleteCustomer(req.params.id);
    res.json({ success: true });
  });

  app.get("/api/customers/:id/equipment", async (req, res) => {
    const equip = await storage.getEquipmentByCustomer(req.params.id);
    res.json(equip);
  });

  app.post("/api/customers/:id/equipment", async (req, res) => {
    try {
      const parsed = insertEquipmentSchema.parse({ ...req.body, customerId: req.params.id });
      const equip = await storage.createEquipment(parsed);
      res.status(201).json(equip);
    } catch (err: any) {
      res.status(400).json({ message: err.message || "Invalid equipment data" });
    }
  });

  app.patch("/api/equipment/:id", async (req, res) => {
    const updated = await storage.updateEquipment(req.params.id, req.body);
    if (!updated) return res.status(404).json({ message: "Equipment not found" });
    res.json(updated);
  });

  app.delete("/api/equipment/:id", async (req, res) => {
    await storage.deleteEquipment(req.params.id);
    res.json({ success: true });
  });

  app.get("/api/customers/:id/sessions", async (req, res) => {
    const sessions = await storage.getSessionsByCustomer(req.params.id);
    res.json(sessions);
  });

  const WARRANTY_DATA: Record<string, { parts: number; compressor: number; heatExchanger?: number; registeredParts?: number; registeredCompressor?: number }> = {
    "trane": { parts: 5, compressor: 10, registeredParts: 10, registeredCompressor: 12 },
    "american standard": { parts: 5, compressor: 10, registeredParts: 10, registeredCompressor: 12 },
    "carrier": { parts: 5, compressor: 10, registeredParts: 10, registeredCompressor: 10 },
    "bryant": { parts: 5, compressor: 10, registeredParts: 10, registeredCompressor: 10 },
    "lennox": { parts: 5, compressor: 5, registeredParts: 10, registeredCompressor: 10 },
    "goodman": { parts: 5, compressor: 10, registeredParts: 10, registeredCompressor: 10 },
    "daikin": { parts: 5, compressor: 10, registeredParts: 12, registeredCompressor: 12 },
    "amana": { parts: 5, compressor: 10, registeredParts: 10, registeredCompressor: 10, heatExchanger: 20 },
    "rheem": { parts: 5, compressor: 5, registeredParts: 10, registeredCompressor: 10 },
    "ruud": { parts: 5, compressor: 5, registeredParts: 10, registeredCompressor: 10 },
    "york": { parts: 5, compressor: 10, registeredParts: 10, registeredCompressor: 10 },
    "coleman": { parts: 5, compressor: 10, registeredParts: 10, registeredCompressor: 10 },
    "heil": { parts: 5, compressor: 10, registeredParts: 10, registeredCompressor: 10 },
    "tempstar": { parts: 5, compressor: 10, registeredParts: 10, registeredCompressor: 10 },
    "comfortmaker": { parts: 5, compressor: 10, registeredParts: 10, registeredCompressor: 10 },
    "maytag": { parts: 5, compressor: 10, registeredParts: 12, registeredCompressor: 12 },
    "frigidaire": { parts: 5, compressor: 5, registeredParts: 10, registeredCompressor: 10 },
    "mitsubishi": { parts: 5, compressor: 7, registeredParts: 12, registeredCompressor: 12 },
    "fujitsu": { parts: 5, compressor: 5, registeredParts: 10, registeredCompressor: 10 },
    "bosch": { parts: 5, compressor: 5, registeredParts: 10, registeredCompressor: 10 },
  };

  app.get("/api/equipment/:id/warranty", async (req, res) => {
    const equip = await storage.getEquipment(req.params.id);
    if (!equip) return res.status(404).json({ message: "Equipment not found" });

    const make = (equip.make || "").toLowerCase().trim();
    const specs = (equip.specs || {}) as any;
    const yearMfg = specs.yearManufactured ? parseInt(specs.yearManufactured) : null;
    const currentYear = new Date().getFullYear();

    const brandInfo = Object.entries(WARRANTY_DATA).find(([brand]) => make.includes(brand));

    if (!brandInfo || !yearMfg) {
      return res.json({
        warrantyStatus: "unknown",
        make: equip.make,
        yearManufactured: yearMfg,
        message: !brandInfo ? "Manufacturer warranty data not available for this brand" : "Year of manufacture unknown - cannot estimate warranty",
        partsWarranty: null,
        compressorWarranty: null,
      });
    }

    const [, terms] = brandInfo;
    const age = currentYear - yearMfg;
    const partsYears = terms.registeredParts || terms.parts;
    const compressorYears = terms.registeredCompressor || terms.compressor;
    const partsRemaining = Math.max(0, partsYears - age);
    const compressorRemaining = Math.max(0, compressorYears - age);
    const heatExRemaining = terms.heatExchanger ? Math.max(0, terms.heatExchanger - age) : null;

    const anyActive = partsRemaining > 0 || compressorRemaining > 0 || (heatExRemaining !== null && heatExRemaining > 0);

    res.json({
      warrantyStatus: anyActive ? "active" : "expired",
      make: equip.make,
      yearManufactured: yearMfg,
      age,
      partsWarranty: { totalYears: partsYears, remainingYears: partsRemaining, status: partsRemaining > 0 ? "active" : "expired" },
      compressorWarranty: { totalYears: compressorYears, remainingYears: compressorRemaining, status: compressorRemaining > 0 ? "active" : "expired" },
      heatExchangerWarranty: terms.heatExchanger ? { totalYears: terms.heatExchanger, remainingYears: heatExRemaining, status: (heatExRemaining || 0) > 0 ? "active" : "expired" } : null,
      registeredTerms: terms.registeredParts ? { parts: terms.registeredParts, compressor: terms.registeredCompressor } : null,
      unregisteredTerms: { parts: terms.parts, compressor: terms.compressor },
      message: anyActive
        ? `Warranty coverage active. Equipment is ${age} year(s) old.`
        : `Warranty expired. Equipment is ${age} year(s) old, exceeding all coverage periods.`,
      note: "Warranty estimates assume product registration. Unregistered units may have shorter coverage. Verify with manufacturer for exact terms.",
    });
  });

  app.post("/api/warranty-check", async (req, res) => {
    const { make: rawMake, specs: rawSpecs } = req.body;
    const make = (rawMake || "").toLowerCase().trim();
    const specs = (rawSpecs || {}) as any;
    const yearMfg = specs.yearManufactured ? parseInt(specs.yearManufactured) : null;
    const currentYear = new Date().getFullYear();

    const brandInfo = Object.entries(WARRANTY_DATA).find(([brand]) => make.includes(brand));

    if (!brandInfo || !yearMfg) {
      return res.json({
        warrantyStatus: "unknown",
        make: rawMake,
        yearManufactured: yearMfg,
        message: !brandInfo ? "Manufacturer warranty data not available for this brand" : "Year of manufacture unknown - cannot estimate warranty",
        partsWarranty: null,
        compressorWarranty: null,
      });
    }

    const [, terms] = brandInfo;
    const age = currentYear - yearMfg;
    const partsYears = terms.registeredParts || terms.parts;
    const compressorYears = terms.registeredCompressor || terms.compressor;
    const partsRemaining = Math.max(0, partsYears - age);
    const compressorRemaining = Math.max(0, compressorYears - age);
    const heatExRemaining = terms.heatExchanger ? Math.max(0, terms.heatExchanger - age) : null;
    const anyActive = partsRemaining > 0 || compressorRemaining > 0 || (heatExRemaining !== null && heatExRemaining > 0);

    res.json({
      warrantyStatus: anyActive ? "active" : "expired",
      make: rawMake,
      yearManufactured: yearMfg,
      age,
      partsWarranty: { totalYears: partsYears, remainingYears: partsRemaining, status: partsRemaining > 0 ? "active" : "expired" },
      compressorWarranty: { totalYears: compressorYears, remainingYears: compressorRemaining, status: compressorRemaining > 0 ? "active" : "expired" },
      heatExchangerWarranty: terms.heatExchanger ? { totalYears: terms.heatExchanger, remainingYears: heatExRemaining, status: (heatExRemaining || 0) > 0 ? "active" : "expired" } : null,
      registeredTerms: terms.registeredParts ? { parts: terms.registeredParts, compressor: terms.registeredCompressor } : null,
      unregisteredTerms: { parts: terms.parts, compressor: terms.compressor },
      message: anyActive
        ? `Warranty coverage active. Equipment is ${age} year(s) old.`
        : `Warranty expired. Equipment is ${age} year(s) old, exceeding all coverage periods.`,
      note: "Warranty estimates assume product registration. Unregistered units may have shorter coverage.",
    });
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

    const { title, summary, readingsSummary, performanceCalcs, recommendations, diagnosticData, overallStatus } = req.body;
    const updateData: any = {};
    if (title !== undefined) updateData.title = title;
    if (summary !== undefined) updateData.summary = summary;
    if (readingsSummary !== undefined) updateData.readingsSummary = readingsSummary;
    if (performanceCalcs !== undefined) updateData.performanceCalcs = performanceCalcs;
    if (recommendations !== undefined) updateData.recommendations = recommendations;
    if (diagnosticData !== undefined) updateData.diagnosticData = diagnosticData;
    if (overallStatus !== undefined) updateData.overallStatus = overallStatus;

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

    const estimatedAirflow = latestReading.airflowEstimated ?? Math.round((session.nominalTonnage || 3) * (session.nominalAirflow || 400));
    let sensibleCapacity = null;
    let dehumidification = null;
    if (latestReading.returnTemp != null && latestReading.supplyTemp != null && estimatedAirflow != null) {
      sensibleCapacity = Math.round(1.08 * estimatedAirflow * (latestReading.returnTemp - latestReading.supplyTemp));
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

    let estimatedEvapTemp: number | null = null;
    let estimatedCondTemp: number | null = null;
    let estimatedLowPressure: number | null = null;
    let estimatedHighPressure: number | null = null;
    let estimatedSuperheat: number | null = null;
    let estimatedSubcooling: number | null = null;
    const isQuickCheck = latestReading.readingType === "quick_check";
    const hasNoGauges = latestReading.lowPressure == null && latestReading.highPressure == null;

    if (isQuickCheck || hasNoGauges) {
      if (latestReading.supplyTemp != null && latestReading.supplyRh != null) {
        const supplyDewPt = calcDewPoint(latestReading.supplyTemp, latestReading.supplyRh);
        estimatedEvapTemp = Math.round((supplyDewPt - 2) * 10) / 10;
      } else if (latestReading.supplyTemp != null) {
        estimatedEvapTemp = Math.round((latestReading.supplyTemp - 35) * 10) / 10;
      }

      if (latestReading.outdoorAirTemp != null) {
        estimatedCondTemp = Math.round((latestReading.outdoorAirTemp + 18) * 10) / 10;
      } else if (latestReading.weatherTemp != null) {
        estimatedCondTemp = Math.round((latestReading.weatherTemp + 18) * 10) / 10;
      }

      if (estimatedEvapTemp != null) {
        estimatedLowPressure = getSatPressure(estimatedEvapTemp, session.refrigerantType);
      }
      if (estimatedCondTemp != null) {
        estimatedHighPressure = getSatPressure(estimatedCondTemp, session.refrigerantType);
      }

      if (estimatedEvapTemp != null && latestReading.suctionLineTemp != null) {
        estimatedSuperheat = Math.round((latestReading.suctionLineTemp - estimatedEvapTemp) * 10) / 10;
      }
      if (estimatedCondTemp != null && latestReading.liquidLineTemp != null) {
        estimatedSubcooling = Math.round((estimatedCondTemp - latestReading.liquidLineTemp) * 10) / 10;
      }
    }

    const tt: string[] = session.testTypes || ["refrigeration", "temperature", "airflow", "static_pressure", "electrical"];
    const hasT = (t: string) => tt.includes(t);

    const typeLabels: string[] = [];
    if (hasT("refrigeration")) typeLabels.push("Refrigeration");
    if (hasT("temperature")) typeLabels.push("Temperature");
    if (hasT("airflow")) typeLabels.push("Airflow");
    if (hasT("static_pressure")) typeLabels.push("Static Pressure");
    if (hasT("electrical")) typeLabels.push("Electrical");
    const reportTitle = tt.length >= 5
      ? (latestReading.readingType === "quick_check" ? `Quick Check - ${session.name}` : `A/C System Test - ${session.name}`)
      : `${typeLabels.join(" + ")} Test - ${session.name}`;

    const reportSummary = tt.length >= 5
      ? (latestReading.readingType === "quick_check"
        ? `Quick Check (non-invasive) for ${session.systemType} system. ${diagnostics.length} checks performed.`
        : `${session.systemType} system using ${session.refrigerantType}. ${diagnostics.length} diagnostic checks performed.`)
      : `${typeLabels.join(", ")} test for ${session.systemType} system. ${diagnostics.length} checks performed.`;

    const filteredDiagnostics = diagnostics.filter(d => {
      const cat = d.category?.toLowerCase() || "";
      if (hasT("refrigeration") && (cat.includes("refriger") || cat.includes("superheat") || cat.includes("subcool") || cat.includes("pressure") || cat.includes("compression"))) return true;
      if (hasT("temperature") && (cat.includes("temp") || cat.includes("split") || cat.includes("air") || cat.includes("humidity") || cat.includes("psychro"))) return true;
      if (hasT("airflow") && (cat.includes("airflow") || cat.includes("cfm"))) return true;
      if (hasT("static_pressure") && (cat.includes("static") || cat.includes("pressure"))) return true;
      if (hasT("electrical") && (cat.includes("electr") || cat.includes("voltage") || cat.includes("amperage") || cat.includes("power"))) return true;
      return tt.length >= 5;
    });

    const overallStatus = filteredDiagnostics.some(d => d.status === "fail") ? "fail"
      : filteredDiagnostics.some(d => d.status === "warning") ? "warning" : "pass";
    const recommendations = generateRecommendations(filteredDiagnostics);

    const report = await storage.createReport({
      sessionId: session.id,
      title: reportTitle,
      summary: reportSummary,
      overallStatus,
      testTypes: tt,
      customerId: session.customerId || null,
      diagnosticData: filteredDiagnostics.map(d => ({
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
        airflowEstimated: latestReading.airflowEstimated ?? estimatedAirflow,
        returnVelocityFpm: latestReading.returnVelocityFpm,
        supplyVelocityFpm: latestReading.supplyVelocityFpm,
        returnOpeningWidth: latestReading.returnOpeningWidth,
        returnOpeningHeight: latestReading.returnOpeningHeight,
        supplyOpeningWidth: latestReading.supplyOpeningWidth,
        supplyOpeningHeight: latestReading.supplyOpeningHeight,
        returnCfm: latestReading.returnCfm,
        supplyCfm: latestReading.supplyCfm,
        supplyStaticPressure: latestReading.supplyStaticPressure,
        returnStaticPressure: latestReading.returnStaticPressure,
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
        estimatedEvapTemp,
        estimatedCondTemp,
        estimatedLowPressure,
        estimatedHighPressure,
        estimatedSuperheat,
        estimatedSubcooling,
        isQuickCheck,
        psychrometrics: (() => {
          const hasR = latestReading.returnTemp != null && latestReading.returnRh != null && latestReading.returnRh! > 0;
          const hasS = latestReading.supplyTemp != null && latestReading.supplyRh != null && latestReading.supplyRh! > 0;
          const rT = latestReading.returnTemp!, rH = latestReading.returnRh!;
          const sT = latestReading.supplyTemp!, sH = latestReading.supplyRh!;
          const rWB = hasR ? calcWetBulb(rT, rH) : null;
          const rDP = hasR ? calcDewPoint(rT, rH) : null;
          const rEnt = hasR ? calcEnthalpy(rT, rH) : null;
          const rHR = hasR ? calcHumidityRatio(rT, rH) : null;
          const rSV = hasR ? calcSpecificVolume(rT, rH) : null;
          const sWB = hasS ? calcWetBulb(sT, sH) : null;
          const sDP = hasS ? calcDewPoint(sT, sH) : null;
          const sEnt = hasS ? calcEnthalpy(sT, sH) : null;
          const sHR = hasS ? calcHumidityRatio(sT, sH) : null;
          const sSV = hasS ? calcSpecificVolume(sT, sH) : null;
          const airflow = latestReading.airflowEstimated ?? estimatedAirflow;
          const tempSplit = (latestReading.returnTemp != null && latestReading.supplyTemp != null) ? Math.round((latestReading.returnTemp - latestReading.supplyTemp) * 10) / 10 : null;
          const enthDiff = (rEnt != null && sEnt != null) ? Math.round((rEnt - sEnt) * 10) / 10 : null;
          const grainsRemoved = (rHR != null && sHR != null) ? Math.round((rHR - sHR) * 7000 * 10) / 10 : null;
          const sensibleBtu = (airflow != null && latestReading.returnTemp != null && latestReading.supplyTemp != null) ? Math.round(1.08 * airflow * (latestReading.returnTemp - latestReading.supplyTemp)) : null;
          const totalBtu = (airflow != null && rEnt != null && sEnt != null) ? Math.round(4.5 * airflow * (rEnt - sEnt)) : null;
          const latentBtu = (totalBtu != null && sensibleBtu != null) ? totalBtu - sensibleBtu : null;
          const shr = (sensibleBtu != null && totalBtu != null && totalBtu !== 0) ? Math.round((sensibleBtu / totalBtu) * 100) / 100 : null;
          return {
            returnAir: hasR ? { wetBulb: rWB, dewPoint: rDP, enthalpy: rEnt, grainsOfMoisture: rHR != null ? Math.round(rHR * 7000 * 10) / 10 : null, humidityRatioGkg: rHR != null ? Math.round(rHR * 1000 * 100) / 100 : null, specificVolume: rSV } : null,
            supplyAir: hasS ? { wetBulb: sWB, dewPoint: sDP, enthalpy: sEnt, grainsOfMoisture: sHR != null ? Math.round(sHR * 7000 * 10) / 10 : null, humidityRatioGkg: sHR != null ? Math.round(sHR * 1000 * 100) / 100 : null, specificVolume: sSV } : null,
            performance: { tempSplit, enthalpyDiff: enthDiff, grainsRemoved, sensibleBtu, latentBtu, totalBtu, shr, airflow: airflow != null ? Math.round(airflow) : null },
          };
        })(),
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
        filterFaceVelocity: null,
        estimatedEvapTemp,
        estimatedCondTemp,
        estimatedLowPressure,
        estimatedHighPressure,
        estimatedSuperheat,
        estimatedSubcooling,
      },
    });

    res.status(201).json(report);
  });

  app.post("/api/customers/:id/master-report", async (req, res) => {
    const customer = await storage.getCustomer(req.params.id);
    if (!customer) return res.status(404).json({ message: "Customer not found" });

    const { reportIds } = req.body;
    if (!reportIds || !Array.isArray(reportIds) || reportIds.length < 2) {
      return res.status(400).json({ message: "At least two report IDs are required" });
    }

    const allReports = await storage.getReports();
    const selectedReports = allReports.filter(r => reportIds.includes(r.id));
    if (selectedReports.length < 2) {
      return res.status(400).json({ message: "At least two valid reports are required" });
    }

    const customerSessions = await storage.getSessionsByCustomer(customer.id);
    const customerSessionIds = new Set(customerSessions.map(s => s.id));
    const invalidReports = selectedReports.filter(r => !customerSessionIds.has(r.sessionId) && (r as any).customerId !== customer.id);
    if (invalidReports.length > 0) {
      return res.status(400).json({ message: "All selected reports must belong to this customer" });
    }

    const mergedReadings: Record<string, any> = {};
    const mergedDiagnostics: any[] = [];
    const mergedRecommendations: string[] = [];
    const allTestTypes = new Set<string>();
    let worstStatus = "pass";

    for (const r of selectedReports) {
      const rs = (r.readingsSummary as Record<string, any>) || {};
      for (const [k, v] of Object.entries(rs)) {
        if (v != null && mergedReadings[k] == null) {
          mergedReadings[k] = v;
        }
      }
      const diags = (r.diagnosticData as any[]) || [];
      for (const d of diags) {
        if (!mergedDiagnostics.some(md => md.parameter === d.parameter && md.category === d.category)) {
          mergedDiagnostics.push(d);
        }
      }
      const recs = (r.recommendations as string[]) || [];
      for (const rec of recs) {
        if (!mergedRecommendations.includes(rec)) {
          mergedRecommendations.push(rec);
        }
      }
      const tt = (r.testTypes as string[]) || [];
      tt.forEach(t => allTestTypes.add(t));
      if (r.overallStatus === "fail") worstStatus = "fail";
      else if (r.overallStatus === "warning" && worstStatus !== "fail") worstStatus = "warning";
    }

    const masterTestTypes = Array.from(allTestTypes);
    const masterReport = await storage.createReport({
      sessionId: selectedReports[0].sessionId,
      title: `Master Report - ${customer.name}`,
      summary: `Combined report from ${selectedReports.length} test sessions. Test types: ${masterTestTypes.join(", ")}.`,
      overallStatus: worstStatus,
      diagnosticData: mergedDiagnostics,
      readingsSummary: mergedReadings,
      recommendations: mergedRecommendations,
      performanceCalcs: (selectedReports[0].performanceCalcs as any) || {},
      testTypes: masterTestTypes,
      reportType: "master",
      sourceReportIds: reportIds,
      customerId: customer.id,
    });

    res.status(201).json(masterReport);
  });

  app.get("/api/reports/:id/pdf", async (req, res) => {
    const report = await storage.getReport(req.params.id);
    if (!report) return res.status(404).json({ message: "Report not found" });

    const session = await storage.getSession(report.sessionId);
    const rs = (report.readingsSummary as any) || {};
    const pc = (report.performanceCalcs as any) || {};
    const diagnosticData = (report.diagnosticData as any[]) || [];
    const recommendations = (report.recommendations as string[]) || [];
    const pdfTestTypes: string[] = (report.testTypes as string[]) || session?.testTypes || ["refrigeration", "temperature", "airflow", "static_pressure", "electrical"];
    const pdfHas = (t: string) => pdfTestTypes.includes(t);

    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "letter" });
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    const marginL = 36;
    const marginR = 36;
    const contentW = pw - marginL - marginR;
    let y = 0;
    let pageNum = 1;

    const brandDark: [number, number, number] = [15, 23, 42];
    const brandBlue: [number, number, number] = [37, 99, 235];
    const textDark: [number, number, number] = [15, 23, 42];
    const textMuted: [number, number, number] = [100, 116, 139];
    const greenBg: [number, number, number] = [220, 252, 231];
    const greenFg: [number, number, number] = [22, 101, 52];
    const redBg: [number, number, number] = [254, 226, 226];
    const redFg: [number, number, number] = [185, 28, 28];
    const amberBg: [number, number, number] = [254, 243, 199];
    const amberFg: [number, number, number] = [146, 64, 14];

    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    const rptDate = new Date(report.createdAt);
    const rptDateStr = `${months[rptDate.getMonth()]} ${rptDate.getDate()}, ${rptDate.getFullYear()}`;

    const drawPageFooter = () => {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(marginL, ph - 30, marginL + contentW, ph - 30);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);
      doc.setTextColor(...textMuted);
      doc.text("Generated by HVAC Pro — Absolute Best Air", marginL, ph - 18);
      doc.text(`Page ${pageNum}`, marginL + contentW, ph - 18, { align: "right" });
    };

    const drawPageHeaderStrip = () => {
      doc.setFillColor(...brandDark);
      doc.rect(0, 0, pw, 24, "F");
      doc.setFillColor(...brandBlue);
      doc.rect(0, 24, pw, 2, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text("HVAC DIAGNOSTIC REPORT", marginL + 6, 16);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.text(report.title + "  •  " + rptDateStr, pw - marginR - 6, 16, { align: "right" });
    };

    const checkPage = (needed: number) => {
      if (y + needed > ph - 40) {
        drawPageFooter();
        doc.addPage();
        pageNum++;
        drawPageHeaderStrip();
        y = 36;
      }
    };

    const fmt = (v: any) => v != null && v !== "" ? String(v) : "--";

    const drawSectionHeader = (title: string, accent: [number, number, number] = brandBlue) => {
      checkPage(32);
      y += 8;
      doc.setFillColor(...accent);
      doc.roundedRect(marginL, y, 4, 18, 2, 2, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(...textDark);
      doc.text(title.toUpperCase(), marginL + 12, y + 13);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(marginL + 12, y + 18, marginL + contentW, y + 18);
      y += 28;
    };

    let logoBase64: string | null = null;
    try {
      const logoPath = path.join(process.cwd(), "client", "public", "aba-logo-small.png");
      const logoBuffer = fs.readFileSync(logoPath);
      logoBase64 = `data:image/png;base64,${logoBuffer.toString("base64")}`;
    } catch (_) {}

    doc.setFillColor(...brandDark);
    doc.rect(0, 0, pw, 72, "F");
    doc.setFillColor(...brandBlue);
    doc.rect(0, 72, pw, 3, "F");

    if (logoBase64) {
      doc.addImage(logoBase64, "PNG", marginL, 14, 44, 44);
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(255, 255, 255);
    doc.text("HVAC DIAGNOSTIC REPORT", marginL + 54, 36);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(148, 163, 184);
    doc.text(report.title + "  •  " + rptDateStr, marginL + 54, 50);

    y = 88;

    if (session) {
      const hasInfo = session.customerName || session.customerAddress || session.technicianName;
      if (hasInfo) {
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.5);
        doc.roundedRect(marginL, y, contentW, 56, 6, 6, "FD");

        const col1x = marginL + 14;
        const col2x = marginL + contentW / 3 + 10;
        const col3x = marginL + (contentW * 2 / 3) + 10;

        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.setTextColor(...textMuted);
        doc.text("CUSTOMER", col1x, y + 14);
        doc.text("ADDRESS", col2x, y + 14);
        doc.text("TECHNICIAN", col3x, y + 14);

        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.setTextColor(...textDark);
        doc.text(session.customerName || "--", col1x, y + 28);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        const addrLines = doc.splitTextToSize(session.customerAddress || "--", contentW / 3 - 20);
        doc.text(addrLines[0], col2x, y + 28);
        if (addrLines[1]) doc.text(addrLines[1], col2x, y + 39);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.text(session.technicianName || "--", col3x, y + 28);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(...textMuted);
        const sysInfo = [session.systemType, session.refrigerantType, session.nominalTonnage ? `${session.nominalTonnage} Ton` : null, session.seerRating ? `${session.seerRating} SEER` : null].filter(Boolean).join(" • ");
        doc.text(sysInfo, col1x, y + 44);

        y += 64;
      }
    }

    if (session?.customerAddress) {
      try {
        const apiKey = process.env.GOOGLE_MAPS_API_KEY;
        if (apiKey) {
          const geocodeUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(session.customerAddress)}&key=${apiKey}`;
          const geoRes = await fetch(geocodeUrl);
          const geoData = await geoRes.json() as any;
          if (geoData.results && geoData.results.length > 0) {
            const { lat, lng } = geoData.results[0].geometry.location;
            const mapUrl = `https://maps.googleapis.com/maps/api/staticmap?center=${lat},${lng}&zoom=19&size=520x200&scale=1&maptype=satellite&format=jpg&key=${apiKey}`;
            const mapRes = await fetch(mapUrl);
            const mapBuffer = await mapRes.arrayBuffer();
            const mapBase64 = Buffer.from(mapBuffer).toString("base64");
            const mapImgData = `data:image/jpeg;base64,${mapBase64}`;

            const mapW = contentW;
            const mapH = (mapW / 520) * 200;
            checkPage(mapH + 30);

            doc.setDrawColor(226, 232, 240);
            doc.setLineWidth(1);
            doc.roundedRect(marginL, y, mapW, mapH + 2, 6, 6, "S");
            doc.addImage(mapImgData, "JPEG", marginL + 1, y + 1, mapW - 2, mapH);

            if (logoBase64) {
              const logoSize = 28;
              const logoCx = marginL + (mapW / 2) - (logoSize / 2);
              const logoCy = y + (mapH / 2) - (logoSize / 2);
              doc.setFillColor(255, 255, 255);
              doc.circle(logoCx + logoSize / 2, logoCy + logoSize / 2, logoSize / 2 + 3, "F");
              doc.addImage(logoBase64, "PNG", logoCx, logoCy, logoSize, logoSize);
            }

            y += mapH + 6;
            doc.setFont("helvetica", "normal");
            doc.setFontSize(7);
            doc.setTextColor(...textMuted);
            doc.text(session.customerAddress, marginL + 6, y + 4);
            y += 14;
          }
        }
      } catch (_e) {}
    }

    const rWB = (rs.returnTemp != null && rs.returnRh != null) ? calcWetBulb(rs.returnTemp, rs.returnRh) : null;
    const rDP = (rs.returnTemp != null && rs.returnRh != null) ? calcDewPoint(rs.returnTemp, rs.returnRh) : null;
    const rEnthalpy = (rs.returnTemp != null && rs.returnRh != null) ? calcEnthalpy(rs.returnTemp, rs.returnRh) : null;
    const rHR = (rs.returnTemp != null && rs.returnRh != null) ? calcHumidityRatio(rs.returnTemp, rs.returnRh) : null;
    const rGrains = rHR != null ? Math.round(rHR * 7000 * 10) / 10 : null;
    const rHRdisplay = rHR != null ? Math.round(rHR * 1000 * 100) / 100 : null;
    const rSpecVol = (rs.returnTemp != null && rs.returnRh != null) ? calcSpecificVolume(rs.returnTemp, rs.returnRh) : null;
    const sWB = (rs.supplyTemp != null && rs.supplyRh != null) ? calcWetBulb(rs.supplyTemp, rs.supplyRh) : null;
    const sDP = (rs.supplyTemp != null && rs.supplyRh != null) ? calcDewPoint(rs.supplyTemp, rs.supplyRh) : null;
    const sEnthalpy = (rs.supplyTemp != null && rs.supplyRh != null) ? calcEnthalpy(rs.supplyTemp, rs.supplyRh) : null;
    const sHR = (rs.supplyTemp != null && rs.supplyRh != null) ? calcHumidityRatio(rs.supplyTemp, rs.supplyRh) : null;
    const sGrains = sHR != null ? Math.round(sHR * 7000 * 10) / 10 : null;
    const sHRdisplay = sHR != null ? Math.round(sHR * 1000 * 100) / 100 : null;
    const sSpecVol = (rs.supplyTemp != null && rs.supplyRh != null) ? calcSpecificVolume(rs.supplyTemp, rs.supplyRh) : null;
    const enthalpyDiff = (rEnthalpy != null && sEnthalpy != null) ? Math.round((rEnthalpy - sEnthalpy) * 10) / 10 : null;
    const grainsDiff = (rGrains != null && sGrains != null) ? Math.round((rGrains - sGrains) * 10) / 10 : null;
    const airflow = rs.airflowEstimated;
    const sensibleBtu = (rs.returnTemp != null && rs.supplyTemp != null && airflow != null) ? Math.round(1.08 * airflow * (rs.returnTemp - rs.supplyTemp)) : null;
    const totalBtu = (rEnthalpy != null && sEnthalpy != null && airflow != null) ? Math.round(4.5 * airflow * (rEnthalpy - sEnthalpy)) : null;
    const latentBtu = (totalBtu != null && sensibleBtu != null) ? totalBtu - sensibleBtu : null;
    const shrCalc = (totalBtu != null && sensibleBtu != null && totalBtu > 0) ? Math.round((sensibleBtu / totalBtu) * 100) / 100 : null;

    const drawGaugeCircle = (cx: number, cy: number, label: string, value: string, status: "pass" | "warn" | "fail" | "info", target?: string) => {
      const r = 30;
      const bgColor: [number, number, number] = status === "pass" ? [220, 252, 231] : status === "fail" ? [254, 226, 226] : status === "warn" ? [254, 243, 199] : [241, 245, 249];
      const ringColor: [number, number, number] = status === "pass" ? [34, 197, 94] : status === "fail" ? [239, 68, 68] : status === "warn" ? [245, 158, 11] : [148, 163, 184];
      const textColor: [number, number, number] = status === "pass" ? [22, 101, 52] : status === "fail" ? [185, 28, 28] : status === "warn" ? [146, 64, 14] : [71, 85, 105];

      doc.setFillColor(...bgColor);
      doc.circle(cx, cy, r, "F");
      doc.setDrawColor(...ringColor);
      doc.setLineWidth(2.5);
      doc.circle(cx, cy, r, "S");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.setTextColor(...textColor);
      doc.text(value, cx, cy + 2, { align: "center" });

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(...textDark);
      doc.text(label, cx, cy + r + 14, { align: "center" });

      if (target) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6);
        doc.setTextColor(...textMuted);
        doc.text(`Target: ${target}`, cx, cy + r + 23, { align: "center" });
      }
    };

    const shVal = rs.superheat;
    const scVal = rs.subcooling;
    const splitVal = (rs.returnTemp != null && rs.supplyTemp != null) ? Math.round((rs.returnTemp - rs.supplyTemp) * 10) / 10 : null;
    const shStatus: "pass" | "warn" | "fail" | "info" = shVal == null ? "info"
      : (rs.superheatTarget != null && Math.abs(shVal - rs.superheatTarget) <= 3) ? "pass"
      : (rs.superheatTarget != null && Math.abs(shVal - rs.superheatTarget) <= 7) ? "warn" : shVal > 30 || shVal < 2 ? "fail" : "warn";
    const scStatus: "pass" | "warn" | "fail" | "info" = scVal == null ? "info"
      : (rs.subcoolingTarget != null && Math.abs(scVal - rs.subcoolingTarget) <= 3) ? "pass"
      : (rs.subcoolingTarget != null && Math.abs(scVal - rs.subcoolingTarget) <= 5) ? "warn" : scVal > 25 || scVal < 2 ? "fail" : "warn";
    const splitTarget = pc.tempSplitTarget || null;
    const splitStatus: "pass" | "warn" | "fail" | "info" = splitVal == null ? "info"
      : (splitTarget != null && Math.abs(splitVal - splitTarget) <= 3) ? "pass"
      : (splitTarget != null && Math.abs(splitVal - splitTarget) <= 5) ? "warn"
      : splitVal > 25 || splitVal < 10 ? "fail" : "warn";

    checkPage(100);
    y += 4;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.roundedRect(marginL, y, contentW, 86, 6, 6, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...textMuted);
    doc.text("KEY PERFORMANCE INDICATORS", marginL + contentW / 2, y + 12, { align: "center" });

    const gaugeY = y + 48;
    const gaugeSpacing = contentW / 6;
    drawGaugeCircle(marginL + gaugeSpacing, gaugeY, "SUPERHEAT", shVal != null ? `${shVal}°` : "--", shStatus, rs.superheatTarget != null ? `${rs.superheatTarget}°F` : undefined);
    drawGaugeCircle(marginL + gaugeSpacing * 3, gaugeY, "SUBCOOLING", scVal != null ? `${scVal}°` : "--", scStatus, rs.subcoolingTarget != null ? `${rs.subcoolingTarget}°F` : undefined);
    drawGaugeCircle(marginL + gaugeSpacing * 5, gaugeY, "TEMP SPLIT", splitVal != null ? `${splitVal}°` : "--", splitStatus, splitTarget != null ? `${splitTarget}°F` : undefined);

    y += 94;

    const drawTwoColTable = (leftTitle: string, leftRows: [string, string][], rightTitle: string, rightRows: [string, string][]) => {
      const colW2 = (contentW - 10) / 2;
      const maxRows = Math.max(leftRows.length, rightRows.length);
      const rowH = 12;
      const headerH = 20;
      const neededH = headerH + maxRows * rowH + 8;
      checkPage(neededH);
      y += 6;

      for (let side = 0; side < 2; side++) {
        const sx = side === 0 ? marginL : marginL + colW2 + 10;
        const title = side === 0 ? leftTitle : rightTitle;
        const rows = side === 0 ? leftRows : rightRows;

        doc.setFillColor(...brandDark);
        doc.roundedRect(sx, y, colW2, 16, 3, 3, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        doc.setTextColor(255, 255, 255);
        doc.text(title, sx + 8, y + 11);

        let ry = y + headerH;
        for (let ri = 0; ri < rows.length; ri++) {
          if (ri % 2 === 0) {
            doc.setFillColor(248, 250, 252);
            doc.rect(sx, ry - 8, colW2, rowH, "F");
          }
          const [lbl, val] = rows[ri];
          doc.setFont("helvetica", "normal");
          doc.setFontSize(7);
          doc.setTextColor(...textMuted);
          doc.text(lbl, sx + 6, ry);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(7.5);
          doc.setTextColor(...textDark);
          doc.text(val, sx + colW2 - 6, ry, { align: "right" });
          ry += rowH;
        }
      }
      y += headerH + maxRows * rowH + 6;
    };

    const outdoorRows: [string, string][] = [];
    const hasEstimates = rs.estimatedLowPressure != null || rs.estimatedHighPressure != null;
    if (pdfHas("refrigeration")) {
      if (rs.lowPressure != null) {
        outdoorRows.push(["Low Pressure (PSIG/°F)", `${fmt(rs.lowPressure)} / ${fmt(rs.lowSatTemp)}`]);
      } else if (rs.estimatedLowPressure != null) {
        outdoorRows.push(
          ["Est. Evap Temp (°F)*", fmt(rs.estimatedEvapTemp)],
          ["Est. Low Pressure (PSIG)*", `~${fmt(rs.estimatedLowPressure)}`],
        );
      }
      if (rs.highPressure != null) {
        outdoorRows.push(["High Pressure (PSIG/°F)", `${fmt(rs.highPressure)} / ${fmt(rs.highSatTemp)}`]);
      } else if (rs.estimatedHighPressure != null) {
        outdoorRows.push(
          ["Est. Cond Temp (°F)*", fmt(rs.estimatedCondTemp)],
          ["Est. High Pressure (PSIG)*", `~${fmt(rs.estimatedHighPressure)}`],
        );
      }
      outdoorRows.push(
        ["Suction Line Temp (°F)", fmt(rs.suctionLineTemp)],
        ["Liquid Line Temp (°F)", fmt(rs.liquidLineTemp)],
        ["Discharge Line Temp (°F)", fmt(rs.dischargeLineTemp)],
        ["Outdoor Air Temp (°F)", fmt(rs.outdoorAirTemp)],
      );
      if (rs.superheat != null) {
        outdoorRows.push(["Superheat Target / Actual (°F)", `${fmt(rs.superheatTarget)} / ${fmt(rs.superheat)}`]);
      } else if (rs.estimatedSuperheat != null) {
        outdoorRows.push(["Est. Superheat (°F)*", `~${fmt(rs.estimatedSuperheat)}`]);
      }
      if (rs.subcooling != null) {
        outdoorRows.push(["Subcooling Target / Actual (°F)", `${fmt(rs.subcoolingTarget)} / ${fmt(rs.subcooling)}`]);
      } else if (rs.estimatedSubcooling != null) {
        outdoorRows.push(["Est. Subcooling (°F)*", `~${fmt(rs.estimatedSubcooling)}`]);
      }
      if (rs.compressionRatio != null) {
        outdoorRows.push(["Compression Ratio", fmt(rs.compressionRatio)]);
      }
      if (hasEstimates) {
        outdoorRows.push(["", "* Estimated from psychrometrics"]);
      }
    } else if (hasEstimates) {
      outdoorRows.push(
        ["Est. Evap Temp (°F)*", fmt(rs.estimatedEvapTemp)],
        ["Est. Low Pressure (PSIG)*", `~${fmt(rs.estimatedLowPressure)}`],
        ["Est. Cond Temp (°F)*", fmt(rs.estimatedCondTemp)],
        ["Est. High Pressure (PSIG)*", `~${fmt(rs.estimatedHighPressure)}`],
        ["Suction Line Temp (°F)", fmt(rs.suctionLineTemp)],
        ["Liquid Line Temp (°F)", fmt(rs.liquidLineTemp)],
        ["Outdoor Air Temp (°F)", fmt(rs.outdoorAirTemp)],
      );
      if (rs.estimatedSuperheat != null) outdoorRows.push(["Est. Superheat (°F)*", `~${fmt(rs.estimatedSuperheat)}`]);
      if (rs.estimatedSubcooling != null) outdoorRows.push(["Est. Subcooling (°F)*", `~${fmt(rs.estimatedSubcooling)}`]);
      outdoorRows.push(["", "* Estimated from psychrometrics"]);
    }
    if (pdfHas("electrical")) {
      outdoorRows.push(
        ["Condenser Voltage", fmt(rs.condenserVoltage)],
        ["Condenser Amperage", fmt(rs.condenserAmperage)],
        ["Condenser Power Factor", fmt(rs.condenserPowerFactor)],
        ["Condenser Power (W)", fmt(rs.condenserPower)],
      );
    }

    const indoorRows: [string, string][] = [];
    if (pdfHas("temperature")) {
      indoorRows.push(
        ["Return Temp (°F)", fmt(rs.returnTemp)],
        ["Return %RH", fmt(rs.returnRh)],
        ["Return Wet Bulb (°F)", String(rs.returnWetBulb ?? rWB ?? "--")],
        ["Return Dew Point (°F)", String(rDP ?? rs.dewPoint ?? "--")],
        ["Return Enthalpy (Btu/lb)", rEnthalpy != null ? String(rEnthalpy) : "--"],
        ["Return Grains (gr/lb)", rGrains != null ? String(rGrains) : "--"],
        ["Return Humidity Ratio (g/kg)", rHRdisplay != null ? String(rHRdisplay) : "--"],
        ["Return Specific Vol (ft³/lb)", rSpecVol != null ? String(rSpecVol) : "--"],
        ["Supply Temp (°F)", fmt(rs.supplyTemp)],
        ["Supply %RH", fmt(rs.supplyRh)],
        ["Supply Wet Bulb (°F)", String(rs.supplyWetBulb ?? sWB ?? "--")],
        ["Supply Dew Point (°F)", sDP != null ? String(sDP) : "--"],
        ["Supply Enthalpy (Btu/lb)", sEnthalpy != null ? String(sEnthalpy) : "--"],
      );
    }

    if (outdoorRows.length > 0 || indoorRows.length > 0) {
      drawTwoColTable(
        outdoorRows.length > 0 ? "OUTDOOR / REFRIGERANT" : "MEASUREMENTS",
        outdoorRows.length > 0 ? outdoorRows : [["--", "--"]],
        indoorRows.length > 0 ? "INDOOR / AIR HANDLER" : "MEASUREMENTS",
        indoorRows.length > 0 ? indoorRows : [["--", "--"]],
      );
    }

    const psychRows: [string, string][] = [];
    if (pdfHas("temperature")) {
      psychRows.push(
        ["Supply Grains (gr/lb)", sGrains != null ? String(sGrains) : "--"],
        ["Supply Humidity Ratio (g/kg)", sHRdisplay != null ? String(sHRdisplay) : "--"],
        ["Supply Specific Vol (ft³/lb)", sSpecVol != null ? String(sSpecVol) : "--"],
        ["Enthalpy Diff (Btu/lb)", enthalpyDiff != null ? String(enthalpyDiff) : "--"],
        ["Grains Removed (gr/lb)", grainsDiff != null ? String(grainsDiff) : "--"],
        ["Sensible Capacity (Btu/h)", sensibleBtu != null ? sensibleBtu.toLocaleString() : "--"],
        ["Latent Capacity (Btu/h)", latentBtu != null ? latentBtu.toLocaleString() : "--"],
        ["Total Capacity (Btu/h)", totalBtu != null ? totalBtu.toLocaleString() : "--"],
        ["Sensible Heat Ratio", shrCalc != null ? String(shrCalc) : "--"],
      );
    }
    if (pdfHas("airflow")) {
      if (rs.returnVelocityFpm != null || rs.supplyVelocityFpm != null || rs.returnCfm != null || rs.supplyCfm != null) {
        psychRows.push(
          ["Return Velocity (FPM)", fmt(rs.returnVelocityFpm)],
          ["Return Opening (in)", rs.returnOpeningWidth != null && rs.returnOpeningHeight != null ? `${rs.returnOpeningWidth} × ${rs.returnOpeningHeight}` : "--"],
          ["Return CFM", rs.returnCfm != null ? String(Math.round(rs.returnCfm)) : "--"],
          ["Supply Velocity (FPM)", fmt(rs.supplyVelocityFpm)],
          ["Supply Opening (in)", rs.supplyOpeningWidth != null && rs.supplyOpeningHeight != null ? `${rs.supplyOpeningWidth} × ${rs.supplyOpeningHeight}` : "--"],
          ["Supply CFM", rs.supplyCfm != null ? String(Math.round(rs.supplyCfm)) : "--"],
        );
      }
      psychRows.push(["Airflow, Estimated (SCFM)", airflow != null ? airflow.toLocaleString() : "--"]);
    }
    if (pdfHas("static_pressure")) {
      psychRows.push(
        ["Supply Static (inH2O)", fmt(rs.supplyStaticPressure)],
        ["Return Static (inH2O)", fmt(rs.returnStaticPressure)],
        ["Total Ext. Static (inH2O)", fmt(rs.totalExternalStaticPressure)],
      );
    }
    if (pdfHas("electrical")) {
      psychRows.push(
        ["AHU Voltage / Amperage", `${fmt(rs.ahuVoltage)} / ${fmt(rs.ahuAmperage)}`],
        ["AHU Power Factor / Power (W)", `${fmt(rs.ahuPowerFactor)} / ${fmt(rs.ahuPower)}`],
      );
    }

    const profileRows: [string, string][] = [];
    if (session) {
      profileRows.push(["System Type", session.systemType]);
      profileRows.push(["Nominal Tonnage", fmt(session.nominalTonnage)]);
      if (pdfHas("refrigeration")) {
        profileRows.push(["Refrigerant", session.refrigerantType]);
        profileRows.push(["Metering Device", fmt(session.meteringDevice)]);
      }
      if (pdfHas("airflow")) {
        profileRows.push(["Nom. Airflow (SCFM/Ton)", fmt(session.nominalAirflow ?? 400)]);
      }
      profileRows.push(["SEER", fmt(session.seerRating)]);
    }
    profileRows.push(
      ["Atmospheric Pressure (PSIA)", fmt(rs.atmosphericPressure)],
      ["Elevation (ft)", fmt(rs.elevation)],
      ["Weather Temp (°F)", fmt(rs.weatherTemp)],
      ["Weather Humidity (%)", fmt(rs.weatherHumidity)],
      ["Weather Dew Point (°F)", fmt(rs.dewPoint)],
    );
    if (pdfHas("refrigeration")) {
      profileRows.push(
        ["Capacity (Nominal)", pc.nominalCapacityTons ? `${pc.nominalCapacityTons} Ton / ${pc.nominalCapacityBtu?.toLocaleString()} Btu/h` : "--"],
        ["Capacity (Normalized)", pc.normalizedCapacityTons ? `${pc.normalizedCapacityTons} Ton / ${pc.normalizedCapacityBtu?.toLocaleString()} Btu/h` : "--"],
      );
    }

    if (psychRows.length > 0 || profileRows.length > 0) {
      drawTwoColTable(
        psychRows.length > 0 ? "PERFORMANCE & AIRFLOW" : "SYSTEM PROFILE",
        psychRows.length > 0 ? psychRows : profileRows,
        psychRows.length > 0 ? "SYSTEM PROFILE & WEATHER" : "",
        psychRows.length > 0 ? profileRows : [],
      );
    }

    if (session && (session.outdoorUnitMake || session.indoorUnitMake)) {
      drawSectionHeader("Equipment Information");
      const eqColW = (contentW - 10) / 2;
      const drawEqCard = (title: string, make: string | null, model: string | null, serial: string | null, specs: any, xOff: number) => {
        if (!make) return;
        const sx = marginL + xOff;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.5);
        doc.roundedRect(sx, y, eqColW, 14, 3, 3, "FD");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        doc.setTextColor(...brandBlue);
        doc.text(title, sx + 8, y + 10);
        let ey = y + 20;
        const eqRow = (lbl: string, val: string) => {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(7);
          doc.setTextColor(...textMuted);
          doc.text(lbl, sx + 8, ey);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(...textDark);
          doc.text(val, sx + eqColW - 8, ey, { align: "right" });
          ey += 11;
        };
        eqRow("Manufacturer", make);
        if (model) eqRow("Model", model);
        if (serial) eqRow("Serial", serial);
        if (specs) {
          if (specs.refrigerantType) eqRow("Refrigerant", specs.refrigerantType);
          if (specs.tonnage) eqRow("Tonnage", `${specs.tonnage} Ton`);
          if (specs.seerRating) eqRow("SEER", specs.seerRating);
          if (specs.voltage) eqRow("Voltage", specs.voltage);
          if (specs.minCircuitAmpacity) eqRow("MCA", `${specs.minCircuitAmpacity}A`);
          if (specs.maxFuseSize) eqRow("Max Fuse/MOCP", `${specs.maxFuseSize}A`);
          if (specs.rla) eqRow("RLA", `${specs.rla}A`);
          if (specs.lra) eqRow("LRA", `${specs.lra}A`);
          if (specs.yearManufactured) eqRow("Year", specs.yearManufactured);
        }
        return ey;
      };

      const startY = y;
      checkPage(120);
      const endLeft = drawEqCard("OUTDOOR UNIT", session.outdoorUnitMake, session.outdoorUnitModel, session.outdoorUnitSerial, session.outdoorUnitSpecs, 0) || y;
      y = startY;
      const endRight = drawEqCard("INDOOR UNIT", session.indoorUnitMake, session.indoorUnitModel, session.indoorUnitSerial, session.indoorUnitSpecs, eqColW + 10) || y;
      y = Math.max(endLeft, endRight) + 6;
    }

    if (diagnosticData.length > 0) {
      const overallStatus = diagnosticData.some((d: any) => d.status === "fail") ? "FAIL"
        : diagnosticData.some((d: any) => d.status === "warning") ? "WARNING" : "PASS";

      checkPage(36);
      y += 6;
      doc.setFillColor(...brandDark);
      doc.roundedRect(marginL, y, contentW, 28, 6, 6, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor(255, 255, 255);
      doc.text("SYSTEM DIAGNOSIS", marginL + 14, y + 18);

      const statusBg: [number, number, number] = overallStatus === "PASS" ? greenBg : overallStatus === "WARNING" ? amberBg : redBg;
      const statusFg: [number, number, number] = overallStatus === "PASS" ? greenFg : overallStatus === "WARNING" ? amberFg : redFg;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      const statusBadgeW = doc.getTextWidth(overallStatus) + 20;
      const statusBadgeX = marginL + contentW - 14 - statusBadgeW;
      doc.setFillColor(...statusBg);
      doc.roundedRect(statusBadgeX, y + 7, statusBadgeW, 14, 7, 7, "F");
      doc.setTextColor(...statusFg);
      doc.text(overallStatus, statusBadgeX + statusBadgeW / 2, y + 17, { align: "center" });

      y += 36;

      const failItems = diagnosticData.filter((d: any) => d.status === "fail");
      const warnItems = diagnosticData.filter((d: any) => d.status === "warning");
      const passItems = diagnosticData.filter((d: any) => d.status === "pass");
      const infoItems = diagnosticData.filter((d: any) => d.status === "info");
      const orderedItems = [...failItems, ...warnItems, ...passItems, ...infoItems];

      for (const d of orderedItems) {
        const hasMessage = d.message && d.status !== "pass" && d.status !== "info";
        const msgLines = hasMessage ? doc.splitTextToSize(d.message, contentW - 50) : [];
        const itemH = hasMessage ? 20 + msgLines.length * 9 : 18;
        checkPage(itemH + 4);

        const cardBg: [number, number, number] = d.status === "fail" ? [254, 242, 242]
          : d.status === "warning" ? [255, 251, 235]
          : d.status === "pass" ? [240, 253, 244]
          : [248, 250, 252];
        const borderColor: [number, number, number] = d.status === "fail" ? [252, 165, 165]
          : d.status === "warning" ? [253, 224, 71]
          : d.status === "pass" ? [134, 239, 172]
          : [226, 232, 240];

        doc.setFillColor(...cardBg);
        doc.setDrawColor(...borderColor);
        doc.setLineWidth(0.5);
        doc.roundedRect(marginL + 2, y - 6, contentW - 4, itemH, 4, 4, "FD");

        const dotColor: [number, number, number] = d.status === "fail" ? [239, 68, 68]
          : d.status === "warning" ? [245, 158, 11]
          : d.status === "pass" ? [34, 197, 94]
          : [148, 163, 184];
        doc.setFillColor(...dotColor);
        doc.circle(marginL + 16, y + 1, 4, "F");

        if (d.status === "pass") {
          doc.setDrawColor(255, 255, 255);
          doc.setLineWidth(1);
          doc.line(marginL + 14.5, y + 1, marginL + 15.7, y + 2.2);
          doc.line(marginL + 15.7, y + 2.2, marginL + 17.5, y);
        } else if (d.status === "fail") {
          doc.setDrawColor(255, 255, 255);
          doc.setLineWidth(1);
          doc.line(marginL + 14.5, y - 0.5, marginL + 17.5, y + 2.5);
          doc.line(marginL + 17.5, y - 0.5, marginL + 14.5, y + 2.5);
        } else if (d.status === "warning") {
          doc.setDrawColor(255, 255, 255);
          doc.setLineWidth(1);
          doc.line(marginL + 16, y - 1, marginL + 16, y + 1.3);
          doc.setFillColor(255, 255, 255);
          doc.circle(marginL + 16, y + 2.5, 0.5, "F");
        }

        const valStr = d.value != null ? `${d.parameter}: ${d.value} ${d.unit || ""}`.trim() : d.parameter;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(...textDark);
        doc.text(valStr, marginL + 26, y + 4);

        if (hasMessage && msgLines.length > 0) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(7);
          doc.setTextColor(...textMuted);
          let mdy = y + 14;
          for (const ml of msgLines) {
            doc.text(ml, marginL + 26, mdy);
            mdy += 9;
          }
        }

        y += itemH + 3;
      }
      y += 4;
    }

    if (recommendations.length > 0) {
      drawSectionHeader("Recommendations", [220, 38, 38]);

      const fullRecs: { priority: string; title: string; detail: string; rootCause: string }[] = [];
      for (const rec of recommendations) {
        let priority = "medium";
        let title = "";
        let rootCause = "";

        if (rec.includes("CRITICAL:") || rec.includes("IMMEDIATE ACTION")) priority = "critical";
        else if (rec.includes("risk of") || rec.includes("classic indicator") || rec.includes("dangerously")) priority = "critical";
        else if (rec.includes("exceeds") || rec.includes("above") || rec.includes("below target")) priority = "high";
        else if (rec.includes("All measured parameters")) priority = "low";

        const firstSentence = rec.split(". ")[0] || rec;
        if (rec.includes("superheat") && rec.includes("subcooling") && rec.includes("undercharged")) {
          title = "System Undercharged"; rootCause = "Insufficient refrigerant reduces evaporator flooding and liquid in the condenser.";
        } else if (rec.includes("superheat") && rec.includes("subcooling") && (rec.includes("overcharged") || rec.includes("excessive"))) {
          title = "System Overcharged"; rootCause = "Excess refrigerant floods the evaporator and backs up liquid in the condenser.";
        } else if (rec.includes("airflow") && rec.includes("evaporator") && rec.includes("superheat")) {
          title = "Low Evaporator Airflow Causing High Superheat"; rootCause = "Reduced airflow means less heat transfer to the refrigerant.";
        } else if (rec.includes("Superheat") && rec.includes("above")) {
          title = "Elevated Superheat"; rootCause = "Insufficient refrigerant flow through the metering device.";
        } else if (rec.includes("Superheat") && rec.includes("risk")) {
          title = "Low Superheat - Compressor Flood Risk"; rootCause = "Metering device overfeeding or excessive airflow.";
        } else if (rec.includes("Subcooling") && rec.includes("exceeds")) {
          title = "High Subcooling - Possible Restriction"; rootCause = "Liquid refrigerant backed up in condenser from restriction or excess charge.";
        } else if (rec.includes("Subcooling") && rec.includes("below")) {
          title = "Low Subcooling - Condenser Issue"; rootCause = "Insufficient heat rejection at the condenser.";
        } else if (rec.includes("Compression ratio")) {
          title = "Excessive Compression Ratio"; rootCause = "Large pressure differential from poor heat rejection or low suction pressure.";
        } else if (rec.includes("Discharge") && rec.includes("temperature")) {
          title = "High Discharge Temperature"; rootCause = "Heat of compression exceeds condenser's rejection capacity.";
        } else if (rec.includes("Temperature split") && rec.includes("exceeds")) {
          title = "Temperature Split Too High"; rootCause = "Low airflow causes excessive temperature drop across the coil.";
        } else if (rec.includes("Temperature split") && rec.includes("below")) {
          title = "Temperature Split Too Low"; rootCause = "System not removing enough heat from the air.";
        } else if (rec.includes("static pressure") && rec.includes("exceeds")) {
          title = "High Static Pressure"; rootCause = "Airflow restriction in the duct system.";
        } else if (rec.includes("static pressure") && rec.includes("low")) {
          title = "Very Low Static Pressure - Possible Duct Leak"; rootCause = "Air escaping the duct system before reaching conditioned space.";
        } else if (rec.includes("Condenser voltage")) {
          title = "Condenser Voltage Issue"; rootCause = "Voltage supply irregularity affecting condenser equipment.";
        } else if (rec.includes("Air handler voltage") || rec.includes("AHU")) {
          title = "AHU Voltage Issue"; rootCause = "Voltage irregularity at the air handler affecting motor performance.";
        } else if (rec.includes("airflow") && rec.includes("350-400")) {
          title = "Low System Airflow"; rootCause = "Insufficient airflow for proper heat exchange.";
        } else if (rec.includes("compressor") && rec.includes("severe stress")) {
          title = "Compressor Under Severe Stress"; rootCause = "Multiple system failures compounding on compressor.";
        } else if (rec.includes("airflow restriction") && rec.includes("primary issue")) {
          title = "Airflow Restriction - Root Cause"; rootCause = "Restricted airflow cascading into charge symptoms.";
        } else if (rec.includes("All measured parameters")) {
          title = "System Operating Normally"; rootCause = "No issues detected.";
        } else {
          title = firstSentence.length > 50 ? firstSentence.substring(0, 50) + "..." : firstSentence;
          rootCause = "";
        }
        fullRecs.push({ priority, title, detail: rec, rootCause });
      }

      const priorityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
      fullRecs.sort((a, b) => (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2));

      for (let ri = 0; ri < fullRecs.length; ri++) {
        const rec = fullRecs[ri];
        const detailLines = doc.splitTextToSize(rec.detail, contentW - 40);
        const rootLines = rec.rootCause ? doc.splitTextToSize("Root cause: " + rec.rootCause, contentW - 40) : [];
        const blockH = 20 + detailLines.length * 9 + (rootLines.length > 0 ? rootLines.length * 9 + 4 : 0) + 6;
        checkPage(blockH + 4);

        const cardBorderL: [number, number, number] = rec.priority === "critical" ? [220, 38, 38]
          : rec.priority === "high" ? [217, 119, 6]
          : rec.priority === "low" ? [22, 163, 74]
          : [59, 130, 246];
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.5);
        doc.roundedRect(marginL + 2, y - 2, contentW - 4, blockH, 4, 4, "FD");
        doc.setFillColor(...cardBorderL);
        doc.rect(marginL + 2, y - 2, 4, blockH, "F");

        const numBg: [number, number, number] = rec.priority === "critical" ? [220, 38, 38]
          : rec.priority === "high" ? [217, 119, 6]
          : rec.priority === "low" ? [22, 163, 74]
          : [59, 130, 246];
        doc.setFillColor(...numBg);
        doc.circle(marginL + 18, y + 8, 7, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(255, 255, 255);
        doc.text(String(ri + 1), marginL + 18, y + 11, { align: "center" });

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(...textDark);
        doc.text(rec.title, marginL + 30, y + 10);

        let dy = y + 20;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(55, 65, 81);
        for (const line of detailLines) {
          doc.text(line, marginL + 14, dy);
          dy += 9;
        }

        if (rootLines.length > 0) {
          dy += 2;
          doc.setFont("helvetica", "italic");
          doc.setFontSize(6.5);
          doc.setTextColor(...textMuted);
          for (const line of rootLines) {
            doc.text(line, marginL + 14, dy);
            dy += 9;
          }
        }

        y += blockH + 4;
      }
    }

    const allReadings = await storage.getReadingsBySession(report.sessionId);
    if (allReadings.length >= 1) {
      drawSectionHeader("Reading History");

      doc.setFontSize(6.5);
      doc.setTextColor(...textMuted);
      doc.setFont("helvetica", "normal");
      doc.text(`${allReadings.length} ${allReadings.length === 1 ? "reading" : "readings"} recorded for this session`, marginL + 12, y);
      y += 10;

      const hxCols = [
        { label: "Date & Time", w: 95 },
        { label: "Low P", w: 40 },
        { label: "High P", w: 40 },
        { label: "SH", w: 32 },
        { label: "SC", w: 32 },
        { label: "Return", w: 42 },
        { label: "Supply", w: 42 },
        { label: "Split", w: 36 },
        { label: "RH%", w: 32 },
        { label: "Enthalpy", w: 45 },
      ];

      doc.setFillColor(...brandDark);
      doc.roundedRect(marginL, y - 8, contentW, 14, 2, 2, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6);
      doc.setTextColor(255, 255, 255);
      let hxX = marginL + 4;
      for (const col of hxCols) {
        doc.text(col.label, hxX, y);
        hxX += col.w;
      }
      y += 10;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);

      for (let ri = 0; ri < allReadings.length; ri++) {
        checkPage(16);
        const r = allReadings[ri];
        const dt = new Date(r.timestamp);
        const hrs = dt.getHours();
        const ampm = hrs >= 12 ? "PM" : "AM";
        const h12 = hrs % 12 || 12;
        const dtLabel = `${months[dt.getMonth()]} ${dt.getDate()}, ${dt.getFullYear()} ${h12}:${String(dt.getMinutes()).padStart(2, "0")} ${ampm}`;

        if (ri % 2 === 0) {
          doc.setFillColor(248, 250, 252);
          doc.rect(marginL, y - 8, contentW, 13, "F");
        }

        const split = (r.returnTemp != null && r.supplyTemp != null) ? (r.returnTemp - r.supplyTemp).toFixed(1) : "--";
        let enthalpy = "--";
        if (r.returnTemp != null && r.returnRh != null) {
          enthalpy = String(calcEnthalpy(r.returnTemp, r.returnRh));
        }

        doc.setTextColor(...textDark);
        hxX = marginL + 4;
        const hxVals = [
          dtLabel, fmt(r.lowPressure), fmt(r.highPressure), fmt(r.superheat), fmt(r.subcooling),
          fmt(r.returnTemp), fmt(r.supplyTemp), split, fmt(r.returnRh), enthalpy,
        ];
        for (let ci = 0; ci < hxCols.length; ci++) {
          doc.text(hxVals[ci], hxX, y);
          hxX += hxCols[ci].w;
        }
        y += 13;
      }
      y += 4;
    }

    checkPage(50);
    y += 12;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.roundedRect(marginL, y, contentW, 36, 4, 4, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.5);
    doc.setTextColor(...textMuted);
    const disclaimer = "DISCLAIMER: THIS REPORT WAS PREPARED BY YOUR SERVICE TECHNICIAN WHO IS SOLELY RESPONSIBLE FOR ITS CONTENT. THIS REPORT IS PROVIDED \"AS-IS\" EXCLUDING ALL WARRANTIES EXPRESSED OR IMPLIED INCLUDING WITHOUT LIMITATION THE WARRANTY OF MERCHANTABILITY. The information in this report reflects conditions at the time of service and may not represent the current state of the system.";
    const discLines = doc.splitTextToSize(disclaimer, contentW - 20);
    for (let i = 0; i < discLines.length; i++) {
      doc.text(discLines[i], marginL + 10, y + 10 + i * 7);
    }

    drawPageFooter();

    const pdfBuffer = doc.output("arraybuffer");
    const sanitize = (s: string) => s.replace(/[^a-zA-Z0-9 ]/g, "").replace(/\s+/g, "_").substring(0, 60);
    const namePart = session?.customerName ? `_${sanitize(session.customerName)}` : "";
    const addrPart = session?.customerAddress ? `_${sanitize(session.customerAddress)}` : "";
    const datePart = new Date(report.createdAt).toISOString().slice(0, 10);
    const fileName = `HVAC_Report${namePart}${addrPart}_${datePart}.pdf`;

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
    const [img] = await db.select().from(sessionImages).where(eq(sessionImages.id, req.params.id));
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

  app.get("/api/sessions/:id/airflow-readings", async (req, res) => {
    const readings = await storage.getAirflowReadings(req.params.id);
    res.json(readings);
  });

  app.post("/api/sessions/:id/airflow-readings", async (req, res) => {
    const session = await storage.getSession(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found" });

    const { location, ductShape, ductWidth, ductHeight, fpm, tempF, notes, customerId } = req.body;
    if (!location || !fpm || !ductWidth) {
      return res.status(400).json({ message: "Missing required fields: location, fpm, ductWidth" });
    }
    if (ductShape === "rectangular" && !ductHeight) {
      return res.status(400).json({ message: "Height is required for rectangular ducts" });
    }
    if (parseFloat(fpm) <= 0 || parseFloat(ductWidth) <= 0) {
      return res.status(400).json({ message: "FPM and duct dimensions must be positive" });
    }

    let cfm: number;
    if (ductShape === "rectangular") {
      cfm = fpm * (ductWidth * ductHeight) / 144;
    } else {
      const radiusFt = (ductWidth / 2) / 12;
      cfm = fpm * Math.PI * radiusFt * radiusFt;
    }
    cfm = Math.round(cfm * 10) / 10;

    const reading = await storage.createAirflowReading({
      sessionId: req.params.id,
      customerId: customerId || session.customerId || null,
      location,
      ductShape: ductShape || "round",
      ductWidth: parseFloat(ductWidth),
      ductHeight: ductHeight ? parseFloat(ductHeight) : null,
      fpm: parseFloat(fpm),
      cfm,
      tempF: tempF ? parseFloat(tempF) : null,
      notes: notes || null,
    });
    res.status(201).json(reading);
  });

  app.delete("/api/airflow-readings/:id", async (req, res) => {
    await storage.deleteAirflowReading(req.params.id);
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

  // ===== Shelly Device Management =====

  app.post("/api/shelly/scan", async (req, res) => {
    try {
      const { subnet } = req.body;
      const results = await scanNetworkForShelly(subnet || undefined);
      res.json(results);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/shelly/devices/status-summary", async (_req, res) => {
    try {
      const devices = await db.select().from(shellyDevices).where(eq(shellyDevices.isActive, "true"));
      let offlineCount = 0;
      let onlineCount = 0;
      const offlineDevices: { id: string; name: string; customerId: string | null }[] = [];
      for (const d of devices) {
        const ls = d.lastStatus as any;
        if (ls?.online === true) {
          onlineCount++;
        } else {
          offlineCount++;
          offlineDevices.push({ id: d.id, name: d.name, customerId: d.customerId });
        }
      }
      res.json({ total: devices.length, online: onlineCount, offline: offlineCount, offlineDevices });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/shelly/devices", async (_req, res) => {
    try {
      const devices = await db.select().from(shellyDevices);
      res.json(devices);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/shelly/devices/:id", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.id));
      if (!device) return res.status(404).json({ message: "Device not found" });
      res.json(device);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/devices", async (req, res) => {
    try {
      const parsed = insertShellyDeviceSchema.parse(req.body);
      const [device] = await db.insert(shellyDevices).values(parsed).returning();
      res.status(201).json(device);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.patch("/api/shelly/devices/:id", async (req, res) => {
    try {
      const { name, deviceIp, authUser, authPass, sensorMapping, sensorRoles, customerId, sessionId, isActive, clearLastStatus } = req.body;
      if (clearLastStatus) {
        await db.execute(sql`UPDATE shelly_devices SET last_status = NULL WHERE id = ${req.params.id}`);
      }
      const updates: Record<string, any> = {};
      if (name !== undefined) updates.name = name;
      if (deviceIp !== undefined) updates.deviceIp = deviceIp;
      if (authUser !== undefined) updates.authUser = authUser;
      if (authPass !== undefined) updates.authPass = authPass;
      if (sensorMapping !== undefined) updates.sensorMapping = sensorMapping;
      if (sensorRoles !== undefined) updates.sensorRoles = sensorRoles;
      if (customerId !== undefined) updates.customerId = customerId;
      if (sessionId !== undefined) updates.sessionId = sessionId;
      if (isActive !== undefined) updates.isActive = isActive;

      if (Object.keys(updates).length > 0) {
        const [device] = await db.update(shellyDevices)
          .set(updates)
          .where(eq(shellyDevices.id, req.params.id))
          .returning();
        if (!device) return res.status(404).json({ message: "Device not found" });
        return res.json(device);
      }
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.id));
      if (!device) return res.status(404).json({ message: "Device not found" });
      res.json(device);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.patch("/api/shelly/devices/:id/last-status", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.id));
      if (!device) return res.status(404).json({ message: "Device not found" });

      const existingLastStatus = (device.lastStatus as any) || {};
      const merged = { ...existingLastStatus, ...req.body };

      const [updated] = await db.update(shellyDevices)
        .set({ lastStatus: merged })
        .where(eq(shellyDevices.id, req.params.id))
        .returning();
      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.get("/api/admin/all-devices", async (_req, res) => {
    try {
      const devices = await db.select({
        id: shellyDevices.id,
        name: shellyDevices.name,
        deviceType: shellyDevices.deviceType,
        deviceIp: shellyDevices.deviceIp,
        customerId: shellyDevices.customerId,
      }).from(shellyDevices).orderBy(shellyDevices.name);
      res.json(devices);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/shelly/devices/:id", async (req, res) => {
    try {
      const [device] = await db.delete(shellyDevices)
        .where(eq(shellyDevices.id, req.params.id))
        .returning();
      if (!device) return res.status(404).json({ message: "Device not found" });
      res.json({ message: "Device deleted" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/devices/:id/poll", async (req, res) => {
    try {
      const result = await pollAndUpdateDevice(req.params.id);
      if (result && !result.online) {
        const cloudResult = await pollDeviceViaCloud(req.params.id);
        if (cloudResult && cloudResult.online) {
          return res.json(cloudResult);
        }
      }
      res.json(result);
    } catch (err: any) {
      try {
        const cloudResult = await pollDeviceViaCloud(req.params.id);
        if (cloudResult) return res.json(cloudResult);
      } catch {}
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/poll-all", async (_req, res) => {
    try {
      const results = await pollAllActiveDevices();
      const output: Record<string, any> = {};
      results.forEach((val, key) => { output[key] = val; });
      res.json(output);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/shelly/devices/:id/addon", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.id));
      if (!device) return res.status(404).json({ message: "Device not found" });
      const status = await getShellyAddonStatus(device.deviceIp, device.authUser, device.authPass);
      res.json(status);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/devices/:id/addon/enable", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.id));
      if (!device) return res.status(404).json({ message: "Device not found" });
      const result = await enableShellyAddon(device.deviceIp, device.authUser, device.authPass);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/devices/:id/reboot", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.id));
      if (!device) return res.status(404).json({ message: "Device not found" });
      const result = await rebootShellyDevice(device.deviceIp, device.authUser, device.authPass);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/shelly/devices/:id/firmware", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.id));
      if (!device) return res.status(404).json({ message: "Device not found" });
      const result = await checkShellyFirmware(device.deviceIp, device.authUser, device.authPass);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/devices/:id/firmware/update", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.id));
      if (!device) return res.status(404).json({ message: "Device not found" });
      const result = await updateShellyFirmware(device.deviceIp, req.body.stage, device.authUser, device.authPass);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/test-connection", async (req, res) => {
    try {
      const { deviceIp, authUser, authPass } = req.body;
      if (!deviceIp) return res.status(400).json({ message: "deviceIp is required" });
      const result = await pollShellyDevice(deviceIp, authUser, authPass);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/shelly/devices/customer/:customerId", async (req, res) => {
    try {
      const devices = await db.select().from(shellyDevices)
        .where(eq(shellyDevices.customerId, req.params.customerId));
      res.json(devices);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/shelly/devices/:id/readings", async (req, res) => {
    try {
      const hours = parseInt(req.query.hours as string) || 24;
      const readings = await getDeviceReadings(req.params.id, hours);
      res.json(readings);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/shelly/readings/customer/:customerId", async (req, res) => {
    try {
      const hours = parseInt(req.query.hours as string) || 24;
      const readings = await getCustomerReadings(req.params.customerId, hours);
      res.json(readings);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/readings/log", async (req, res) => {
    try {
      const { deviceId, customerId, apower, voltage, current, energyTotal, deviceTempC, sensorData } = req.body;
      if (!deviceId) return res.status(400).json({ message: "deviceId required" });
      await db.insert(shellyReadings).values({
        deviceId,
        customerId: customerId || null,
        apower: apower ?? null,
        voltage: voltage ?? null,
        current: current ?? null,
        energyTotal: energyTotal ?? null,
        deviceTempC: deviceTempC ?? null,
        sensorData: sensorData || null,
        online: "true",
      });
      const lastStatus: any = {
        online: true,
        apower: apower ?? 0,
        voltage: voltage ?? 0,
        current: current ?? 0,
        energyTotal: energyTotal ?? null,
        deviceTempC: deviceTempC ?? null,
        sensors: (sensorData || []).map((s: any) => ({
          id: s.id,
          type: s.type,
          label: s.label,
          tC: s.tC ?? null,
          tF: s.tF ?? null,
          rh: s.rh ?? null,
        })),
        lastUpdated: new Date().toISOString(),
      };
      await db.update(shellyDevices).set({ lastStatus }).where(eq(shellyDevices.id, deviceId));
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/arduino/firmware/:filename", (req, res) => {
    const { filename } = req.params;
    const allowed = ["hvac_sensor_hub.ino", "config.h"];
    if (!allowed.includes(filename)) return res.status(404).send("Not found");
    const filePath = path.join(process.cwd(), "arduino", "hvac_sensor_hub", filename);
    res.setHeader("Content-Type", "text/plain");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.sendFile(filePath);
  });

  app.post("/api/arduino/readings", async (req, res) => {
    try {
      const { deviceId, deviceType, ctClamp, sensors } = req.body;
      if (!deviceId) return res.status(400).json({ message: "deviceId required" });

      let [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, deviceId));
      if (!device) {
        [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.deviceIp, deviceId));
      }
      if (!device) {
        const unlinked = await db.select().from(shellyDevices)
          .where(and(
            eq(shellyDevices.deviceType, "arduino_r4"),
            isNull(shellyDevices.lastStatus),
          ));
        const bleDevice = unlinked.find((d: any) => d.deviceIp && d.deviceIp.length > 20 && d.deviceIp.includes("-"));
        if (bleDevice) {
          await db.update(shellyDevices)
            .set({ deviceIp: deviceId })
            .where(eq(shellyDevices.id, bleDevice.id));
          [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, bleDevice.id));
          console.log(`[arduino] Linked firmware deviceId=${deviceId} to BLE-registered device: ${device.name} (${device.id})`);
        } else {
          const newName = req.body.name || `Arduino ${deviceId.slice(0, 8)}`;
          const customerId = req.body.customerId || null;
          const [created] = await db.insert(shellyDevices).values({
            name: newName,
            deviceIp: deviceId,
            deviceType: "arduino_r4",
            customerId,
          }).returning();
          device = created;
          console.log(`[arduino] Auto-registered new device: ${newName} (${device.id}) from deviceId=${deviceId}`);
        }
      }

      const sensorData = (sensors || []).map((s: any) => ({
        id: s.id,
        type: s.type,
        label: s.label || `${s.source} ${s.id}`,
        tC: s.tC ?? null,
        tF: s.tF ?? null,
        rh: s.rh ?? null,
        psi: s.psi ?? null,
        inWC: s.inWC ?? null,
        kPa: s.kPa ?? null,
        source: s.source ?? null,
      }));

      const ctAmps = ctClamp?.amps ?? null;
      const ctWatts = ctClamp?.watts ?? null;

      await db.insert(shellyReadings).values({
        deviceId: device.id,
        customerId: device.customerId || null,
        apower: ctWatts,
        current: ctAmps,
        voltage: null,
        energyTotal: null,
        deviceTempC: null,
        sensorData,
        online: "true",
      });

      const existingLastStatus = (device.lastStatus as any) || {};
      const lastStatus: any = {
        online: true,
        apower: ctWatts ?? 0,
        current: ctAmps ?? 0,
        sensors: sensorData,
        lastPollAt: new Date().toISOString(),
        deviceType: deviceType || "arduino_r4",
        ctClamp: ctClamp || null,
      };

      if (existingLastStatus.aiState) {
        lastStatus.aiState = existingLastStatus.aiState;
      }
      if (existingLastStatus.weather) {
        lastStatus.weather = existingLastStatus.weather;
      }

      await db.update(shellyDevices).set({ lastStatus }).where(eq(shellyDevices.id, device.id));

      const sensorRoles = (device.sensorRoles as Record<string, string>) || {};
      const { classifySystemStateWithAI } = await import("./shelly-cloud");
      classifySystemStateWithAI(device.id, lastStatus, sensorRoles, device.customerId)
        .then(aiResult => {
          if (aiResult) {
            lastStatus.aiState = aiResult;
            db.update(shellyDevices)
              .set({ lastStatus })
              .where(eq(shellyDevices.id, device.id))
              .then(() => console.log(`[arduino-ai] ${device.name}: ${aiResult.state} (${aiResult.confidence})`))
              .catch(() => {});
          }
        })
        .catch(() => {});

      const { runPredictiveAnalysis } = await import("./predictive-engine");
      runPredictiveAnalysis(
        device.id,
        { ...lastStatus, sensors: sensorData },
        sensorRoles,
        (device as any).equipmentConfig ?? null,
        device.customerId
      ).catch((err: any) => console.error(`[predictive] Arduino analysis error for ${device.name}:`, err.message));

      const responseData: any = { ok: true, sensorsReceived: sensorData.length, ctAmps, ctWatts };
      if (existingLastStatus.recalibrateStatic) {
        responseData.recalibrate = true;
        const clearedStatus = { ...lastStatus };
        delete (clearedStatus as any).recalibrateStatic;
        await db.update(shellyDevices).set({ lastStatus: clearedStatus }).where(eq(shellyDevices.id, device.id));
        console.log(`[arduino] Sent recalibrate command to ${device.name}`);
      }
      res.json(responseData);
    } catch (err: any) {
      console.error("[arduino] Readings error:", err.message);
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/arduino/recalibrate/:deviceId", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.deviceId));
      if (!device) return res.status(404).json({ message: "Device not found" });
      if (device.deviceType !== "arduino_r4") {
        return res.status(400).json({ message: "Recalibration only supported for direct-connect Arduino devices" });
      }
      const existing = (device.lastStatus as any) || {};
      existing.recalibrateStatic = true;
      await db.update(shellyDevices).set({ lastStatus: existing }).where(eq(shellyDevices.id, device.id));
      res.json({ ok: true, message: "Recalibration will happen on next sensor reading cycle" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // ── Jobber Integration ──────────────────────────────────────
  app.get("/api/jobber/status", async (_req, res) => {
    try {
      const jobber = await import("./jobber");
      const connected = await jobber.isConnected();
      res.json({ configured: jobber.isConfigured(), connected });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/jobber/auth-url", async (_req, res) => {
    try {
      const { getAuthUrl } = await import("./jobber");
      const { url } = getAuthUrl();
      res.json({ url });
    } catch (err: any) {
      res.status(500).json({ message: "Failed to generate authorization URL" });
    }
  });

  app.get("/api/jobber/callback", async (req, res) => {
    try {
      const code = req.query.code as string;
      const state = req.query.state as string;
      const error = req.query.error as string;

      if (error) return res.redirect("/?jobber=error");
      if (!code || !state) return res.status(400).send("Invalid callback parameters");

      const { validateOAuthState, exchangeCode } = await import("./jobber");
      if (!validateOAuthState(state)) {
        return res.status(403).send("Invalid or expired authorization state");
      }

      await exchangeCode(code);
      res.redirect("/?jobber=connected");
    } catch (err: any) {
      console.error("[jobber] OAuth callback error:", err.message);
      res.redirect("/?jobber=error");
    }
  });

  app.get("/api/jobber/jobs/search", async (req, res) => {
    try {
      const term = (req.query.q as string) || "";
      if (!term) return res.json([]);
      const { searchJobs } = await import("./jobber");
      const jobs = await searchJobs(term);
      res.json(jobs);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/jobber/jobs/:jobId/note", async (req, res) => {
    try {
      const { jobId } = req.params;
      const { message, reportId } = req.body;
      if (!message) return res.status(400).json({ message: "Message required" });
      const { createJobNote } = await import("./jobber");

      let pdfUrl: string | undefined;
      if (reportId) {
        try {
          const pdfDir = path.join(process.cwd(), "public", "jobber-pdfs");
          if (!fs.existsSync(pdfDir)) {
            fs.mkdirSync(pdfDir, { recursive: true });
          }

          const pdfResp = await fetch(`http://localhost:${process.env.PORT || 5000}/api/reports/${reportId}/pdf`);
          if (pdfResp.ok) {
            const pdfBuffer = Buffer.from(await pdfResp.arrayBuffer());
            const fileName = `report_${reportId}.pdf`;
            const filePath = path.join(pdfDir, fileName);
            fs.writeFileSync(filePath, pdfBuffer);
            pdfUrl = `https://hvacpro.replit.app/jobber-pdfs/${fileName}`;
            console.log(`[jobber] PDF saved: ${pdfUrl} (${pdfBuffer.length} bytes)`);
          } else {
            console.log(`[jobber] PDF generation failed: ${pdfResp.status}`);
          }
        } catch (pdfErr: any) {
          console.log(`[jobber] PDF save error: ${pdfErr.message}`);
        }
      }

      const note = await createJobNote(jobId, message, pdfUrl);
      res.json({ ok: true, note });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/jobber/introspect", async (req, res) => {
    try {
      const { introspectMutations, introspectMutation, introspectType } = await import("./jobber");
      const mutationName = req.query.mutation as string;
      const typeName = req.query.type as string;
      if (typeName) {
        const detail = await introspectType(typeName);
        return res.json({ type: typeName, detail });
      }
      if (mutationName) {
        const detail = await introspectMutation(mutationName);
        return res.json({ mutation: mutationName, detail });
      }
      const mutations = await introspectMutations();
      const noteRelated = mutations.filter((m: string) => m.toLowerCase().includes("note") || m.toLowerCase().includes("job"));
      res.json({ total: mutations.length, noteRelated, allMutations: mutations });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/jobber/disconnect", async (_req, res) => {
    try {
      const { disconnect } = await import("./jobber");
      await disconnect();
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/arduino/cloud/status", async (_req, res) => {
    try {
      const { isConfigured } = await import("./arduino-cloud");
      res.json({ configured: isConfigured() });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/arduino/cloud/devices", async (_req, res) => {
    try {
      const { listDevices } = await import("./arduino-cloud");
      const devices = await listDevices();
      res.json(devices);
    } catch (err: any) {
      console.error("[arduino-cloud] List devices error:", err.message);
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/arduino/cloud/things", async (_req, res) => {
    try {
      const { listThings } = await import("./arduino-cloud");
      const things = await listThings();
      res.json(things);
    } catch (err: any) {
      console.error("[arduino-cloud] List things error:", err.message);
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/arduino/cloud/things/:thingId", async (req, res) => {
    try {
      const { fetchThingReadings } = await import("./arduino-cloud");
      const readings = await fetchThingReadings(req.params.thingId);
      res.json(readings);
    } catch (err: any) {
      console.error("[arduino-cloud] Thing readings error:", err.message);
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/arduino/cloud/things/:thingId/properties", async (req, res) => {
    try {
      const { getThingProperties } = await import("./arduino-cloud");
      const props = await getThingProperties(req.params.thingId);
      res.json(props);
    } catch (err: any) {
      console.error("[arduino-cloud] Properties error:", err.message);
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/arduino/cloud/provision", async (req, res) => {
    try {
      const { customerName, locationName, customerId, arduinoDeviceId } = req.body;
      if (!customerName || !locationName || !customerId) {
        return res.status(400).json({ message: "customerName, locationName, and customerId required" });
      }

      const { provisionHVACThing } = await import("./arduino-cloud");
      const { thing, properties } = await provisionHVACThing(customerName, locationName, arduinoDeviceId);

      const [device] = await db.insert(shellyDevices).values({
        name: locationName,
        deviceType: "arduino_cloud",
        customerId,
        cloudDeviceId: arduinoDeviceId || thing.id,
        cloudEnabled: "true",
        lastStatus: {
          online: false,
          arduinoCloud: {
            thingId: thing.id,
            thingName: thing.name,
            deviceId: arduinoDeviceId || null,
            provisionedAt: new Date().toISOString(),
            propertyMap: properties.reduce((acc: any, p: any) => {
              acc[p.variable_name] = p.id;
              return acc;
            }, {}),
          },
        } as any,
      }).returning();

      res.json({
        ok: true,
        device,
        arduinoCloud: {
          thingId: thing.id,
          thingName: thing.name,
          propertiesCreated: properties.length,
          properties: properties.map((p: any) => ({
            id: p.id,
            name: p.name,
            variable_name: p.variable_name,
          })),
        },
      });
    } catch (err: any) {
      console.error("[arduino-cloud] Provision error:", err.message);
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/arduino/cloud/discover", async (_req, res) => {
    try {
      const { discoverThingsWithSensors } = await import("./arduino-cloud");
      const things = await discoverThingsWithSensors();
      res.json(things);
    } catch (err: any) {
      console.error("[arduino-cloud] Discover error:", err.message);
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/arduino/cloud/poll/:deviceId", async (req, res) => {
    try {
      const deviceId = req.params.deviceId;
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, deviceId));
      if (!device) return res.status(404).json({ message: "Device not found" });

      const cloudConfig = (device.lastStatus as any)?.arduinoCloud;
      if (!cloudConfig?.thingId) {
        return res.status(400).json({ message: "No Arduino Cloud thingId linked to this device" });
      }

      const { fetchThingReadings, safeParseFloat } = await import("./arduino-cloud");
      const readings = await fetchThingReadings(cloudConfig.thingId);

      const sensorData: any[] = [];
      let ctAmps: number | null = null;
      let ctWatts: number | null = null;

      for (const prop of readings.properties) {
        const vn = (prop.variable_name || prop.name || "").toLowerCase();
        const val = prop.last_value;

        if (vn.includes("ct_amps") || vn.includes("ctamps") || vn.includes("current")) {
          ctAmps = safeParseFloat(val);
        } else if (vn.includes("ct_watts") || vn.includes("ctwatts") || vn.includes("power") || vn.includes("watt")) {
          ctWatts = safeParseFloat(val);
        } else if (vn.includes("temp") || vn.includes("ds18b20")) {
          const tC = safeParseFloat(val);
          if (tC != null) {
            sensorData.push({
              id: prop.name,
              type: "temperature",
              label: prop.name,
              tC,
              tF: tC * 9 / 5 + 32,
              source: "arduino_cloud",
            });
          }
        } else if (vn.includes("humid") || vn.includes("rh")) {
          const rh = safeParseFloat(val);
          if (rh != null) {
            sensorData.push({
              id: prop.name,
              type: "humidity",
              label: prop.name,
              rh,
              source: "arduino_cloud",
            });
          }
        } else if (vn.includes("pressure") || vn.includes("psi")) {
          const psi = safeParseFloat(val);
          if (psi != null) {
            sensorData.push({
              id: prop.name,
              type: "pressure",
              label: prop.name,
              psi,
              source: "arduino_cloud",
            });
          }
        }
      }

      if (ctAmps != null && ctWatts == null) {
        ctWatts = ctAmps * 240;
      }

      await db.insert(shellyReadings).values({
        deviceId,
        customerId: device.customerId || null,
        apower: ctWatts,
        current: ctAmps,
        voltage: null,
        energyTotal: null,
        deviceTempC: null,
        sensorData,
        online: "true",
      });

      const existingLastStatus = (device.lastStatus as any) || {};
      const lastStatus: any = {
        ...existingLastStatus,
        online: true,
        apower: ctWatts ?? existingLastStatus.apower ?? 0,
        current: ctAmps ?? existingLastStatus.current ?? 0,
        sensors: sensorData,
        lastPollAt: new Date().toISOString(),
        ctClamp: ctAmps != null ? { amps: ctAmps, watts: ctWatts } : existingLastStatus.ctClamp || null,
        arduinoCloud: {
          ...cloudConfig,
          lastFetched: new Date().toISOString(),
          thingName: readings.thingName,
        },
      };

      if (existingLastStatus.aiState) {
        lastStatus.aiState = existingLastStatus.aiState;
      }

      await db.update(shellyDevices).set({ lastStatus }).where(eq(shellyDevices.id, deviceId));

      const sensorRoles = (device.sensorRoles as Record<string, string>) || {};
      const { classifySystemStateWithAI } = await import("./shelly-cloud");
      classifySystemStateWithAI(deviceId, lastStatus, sensorRoles, device.customerId)
        .then(aiResult => {
          if (aiResult) {
            lastStatus.aiState = aiResult;
            db.update(shellyDevices)
              .set({ lastStatus })
              .where(eq(shellyDevices.id, deviceId))
              .then(() => console.log(`[arduino-cloud] ${device.name}: ${aiResult.state} (${aiResult.confidence})`))
              .catch(() => {});
          }
        })
        .catch(() => {});

      res.json({
        ok: true,
        thingName: readings.thingName,
        sensorsReceived: sensorData.length,
        ctAmps,
        ctWatts,
        properties: readings.properties.length,
      });
    } catch (err: any) {
      console.error("[arduino-cloud] Poll error:", err.message);
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/readings/cleanup", async (_req, res) => {
    try {
      const result = await cleanupOldReadings();
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  setInterval(async () => {
    try {
      const result = await cleanupOldReadings();
      if (result.readingsDeleted > 0 || result.commandsDeleted > 0) {
        console.log(`[shelly-cleanup] Deleted ${result.readingsDeleted} old readings, ${result.commandsDeleted} stale commands`);
      }
    } catch (err: any) {
      console.error(`[shelly-cleanup] Error:`, err.message);
    }
  }, 6 * 60 * 60 * 1000);

  setInterval(async () => {
    try {
      const allDevices = await db.select().from(shellyDevices)
        .where(eq(shellyDevices.isActive, "true"));
      const fiveMinAgo = Date.now() - 5 * 60 * 1000;
      for (const device of allDevices) {
        const status = device.lastStatus as any;
        if (status?.online && status?.lastPollAt) {
          const lastPush = new Date(status.lastPollAt).getTime();
          if (lastPush < fiveMinAgo) {
            await db.update(shellyDevices)
              .set({ lastStatus: { ...status, online: false } })
              .where(eq(shellyDevices.id, device.id));
            console.log(`[shelly-heartbeat] Marked ${device.deviceName || device.id} offline (no push in 5min)`);
          }
        }
      }
    } catch (err: any) {
      console.error(`[shelly-heartbeat] Error:`, err.message);
    }
  }, 3 * 60 * 1000);

  app.post("/api/shelly/push/:deviceId", (req, res) => {
    res.json({ ok: true });
    processStatusPush(req.params.deviceId, req.body).catch(err => {
      console.error(`[shelly-push] Error processing push for ${req.params.deviceId}:`, err.message);
    });
  });

  app.get("/api/shelly/webhook/:deviceId", async (req, res) => {
    try {
      await processWebhookData(req.params.deviceId, req.query);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/webhook/:deviceId", async (req, res) => {
    try {
      await processWebhookData(req.params.deviceId, req.body);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/shelly/commands/:deviceId/pending", async (req, res) => {
    try {
      const commands = await getPendingCommands(req.params.deviceId);
      res.json(commands);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/commands/:deviceId/relay", async (req, res) => {
    try {
      const { action } = req.body;
      if (action !== "on" && action !== "off") {
        return res.status(400).json({ message: "action must be 'on' or 'off'" });
      }
      await queueCommand(req.params.deviceId, "switch.set", { on: action === "on" });
      res.json({ ok: true, message: `Relay ${action} command queued. Device will execute within 60 seconds.` });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/devices/:id/deploy-script", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.id));
      if (!device) return res.status(404).json({ message: "Device not found" });

      const serverBaseUrl = "https://hvacpro.replit.app";

      const webhookResult = await configureShellyWebhook(device.deviceIp, device.id, serverBaseUrl, device.authUser, device.authPass);
      const scriptResult = await deployShellyScript(device.deviceIp, device.id, serverBaseUrl, device.authUser, device.authPass);

      if (scriptResult.success) {
        await db.update(shellyDevices)
          .set({ webhookConfigured: "true" })
          .where(eq(shellyDevices.id, device.id));
      }

      res.json({
        webhooks: webhookResult,
        script: scriptResult,
        configured: scriptResult.success,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/shelly/devices/:id/status", async (req, res) => {
    try {
      const result = await getServerDeviceStatus(req.params.id);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/shelly/cloud/configured", async (_req, res) => {
    res.json({ configured: isCloudConfigured() });
  });

  app.post("/api/shelly/cloud/discover", async (req, res) => {
    try {
      const { server } = req.body;
      if (!server) return res.status(400).json({ message: "server is required (e.g. shelly-245-eu.shelly.cloud)" });
      const devices = await discoverCloudDevices(server);
      res.json({ devices });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/cloud/status", async (req, res) => {
    try {
      const { server, cloudDeviceId, sensorMapping } = req.body;
      if (!server || !cloudDeviceId) return res.status(400).json({ message: "server and cloudDeviceId are required" });
      const status = await getCloudDeviceStatus(server, cloudDeviceId, sensorMapping);
      res.json(status);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/devices/:id/cloud-poll", async (req, res) => {
    try {
      const result = await pollDeviceViaCloud(req.params.id);
      if (!result) return res.status(400).json({ message: "Cloud not configured for this device" });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/devices/:id/cloud-relay", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.id));
      if (!device) return res.status(404).json({ message: "Device not found" });
      if (!device.cloudDeviceId || !device.cloudServer) {
        return res.status(400).json({ message: "Device not linked to Shelly Cloud" });
      }
      const { action } = req.body;
      if (action !== "on" && action !== "off") {
        return res.status(400).json({ message: "action must be 'on' or 'off'" });
      }
      const result = await cloudControlRelay(device.cloudServer, device.cloudDeviceId, 0, action === "on");
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/devices/:id/link-cloud", async (req, res) => {
    try {
      const { cloudDeviceId, cloudServer } = req.body;
      if (!cloudDeviceId || !cloudServer) {
        return res.status(400).json({ message: "cloudDeviceId and cloudServer are required" });
      }
      const [device] = await db.update(shellyDevices)
        .set({ cloudDeviceId, cloudServer, cloudEnabled: "true" })
        .where(eq(shellyDevices.id, req.params.id))
        .returning();
      if (!device) return res.status(404).json({ message: "Device not found" });
      res.json({ ok: true, device });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/devices/:id/unlink-cloud", async (req, res) => {
    try {
      const [device] = await db.update(shellyDevices)
        .set({ cloudDeviceId: null, cloudServer: null, cloudEnabled: "false" })
        .where(eq(shellyDevices.id, req.params.id))
        .returning();
      if (!device) return res.status(404).json({ message: "Device not found" });
      res.json({ ok: true, device });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/cloud/debug", async (req, res) => {
    try {
      const servers = req.body.servers || [req.body.server || "shelly-245-eu.shelly.cloud"];
      const allDbDevices = await db.select().from(shellyDevices);
      const authKey = process.env.SHELLY_CLOUD_AUTH_KEY;
      if (!authKey) return res.status(400).json({ message: "No auth key" });
      const allCloudDevices: Record<string, any> = {};
      for (const server of servers) {
        try {
          const url = `https://${server}/device/all_status`;
          const body = new URLSearchParams({ auth_key: authKey });
          const cloudRes = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString() });
          const rawResult = await cloudRes.json();
          if (rawResult.data?.devices_status) {
            for (const [deviceId, deviceData] of Object.entries(rawResult.data.devices_status as Record<string, any>)) {
              const info = (deviceData as any)._dev_info || {};
              const allKeys = Object.keys(deviceData as any);
              allCloudDevices[`${server}/${deviceId}`] = {
                server,
                name: info.name,
                model: info.model,
                online: (deviceData as any).cloud?.connected,
                allKeys,
                sensorKeys: allKeys.filter((k: string) => k.startsWith("temperature:") || k.startsWith("humidity:") || k.startsWith("dht:")),
                switchKeys: allKeys.filter((k: string) => k.startsWith("switch:")),
              };
            }
          }
        } catch (e: any) {
          allCloudDevices[`${server}/error`] = { error: e.message };
        }
      }
      res.json({
        dbDevices: allDbDevices.map(d => ({
          id: d.id, name: d.name, cloudDeviceId: d.cloudDeviceId, cloudServer: d.cloudServer,
          cloudEnabled: d.cloudEnabled, customerId: d.customerId,
          sensorRoles: d.sensorRoles,
        })),
        cloudDevices: allCloudDevices,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/cloud/auto-link", async (req, res) => {
    try {
      const server = req.body.server || "shelly-245-eu.shelly.cloud";
      const result = await autoLinkAllDevices(server, req.body.customerId);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/shelly/devices/:id/cloud-rpc", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.id));
      if (!device) return res.status(404).json({ message: "Device not found" });
      const { method, params } = req.body;
      if (!method) return res.status(400).json({ message: "method is required" });

      if (device.deviceIp) {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 8000);
          const localRes = await fetch(`http://${device.deviceIp}/rpc`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: 1, method, params: params || {} }),
            signal: controller.signal,
          });
          clearTimeout(timeout);
          if (localRes.ok) {
            const json = await localRes.json();
            return res.json(json.result ?? json);
          }
        } catch (e: any) {
          console.log(`[Shelly RPC] Server-side local call failed for ${method}: ${e.message}`);
        }
      }

      res.status(502).json({ message: "Device not reachable from server. Use local network on your phone." });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/predictive/alerts/summary", async (_req, res) => {
    try {
      const alerts = await db.select({
        severity: predictiveAlerts.severity,
      }).from(predictiveAlerts).where(eq(predictiveAlerts.resolved, "false"));
      const counts = { critical: 0, high: 0, medium: 0, low: 0, total: 0 };
      for (const a of alerts) {
        counts[a.severity as keyof typeof counts] = (counts[a.severity as keyof typeof counts] || 0) + 1;
        counts.total++;
      }
      res.json(counts);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/predictive/alerts/device/:deviceId", async (req, res) => {
    try {
      const alerts = await db.select().from(predictiveAlerts)
        .where(eq(predictiveAlerts.deviceId, req.params.deviceId))
        .orderBy(desc(predictiveAlerts.createdAt));
      res.json(alerts);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/predictive/alerts/customer/:customerId", async (req, res) => {
    try {
      const alerts = await db.select().from(predictiveAlerts)
        .where(eq(predictiveAlerts.customerId, req.params.customerId))
        .orderBy(desc(predictiveAlerts.createdAt));
      res.json(alerts);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/predictive/alerts", async (_req, res) => {
    try {
      const alerts = await db.select().from(predictiveAlerts)
        .orderBy(desc(predictiveAlerts.createdAt))
        .limit(500);
      res.json(alerts);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.patch("/api/predictive/alerts/:alertId/resolve", async (req, res) => {
    try {
      const { resolutionNotes, resolvedBy, linkedSessionId } = req.body || {};

      const [existing] = await db.select().from(predictiveAlerts)
        .where(eq(predictiveAlerts.id, req.params.alertId)).limit(1);
      if (!existing) return res.status(404).json({ message: "Alert not found" });

      const [updated] = await db.update(predictiveAlerts)
        .set({
          resolved: "true",
          resolvedAt: new Date(),
          resolvedBy: resolvedBy ?? null,
          resolutionNotes: resolutionNotes ?? null,
          linkedSessionId: linkedSessionId ?? null,
        })
        .where(eq(predictiveAlerts.id, req.params.alertId))
        .returning();

      if (resolutionNotes && resolutionNotes.trim().length > 0) {
        const [device] = await db.select({ name: shellyDevices.name }).from(shellyDevices)
          .where(eq(shellyDevices.id, existing.deviceId)).limit(1);
        const [customer] = existing.customerId
          ? await db.select({ name: customers.name }).from(customers).where(eq(customers.id, existing.customerId)).limit(1)
          : [null];

        const rawValues = existing.rawValues as any;

        captureAlertResolutionMemory({
          alertId: existing.id,
          deviceId: existing.deviceId,
          deviceName: device?.name ?? existing.deviceId,
          customerId: existing.customerId,
          customerName: customer?.name ?? null,
          alertCode: (existing.derivedValues as any)?.code ?? existing.alertName,
          alertTitle: existing.title,
          originalSeverity: existing.severity,
          originalConfidence: rawValues?.confidence ?? 0,
          originalEvidence: rawValues?.evidence ?? [],
          resolutionNotes: resolutionNotes.trim(),
          resolvedBy: resolvedBy ?? null,
          linkedSessionId: linkedSessionId ?? null,
        }).catch(err => console.error("[Brain] Async resolution capture failed:", err));
      }

      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/predictive/baselines/:deviceId", async (req, res) => {
    try {
      const baselines = await db.select().from(predictiveBaselines)
        .where(eq(predictiveBaselines.deviceId, req.params.deviceId));
      res.json(baselines);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/predictive/snapshots/:deviceId", async (req, res) => {
    try {
      const hours = parseInt(req.query.hours as string) || 24;
      const since = new Date();
      since.setHours(since.getHours() - hours);
      const snapshots = await db.select().from(predictiveSnapshots)
        .where(and(
          eq(predictiveSnapshots.deviceId, req.params.deviceId),
          gte(predictiveSnapshots.createdAt, since)
        ))
        .orderBy(desc(predictiveSnapshots.createdAt));
      res.json(snapshots);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/predictive/health/:deviceId", async (req, res) => {
    try {
      const [device] = await db.select({
        healthScore: shellyDevices.healthScore,
        name: shellyDevices.name,
      }).from(shellyDevices).where(eq(shellyDevices.id, req.params.deviceId));
      if (!device) return res.status(404).json({ message: "Device not found" });

      const activeAlerts = await db.select().from(predictiveAlerts)
        .where(and(
          eq(predictiveAlerts.deviceId, req.params.deviceId),
          eq(predictiveAlerts.resolved, "false")
        ))
        .orderBy(desc(predictiveAlerts.createdAt));

      res.json({
        healthScore: device.healthScore ?? 100,
        deviceName: device.name,
        activeAlerts,
        alertCounts: {
          critical: activeAlerts.filter(a => a.severity === "critical").length,
          high: activeAlerts.filter(a => a.severity === "high").length,
          medium: activeAlerts.filter(a => a.severity === "medium").length,
          low: activeAlerts.filter(a => a.severity === "low").length,
        },
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.patch("/api/shelly/devices/:id/equipment-config", async (req, res) => {
    try {
      const [updated] = await db.update(shellyDevices)
        .set({ equipmentConfig: req.body })
        .where(eq(shellyDevices.id, req.params.id))
        .returning();
      if (!updated) return res.status(404).json({ message: "Device not found" });
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // ── Commissioning Baselines ──────────────────────────────────────────

  app.get("/api/commissioning/customer/:customerId", async (req, res) => {
    try {
      const baselines = await db.select().from(commissioningBaselines)
        .where(eq(commissioningBaselines.customerId, req.params.customerId))
        .orderBy(desc(commissioningBaselines.createdAt));
      res.json(baselines);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/commissioning/session/:sessionId", async (req, res) => {
    try {
      const baselines = await db.select().from(commissioningBaselines)
        .where(and(
          eq(commissioningBaselines.sessionId, req.params.sessionId),
          eq(commissioningBaselines.isActive, "true")
        ))
        .orderBy(desc(commissioningBaselines.createdAt));
      res.json(baselines.length > 0 ? baselines[0] : null);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/commissioning/equipment/:equipmentId", async (req, res) => {
    try {
      const baselines = await db.select().from(commissioningBaselines)
        .where(eq(commissioningBaselines.equipmentId, req.params.equipmentId))
        .orderBy(desc(commissioningBaselines.createdAt));
      res.json(baselines);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/commissioning/from-session/:sessionId", async (req, res) => {
    try {
      const session = await storage.getSession(req.params.sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const sessionReadings = await storage.getReadingsBySession(session.id);
      if (sessionReadings.length === 0) return res.status(400).json({ message: "Session has no readings" });

      const reading = sessionReadings[sessionReadings.length - 1];

      let custId = session.customerId;
      if (!custId && session.customerName) {
        const allCustomers = await storage.getCustomers();
        const match = allCustomers.find(c => c.name.toLowerCase().trim() === session.customerName!.toLowerCase().trim());
        if (match) custId = match.id;
      }
      if (!custId) return res.status(400).json({ message: "Session must be linked to a customer" });

      let equipId = req.body.equipmentId || null;
      if (!equipId && custId) {
        const custEquipment = await storage.getEquipmentByCustomer(custId);
        if (custEquipment.length === 1) equipId = custEquipment[0].id;
        else if (session.outdoorUnitMake || session.outdoorUnitModel) {
          const match = custEquipment.find(e =>
            (e.make && e.make === session.outdoorUnitMake) ||
            (e.model && e.model === session.outdoorUnitModel)
          );
          if (match) equipId = match.id;
        }
      }

      const tempSplit = (reading.returnTemp != null && reading.supplyTemp != null)
        ? Math.round((reading.returnTemp - reading.supplyTemp) * 10) / 10
        : null;

      const baselineType = req.body.baselineType || "commissioning";

      const [baseline] = await db.transaction(async (tx) => {
        await tx.update(commissioningBaselines)
          .set({ isActive: "false" })
          .where(
            equipId
              ? and(eq(commissioningBaselines.customerId, custId), eq(commissioningBaselines.equipmentId, equipId))
              : eq(commissioningBaselines.customerId, custId)
          );

        return tx.insert(commissioningBaselines).values({
          customerId: custId,
          equipmentId: equipId,
          sessionId: session.id,
          baselineType,
          systemType: session.systemType,
          refrigerantType: session.refrigerantType,
          tonnage: session.nominalTonnage,
          seerRating: session.seerRating,
          superheat: reading.superheat,
          subcooling: reading.subcooling,
          tempSplit,
          returnTemp: reading.returnTemp,
          supplyTemp: reading.supplyTemp,
          outdoorTemp: reading.outdoorAirTemp,
          suctionLineTemp: reading.suctionLineTemp,
          liquidLineTemp: reading.liquidLineTemp,
          dischargeLineTemp: reading.dischargeLineTemp,
          lowPressure: reading.lowPressure,
          highPressure: reading.highPressure,
          compressionRatio: reading.compressionRatio,
          condenserVoltage: reading.condenserVoltage,
          condenserAmperage: reading.condenserAmperage,
          condenserPower: reading.condenserPower,
          compressorAmps: reading.compressorAmps,
          condenserFanAmps: reading.condenserFanAmps,
          indoorBlowerAmps: reading.indoorBlowerAmps,
          capacitorActualMfd: reading.capacitorActualMfd,
          capacitorRatedMfd: reading.capacitorRatedMfd,
          contactorVoltageDrop: reading.contactorVoltageDrop,
          totalStaticPressure: reading.totalExternalStaticPressure,
          supplyStaticPressure: reading.supplyStaticPressure,
          returnStaticPressure: reading.returnStaticPressure,
          filterPressureDrop: reading.filterPressureDrop,
          airflowCfm: reading.airflowEstimated,
          returnRh: reading.returnRh,
          outdoorHumidity: reading.outdoorHumidity,
          operatingMode: session.visitType === "commissioning" ? "cooling" : null,
          notes: req.body.notes || null,
          isActive: "true",
        }).returning();
      });

      res.status(201).json(baseline);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/commissioning/analyze", async (req, res) => {
    try {
      const { sessionId, customerId, equipmentId } = req.body;
      if (!sessionId) return res.status(400).json({ message: "sessionId required" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      const sessionReadings = await storage.getReadingsBySession(sessionId);
      if (sessionReadings.length === 0) return res.status(400).json({ message: "No readings" });

      const currentReading = sessionReadings[sessionReadings.length - 1];
      const diagnostics = await storage.getDiagnosticsBySession(sessionId);

      const cid = customerId || session.customerId;
      let priorBaselines: any[] = [];
      if (cid) {
        const q = equipmentId
          ? and(eq(commissioningBaselines.customerId, cid), eq(commissioningBaselines.equipmentId, equipmentId))
          : eq(commissioningBaselines.customerId, cid);
        priorBaselines = await db.select().from(commissioningBaselines)
          .where(q!)
          .orderBy(desc(commissioningBaselines.createdAt))
          .limit(10);
      }

      const hasBaseline = priorBaselines.length > 0;
      const commissioningReport = hasBaseline ? priorBaselines[priorBaselines.length - 1] : null;
      const previousReports = hasBaseline ? priorBaselines.slice(0, -1) : [];

      const systemInfo = {
        systemType: session.systemType,
        refrigerant: session.refrigerantType,
        tonnage: session.nominalTonnage,
        seerRating: session.seerRating,
        make: session.outdoorUnitMake,
        model: session.outdoorUnitModel,
      };

      const currentValues: Record<string, any> = {};
      for (const key of ["superheat", "subcooling", "returnTemp", "supplyTemp", "outdoorAirTemp",
        "suctionLineTemp", "liquidLineTemp", "dischargeLineTemp", "lowPressure", "highPressure",
        "compressionRatio", "condenserVoltage", "condenserAmperage", "condenserPower",
        "totalExternalStaticPressure", "airflowEstimated", "returnRh", "outdoorHumidity"] as const) {
        if (currentReading[key] != null) currentValues[key] = currentReading[key];
      }
      if (currentReading.returnTemp != null && currentReading.supplyTemp != null) {
        currentValues.tempSplit = Math.round((currentReading.returnTemp - currentReading.supplyTemp) * 10) / 10;
      }

      const diagSummary = diagnostics.map(d => ({
        parameter: d.parameter,
        status: d.status,
        value: d.value,
        unit: d.unit,
        message: d.message,
      }));

      const brainMemoryStr = await getRelevantMemories({
        systemType: session.systemType ?? undefined,
        refrigerantType: session.refrigerantType ?? undefined,
        equipmentMake: session.outdoorMake ?? undefined,
        symptoms: diagSummary.filter(d => d.status === "fail" || d.status === "warning").map(d => d.parameter),
        limit: 5,
      });

      let prompt: string;

      if (hasBaseline) {
        const baselineValues: Record<string, any> = {};
        for (const key of ["superheat", "subcooling", "tempSplit", "returnTemp", "supplyTemp", "outdoorTemp",
          "suctionLineTemp", "liquidLineTemp", "dischargeLineTemp", "lowPressure", "highPressure",
          "compressionRatio", "condenserVoltage", "condenserAmperage", "condenserPower",
          "totalStaticPressure", "airflowCfm", "returnRh", "outdoorHumidity"] as const) {
          if (commissioningReport[key] != null) baselineValues[key] = commissioningReport[key];
        }

        const trendData = previousReports.map((r: any) => {
          const vals: Record<string, any> = { date: r.createdAt, type: r.baselineType };
          for (const key of ["superheat", "subcooling", "tempSplit", "returnTemp", "supplyTemp",
            "outdoorTemp", "lowPressure", "highPressure", "condenserPower"] as const) {
            if (r[key] != null) vals[key] = r[key];
          }
          return vals;
        });

        prompt = `You are an expert HVAC diagnostic AI for the AI IAQ platform by Absolute Best Air.

SYSTEM: ${JSON.stringify(systemInfo)}

COMMISSIONING BASELINE (original benchmark from ${commissioningReport.createdAt}):
${JSON.stringify(baselineValues)}

${trendData.length > 0 ? `PREVIOUS SERVICE REPORTS (most recent first):
${JSON.stringify(trendData)}` : ""}

CURRENT TEST READINGS:
${JSON.stringify(currentValues)}

DIAGNOSTIC RESULTS:
${JSON.stringify(diagSummary)}
${brainMemoryStr}
Analyze these readings compared to the commissioning baseline. Provide:
1. **Overall Assessment** — Is the system performing better, the same, or worse than at commissioning? Give a letter grade (A through F).
2. **Key Trends** — What values have shifted significantly? Note direction and severity. Consider outdoor temperature differences between tests.
3. **Refrigerant Health** — Based on superheat, subcooling, and pressure changes from baseline, assess charge condition.
4. **Airflow Health** — Based on temp split and static pressure changes from baseline.
5. **Electrical Health** — Based on voltage, amperage, power draw changes.
6. **Recommendations** — Specific actionable steps for the technician. ALWAYS include a recommendation to enroll the customer in a Preventive Maintenance Plan if they are not already on one.
7. **Next Service** — When should the next diagnostic be performed?

Be specific with numbers. Compare current vs baseline values directly. Respond in JSON:
{"grade":"A","overallAssessment":"...","trends":[{"parameter":"...","baseline":0,"current":0,"direction":"up|down|stable","severity":"normal|watch|concern|critical","note":"..."}],"refrigerantHealth":"...","airflowHealth":"...","electricalHealth":"...","recommendations":["..."],"nextService":"..."}`;
      } else {
        prompt = `You are an expert HVAC diagnostic AI for the AI IAQ platform by Absolute Best Air. There is NO prior commissioning baseline for this system — this is either the first test or a new install.

SYSTEM: ${JSON.stringify(systemInfo)}

CURRENT TEST READINGS:
${JSON.stringify(currentValues)}

DIAGNOSTIC RESULTS:
${JSON.stringify(diagSummary)}
${brainMemoryStr}
Using HVAC industry standards and manufacturer specifications for this system type, provide an assumptive analysis:
1. **Overall Assessment** — Based on industry standards for a ${systemInfo.tonnage || "unknown"}-ton ${systemInfo.systemType} system with ${systemInfo.refrigerant}, how do these readings look? Give a letter grade (A through F).
2. **Key Observations** — What stands out as good or concerning? Compare against textbook ideal ranges.
3. **Refrigerant Health** — Assess superheat/subcooling/pressures against standard ranges for ${systemInfo.refrigerant} at ${currentValues.outdoorAirTemp || "unknown"}°F outdoor temp.
4. **Airflow Health** — Is the temp split within the expected 14-22°F cooling range? Static pressure concerns?
5. **Electrical Health** — Voltage and amperage within acceptable ranges?
6. **Baseline Recommendation** — Should this test be saved as the commissioning baseline? Why or why not?
7. **Recommendations** — Specific actionable steps. ALWAYS include a recommendation to enroll the customer in a Preventive Maintenance Plan if they are not already on one.
8. **Next Service** — Recommended follow-up interval.

Be specific with numbers. Note: Since there's no baseline, you are comparing against industry standard values. Respond in JSON:
{"grade":"A","overallAssessment":"...","observations":[{"parameter":"...","value":0,"industryStandard":"...","assessment":"good|acceptable|concern|critical","note":"..."}],"refrigerantHealth":"...","airflowHealth":"...","electricalHealth":"...","shouldSaveAsBaseline":true,"baselineReason":"...","recommendations":["..."],"nextService":"..."}`;
      }

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      });

      const text = response.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return res.status(200).json({ raw: text, hasBaseline });
      }

      const analysis = JSON.parse(jsonMatch[0]);
      res.json({ analysis, hasBaseline, baselineCount: priorBaselines.length });
    } catch (err: any) {
      console.error("[commissioning] AI analysis error:", err.message);
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/commissioning/:id", async (req, res) => {
    try {
      await db.delete(commissioningBaselines).where(eq(commissioningBaselines.id, req.params.id));
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // ── Predictive Commissioning Analysis ─────────────────────────────────

  app.get("/api/commissioning/predictive/:deviceId", async (req, res) => {
    try {
      const { runCommissioningAnalysis, getCommissioningAnalysisForCustomer } = await import("./predictive-commissioning");

      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.deviceId));
      if (!device) return res.status(404).json({ message: "Device not found" });
      if (!device.customerId) return res.status(400).json({ message: "Device not linked to customer" });

      const baselineInfo = await getCommissioningAnalysisForCustomer(device.customerId);
      if (!baselineInfo.hasBaseline) {
        return res.json({ hasBaseline: false, message: "No commissioning baseline found for this customer" });
      }

      const lastStatus = device.lastStatus as any;
      if (!lastStatus) return res.json({ hasBaseline: true, message: "No live data available", missingFields: baselineInfo.missingFields });

      const sensorRoles = device.sensorRoles as Record<string, string> | null;
      const sensors: any[] = lastStatus.sensors || [];
      const roleToSensor = new Map<string, any>();
      if (sensorRoles) {
        for (const [sensorKey, role] of Object.entries(sensorRoles)) {
          const sensor = sensors.find((s: any) => {
            const typeKey = `${s.type === "temperature" ? "temperature" : s.type}:${s.id}`;
            return typeKey === sensorKey;
          });
          if (sensor) roleToSensor.set(role, sensor);
        }
      }

      const result = await runCommissioningAnalysis(
        device.id,
        {
          return_air_temp_f: roleToSensor.get("return")?.tF ?? null,
          supply_air_temp_f: roleToSensor.get("supply")?.tF ?? null,
          suction_line_temp_f: roleToSensor.get("suction")?.tF ?? null,
          liquid_line_temp_f: roleToSensor.get("liquid")?.tF ?? null,
          return_air_rh: roleToSensor.get("humidity")?.rh ?? null,
          total_static_inwc: roleToSensor.get("total_static")?.inWC ?? null,
          supply_static_inwc: roleToSensor.get("supply_static")?.inWC ?? null,
          return_static_inwc: roleToSensor.get("return_static")?.inWC ?? null,
          outdoor_temp_f: lastStatus.outdoor_temp_f ?? null,
          operating_state: lastStatus.operating_state ?? "unknown",
          apower: lastStatus.apower ?? null,
          current: lastStatus.current ?? null,
        },
        device.customerId
      );

      let brainContext = "";
      if (result.problems && result.problems.length > 0) {
        const symptomKeywords = result.problems.map((p: any) => p.code?.toLowerCase()).filter(Boolean);
        brainContext = await getRelevantMemories({
          symptoms: symptomKeywords,
          limit: 5,
        });
      }

      res.json({
        hasBaseline: true,
        missingFields: baselineInfo.missingFields,
        analysis: result,
        brainContext: brainContext || undefined,
      });
    } catch (err: any) {
      console.error("[commissioning-predictive] error:", err.message);
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/commissioning/readiness/:customerId", async (req, res) => {
    try {
      const { getCommissioningAnalysisForCustomer } = await import("./predictive-commissioning");
      const result = await getCommissioningAnalysisForCustomer(req.params.customerId);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // ── Monitoring AI Analysis ─────────────────────────────────────────

  app.get("/api/monitoring/baselines/:deviceId", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.deviceId));
      if (!device) return res.status(404).json({ message: "Device not found" });

      if (!device.customerId) return res.json([]);

      const baselines = await db.select().from(commissioningBaselines)
        .where(and(
          eq(commissioningBaselines.customerId, device.customerId),
          eq(commissioningBaselines.isActive, "true")
        ))
        .orderBy(desc(commissioningBaselines.createdAt));

      const enriched = await Promise.all(baselines.map(async (b) => {
        let sessionName = "";
        if (b.sessionId) {
          const sess = await storage.getSession(b.sessionId);
          if (sess) sessionName = sess.name || "";
        }
        let equipmentName = "";
        if (b.equipmentId) {
          const [equip] = await db.select().from(equipment).where(eq(equipment.id, b.equipmentId));
          if (equip) equipmentName = `${equip.make || ""} ${equip.model || ""}`.trim();
        }
        const label = equipmentName
          || sessionName
          || `${b.systemType || "System"} — ${b.refrigerantType || ""}${b.tonnage ? ` ${b.tonnage}T` : ""}`;
        return { ...b, label };
      }));

      res.json(enriched);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/monitoring/ai-analysis/:deviceId", async (req, res) => {
    try {
      const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, req.params.deviceId));
      if (!device) return res.status(404).json({ message: "Device not found" });

      const lastStatus = device.lastStatus as any;
      if (!lastStatus) return res.status(400).json({ message: "No device data available" });

      let baseline = null;
      const selectedBaselineId = req.query.baselineId as string | undefined;

      if (device.customerId) {
        if (selectedBaselineId) {
          const [selected] = await db.select().from(commissioningBaselines)
            .where(and(
              eq(commissioningBaselines.id, selectedBaselineId),
              eq(commissioningBaselines.customerId, device.customerId),
              eq(commissioningBaselines.isActive, "true")
            ));
          if (!selected) return res.status(400).json({ message: "Invalid or inactive baseline for this customer" });
          baseline = selected;
        } else {
          const baselines = await db.select().from(commissioningBaselines)
            .where(and(
              eq(commissioningBaselines.customerId, device.customerId),
              eq(commissioningBaselines.isActive, "true")
            ))
            .orderBy(desc(commissioningBaselines.createdAt));
          if (baselines.length === 1) baseline = baselines[0];
        }
      }

      const sensorRoles = (device.sensorRoles as Record<string, string>) || {};
      const sensorData: Record<string, number | null> = {};
      if (lastStatus.sensors) {
        for (const s of lastStatus.sensors) {
          const compositeKey = `${s.type === "temperature" ? "temperature" : "humidity"}:${s.id}`;
          const role = sensorRoles[compositeKey] || sensorRoles[String(s.id)] || sensorRoles[s.label];
          if (role) {
            sensorData[`${role}TempF`] = s.tF;
            if (s.rh != null) sensorData[`${role}Rh`] = s.rh;
          }
        }
      }

      const deviceTempF = lastStatus.deviceTempC != null ? (lastStatus.deviceTempC * 9 / 5) + 32 : null;
      const monitoringData: Record<string, any> = {
        power: lastStatus.apower,
        voltage: lastStatus.voltage,
        current: lastStatus.current,
        weather: lastStatus.weather,
        sensors: sensorData,
      };
      if (deviceTempF != null && deviceTempF > 180) {
        monitoringData.deviceTempF_OVERHEAT = deviceTempF;
      }

      let equipmentInfo: Record<string, any> = {};
      if (baseline) {
        if (baseline.tonnage) equipmentInfo.tonnage = baseline.tonnage;
        if (baseline.seerRating) equipmentInfo.seerRating = baseline.seerRating;
        if (baseline.systemType) equipmentInfo.systemType = baseline.systemType;
        if (baseline.refrigerantType) equipmentInfo.refrigerantType = baseline.refrigerantType;
      }
      if (device.customerId && !equipmentInfo.seerRating) {
        const custEquip = await db.select().from(equipment).where(eq(equipment.customerId, device.customerId)).limit(1);
        if (custEquip.length > 0) {
          const specs = custEquip[0].specs as any;
          if (specs?.seerRating) equipmentInfo.seerRating = specs.seerRating;
          if (specs?.tonnage) equipmentInfo.tonnage = specs.tonnage;
          if (custEquip[0].type) equipmentInfo.systemType = custEquip[0].type;
        }
      }

      const monBrainStr = await getRelevantMemories({
        systemType: (equipmentInfo.systemType as string) ?? undefined,
        refrigerantType: (equipmentInfo.refrigerantType as string) ?? undefined,
        limit: 3,
      });

      let prompt: string;
      if (baseline) {
        prompt = `You are an expert HVAC monitoring AI for the AI IAQ platform. A commissioning baseline exists for this system.

EQUIPMENT: ${JSON.stringify(equipmentInfo)}

COMMISSIONING BASELINE (from ${baseline.createdAt}):
${JSON.stringify({
  superheat: baseline.superheat, subcooling: baseline.subcooling,
  tempSplit: baseline.tempSplit, condenserPower: baseline.condenserPower,
  condenserVoltage: baseline.condenserVoltage, condenserAmperage: baseline.condenserAmperage,
  outdoorTemp: baseline.outdoorTemp, returnTemp: baseline.returnTemp, supplyTemp: baseline.supplyTemp,
})}

LIVE MONITORING DATA:
${JSON.stringify(monitoringData)}

Compare current monitoring data against the commissioning baseline. Use the equipment SEER rating and tonnage to evaluate whether power draw and capacity metrics are reasonable for this unit's rated efficiency. Account for differences in outdoor temperature. ALWAYS include a recommendation to enroll the customer in a Preventive Maintenance Plan if not already on one.
${monBrainStr}
Provide a brief JSON assessment:
{"status":"healthy|watch|concern|critical","insights":["..."],"recommendations":["..."]}`;
      } else {
        prompt = `You are an expert HVAC monitoring AI for the AI IAQ platform. No commissioning baseline exists — use assumptive industry standards.

${Object.keys(equipmentInfo).length > 0 ? `EQUIPMENT: ${JSON.stringify(equipmentInfo)}` : ""}

LIVE MONITORING DATA:
${JSON.stringify(monitoringData)}

Assess the current monitoring data using industry standards.${equipmentInfo.seerRating ? ` This unit is rated at ${equipmentInfo.seerRating} SEER — use that to evaluate power draw efficiency.` : ""}${equipmentInfo.tonnage ? ` Nominal capacity is ${equipmentInfo.tonnage} tons.` : ""} ALWAYS include a recommendation to enroll the customer in a Preventive Maintenance Plan if not already on one.
${monBrainStr}
Provide a brief JSON assessment:
{"status":"healthy|watch|concern|critical","insights":["..."],"recommendations":["..."],"note":"No commissioning baseline — analysis based on industry standards"}`;
      }

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      });

      const text = response.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return res.json({ raw: text, hasBaseline: !!baseline });
      }

      const analysis = JSON.parse(jsonMatch[0]);
      res.json({ analysis, hasBaseline: !!baseline });
    } catch (err: any) {
      console.error("[monitoring-ai] Analysis error:", err.message);
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/brain/memories", async (_req, res) => {
    try {
      const category = _req.query.category as string | undefined;
      const systemType = _req.query.systemType as string | undefined;
      const limit = _req.query.limit ? parseInt(_req.query.limit as string) : 100;
      const memories = await storage.getBrainMemories({ category, systemType, limit });
      res.json(memories);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/brain/search", async (req, res) => {
    try {
      const q = req.query.q as string;
      if (!q) return res.json([]);
      const memories = await storage.searchBrainMemories(q, 20);
      res.json(memories);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/brain/stats", async (_req, res) => {
    try {
      const count = await storage.getBrainMemoryCount();
      const memories = await storage.getBrainMemories({ limit: 1000 });
      const categories: Record<string, number> = {};
      const sources: Record<string, number> = {};
      const systems: Record<string, number> = {};
      for (const m of memories) {
        categories[m.category] = (categories[m.category] || 0) + 1;
        sources[m.source] = (sources[m.source] || 0) + 1;
        if (m.systemType) systems[m.systemType] = (systems[m.systemType] || 0) + 1;
      }
      res.json({ totalMemories: count, categories, sources, systems });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/brain/memories/:id", async (req, res) => {
    try {
      await storage.deleteBrainMemory(req.params.id);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, ts: Date.now() });
  });

  if (process.env.NODE_ENV === "production") {
    const selfPing = () => {
      fetch("https://hvacpro.replit.app/api/health").catch(() => {});
    };
    setTimeout(selfPing, 10_000);
    setInterval(selfPing, 2 * 60 * 1000);
  }

  return httpServer;
}
