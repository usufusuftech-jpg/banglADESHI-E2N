// ─── Unified API Handler (Vercel Serverless) ───
// Uses plain Node.js types — no @vercel/node dependency needed at runtime

import type { IncomingMessage, ServerResponse } from "node:http";
import {
  createUser, getUserByToken, createRoom, getRoom, listRooms,
  joinRoom, leaveRoom, deleteRoom, addMessage, getMessages, getStats,
} from "./store";

// ─── Helpers ───

function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

function parseBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    if (req.method !== "POST" && req.method !== "PATCH" && req.method !== "PUT") {
      return resolve({});
    }
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      try { resolve(JSON.parse(raw)); }
      catch { resolve({}); }
    });
  });
}

function getToken(req: IncomingMessage): string | null {
  const auth = req.headers.authorization || "";
  if (auth.startsWith("Bearer ")) return auth.slice(7);
  return null;
}

function requireAuth(req: IncomingMessage, res: ServerResponse) {
  const token = getToken(req);
  if (!token) { json(res, { error: "Missing token" }, 401); return null; }
  const user = getUserByToken(token);
  if (!user) { json(res, { error: "Invalid or expired token" }, 401); return null; }
  return user;
}

// ─── Router ───

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  // CORS
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  try {
    // Parse path: /api/auth, /api/rooms/abc/messages, etc.
    const rawUrl = req.url || "/";
    const url = new URL(rawUrl, "http://localhost");
    const path = url.pathname.replace(/^\/api\/?/, "");
    const segs = path.split("/").filter(Boolean);
    const method = req.method || "GET";
    const body = await parseBody(req);

    // POST /api/auth
    if (method === "POST" && segs[0] === "auth") {
      const username = (body.username as string || "").trim();
      if (username.length < 2) return json(res, { error: "Username must be at least 2 characters" }, 400);
      const result = createUser(username.slice(0, 30));
      return json(res, result);
    }

    // GET /api/me
    if (method === "GET" && segs[0] === "me") {
      const user = requireAuth(req, res);
      if (!user) return;
      return json(res, { user });
    }

    // GET /api/rooms
    if (method === "GET" && segs[0] === "rooms" && segs.length === 1) {
      const user = requireAuth(req, res);
      if (!user) return;
      return json(res, { rooms: listRooms() });
    }

    // POST /api/rooms
    if (method === "POST" && segs[0] === "rooms" && segs.length === 1) {
      const user = requireAuth(req, res);
      if (!user) return;
      const name = (body.name as string || "").trim();
      if (!name) return json(res, { error: "Room name is required" }, 400);
      const room = createRoom(name.slice(0, 60), user.id, user.username);
      return json(res, { room }, 201);
    }

    // GET /api/rooms/:id
    if (method === "GET" && segs[0] === "rooms" && segs[2] === undefined) {
      const user = requireAuth(req, res);
      if (!user) return;
      const room = getRoom(segs[1]);
      if (!room) return json(res, { error: "Room not found or expired" }, 404);
      return json(res, { room });
    }

    // PATCH /api/rooms/:id/join
    if (method === "PATCH" && segs[0] === "rooms" && segs[2] === "join") {
      const user = requireAuth(req, res);
      if (!user) return;
      const room = joinRoom(segs[1], user.id);
      if (!room) return json(res, { error: "Room not found or expired" }, 404);
      return json(res, { room });
    }

    // PATCH /api/rooms/:id/leave
    if (method === "PATCH" && segs[0] === "rooms" && segs[2] === "leave") {
      const user = requireAuth(req, res);
      if (!user) return;
      const room = leaveRoom(segs[1], user.id);
      return json(res, { room, deleted: room === null });
    }

    // DELETE /api/rooms/:id
    if (method === "DELETE" && segs[0] === "rooms" && segs.length === 2) {
      const user = requireAuth(req, res);
      if (!user) return;
      const ok = deleteRoom(segs[1], user.id);
      if (!ok) return json(res, { error: "Not allowed or room not found" }, 403);
      return json(res, { deleted: true });
    }

    // GET /api/rooms/:id/messages
    if (method === "GET" && segs[0] === "rooms" && segs[2] === "messages") {
      const user = requireAuth(req, res);
      if (!user) return;
      const since = url.searchParams.get("since");
      const msgs = getMessages(segs[1], since ? parseInt(since) : undefined);
      return json(res, { messages: msgs });
    }

    // POST /api/rooms/:id/messages
    if (method === "POST" && segs[0] === "rooms" && segs[2] === "messages") {
      const user = requireAuth(req, res);
      if (!user) return;
      const text = (body.text as string || "").trim();
      if (!text) return json(res, { error: "Message text is required" }, 400);
      const msg = addMessage(segs[1], user.id, user.username, text.slice(0, 2000));
      if (!msg) return json(res, { error: "Room not found or you are not a member" }, 404);
      return json(res, { message: msg }, 201);
    }

    // GET /api/stats
    if (method === "GET" && segs[0] === "stats") {
      return json(res, getStats());
    }

    // 404
    return json(res, { error: "Not found" }, 404);
  } catch (err) {
    console.error("API crash:", err);
    return json(res, { error: "Internal server error" }, 500);
  }
}
