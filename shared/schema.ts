import { sql } from "drizzle-orm";
import { pgTable, text, varchar, real, integer, timestamp, jsonb, doublePrecision, json } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const pgSession = pgTable("session", {
  sid: varchar("sid").primaryKey(),
  sess: json("sess").notNull(),
  expire: timestamp("expire", { withTimezone: false }).notNull(),
});

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
  email: text("email"),
  displayName: text("display_name"),
  role: text("role").notNull().default("technician"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
  email: true,
  displayName: true,
  role: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

export const customers = pgTable("customers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  address: text("address"),
  phone: text("phone"),
  email: text("email"),
  notes: text("notes"),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertCustomerSchema = createInsertSchema(customers).omit({
  id: true,
  createdAt: true,
});

export type InsertCustomer = z.infer<typeof insertCustomerSchema>;
export type Customer = typeof customers.$inferSelect;

export const equipment = pgTable("equipment", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id").notNull(),
  unitType: text("unit_type"),
  make: text("make"),
  model: text("model"),
  serial: text("serial"),
  specs: jsonb("specs"),
  installDate: text("install_date"),
  warrantyInfo: jsonb("warranty_info"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertEquipmentSchema = createInsertSchema(equipment).omit({
  id: true,
  createdAt: true,
});

export type InsertEquipment = z.infer<typeof insertEquipmentSchema>;
export type Equipment = typeof equipment.$inferSelect;

export const testSessions = pgTable("test_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  sessionMode: text("session_mode").notNull().default("full"),
  testTypes: text("test_types").array().notNull().default(sql`ARRAY['refrigeration','airflow','electrical','temperature','static_pressure']::text[]`),
  systemType: text("system_type").notNull(),
  compressorType: text("compressor_type").notNull().default("standard"),
  refrigerantType: text("refrigerant_type").notNull().default("R-410A"),
  nominalTonnage: real("nominal_tonnage"),
  nominalAirflow: real("nominal_airflow"),
  seerRating: text("seer_rating"),
  meteringDevice: text("metering_device"),
  indoorUnitType: text("indoor_unit_type"),
  customerName: text("customer_name"),
  customerAddress: text("customer_address"),
  technicianName: text("technician_name"),
  technicianId: varchar("technician_id"),
  equipmentInfo: text("equipment_info"),
  outdoorUnitMake: text("outdoor_unit_make"),
  outdoorUnitModel: text("outdoor_unit_model"),
  outdoorUnitSerial: text("outdoor_unit_serial"),
  outdoorUnitSpecs: jsonb("outdoor_unit_specs"),
  indoorUnitMake: text("indoor_unit_make"),
  indoorUnitModel: text("indoor_unit_model"),
  indoorUnitSerial: text("indoor_unit_serial"),
  indoorUnitSpecs: jsonb("indoor_unit_specs"),
  customerId: varchar("customer_id"),
  jobberJobNumber: text("jobber_job_number"),
  visitType: text("visit_type").notNull().default("service_call"),
  notes: text("notes"),
  status: text("status").notNull().default("active"),
  shareToken: text("share_token"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
});

export const insertTestSessionSchema = createInsertSchema(testSessions).omit({
  id: true,
  createdAt: true,
  completedAt: true,
});

export type InsertTestSession = z.infer<typeof insertTestSessionSchema>;
export type TestSession = typeof testSessions.$inferSelect;

export const readings = pgTable("readings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull(),
  readingType: text("reading_type").notNull().default("full"),
  timestamp: timestamp("timestamp").defaultNow().notNull(),
  lowPressure: real("low_pressure"),
  highPressure: real("high_pressure"),
  suctionLineTemp: real("suction_line_temp"),
  liquidLineTemp: real("liquid_line_temp"),
  dischargeLineTemp: real("discharge_line_temp"),
  outdoorAirTemp: real("outdoor_air_temp"),
  returnTemp: real("return_temp"),
  returnRh: real("return_rh"),
  returnWetBulb: real("return_wet_bulb"),
  supplyTemp: real("supply_temp"),
  supplyRh: real("supply_rh"),
  supplyWetBulb: real("supply_wet_bulb"),
  indoorHumidity: real("indoor_humidity"),
  outdoorHumidity: real("outdoor_humidity"),
  superheat: real("superheat"),
  subcooling: real("subcooling"),
  compressionRatio: real("compression_ratio"),
  supplyStaticPressure: real("supply_static_pressure"),
  returnStaticPressure: real("return_static_pressure"),
  totalExternalStaticPressure: real("total_external_static_pressure"),
  airflowEstimated: real("airflow_estimated"),
  condenserVoltage: real("condenser_voltage"),
  condenserAmperage: real("condenser_amperage"),
  condenserPowerFactor: real("condenser_power_factor"),
  condenserPower: real("condenser_power"),
  ahuVoltage: real("ahu_voltage"),
  ahuAmperage: real("ahu_amperage"),
  ahuPowerFactor: real("ahu_power_factor"),
  ahuPower: real("ahu_power"),
  returnVelocityFpm: real("return_velocity_fpm"),
  supplyVelocityFpm: real("supply_velocity_fpm"),
  returnOpeningWidth: real("return_opening_width"),
  returnOpeningHeight: real("return_opening_height"),
  supplyOpeningWidth: real("supply_opening_width"),
  supplyOpeningHeight: real("supply_opening_height"),
  returnCfm: real("return_cfm"),
  supplyCfm: real("supply_cfm"),
  capacitorActualMfd: real("capacitor_actual_mfd"),
  capacitorRatedMfd: real("capacitor_rated_mfd"),
  contactorVoltageDrop: real("contactor_voltage_drop"),
  compressorAmps: real("compressor_amps"),
  condenserFanAmps: real("condenser_fan_amps"),
  indoorBlowerAmps: real("indoor_blower_amps"),
  filterPressureDrop: real("filter_pressure_drop"),
  atmosphericPressure: real("atmospheric_pressure"),
  elevation: real("elevation"),
  weatherTemp: real("weather_temp"),
  weatherHumidity: real("weather_humidity"),
  dewPoint: real("dew_point"),
  flueTemp: real("flue_temp"),
  ambientCOTemp: real("ambient_co_temp"),
  o2Percent: real("o2_percent"),
  co2Percent: real("co2_percent"),
  coPpm: real("co_ppm"),
  coAdjusted: real("co_adjusted"),
  noxPpm: real("nox_ppm"),
  soPpm: real("so_ppm"),
  combustionEfficiency: real("combustion_efficiency"),
  excessAir: real("excess_air"),
  stackDraft: real("stack_draft"),
  overFireDraft: real("over_fire_draft"),
  combustionFuelType: text("combustion_fuel_type"),
});

const coerceOptionalNumber = z.preprocess(
  (val) => {
    if (val === null || val === undefined || val === "") return undefined;
    if (typeof val === "number") return val;
    if (typeof val === "string") {
      const parsed = parseFloat(val);
      return isNaN(parsed) ? undefined : parsed;
    }
    return undefined;
  },
  z.number().optional()
);

export const insertReadingSchema = createInsertSchema(readings, {
  lowPressure: () => coerceOptionalNumber,
  highPressure: () => coerceOptionalNumber,
  suctionLineTemp: () => coerceOptionalNumber,
  liquidLineTemp: () => coerceOptionalNumber,
  dischargeLineTemp: () => coerceOptionalNumber,
  outdoorAirTemp: () => coerceOptionalNumber,
  returnTemp: () => coerceOptionalNumber,
  returnRh: () => coerceOptionalNumber,
  returnWetBulb: () => coerceOptionalNumber,
  supplyTemp: () => coerceOptionalNumber,
  supplyRh: () => coerceOptionalNumber,
  supplyWetBulb: () => coerceOptionalNumber,
  indoorHumidity: () => coerceOptionalNumber,
  outdoorHumidity: () => coerceOptionalNumber,
  superheat: () => coerceOptionalNumber,
  subcooling: () => coerceOptionalNumber,
  compressionRatio: () => coerceOptionalNumber,
  supplyStaticPressure: () => coerceOptionalNumber,
  returnStaticPressure: () => coerceOptionalNumber,
  totalExternalStaticPressure: () => coerceOptionalNumber,
  airflowEstimated: () => coerceOptionalNumber,
  condenserVoltage: () => coerceOptionalNumber,
  condenserAmperage: () => coerceOptionalNumber,
  condenserPowerFactor: () => coerceOptionalNumber,
  condenserPower: () => coerceOptionalNumber,
  ahuVoltage: () => coerceOptionalNumber,
  ahuAmperage: () => coerceOptionalNumber,
  ahuPowerFactor: () => coerceOptionalNumber,
  ahuPower: () => coerceOptionalNumber,
  returnVelocityFpm: () => coerceOptionalNumber,
  supplyVelocityFpm: () => coerceOptionalNumber,
  returnOpeningWidth: () => coerceOptionalNumber,
  returnOpeningHeight: () => coerceOptionalNumber,
  supplyOpeningWidth: () => coerceOptionalNumber,
  supplyOpeningHeight: () => coerceOptionalNumber,
  returnCfm: () => coerceOptionalNumber,
  supplyCfm: () => coerceOptionalNumber,
  capacitorActualMfd: () => coerceOptionalNumber,
  capacitorRatedMfd: () => coerceOptionalNumber,
  contactorVoltageDrop: () => coerceOptionalNumber,
  compressorAmps: () => coerceOptionalNumber,
  condenserFanAmps: () => coerceOptionalNumber,
  indoorBlowerAmps: () => coerceOptionalNumber,
  filterPressureDrop: () => coerceOptionalNumber,
  atmosphericPressure: () => coerceOptionalNumber,
  elevation: () => coerceOptionalNumber,
  weatherTemp: () => coerceOptionalNumber,
  weatherHumidity: () => coerceOptionalNumber,
  dewPoint: () => coerceOptionalNumber,
  flueTemp: () => coerceOptionalNumber,
  ambientCOTemp: () => coerceOptionalNumber,
  o2Percent: () => coerceOptionalNumber,
  co2Percent: () => coerceOptionalNumber,
  coPpm: () => coerceOptionalNumber,
  coAdjusted: () => coerceOptionalNumber,
  noxPpm: () => coerceOptionalNumber,
  soPpm: () => coerceOptionalNumber,
  combustionEfficiency: () => coerceOptionalNumber,
  excessAir: () => coerceOptionalNumber,
  stackDraft: () => coerceOptionalNumber,
  overFireDraft: () => coerceOptionalNumber,
}).omit({
  id: true,
  timestamp: true,
});

export type InsertReading = z.infer<typeof insertReadingSchema>;
export type Reading = typeof readings.$inferSelect;

export const diagnosticResults = pgTable("diagnostic_results", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull(),
  readingId: varchar("reading_id"),
  category: text("category").notNull(),
  parameter: text("parameter").notNull(),
  value: real("value"),
  unit: text("unit"),
  status: text("status").notNull(),
  targetMin: real("target_min"),
  targetMax: real("target_max"),
  message: text("message"),
  severity: text("severity").notNull().default("info"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertDiagnosticResultSchema = createInsertSchema(diagnosticResults).omit({
  id: true,
  createdAt: true,
});

export type InsertDiagnosticResult = z.infer<typeof insertDiagnosticResultSchema>;
export type DiagnosticResult = typeof diagnosticResults.$inferSelect;

export const reports = pgTable("reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull(),
  title: text("title").notNull(),
  summary: text("summary"),
  overallStatus: text("overall_status").notNull(),
  diagnosticData: jsonb("diagnostic_data"),
  readingsSummary: jsonb("readings_summary"),
  recommendations: jsonb("recommendations"),
  performanceCalcs: jsonb("performance_calcs"),
  testTypes: text("test_types").array(),
  reportType: text("report_type").notNull().default("standard"),
  sourceReportIds: text("source_report_ids").array(),
  customerId: varchar("customer_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertReportSchema = createInsertSchema(reports).omit({
  id: true,
  createdAt: true,
});

export type InsertReport = z.infer<typeof insertReportSchema>;
export type Report = typeof reports.$inferSelect;

export const sessionImages = pgTable("session_images", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull(),
  fileName: text("file_name").notNull(),
  fileType: text("file_type").notNull(),
  imageData: text("image_data").notNull(),
  source: text("source").default("testo"),
  label: text("label"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSessionImageSchema = createInsertSchema(sessionImages).omit({
  id: true,
  createdAt: true,
});

export type InsertSessionImage = z.infer<typeof insertSessionImageSchema>;
export type SessionImage = typeof sessionImages.$inferSelect;

export const INDOOR_UNIT_TYPES = [
  "Air Handler (240V)",
  "Furnace - Gas (120V)",
  "Furnace - Electric (240V)",
  "Furnace - Oil (120V)",
] as const;

export const SYSTEM_TYPES = [
  "Air Conditioner - Split System",
  "Air Conditioner - Package Unit",
  "Heat Pump - Split System",
  "Heat Pump - Package Unit",
  "Heat Pump - Mini Split / Ductless",
  "Heat Pump - Multi-Zone Mini Split",
  "Heat Pump - Geothermal / Water Source",
  "Heat Pump - Dual Fuel",
  "Furnace - Gas",
  "Furnace - Electric",
  "Furnace - Oil",
  "Rooftop Unit (RTU)",
  "Chiller - Air Cooled",
  "Chiller - Water Cooled",
  "PTAC / PTHP",
  "Window Unit",
  "Evaporative Cooler",
] as const;

export const REFRIGERANT_TYPES = [
  "R-22",
  "R-32",
  "R-123",
  "R-134a",
  "R-290",
  "R-404A",
  "R-407A",
  "R-407C",
  "R-410A",
  "R-422D",
  "R-427A",
  "R-438A",
  "R-448A",
  "R-449A",
  "R-452B",
  "R-454B",
  "R-507A",
  "R-513A",
  "R-1234yf",
  "R-1234ze",
  "R-744 (CO2)",
] as const;

export const COMBUSTION_FUEL_TYPES = [
  "Natural Gas",
  "Propane (LP)",
  "Oil (#2 Fuel Oil)",
  "Oil (#4 Fuel Oil)",
  "Oil (#6 Fuel Oil)",
  "Kerosene",
  "Wood / Pellet",
  "Coal",
] as const;

export const METERING_DEVICES = [
  "TXV (Thermostatic Expansion Valve)",
  "Piston / Fixed Orifice",
  "EEV (Electronic Expansion Valve)",
  "Capillary Tube",
] as const;

export const NOMINAL_TONNAGES = [
  1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7.5, 8, 10, 12.5, 15, 20, 25,
] as const;

export const AIRFLOW_PER_TON = [
  300, 325, 350, 375, 400, 425, 450, 475, 500,
] as const;

export const SEER_RATINGS = [
  "8", "9", "10", "12", "13", "14", "14.3", "15", "15.2", "16", "17", "18", "19", "20", "21", "22", "23", "24", "25",
] as const;

export const DIAGNOSTIC_STATUSES = ["pass", "warning", "fail", "info"] as const;
export const SESSION_STATUSES = ["active", "completed", "archived"] as const;

export const shellyDevices = pgTable("shelly_devices", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id").references(() => customers.id),
  sessionId: varchar("session_id"),
  name: text("name").notNull(),
  deviceIp: text("device_ip"),
  deviceType: text("device_type").notNull().default("plus_1pm"),
  authUser: text("auth_user"),
  authPass: text("auth_pass"),
  webhookConfigured: text("webhook_configured").default("false"),
  sensorMapping: jsonb("sensor_mapping").$type<Record<string, string>>(),
  sensorRoles: jsonb("sensor_roles").$type<Record<string, string>>(),
  lastStatus: jsonb("last_status").$type<{
    online: boolean;
    apower?: number;
    voltage?: number;
    current?: number;
    energyTotal?: number;
    powerFactor?: number;
    frequency?: number;
    deviceTempC?: number;
    sensors?: Array<{
      id: number;
      type: string;
      label: string;
      tC: number | null;
      tF: number | null;
      rh: number | null;
    }>;
    lastPollAt?: string;
  }>(),
  equipmentConfig: jsonb("equipment_config").$type<{
    equipment_type?: string;
    voltage_nominal?: number;
    heat_strip_kw_nominal?: number;
    heat_strip_stages?: Array<{ stage_name: string; kw: number; expected_amps: number }>;
    calibration?: {
      heat_strip_current?: { method: string; volts_to_amps_multiplier: number; offset_amps: number };
      temperature_offsets_f?: Record<string, number>;
      humidity_offset_pct?: number;
    };
    thresholds?: Record<string, number>;
    baseline?: {
      cooling?: Record<string, number>;
      aux_heat?: Record<string, number>;
    };
  }>(),
  cloudDeviceId: text("cloud_device_id"),
  cloudServer: text("cloud_server"),
  cloudEnabled: text("cloud_enabled").default("false"),
  healthScore: integer("health_score").default(100),
  isActive: text("is_active").notNull().default("true"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertShellyDeviceSchema = createInsertSchema(shellyDevices).omit({
  id: true,
  lastStatus: true,
  equipmentConfig: true,
  healthScore: true,
  createdAt: true,
});

export type InsertShellyDevice = z.infer<typeof insertShellyDeviceSchema>;
export type ShellyDevice = typeof shellyDevices.$inferSelect;

export const shellyCommands = pgTable("shelly_commands", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  deviceId: varchar("device_id").references(() => shellyDevices.id, { onDelete: "cascade" }),
  command: text("command").notNull(),
  params: jsonb("params").$type<Record<string, any>>(),
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type ShellyCommand = typeof shellyCommands.$inferSelect;

export const airflowReadings = pgTable("airflow_readings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull(),
  customerId: varchar("customer_id"),
  location: text("location").notNull(),
  ductShape: text("duct_shape").notNull().default("round"),
  ductWidth: real("duct_width").notNull(),
  ductHeight: real("duct_height"),
  fpm: real("fpm").notNull(),
  cfm: real("cfm").notNull(),
  tempF: real("temp_f"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertAirflowReadingSchema = createInsertSchema(airflowReadings).omit({
  id: true,
  createdAt: true,
});

export type InsertAirflowReading = z.infer<typeof insertAirflowReadingSchema>;
export type AirflowReading = typeof airflowReadings.$inferSelect;

export const shellyReadings = pgTable("shelly_readings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  deviceId: varchar("device_id").notNull().references(() => shellyDevices.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id").references(() => customers.id),
  apower: real("apower"),
  voltage: real("voltage"),
  current: real("current_draw"),
  energyTotal: real("energy_total"),
  deviceTempC: real("device_temp_c"),
  sensorData: jsonb("sensor_data").$type<Array<{
    id: number;
    type: string;
    label: string;
    tC: number | null;
    tF: number | null;
    rh: number | null;
  }>>(),
  online: text("online").notNull().default("true"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type ShellyReading = typeof shellyReadings.$inferSelect;

export const predictiveBaselines = pgTable("predictive_baselines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  deviceId: varchar("device_id").notNull().references(() => shellyDevices.id, { onDelete: "cascade" }),
  mode: text("mode").notNull(),
  deltaTAirFAvg: real("delta_t_air_f_avg"),
  deltaTAirFStddev: real("delta_t_air_f_stddev"),
  suctionLineTempFAvg: real("suction_line_temp_f_avg"),
  liquidLineTempFAvg: real("liquid_line_temp_f_avg"),
  runtimeToSatisfyAvgMin: real("runtime_to_satisfy_avg_min"),
  returnAirRhAvg: real("return_air_rh_avg"),
  heatStripCurrentAAvg: real("heat_strip_current_a_avg"),
  cfmEstHeatModeAvg: real("cfm_est_heat_mode_avg"),
  sampleCount: integer("sample_count").default(0),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertPredictiveBaselineSchema = createInsertSchema(predictiveBaselines).omit({
  id: true,
  updatedAt: true,
});

export type InsertPredictiveBaseline = z.infer<typeof insertPredictiveBaselineSchema>;
export type PredictiveBaseline = typeof predictiveBaselines.$inferSelect;

export const predictiveAlerts = pgTable("predictive_alerts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  deviceId: varchar("device_id").notNull().references(() => shellyDevices.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id").references(() => customers.id),
  severity: text("severity").notNull(),
  category: text("category").notNull(),
  alertName: text("alert_name").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  rawValues: jsonb("raw_values"),
  derivedValues: jsonb("derived_values"),
  baselineComparison: jsonb("baseline_comparison"),
  recommendedAction: text("recommended_action"),
  resolved: text("resolved").notNull().default("false"),
  resolvedAt: timestamp("resolved_at"),
  resolvedBy: varchar("resolved_by"),
  resolutionNotes: text("resolution_notes"),
  linkedSessionId: varchar("linked_session_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertPredictiveAlertSchema = createInsertSchema(predictiveAlerts).omit({
  id: true,
  resolvedAt: true,
  createdAt: true,
});

export type InsertPredictiveAlert = z.infer<typeof insertPredictiveAlertSchema>;
export type PredictiveAlert = typeof predictiveAlerts.$inferSelect;

export const predictiveSnapshots = pgTable("predictive_snapshots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  deviceId: varchar("device_id").notNull().references(() => shellyDevices.id, { onDelete: "cascade" }),
  systemMode: text("system_mode"),
  deltaTAirF: real("delta_t_air_f"),
  deltaTRateOfChange: real("delta_t_rate_of_change"),
  coolingSplitF: real("cooling_split_f"),
  heatingSplitF: real("heating_split_f"),
  supplyRateOfChange: real("supply_rate_of_change"),
  returnRateOfChange: real("return_rate_of_change"),
  returnAirDewpointF: real("return_air_dewpoint_f"),
  returnAirEnthalpyEst: real("return_air_enthalpy_est"),
  heatStripKwEst: real("heat_strip_kw_est"),
  heatStripBtuEst: real("heat_strip_btu_est"),
  heatStripStageEst: text("heat_strip_stage_est"),
  cfmEstHeatMode: real("cfm_est_heat_mode"),
  suctionReturnDeltaF: real("suction_return_delta_f"),
  liquidSupplyDeltaF: real("liquid_supply_delta_f"),
  healthScore: integer("health_score"),
  activeAlertCount: integer("active_alert_count"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertPredictiveSnapshotSchema = createInsertSchema(predictiveSnapshots).omit({
  id: true,
  createdAt: true,
});

export type InsertPredictiveSnapshot = z.infer<typeof insertPredictiveSnapshotSchema>;
export type PredictiveSnapshot = typeof predictiveSnapshots.$inferSelect;

export const commissioningBaselines = pgTable("commissioning_baselines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id").notNull().references(() => customers.id),
  equipmentId: varchar("equipment_id").references(() => equipment.id),
  sessionId: varchar("session_id").notNull(),
  baselineType: text("baseline_type").notNull().default("commissioning"),
  systemType: text("system_type"),
  compressorType: text("compressor_type").default("standard"),
  refrigerantType: text("refrigerant_type"),
  tonnage: real("tonnage"),
  seerRating: text("seer_rating"),
  superheat: real("superheat"),
  subcooling: real("subcooling"),
  tempSplit: real("temp_split"),
  returnTemp: real("return_temp"),
  supplyTemp: real("supply_temp"),
  outdoorTemp: real("outdoor_temp"),
  suctionLineTemp: real("suction_line_temp"),
  liquidLineTemp: real("liquid_line_temp"),
  dischargeLineTemp: real("discharge_line_temp"),
  lowPressure: real("low_pressure"),
  highPressure: real("high_pressure"),
  compressionRatio: real("compression_ratio"),
  condenserVoltage: real("condenser_voltage"),
  condenserAmperage: real("condenser_amperage"),
  condenserPower: real("condenser_power"),
  compressorAmps: real("compressor_amps"),
  condenserFanAmps: real("condenser_fan_amps"),
  indoorBlowerAmps: real("indoor_blower_amps"),
  capacitorActualMfd: real("capacitor_actual_mfd"),
  capacitorRatedMfd: real("capacitor_rated_mfd"),
  contactorVoltageDrop: real("contactor_voltage_drop"),
  totalStaticPressure: real("total_static_pressure"),
  supplyStaticPressure: real("supply_static_pressure"),
  returnStaticPressure: real("return_static_pressure"),
  filterPressureDrop: real("filter_pressure_drop"),
  airflowCfm: real("airflow_cfm"),
  returnRh: real("return_rh"),
  outdoorHumidity: real("outdoor_humidity"),
  operatingMode: text("operating_mode"),
  notes: text("notes"),
  isActive: text("is_active").notNull().default("true"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertCommissioningBaselineSchema = createInsertSchema(commissioningBaselines).omit({
  id: true,
  createdAt: true,
});

export type InsertCommissioningBaseline = z.infer<typeof insertCommissioningBaselineSchema>;
export type CommissioningBaseline = typeof commissioningBaselines.$inferSelect;

export const filterOrders = pgTable("filter_orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull(),
  customerId: varchar("customer_id"),
  customerName: text("customer_name"),
  customerAddress: text("customer_address"),
  customerPhone: text("customer_phone"),
  customerEmail: text("customer_email"),
  filterSize: text("filter_size"),
  status: text("status").notNull().default("pending"),
  source: text("source").notNull().default("esp32_display"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertFilterOrderSchema = createInsertSchema(filterOrders).omit({
  id: true,
  createdAt: true,
});

export type InsertFilterOrder = z.infer<typeof insertFilterOrderSchema>;
export type FilterOrder = typeof filterOrders.$inferSelect;

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value"),
});

export const brainMemories = pgTable("brain_memories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id"),
  customerId: varchar("customer_id"),
  category: text("category").notNull(),
  source: text("source").notNull(),
  summary: text("summary").notNull(),
  context: jsonb("context"),
  embedding: text("embedding"),
  systemType: text("system_type"),
  refrigerantType: text("refrigerant_type"),
  equipmentMake: text("equipment_make"),
  equipmentModel: text("equipment_model"),
  tags: text("tags").array(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertBrainMemorySchema = createInsertSchema(brainMemories).omit({
  id: true,
  createdAt: true,
});

export type InsertBrainMemory = z.infer<typeof insertBrainMemorySchema>;
export type BrainMemory = typeof brainMemories.$inferSelect;
