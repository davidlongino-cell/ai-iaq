import { Request, Response, NextFunction, Express } from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { users } from "@shared/schema";
import { eq } from "drizzle-orm";

const PgStore = connectPgSimple(session);

declare module "express-session" {
  interface SessionData {
    userId: string;
    username: string;
    displayName: string;
    role: string;
  }
}

export function setupAuth(app: Express) {
  app.use(
    session({
      store: new PgStore({
        conString: process.env.DATABASE_URL,
        createTableIfMissing: true,
      }),
      secret: process.env.SESSION_SECRET || "hvac-pro-secret-key-change-in-prod",
      resave: false,
      saveUninitialized: false,
      cookie: {
        maxAge: 30 * 24 * 60 * 60 * 1000,
        httpOnly: true,
        secure: false,
        sameSite: "lax",
      },
    })
  );

  app.post("/api/auth/login", async (req: Request, res: Response) => {
    try {
      const { username, password } = req.body;
      if (!username || !password) {
        return res.status(400).json({ error: "Username and password required" });
      }

      const [user] = await db.select().from(users).where(eq(users.username, username.toLowerCase().trim()));
      if (!user) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      const valid = await bcrypt.compare(password, user.password);
      if (!valid) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      req.session.userId = user.id;
      req.session.username = user.username;
      req.session.displayName = user.displayName || user.username;
      req.session.role = user.role;

      res.json({
        id: user.id,
        username: user.username,
        displayName: user.displayName || user.username,
        role: user.role,
      });
    } catch (err: any) {
      console.error("[auth] Login error:", err.message);
      res.status(500).json({ error: "Login failed" });
    }
  });

  app.post("/api/auth/logout", (req: Request, res: Response) => {
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({ error: "Logout failed" });
      }
      res.json({ ok: true });
    });
  });

  app.get("/api/auth/me", (req: Request, res: Response) => {
    if (!req.session.userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    res.json({
      id: req.session.userId,
      username: req.session.username,
      displayName: req.session.displayName,
      role: req.session.role,
    });
  });
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ error: "Authentication required" });
  }
  const [existing] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, req.session.userId));
  if (!existing) {
    req.session.destroy(() => {});
    return res.status(401).json({ error: "Account no longer exists" });
  }
  req.session.role = existing.role;
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ error: "Authentication required" });
  }
  if (req.session.role !== "admin") {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
}

export async function ensureAdminExists() {
  const [existing] = await db.select().from(users).where(eq(users.role, "admin"));
  if (!existing) {
    const hashed = await bcrypt.hash("admin123", 10);
    await db.insert(users).values({
      username: "admin",
      password: hashed,
      displayName: "Admin",
      role: "admin",
    });
    console.log("[auth] Default admin account created (username: admin, password: admin123) — CHANGE THIS");
  }
}
