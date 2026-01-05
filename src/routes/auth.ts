import { Router } from "express";
import { z } from "zod";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { prisma } from "../prisma";
import { httpLimiter } from "../rateLimit";
import { requireAuth, AuthedRequest } from "../auth";

export const authRouter = Router();

const schema = z.object({
  username: z.string().min(3).max(20),
  password: z.string().min(6).max(100)
});

authRouter.post("/register", async (req, res) => {
    const key = req.ip ?? req.headers["x-forwarded-for"]?.toString() ?? "unknown";
  try { await httpLimiter.consume(key); } catch { return res.status(429).json({ error: "Too many requests" }); }

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { username, password } = parsed.data;
  const exists = await prisma.user.findUnique({ where: { username } });
  if (exists) return res.status(409).json({ error: "Username already taken" });

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({ data: { username, passwordHash } });

  // Seed a default channel "general" and join the user
  const general = await prisma.channel.upsert({
    where: { id: "general" },
    update: {},
    create: { id: "general", name: "general" }
  });

  await prisma.channelMember.upsert({
    where: { channelId_userId: { channelId: general.id, userId: user.id } },
    update: {},
    create: { channelId: general.id, userId: user.id }
  });

  return res.json({ ok: true });
});

authRouter.post("/login", async (req, res) => {
  const key = req.ip ?? req.headers["x-forwarded-for"]?.toString() ?? "unknown";
  try { await httpLimiter.consume(key); } catch { return res.status(429).json({ error: "Too many requests" }); }

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { username, password } = parsed.data;
  const user = await prisma.user.findUnique({ where: { username } });
  if (!user) return res.status(401).json({ error: "Invalid credentials" });

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(401).json({ error: "Invalid credentials" });

  const token = jwt.sign({ id: user.id, username: user.username }, process.env.JWT_SECRET!, { expiresIn: "7d" });
  return res.json({ token, user: { id: user.id, username: user.username } });
});

authRouter.get("/me", requireAuth, async (req: AuthedRequest, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user) return res.status(404).json({ error: "Not found" });
  return res.json({ user: { id: user.id, username: user.username } });
});

const profileSchema = z.object({
  username: z.string().min(3).max(20)
});

authRouter.patch("/profile", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { username } = parsed.data;

  const exists = await prisma.user.findUnique({ where: { username } });
  if (exists && exists.id !== req.user!.id) return res.status(409).json({ error: "Username already taken" });

  const user = await prisma.user.update({
    where: { id: req.user!.id },
    data: { username }
  });
  return res.json({ user: { id: user.id, username: user.username } });
});

authRouter.get("/user/:username", requireAuth, async (req: AuthedRequest, res) => {
  const username = String(req.params.username ?? "");
  if (!username || username.length < 3 || username.length > 20) {
    return res.status(400).json({ error: "Invalid username" });
  }
  const user = await prisma.user.findUnique({ where: { username } });
  if (!user) return res.status(404).json({ error: "Not found" });
  return res.json({ user: { id: user.id, username: user.username } });
});
