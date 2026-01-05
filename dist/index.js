"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const http_1 = __importDefault(require("http"));
const socket_io_1 = require("socket.io");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const prisma_1 = require("./prisma");
const auth_1 = require("./routes/auth");
const channels_1 = require("./routes/channels");
const dm_1 = require("./routes/dm");
const friends_1 = require("./routes/friends");
const app = (0, express_1.default)();
app.use(express_1.default.json());
app.use((0, cors_1.default)({ origin: process.env.CLIENT_ORIGIN, credentials: false }));
app.get("/health", (_, res) => res.json({ ok: true }));
app.use("/auth", auth_1.authRouter);
app.use("/channels", channels_1.channelsRouter);
app.use("/dm", dm_1.dmRouter);
app.use("/friends", friends_1.friendsRouter);
const server = http_1.default.createServer(app);
const io = new socket_io_1.Server(server, {
    cors: { origin: process.env.CLIENT_ORIGIN }
});
const onlineUsers = new Map();
io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token)
        return next(new Error("Unauthorized"));
    try {
        const payload = jsonwebtoken_1.default.verify(token, process.env.JWT_SECRET);
        socket.user = payload;
        next();
    }
    catch {
        next(new Error("Unauthorized"));
    }
});
io.on("connection", (socket) => {
    const user = socket.user;
    onlineUsers.set(user.id, { username: user.username });
    io.emit("presence:update", { userId: user.id, username: user.username, status: "online" });
    socket.emit("presence:snapshot", Array.from(onlineUsers.entries()).map(([userId, v]) => ({ userId, username: v.username, status: "online" })));
    socket.on("channel:join", async ({ channelId }) => {
        socket.join(`channel:${channelId}`);
    });
    socket.on("dm:join", async ({ threadId }) => {
        socket.join(`dm:${threadId}`);
    });
    socket.on("typing:start", ({ scope, id }) => {
        const room = scope === "channel" ? `channel:${id}` : `dm:${id}`;
        socket.to(room).emit("typing:update", { scope, id, userId: user.id, username: user.username, typing: true });
    });
    socket.on("typing:stop", ({ scope, id }) => {
        const room = scope === "channel" ? `channel:${id}` : `dm:${id}`;
        socket.to(room).emit("typing:update", { scope, id, userId: user.id, username: user.username, typing: false });
    });
    socket.on("message:send", async (payload) => {
        var _a;
        const content = (payload.content ?? "").trim();
        if (!content)
            return;
        (_a = socket)._lastSendAt ?? (_a._lastSendAt = 0);
        const now = Date.now();
        if (now - socket._lastSendAt < 300)
            return;
        socket._lastSendAt = now;
        if (payload.scope === "channel") {
            const message = await prisma_1.prisma.message.create({
                data: { content, senderId: user.id, channelId: payload.id },
                include: { sender: { select: { id: true, username: true } } }
            });
            io.to(`channel:${payload.id}`).emit("message:new", { clientId: payload.clientId, message, scope: "channel", id: payload.id });
        }
        else {
            const thread = await prisma_1.prisma.directMessageThread.findUnique({ where: { id: payload.id } });
            if (!thread)
                return;
            if (![thread.userAId, thread.userBId].includes(user.id))
                return;
            const message = await prisma_1.prisma.message.create({
                data: { content, senderId: user.id, dmThreadId: payload.id },
                include: { sender: { select: { id: true, username: true } } }
            });
            io.to(`dm:${payload.id}`).emit("message:new", { clientId: payload.clientId, message, scope: "dm", id: payload.id });
        }
    });
    socket.on("disconnect", () => {
        onlineUsers.delete(user.id);
        io.emit("presence:update", { userId: user.id, username: user.username, status: "offline" });
    });
});
const port = Number(process.env.PORT ?? 4000);
server.listen(port, () => console.log(`API listening on :${port}`));
