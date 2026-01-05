import "dotenv/config";
import express from "express";
import cors from "cors";
import http from "http";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { prisma } from "./prisma";
import { authRouter } from "./routes/auth";
import { channelsRouter } from "./routes/channels";
import { dmRouter } from "./routes/dm";
import { friendsRouter } from "./routes/friends";
import type { Request, Response } from "express";
import type { Socket } from "socket.io";

const app = express();
app.use(express.json());
app.use(cors({ origin: process.env.CLIENT_ORIGIN, credentials: false }));

app.get("/health", (_: Request, res: Response) => res.json({ ok: true }));

app.use("/auth", authRouter);
app.use("/channels", channelsRouter);
app.use("/dm", dmRouter);
app.use("/friends", friendsRouter);

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CLIENT_ORIGIN }
});

const onlineUsers = new Map<string, { username: string }>();

io.use((socket: Socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error("Unauthorized"));

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET!) as { id: string; username: string };
    (socket as any).user = payload;
    next();
  } catch {
    next(new Error("Unauthorized"));
  }
});

io.on("connection", (socket: Socket) => {
  const user = (socket as any).user as { id: string; username: string };
  onlineUsers.set(user.id, { username: user.username });

  io.emit("presence:update", { userId: user.id, username: user.username, status: "online" });
  socket.emit(
    "presence:snapshot",
    Array.from(onlineUsers.entries()).map(([userId, v]) => ({ userId, username: v.username, status: "online" }))
  );

  socket.on("channel:join", async ({ channelId }: { channelId: string }) => {
    socket.join(`channel:${channelId}`);
  });

  socket.on("dm:join", async ({ threadId }: { threadId: string }) => {
    socket.join(`dm:${threadId}`);
  });

  socket.on("typing:start", ({ scope, id }: { scope: "channel" | "dm"; id: string }) => {
    const room = scope === "channel" ? `channel:${id}` : `dm:${id}`;
    socket.to(room).emit("typing:update", { scope, id, userId: user.id, username: user.username, typing: true });
  });

  socket.on("typing:stop", ({ scope, id }: { scope: "channel" | "dm"; id: string }) => {
    const room = scope === "channel" ? `channel:${id}` : `dm:${id}`;
    socket.to(room).emit("typing:update", { scope, id, userId: user.id, username: user.username, typing: false });
  });

  socket.on("message:send", async (payload: {
    clientId: string;
    scope: "channel" | "dm";
    id: string;
    content: string;
  }) => {
    const content = (payload.content ?? "").trim();
    if (!content) return;

    (socket as any)._lastSendAt ??= 0;
    const now = Date.now();
    if (now - (socket as any)._lastSendAt < 300) return;
    (socket as any)._lastSendAt = now;

    if (payload.scope === "channel") {
      const message = await prisma.message.create({
        data: { content, senderId: user.id, channelId: payload.id },
        include: { sender: { select: { id: true, username: true } } }
      });
      io.to(`channel:${payload.id}`).emit("message:new", { clientId: payload.clientId, message, scope: "channel", id: payload.id });
    } else {
      const thread = await prisma.directMessageThread.findUnique({ where: { id: payload.id } });
      if (!thread) return;
      if (![thread.userAId, thread.userBId].includes(user.id)) return;

      const message = await prisma.message.create({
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
