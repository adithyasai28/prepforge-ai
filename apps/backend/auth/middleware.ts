import type { NextFunction, Request, Response } from "express";
import {
  getUserFromSessionToken,
  SESSION_COOKIE_NAME,
  type PublicUser,
} from "./service";

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
    }
  }
}

export function readSessionToken(req: Request): string | null {
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === "string" && cookieToken.length > 0) {
    return cookieToken;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return authHeader.slice("Bearer ".length).trim();
  }

  return null;
}

export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = readSessionToken(req);
    const user = await getUserFromSessionToken(token);
    if (user) req.user = user;
  } catch (err) {
    console.error("Session lookup error:", err);
  }
  next();
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const token = readSessionToken(req);
    const user = await getUserFromSessionToken(token);
    if (!user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    req.user = user;
    next();
  } catch (err) {
    console.error("Auth middleware error:", err);
    res.status(500).json({ error: "Authentication check failed" });
  }
}
