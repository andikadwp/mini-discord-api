"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.authRouter = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const bcrypt_1 = __importDefault(require("bcrypt"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const prisma_1 = require("../prisma");
const rateLimit_1 = require("../rateLimit");
const auth_1 = require("../auth");
exports.authRouter = (0, express_1.Router)();
const schema = zod_1.z.object({
    username: zod_1.z.string().min(3).max(20),
    password: zod_1.z.string().min(6).max(100)
});
exports.authRouter.post("/register", async (req, res) => {
    const key = req.ip ?? req.headers["x-forwarded-for"]?.toString() ?? "unknown";
    try {
        await rateLimit_1.httpLimiter.consume(key);
    }
    catch {
        return res.status(429).json({ error: "Too many requests" });
    }
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ error: parsed.error.flatten() });
    const { username, password } = parsed.data;
    const exists = await prisma_1.prisma.user.findUnique({ where: { username } });
    if (exists)
        return res.status(409).json({ error: "Username already taken" });
    const passwordHash = await bcrypt_1.default.hash(password, 10);
    const user = await prisma_1.prisma.user.create({ data: { username, passwordHash } });
    // Seed a default channel "general" and join the user
    const general = await prisma_1.prisma.channel.upsert({
        where: { id: "general" },
        update: {},
        create: { id: "general", name: "general" }
    });
    await prisma_1.prisma.channelMember.upsert({
        where: { channelId_userId: { channelId: general.id, userId: user.id } },
        update: {},
        create: { channelId: general.id, userId: user.id }
    });
    return res.json({ ok: true });
});
exports.authRouter.post("/login", async (req, res) => {
    const key = req.ip ?? req.headers["x-forwarded-for"]?.toString() ?? "unknown";
    try {
        await rateLimit_1.httpLimiter.consume(key);
    }
    catch {
        return res.status(429).json({ error: "Too many requests" });
    }
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ error: parsed.error.flatten() });
    const { username, password } = parsed.data;
    const user = await prisma_1.prisma.user.findUnique({ where: { username } });
    if (!user)
        return res.status(401).json({ error: "Invalid credentials" });
    const ok = await bcrypt_1.default.compare(password, user.passwordHash);
    if (!ok)
        return res.status(401).json({ error: "Invalid credentials" });
    const token = jsonwebtoken_1.default.sign({ id: user.id, username: user.username }, process.env.JWT_SECRET, { expiresIn: "7d" });
    return res.json({ token, user: { id: user.id, username: user.username } });
});
exports.authRouter.get("/me", auth_1.requireAuth, async (req, res) => {
    const user = await prisma_1.prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user)
        return res.status(404).json({ error: "Not found" });
    return res.json({ user: { id: user.id, username: user.username } });
});
const profileSchema = zod_1.z.object({
    username: zod_1.z.string().min(3).max(20)
});
exports.authRouter.patch("/profile", auth_1.requireAuth, async (req, res) => {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ error: parsed.error.flatten() });
    const { username } = parsed.data;
    const exists = await prisma_1.prisma.user.findUnique({ where: { username } });
    if (exists && exists.id !== req.user.id)
        return res.status(409).json({ error: "Username already taken" });
    const user = await prisma_1.prisma.user.update({
        where: { id: req.user.id },
        data: { username }
    });
    return res.json({ user: { id: user.id, username: user.username } });
});
exports.authRouter.get("/user/:username", auth_1.requireAuth, async (req, res) => {
    const username = String(req.params.username ?? "");
    if (!username || username.length < 3 || username.length > 20) {
        return res.status(400).json({ error: "Invalid username" });
    }
    const user = await prisma_1.prisma.user.findUnique({ where: { username } });
    if (!user)
        return res.status(404).json({ error: "Not found" });
    return res.json({ user: { id: user.id, username: user.username } });
});
