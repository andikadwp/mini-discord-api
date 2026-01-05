"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.friendsRouter = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../prisma");
const auth_1 = require("../auth");
exports.friendsRouter = (0, express_1.Router)();
exports.friendsRouter.use(auth_1.requireAuth);
// Send a friend request
exports.friendsRouter.post("/request", async (req, res) => {
    const senderId = req.user.id;
    const schema = zod_1.z.object({ receiverId: zod_1.z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ error: parsed.error.flatten() });
    const { receiverId } = parsed.data;
    if (senderId === receiverId)
        return res.status(400).json({ error: "Cannot send friend request to self" });
    // Check if a request already exists or they are already friends
    const existingFriendship = await prisma_1.prisma.friendship.findFirst({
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
        }
        else if (existingFriendship.status === "ACCEPTED") {
            return res.status(409).json({ error: "Already friends" });
        }
    }
    const friendship = await prisma_1.prisma.friendship.create({
        data: { senderId, receiverId, status: "PENDING" },
    });
    res.json({ friendship });
});
// Accept or reject a friend request
exports.friendsRouter.patch("/request/:requestId", async (req, res) => {
    const userId = req.user.id;
    const { requestId } = req.params;
    const schema = zod_1.z.object({ status: zod_1.z.enum(["ACCEPTED", "REJECTED"]) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ error: parsed.error.flatten() });
    const { status } = parsed.data;
    const friendship = await prisma_1.prisma.friendship.findUnique({ where: { id: requestId } });
    if (!friendship)
        return res.status(404).json({ error: "Friend request not found" });
    if (friendship.receiverId !== userId)
        return res.status(403).json({ error: "Forbidden" });
    const updatedFriendship = await prisma_1.prisma.friendship.update({
        where: { id: requestId },
        data: { status },
    });
    res.json({ friendship: updatedFriendship });
});
// Get all friends
exports.friendsRouter.get("/", async (req, res) => {
    const userId = req.user.id;
    const friendships = await prisma_1.prisma.friendship.findMany({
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
exports.friendsRouter.get("/requests", async (req, res) => {
    const userId = req.user.id;
    const sentRequests = await prisma_1.prisma.friendship.findMany({
        where: { senderId: userId, status: "PENDING" },
        include: { receiver: { select: { id: true, username: true } } },
    });
    const receivedRequests = await prisma_1.prisma.friendship.findMany({
        where: { receiverId: userId, status: "PENDING" },
        include: { sender: { select: { id: true, username: true } } },
    });
    res.json({ sentRequests, receivedRequests });
});
// Delete a friendship
exports.friendsRouter.delete("/:friendshipId", async (req, res) => {
    const userId = req.user.id;
    const { friendshipId } = req.params;
    const friendship = await prisma_1.prisma.friendship.findUnique({ where: { id: friendshipId } });
    if (!friendship)
        return res.status(404).json({ error: "Friendship not found" });
    if (friendship.senderId !== userId && friendship.receiverId !== userId) {
        return res.status(403).json({ error: "Forbidden" });
    }
    await prisma_1.prisma.friendship.delete({ where: { id: friendshipId } });
    res.json({ ok: true });
});
