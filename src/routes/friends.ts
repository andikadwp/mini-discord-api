import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { requireAuth, AuthedRequest } from "../auth";

export const friendsRouter = Router();
friendsRouter.use(requireAuth);

// Send a friend request
friendsRouter.post("/request", async (req: AuthedRequest, res) => {
  const senderId = req.user!.id;
  const schema = z.object({ receiverId: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { receiverId } = parsed.data;

  if (senderId === receiverId) return res.status(400).json({ error: "Cannot send friend request to self" });

  // Check if a request already exists or they are already friends
  const existingFriendship = await prisma.friendship.findFirst({
    where: {
      OR: [
        { senderId, receiverId },
        { senderId: receiverId, receiverId: senderId, status: "ACCEPTED" },
      ],
    },
  });

  if (existingFriendship) {
    if (existingFriendship.status === "PENDING") {
      return res.status(409).json({ error: "Friend request already sent" });
    } else if (existingFriendship.status === "ACCEPTED") {
      return res.status(409).json({ error: "Already friends" });
    }
  }

  const friendship = await prisma.friendship.create({
    data: { senderId, receiverId, status: "PENDING" },
  });

  res.json({ friendship });
});

// Accept or reject a friend request
friendsRouter.patch("/request/:requestId", async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { requestId } = req.params;
  const schema = z.object({ status: z.enum(["ACCEPTED", "REJECTED"]) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { status } = parsed.data;

  const friendship = await prisma.friendship.findUnique({ where: { id: requestId } });
  if (!friendship) return res.status(404).json({ error: "Friend request not found" });
  if (friendship.receiverId !== userId) return res.status(403).json({ error: "Forbidden" });

  const updatedFriendship = await prisma.friendship.update({
    where: { id: requestId },
    data: { status },
  });

  res.json({ friendship: updatedFriendship });
});

// Get all friends
friendsRouter.get("/", async (req: AuthedRequest, res) => {
  const userId = req.user!.id;

  const friendships = await prisma.friendship.findMany({
    where: {
      OR: [{ senderId: userId }, { receiverId: userId }],
      status: "ACCEPTED",
    },
    include: {
      sender: { select: { id: true, username: true } },
      receiver: { select: { id: true, username: true } },
    },
  });

  const friends = friendships.map((f) => (f.senderId === userId ? f.receiver : f.sender));

  res.json({ friends });
});

// Get all friend requests (sent and received)
friendsRouter.get("/requests", async (req: AuthedRequest, res) => {
  const userId = req.user!.id;

  const sentRequests = await prisma.friendship.findMany({
    where: { senderId: userId, status: "PENDING" },
    include: { receiver: { select: { id: true, username: true } } },
  });

  const receivedRequests = await prisma.friendship.findMany({
    where: { receiverId: userId, status: "PENDING" },
    include: { sender: { select: { id: true, username: true } } },
  });

  res.json({ sentRequests, receivedRequests });
});

// Delete a friendship
friendsRouter.delete("/:friendshipId", async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { friendshipId } = req.params;

  const friendship = await prisma.friendship.findUnique({ where: { id: friendshipId } });
  if (!friendship) return res.status(404).json({ error: "Friendship not found" });

  if (friendship.senderId !== userId && friendship.receiverId !== userId) {
    return res.status(403).json({ error: "Forbidden" });
  }

  await prisma.friendship.delete({ where: { id: friendshipId } });

  res.json({ ok: true });
});

