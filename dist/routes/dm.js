"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dmRouter = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../prisma");
const auth_1 = require("../auth");
exports.dmRouter = (0, express_1.Router)();
exports.dmRouter.use(auth_1.requireAuth);
exports.dmRouter.post("/thread", async (req, res) => {
    const userId = req.user.id;
    const schema = zod_1.z.object({ otherUserId: zod_1.z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ error: parsed.error.flatten() });
    const otherUserId = parsed.data.otherUserId;
    if (otherUserId === userId)
        return res.status(400).json({ error: "Invalid user" });
    const [a, b] = [userId, otherUserId].sort();
    const existing = await prisma_1.prisma.directMessageThread.findFirst({
        where: { userAId: a, userBId: b }
    });
    const thread = existing ?? await prisma_1.prisma.directMessageThread.create({
        data: { userAId: a, userBId: b }
    });
    res.json({ thread });
});
exports.dmRouter.get("/threads", async (req, res) => {
    const userId = req.user.id;
    const threads = await prisma_1.prisma.directMessageThread.findMany({
        where: { OR: [{ userAId: userId }, { userBId: userId }] }
    });
    const result = await Promise.all(threads.map(async (t) => {
        const otherId = t.userAId === userId ? t.userBId : t.userAId;
        const other = await prisma_1.prisma.user.findUnique({ where: { id: otherId }, select: { id: true, username: true } });
        const last = await prisma_1.prisma.message.findFirst({
            where: { dmThreadId: t.id },
            orderBy: { createdAt: "desc" },
            include: { sender: { select: { id: true, username: true } } }
        });
        return { id: t.id, otherUser: other, lastMessage: last ?? null };
    }));
    res.json({ threads: result });
});
exports.dmRouter.get("/thread/:threadId/messages", async (req, res) => {
    const userId = req.user.id;
    const { threadId } = req.params;
    const thread = await prisma_1.prisma.directMessageThread.findUnique({ where: { id: threadId } });
    if (!thread)
        return res.status(404).json({ error: "Not found" });
    const isMember = [thread.userAId, thread.userBId].includes(userId);
    if (!isMember)
        return res.status(403).json({ error: "Forbidden" });
    const messages = await prisma_1.prisma.message.findMany({
        where: { dmThreadId: threadId },
        orderBy: { createdAt: "asc" },
        include: { sender: { select: { id: true, username: true } } },
        take: 50
    });
    res.json({ messages });
});
exports.dmRouter.delete("/thread/:threadId", async (req, res) => {
    const userId = req.user.id;
    const { threadId } = req.params;
    const thread = await prisma_1.prisma.directMessageThread.findUnique({ where: { id: threadId } });
    if (!thread)
        return res.status(404).json({ error: "Not found" });
    const isMember = [thread.userAId, thread.userBId].includes(userId);
    if (!isMember)
        return res.status(403).json({ error: "Forbidden" });
    await prisma_1.prisma.message.deleteMany({ where: { dmThreadId: threadId } });
    await prisma_1.prisma.directMessageThread.delete({ where: { id: threadId } });
    res.json({ ok: true });
});
