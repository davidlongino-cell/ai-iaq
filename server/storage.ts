import {
  type User,
  type InsertUser,
  type TestSession,
  type InsertTestSession,
  type Reading,
  type InsertReading,
  type DiagnosticResult,
  type InsertDiagnosticResult,
  type Report,
  type InsertReport,
  type SessionImage,
  type InsertSessionImage,
  type Customer,
  type InsertCustomer,
  type Equipment,
  type InsertEquipment,
  type AirflowReading,
  type InsertAirflowReading,
  type BrainMemory,
  type InsertBrainMemory,
  type FilterOrder,
  type InsertFilterOrder,
  users,
  testSessions,
  readings,
  diagnosticResults,
  reports,
  sessionImages,
  customers,
  equipment,
  airflowReadings,
  brainMemories,
  commissioningBaselines,
  filterOrders,
} from "@shared/schema";
import { db } from "./db";
import { eq, desc, and, sql, ilike, or } from "drizzle-orm";

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  getSessions(): Promise<TestSession[]>;
  getSession(id: string): Promise<TestSession | undefined>;
  getSessionByShareToken(token: string): Promise<TestSession | undefined>;
  createSession(session: InsertTestSession): Promise<TestSession>;
  updateSession(id: string, data: Partial<InsertTestSession>): Promise<TestSession | undefined>;
  deleteSession(id: string): Promise<void>;
  getReadingsBySession(sessionId: string): Promise<Reading[]>;
  getLatestReading(sessionId: string): Promise<Reading | undefined>;
  getReading(id: string): Promise<Reading | undefined>;
  createReading(reading: InsertReading): Promise<Reading>;
  updateReading(id: string, data: Partial<InsertReading>): Promise<Reading | undefined>;
  deleteReading(id: string): Promise<void>;
  getDiagnosticsBySession(sessionId: string): Promise<DiagnosticResult[]>;
  getRecentDiagnostics(limit?: number): Promise<DiagnosticResult[]>;
  createDiagnosticResult(result: InsertDiagnosticResult): Promise<DiagnosticResult>;
  deleteDiagnosticsBySession(sessionId: string): Promise<void>;
  getReports(): Promise<Report[]>;
  getReport(id: string): Promise<Report | undefined>;
  createReport(report: InsertReport): Promise<Report>;
  updateReport(id: string, data: Partial<InsertReport>): Promise<Report | undefined>;
  deleteReport(id: string): Promise<void>;
  getImagesBySession(sessionId: string): Promise<SessionImage[]>;
  createImage(image: InsertSessionImage): Promise<SessionImage>;
  deleteImage(id: string): Promise<void>;
  getCustomers(): Promise<Customer[]>;
  getCustomer(id: string): Promise<Customer | undefined>;
  createCustomer(data: InsertCustomer): Promise<Customer>;
  updateCustomer(id: string, data: Partial<InsertCustomer>): Promise<Customer | undefined>;
  deleteCustomer(id: string): Promise<void>;
  getEquipmentByCustomer(customerId: string): Promise<Equipment[]>;
  getEquipment(id: string): Promise<Equipment | undefined>;
  createEquipment(data: InsertEquipment): Promise<Equipment>;
  updateEquipment(id: string, data: Partial<InsertEquipment>): Promise<Equipment | undefined>;
  deleteEquipment(id: string): Promise<void>;
  getSessionsByCustomer(customerId: string): Promise<TestSession[]>;
  getAirflowReadings(sessionId: string): Promise<AirflowReading[]>;
  createAirflowReading(data: InsertAirflowReading): Promise<AirflowReading>;
  deleteAirflowReading(id: string): Promise<void>;
  createBrainMemory(data: InsertBrainMemory): Promise<BrainMemory>;
  getBrainMemories(opts?: { category?: string; systemType?: string; refrigerantType?: string; limit?: number }): Promise<BrainMemory[]>;
  searchBrainMemories(query: string, limit?: number): Promise<BrainMemory[]>;
  getBrainMemoryCount(): Promise<number>;
  deleteBrainMemory(id: string): Promise<void>;
  createFilterOrder(data: InsertFilterOrder): Promise<FilterOrder>;
  getFilterOrdersBySession(sessionId: string): Promise<FilterOrder[]>;
  getFilterOrders(): Promise<FilterOrder[]>;
  updateFilterOrder(id: string, data: Partial<InsertFilterOrder>): Promise<FilterOrder | undefined>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async getSessions(): Promise<TestSession[]> {
    return db.select().from(testSessions).orderBy(desc(testSessions.createdAt));
  }

  async getSession(id: string): Promise<TestSession | undefined> {
    const [session] = await db.select().from(testSessions).where(eq(testSessions.id, id));
    return session;
  }

  async getSessionByShareToken(token: string): Promise<TestSession | undefined> {
    const [session] = await db.select().from(testSessions).where(eq(testSessions.shareToken, token));
    return session;
  }

  async createSession(session: InsertTestSession): Promise<TestSession> {
    const [created] = await db.insert(testSessions).values(session).returning();
    return created;
  }

  async updateSession(id: string, data: Partial<InsertTestSession>): Promise<TestSession | undefined> {
    const updateData: any = { ...data };
    if (data.status === "completed") {
      updateData.completedAt = new Date();
    } else if (data.status === "active") {
      updateData.completedAt = null;
    }
    const [updated] = await db.update(testSessions).set(updateData).where(eq(testSessions.id, id)).returning();
    return updated;
  }

  async deleteSession(id: string): Promise<void> {
    await db.delete(diagnosticResults).where(eq(diagnosticResults.sessionId, id));
    await db.delete(readings).where(eq(readings.sessionId, id));
    await db.delete(sessionImages).where(eq(sessionImages.sessionId, id));
    await db.delete(reports).where(eq(reports.sessionId, id));
    await db.delete(airflowReadings).where(eq(airflowReadings.sessionId, id));
    await db.delete(commissioningBaselines).where(eq(commissioningBaselines.sessionId, id));
    await db.delete(testSessions).where(eq(testSessions.id, id));
  }

  async getReadingsBySession(sessionId: string): Promise<Reading[]> {
    return db.select().from(readings).where(eq(readings.sessionId, sessionId)).orderBy(readings.timestamp);
  }

  async getLatestReading(sessionId: string): Promise<Reading | undefined> {
    const [reading] = await db
      .select()
      .from(readings)
      .where(eq(readings.sessionId, sessionId))
      .orderBy(desc(readings.timestamp))
      .limit(1);
    return reading;
  }

  async getReading(id: string): Promise<Reading | undefined> {
    const [reading] = await db.select().from(readings).where(eq(readings.id, id));
    return reading;
  }

  async createReading(reading: InsertReading): Promise<Reading> {
    const [created] = await db.insert(readings).values(reading).returning();
    return created;
  }

  async updateReading(id: string, data: Partial<InsertReading>): Promise<Reading | undefined> {
    const [updated] = await db.update(readings).set(data).where(eq(readings.id, id)).returning();
    return updated;
  }

  async deleteReading(id: string): Promise<void> {
    await db.delete(readings).where(eq(readings.id, id));
  }

  async getDiagnosticsBySession(sessionId: string): Promise<DiagnosticResult[]> {
    return db
      .select()
      .from(diagnosticResults)
      .where(eq(diagnosticResults.sessionId, sessionId))
      .orderBy(diagnosticResults.createdAt);
  }

  async getRecentDiagnostics(limit: number = 50): Promise<DiagnosticResult[]> {
    return db
      .select()
      .from(diagnosticResults)
      .orderBy(desc(diagnosticResults.createdAt))
      .limit(limit);
  }

  async createDiagnosticResult(result: InsertDiagnosticResult): Promise<DiagnosticResult> {
    const [created] = await db.insert(diagnosticResults).values(result).returning();
    return created;
  }

  async deleteDiagnosticsBySession(sessionId: string): Promise<void> {
    await db.delete(diagnosticResults).where(eq(diagnosticResults.sessionId, sessionId));
  }

  async getReports(): Promise<Report[]> {
    return db.select().from(reports).orderBy(desc(reports.createdAt));
  }

  async getReport(id: string): Promise<Report | undefined> {
    const [report] = await db.select().from(reports).where(eq(reports.id, id));
    return report;
  }

  async createReport(report: InsertReport): Promise<Report> {
    const [created] = await db.insert(reports).values(report).returning();
    return created;
  }

  async updateReport(id: string, data: Partial<InsertReport>): Promise<Report | undefined> {
    const [updated] = await db.update(reports).set(data).where(eq(reports.id, id)).returning();
    return updated;
  }

  async deleteReport(id: string): Promise<void> {
    await db.delete(reports).where(eq(reports.id, id));
  }

  async getImagesBySession(sessionId: string): Promise<SessionImage[]> {
    return db.select().from(sessionImages).where(eq(sessionImages.sessionId, sessionId)).orderBy(desc(sessionImages.createdAt));
  }

  async createImage(image: InsertSessionImage): Promise<SessionImage> {
    const [created] = await db.insert(sessionImages).values(image).returning();
    return created;
  }

  async deleteImage(id: string): Promise<void> {
    await db.delete(sessionImages).where(eq(sessionImages.id, id));
  }

  async getCustomers(): Promise<Customer[]> {
    return db.select().from(customers).orderBy(desc(customers.createdAt));
  }

  async getCustomer(id: string): Promise<Customer | undefined> {
    const [customer] = await db.select().from(customers).where(eq(customers.id, id));
    return customer;
  }

  async createCustomer(data: InsertCustomer): Promise<Customer> {
    const [created] = await db.insert(customers).values(data).returning();
    return created;
  }

  async updateCustomer(id: string, data: Partial<InsertCustomer>): Promise<Customer | undefined> {
    const [updated] = await db.update(customers).set(data).where(eq(customers.id, id)).returning();
    return updated;
  }

  async deleteCustomer(id: string): Promise<void> {
    await db.delete(customers).where(eq(customers.id, id));
  }

  async getEquipmentByCustomer(customerId: string): Promise<Equipment[]> {
    return db.select().from(equipment).where(eq(equipment.customerId, customerId)).orderBy(desc(equipment.createdAt));
  }

  async getEquipment(id: string): Promise<Equipment | undefined> {
    const [eq_item] = await db.select().from(equipment).where(eq(equipment.id, id));
    return eq_item;
  }

  async createEquipment(data: InsertEquipment): Promise<Equipment> {
    const [created] = await db.insert(equipment).values(data).returning();
    return created;
  }

  async updateEquipment(id: string, data: Partial<InsertEquipment>): Promise<Equipment | undefined> {
    const [updated] = await db.update(equipment).set(data).where(eq(equipment.id, id)).returning();
    return updated;
  }

  async deleteEquipment(id: string): Promise<void> {
    await db.delete(equipment).where(eq(equipment.id, id));
  }

  async getSessionsByCustomer(customerId: string): Promise<TestSession[]> {
    return db.select().from(testSessions).where(eq(testSessions.customerId, customerId)).orderBy(desc(testSessions.createdAt));
  }

  async getAirflowReadings(sessionId: string): Promise<AirflowReading[]> {
    return db.select().from(airflowReadings).where(eq(airflowReadings.sessionId, sessionId)).orderBy(airflowReadings.createdAt);
  }

  async createAirflowReading(data: InsertAirflowReading): Promise<AirflowReading> {
    const [created] = await db.insert(airflowReadings).values(data).returning();
    return created;
  }

  async deleteAirflowReading(id: string): Promise<void> {
    await db.delete(airflowReadings).where(eq(airflowReadings.id, id));
  }

  async createBrainMemory(data: InsertBrainMemory): Promise<BrainMemory> {
    const [created] = await db.insert(brainMemories).values(data).returning();
    return created;
  }

  async getBrainMemories(opts?: { category?: string; systemType?: string; refrigerantType?: string; limit?: number }): Promise<BrainMemory[]> {
    const conditions = [];
    if (opts?.category) conditions.push(eq(brainMemories.category, opts.category));
    if (opts?.systemType) conditions.push(eq(brainMemories.systemType, opts.systemType));
    if (opts?.refrigerantType) conditions.push(eq(brainMemories.refrigerantType, opts.refrigerantType));

    const query = db.select().from(brainMemories);
    if (conditions.length > 0) {
      return query.where(and(...conditions)).orderBy(desc(brainMemories.createdAt)).limit(opts?.limit ?? 100);
    }
    return query.orderBy(desc(brainMemories.createdAt)).limit(opts?.limit ?? 100);
  }

  async searchBrainMemories(query: string, limit: number = 10): Promise<BrainMemory[]> {
    const pattern = `%${query}%`;
    return db.select().from(brainMemories)
      .where(or(
        ilike(brainMemories.summary, pattern),
        ilike(brainMemories.category, pattern),
        ilike(brainMemories.systemType, pattern),
        ilike(brainMemories.equipmentMake, pattern),
        ilike(brainMemories.equipmentModel, pattern),
      ))
      .orderBy(desc(brainMemories.createdAt))
      .limit(limit);
  }

  async getBrainMemoryCount(): Promise<number> {
    const [result] = await db.select({ count: sql<number>`count(*)::int` }).from(brainMemories);
    return result?.count ?? 0;
  }

  async deleteBrainMemory(id: string): Promise<void> {
    await db.delete(brainMemories).where(eq(brainMemories.id, id));
  }

  async createFilterOrder(data: InsertFilterOrder): Promise<FilterOrder> {
    const [order] = await db.insert(filterOrders).values(data).returning();
    return order;
  }

  async getFilterOrdersBySession(sessionId: string): Promise<FilterOrder[]> {
    return db.select().from(filterOrders).where(eq(filterOrders.sessionId, sessionId)).orderBy(desc(filterOrders.createdAt));
  }

  async getFilterOrders(): Promise<FilterOrder[]> {
    return db.select().from(filterOrders).orderBy(desc(filterOrders.createdAt));
  }

  async updateFilterOrder(id: string, data: Partial<InsertFilterOrder>): Promise<FilterOrder | undefined> {
    const [order] = await db.update(filterOrders).set(data).where(eq(filterOrders.id, id)).returning();
    return order;
  }
}

export const storage = new DatabaseStorage();
