"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.channelsRouter = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../prisma");
const auth_1 = require("../auth");
exports.channelsRouter = (0, express_1.Router)();
exports.channelsRouter.use(auth_1.requireAuth);
exports.channelsRouter.get("/", async (req, res) => {
    const userId = req.user.id;
    const channels = await prisma_1.prisma.channel.findMany({
        where: { members: { some: { userId } } },
        select: { id: true, name: true }
    });
    res.json({ channels });
});
exports.channelsRouter.get("/:channelId/messages", async (req, res) => {
    const userId = req.user.id;
    const { channelId } = req.params;
    const cursor = req.query.cursor ? String(req.query.cursor) : undefined;
    const member = await prisma_1.prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId } }
    });
    if (!member)
        return res.status(403).json({ error: "Forbidden" });
    const pageSize = 30;
    const messages = await prisma_1.prisma.message.findMany({
        where: { channelId },
        orderBy: { createdAt: "desc" },
        take: pageSize,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: { sender: { select: { id: true, username: true } } }
    });
    res.json({
        messages: messages.reverse(),
        nextCursor: messages.length === pageSize ? messages[0].id : null
    });
});
const createSchema = zod_1.z.object({
    name: zod_1.z.string().min(1).max(50)
});
exports.channelsRouter.post("/", async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ error: parsed.error.flatten() });
    const { name } = parsed.data;
    const exists = await prisma_1.prisma.channel.findFirst({ where: { name } });
    if (exists)
        return res.status(409).json({ error: "Channel name already exists" });
    const channel = await prisma_1.prisma.channel.create({ data: { name } });
    await prisma_1.prisma.channelMember.create({ data: { channelId: channel.id, userId: req.user.id, role: "admin" } });
    res.json({ channel: { id: channel.id, name: channel.name } });
});
const inviteSchema = zod_1.z.object({
    username: zod_1.z.string().min(3).max(20)
});
exports.channelsRouter.post("/:channelId/members", async (req, res) => {
    const userId = req.user.id;
    const { channelId } = req.params;
    const parsed = inviteSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ error: parsed.error.flatten() });
    const requester = await prisma_1.prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId } }
    });
    if (!requester)
        return res.status(403).json({ error: "Forbidden" });
    if (requester.role !== "admin")
        return res.status(403).json({ error: "Insufficient permissions" });
    const user = await prisma_1.prisma.user.findUnique({ where: { username: parsed.data.username } });
    if (!user)
        return res.status(404).json({ error: "User not found" });
    const memberExists = await prisma_1.prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId: user.id } }
    });
    if (memberExists)
        return res.status(409).json({ error: "User already in channel" });
    await prisma_1.prisma.channelMember.create({ data: { channelId, userId: user.id, role: "member" } });
    res.json({ ok: true, member: { userId: user.id, username: user.username } });
});
exports.channelsRouter.get("/:channelId/members", async (req, res) => {
    const userId = req.user.id;
    const { channelId } = req.params;
    const member = await prisma_1.prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId } }
    });
    if (!member)
        return res.status(403).json({ error: "Forbidden" });
    const members = await prisma_1.prisma.channelMember.findMany({
        where: { channelId },
        include: { user: { select: { id: true, username: true } } }
    });
    res.json({
        members: members.map((m) => ({ userId: m.userId, username: m.user.username, role: m.role }))
    });
});
exports.channelsRouter.delete("/:channelId/members/me", async (req, res) => {
    const userId = req.user.id;
    const { channelId } = req.params;
    const member = await prisma_1.prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId } }
    });
    if (!member)
        return res.status(403).json({ error: "Forbidden" });
    await prisma_1.prisma.channelMember.delete({
        where: { channelId_userId: { channelId, userId } }
    });
    res.json({ ok: true });
});
