import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { requireAuth, AuthedRequest } from "../auth";

export const dmRouter = Router();
dmRouter.use(requireAuth);

dmRouter.post("/thread", async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const schema = z.object({ otherUserId: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const otherUserId = parsed.data.otherUserId;
  if (otherUserId === userId) return res.status(400).json({ error: "Invalid user" });

  const [a, b] = [userId, otherUserId].sort();
  const existing = await prisma.directMessageThread.findFirst({
    where: { userAId: a, userBId: b }
  });

  const thread = existing ?? await prisma.directMessageThread.create({
    data: { userAId: a, userBId: b }
  });

  res.json({ thread });
});

dmRouter.get("/threads", async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const threads = await prisma.directMessageThread.findMany({
    where: { OR: [{ userAId: userId }, { userBId: userId }] }
  });
  const result = await Promise.all(
    threads.map(async (t) => {
      const otherId = t.userAId === userId ? t.userBId : t.userAId;
      const other = await prisma.user.findUnique({ where: { id: otherId }, select: { id: true, username: true } });
      const last = await prisma.message.findFirst({
        where: { dmThreadId: t.id },
        orderBy: { createdAt: "desc" },
        include: { sender: { select: { id: true, username: true } } }
      });
      return { id: t.id, otherUser: other, lastMessage: last ?? null };
    })
  );
  res.json({ threads: result });
});

dmRouter.get("/thread/:threadId/messages", async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { threadId } = req.params;

  const thread = await prisma.directMessageThread.findUnique({ where: { id: threadId } });
  if (!thread) return res.status(404).json({ error: "Not found" });

  const isMember = [thread.userAId, thread.userBId].includes(userId);
  if (!isMember) return res.status(403).json({ error: "Forbidden" });

  const messages = await prisma.message.findMany({
    where: { dmThreadId: threadId },
    orderBy: { createdAt: "asc" },
    include: { sender: { select: { id: true, username: true } } },
    take: 50
  });

  res.json({ messages });
});

dmRouter.delete("/thread/:threadId", async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { threadId } = req.params;
  const thread = await prisma.directMessageThread.findUnique({ where: { id: threadId } });
  if (!thread) return res.status(404).json({ error: "Not found" });
  const isMember = [thread.userAId, thread.userBId].includes(userId);
  if (!isMember) return res.status(403).json({ error: "Forbidden" });
  await prisma.message.deleteMany({ where: { dmThreadId: threadId } });
  await prisma.directMessageThread.delete({ where: { id: threadId } });
  res.json({ ok: true });
});
