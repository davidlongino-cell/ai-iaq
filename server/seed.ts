import { storage } from "./storage";

export async function seedDatabase() {
  if (process.env.NODE_ENV === "production" || process.env.REPL_ID !== undefined) return;
  const existingSessions = await storage.getSessions();
  if (existingSessions.length > 0) return;

  const session1 = await storage.createSession({
    name: "Carrier AC Unit - Smith Residence",
    systemType: "Split",
    refrigerantType: "R-410A",
    nominalTonnage: 3,
    nominalAirflow: 400,
    seerRating: "13-16",
    meteringDevice: "TXV",
    customerName: "John Smith",
    customerAddress: "1234 Oak Street, Houston, TX 77001",
    technicianName: "Mike Johnson",
    equipmentInfo: "Carrier 24ACC636A003",
    notes: "Annual maintenance check",
    status: "completed",
  });

  const reading1 = await storage.createReading({
    sessionId: session1.id,
    lowPressure: 127,
    highPressure: 310,
    suctionLineTemp: 58.3,
    liquidLineTemp: 89.5,
    dischargeLineTemp: null,
    outdoorAirTemp: 80,
    returnTemp: 77,
    returnRh: null,
    returnWetBulb: null,
    supplyTemp: 57,
    supplyRh: null,
    supplyWetBulb: null,
    indoorHumidity: null,
    outdoorHumidity: null,
    superheat: 15,
    subcooling: 8.7,
    compressionRatio: 2.3,
    totalExternalStaticPressure: null,
    airflowEstimated: 1169,
    condenserVoltage: null,
    condenserAmperage: null,
    condenserPowerFactor: 0.95,
    condenserPower: null,
    ahuVoltage: null,
    ahuAmperage: null,
    ahuPowerFactor: 0.95,
    ahuPower: null,
    atmosphericPressure: 14.241,
    elevation: 867,
    weatherTemp: 77.1,
    weatherHumidity: 55,
    dewPoint: 59.7,
  });

  const checks1 = [
    { category: "Refrigerant Charge", parameter: "Superheat", value: 15, unit: "°F", status: "pass", targetMin: 5, targetMax: 15, message: "Superheat is within normal range", severity: "info" },
    { category: "Refrigerant Charge", parameter: "Subcooling", value: 8.7, unit: "°F", status: "pass", targetMin: 5, targetMax: 14, message: "Subcooling is within normal range", severity: "info" },
    { category: "Compressor", parameter: "Compression Ratio", value: 2.3, unit: ":1", status: "pass", targetMin: 2.0, targetMax: 3.5, message: "Compression ratio is within normal range", severity: "info" },
    { category: "Air Distribution", parameter: "Temperature Split", value: 20, unit: "°F", status: "pass", targetMin: 16, targetMax: 20, message: "Temperature split is within normal range", severity: "info" },
    { category: "Air Distribution", parameter: "Estimated Airflow", value: 1169, unit: "SCFM", status: "pass", targetMin: 1050, targetMax: 1200, message: "Airflow: 390 CFM/ton", severity: "info" },
  ];

  for (const check of checks1) {
    await storage.createDiagnosticResult({
      sessionId: session1.id,
      readingId: reading1.id,
      ...check,
    });
  }

  const session2 = await storage.createSession({
    name: "Trane Heat Pump - Davis Home",
    systemType: "Heat Pump",
    refrigerantType: "R-410A",
    nominalTonnage: 2.5,
    nominalAirflow: 400,
    seerRating: "14",
    meteringDevice: "TXV",
    customerName: "Sarah Davis",
    customerAddress: "567 Maple Ave, Dallas, TX 75201",
    technicianName: "Mike Johnson",
    notes: "Customer reported poor cooling",
    status: "active",
  });

  const reading2 = await storage.createReading({
    sessionId: session2.id,
    lowPressure: 105,
    highPressure: 340,
    suctionLineTemp: 62,
    liquidLineTemp: 85,
    dischargeLineTemp: 235,
    outdoorAirTemp: 95,
    returnTemp: 78,
    returnRh: 60,
    returnWetBulb: null,
    supplyTemp: 62,
    supplyRh: null,
    supplyWetBulb: null,
    indoorHumidity: null,
    outdoorHumidity: null,
    superheat: 22,
    subcooling: 5.2,
    compressionRatio: 3.0,
    totalExternalStaticPressure: 0.62,
    airflowEstimated: 850,
    condenserVoltage: 232,
    condenserAmperage: 12.5,
    condenserPowerFactor: 0.85,
    condenserPower: null,
    ahuVoltage: 120,
    ahuAmperage: 4.2,
    ahuPowerFactor: 0.9,
    ahuPower: null,
    atmosphericPressure: 14.696,
    elevation: 430,
    weatherTemp: 95,
    weatherHumidity: 40,
    dewPoint: 68.2,
  });

  const checks2 = [
    { category: "Refrigerant Charge", parameter: "Superheat", value: 22, unit: "°F", status: "warning", targetMin: 5, targetMax: 15, message: "Superheat slightly high - check charge and airflow.", severity: "warning" },
    { category: "Refrigerant Charge", parameter: "Subcooling", value: 5.2, unit: "°F", status: "warning", targetMin: 5, targetMax: 14, message: "Subcooling slightly low.", severity: "warning" },
    { category: "Compressor", parameter: "Compression Ratio", value: 3.0, unit: ":1", status: "pass", targetMin: 2.0, targetMax: 3.5, message: "Compression ratio is within normal range", severity: "info" },
    { category: "Compressor", parameter: "Discharge Line Temp", value: 235, unit: "°F", status: "warning", targetMin: 140, targetMax: 225, message: "Discharge temperature elevated - monitor closely.", severity: "warning" },
    { category: "Air Distribution", parameter: "Temperature Split", value: 16, unit: "°F", status: "warning", targetMin: 16, targetMax: 20, message: "Temperature split slightly low.", severity: "warning" },
    { category: "Air Distribution", parameter: "Total External Static Pressure", value: 0.62, unit: "inH2O", status: "warning", targetMin: 0.2, targetMax: 0.5, message: "Static pressure elevated.", severity: "warning" },
    { category: "Air Distribution", parameter: "Estimated Airflow", value: 850, unit: "SCFM", status: "warning", targetMin: 875, targetMax: 1000, message: "Airflow slightly low: 340 CFM/ton.", severity: "warning" },
    { category: "Electrical System", parameter: "Condenser Voltage", value: 232, unit: "V", status: "pass", targetMin: 207, targetMax: 253, message: "Condenser voltage in range", severity: "info" },
  ];

  for (const check of checks2) {
    await storage.createDiagnosticResult({
      sessionId: session2.id,
      readingId: reading2.id,
      ...check,
    });
  }

  const session3 = await storage.createSession({
    name: "Lennox Mini Split - Office Install",
    systemType: "Mini Split",
    refrigerantType: "R-410A",
    nominalTonnage: 1.5,
    nominalAirflow: 400,
    seerRating: "20+",
    meteringDevice: "EEV",
    customerName: "Tech Solutions LLC",
    customerAddress: "890 Business Park Dr, Austin, TX 78701",
    technicianName: "Mike Johnson",
    notes: "New installation commissioning",
    status: "completed",
  });

  const reading3 = await storage.createReading({
    sessionId: session3.id,
    lowPressure: 120,
    highPressure: 295,
    suctionLineTemp: 52,
    liquidLineTemp: 78,
    dischargeLineTemp: 175,
    outdoorAirTemp: 85,
    returnTemp: 74,
    returnRh: 50,
    returnWetBulb: null,
    supplyTemp: 55,
    supplyRh: null,
    supplyWetBulb: null,
    indoorHumidity: null,
    outdoorHumidity: null,
    superheat: 10.2,
    subcooling: 12.5,
    compressionRatio: 2.3,
    totalExternalStaticPressure: 0.15,
    airflowEstimated: 620,
    condenserVoltage: 230,
    condenserAmperage: 6.8,
    condenserPowerFactor: 0.92,
    condenserPower: null,
    ahuVoltage: null,
    ahuAmperage: null,
    ahuPowerFactor: null,
    ahuPower: null,
    atmosphericPressure: 14.3,
    elevation: 550,
    weatherTemp: 85,
    weatherHumidity: 45,
    dewPoint: 62,
  });

  const checks3 = [
    { category: "Refrigerant Charge", parameter: "Superheat", value: 10.2, unit: "°F", status: "pass", targetMin: 5, targetMax: 15, message: "Superheat is within normal range", severity: "info" },
    { category: "Refrigerant Charge", parameter: "Subcooling", value: 12.5, unit: "°F", status: "pass", targetMin: 5, targetMax: 14, message: "Subcooling is within normal range", severity: "info" },
    { category: "Compressor", parameter: "Compression Ratio", value: 2.3, unit: ":1", status: "pass", targetMin: 2.0, targetMax: 3.5, message: "Compression ratio is within normal range", severity: "info" },
    { category: "Compressor", parameter: "Discharge Line Temp", value: 175, unit: "°F", status: "pass", targetMin: 140, targetMax: 225, message: "Discharge temperature is normal", severity: "info" },
    { category: "Air Distribution", parameter: "Temperature Split", value: 19, unit: "°F", status: "pass", targetMin: 16, targetMax: 20, message: "Temperature split is within normal range", severity: "info" },
    { category: "Electrical System", parameter: "Condenser Voltage", value: 230, unit: "V", status: "pass", targetMin: 207, targetMax: 253, message: "Condenser voltage in range", severity: "info" },
  ];

  for (const check of checks3) {
    await storage.createDiagnosticResult({
      sessionId: session3.id,
      readingId: reading3.id,
      ...check,
    });
  }

  console.log("Database seeded with sample data");
}
