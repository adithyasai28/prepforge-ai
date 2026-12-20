import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { requireAuth, readSessionToken } from "./middleware";
import {
  createSession,
  deleteSessionByToken,
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
  toPublicUser,
} from "./service";

export const authRouter = Router();

const RegisterSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3, "Username must be at least 3 characters")
      .max(32, "Username must be at most 32 characters")
      .regex(/^[a-zA-Z0-9_.-]+$/, "Username can only contain letters, numbers, _, ., and -"),
    email: z.string().trim().email("Please enter a valid email address").toLowerCase(),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .regex(/[A-Za-z]/, "Password must include at least one letter")
      .regex(/[0-9]/, "Password must include at least one number"),
    confirmPassword: z.string(),
    experienceYears: z.coerce
      .number()
      .min(0, "Experience cannot be negative")
      .max(60, "Experience must be 60 years or less"),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

const LoginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address").toLowerCase(),
  password: z.string().min(1, "Password is required"),
});

const UpdateProfileSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(32)
    .regex(/^[a-zA-Z0-9_.-]+$/)
    .optional(),
  experienceYears: z.coerce.number().min(0).max(60).optional(),
});

authRouter.post("/register", async (req, res) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid registration details",
      issues: parsed.error.issues,
    });
    return;
  }

  const { username, email, password, experienceYears } = parsed.data;

  try {
    const existing = await prisma.user.findFirst({
      where: {
        OR: [{ email }, { username }],
      },
    });

    if (existing) {
      res.status(409).json({
        error:
          existing.email === email
            ? "An account with this email already exists"
            : "This username is already taken",
      });
      return;
    }

    const passwordHash = await Bun.password.hash(password, {
      algorithm: "argon2id",
    });

    const user = await prisma.user.create({
      data: {
        username,
        email,
        passwordHash,
        experienceYears,
      },
    });

    const { token, expiresAt } = await createSession(user.id);
    res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions(expiresAt));
    res.status(201).json({ user: toPublicUser(user) });
  } catch (err) {
    console.error("Register error:", err);
    res.status(500).json({ error: "Failed to create account" });
  }
});

authRouter.post("/login", async (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid login details",
    });
    return;
  }

  const { email, password } = parsed.data;

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const valid = await Bun.password.verify(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const { token, expiresAt } = await createSession(user.id);
    res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions(expiresAt));
    res.json({ user: toPublicUser(user) });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Failed to sign in" });
  }
});

authRouter.post("/logout", async (req, res) => {
  try {
    const token = readSessionToken(req);
    await deleteSessionByToken(token);
  } catch (err) {
    console.error("Logout error:", err);
  }
  res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

authRouter.patch("/me", requireAuth, async (req, res) => {
  const parsed = UpdateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid profile update",
    });
    return;
  }

  try {
    if (parsed.data.username && parsed.data.username !== req.user!.username) {
      const taken = await prisma.user.findUnique({
        where: { username: parsed.data.username },
      });
      if (taken) {
        res.status(409).json({ error: "This username is already taken" });
        return;
      }
    }

    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: {
        ...(parsed.data.username !== undefined ? { username: parsed.data.username } : {}),
        ...(parsed.data.experienceYears !== undefined
          ? { experienceYears: parsed.data.experienceYears }
          : {}),
      },
    });

    res.json({ user: toPublicUser(updated) });
  } catch (err) {
    console.error("Profile update error:", err);
    res.status(500).json({ error: "Failed to update profile" });
  }
});

authRouter.delete("/me", requireAuth, async (req, res) => {
  try {
    await prisma.user.delete({ where: { id: req.user!.id } });
    res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
    res.json({ ok: true });
  } catch (err) {
    console.error("Account deletion error:", err);
    res.status(500).json({ error: "Failed to delete account" });
  }
});
