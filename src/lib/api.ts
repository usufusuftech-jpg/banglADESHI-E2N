import type { ApiUser, ApiMessage, ApiRoom } from "../types";

const BASE = "/api";

// ─── Token management ───

function getToken(): string | null {
  return localStorage.getItem("chat_token");
}

export function saveToken(token: string) {
  localStorage.setItem("chat_token", token);
}

export function clearToken() {
  localStorage.removeItem("chat_token");
}

// ─── Fetch helper ───

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new ApiError("Network error — check your connection", 0);
  }

  // Try to parse JSON; if it fails, read as text for debugging
  let data: unknown;
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    data = await res.json();
  } else {
    const text = await res.text();
    if (!res.ok) {
      // Vercel returns HTML error pages for server crashes
      throw new ApiError(
        text.includes("<") ? "Server error — try again in a moment" : (text.slice(0, 100) || "Unknown error"),
        res.status
      );
    }
    // Not JSON but OK — shouldn't happen, wrap it
    return { message: text } as unknown as T;
  }

  if (!res.ok) {
    const msg = (data as { error?: string })?.error || `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }

  return data as T;
}

// ─── Auth ───

export async function login(username: string) {
  const data = await req<{ user: ApiUser; token: string }>("POST", "/auth", { username });
  saveToken(data.token);
  return data;
}

export async function getMe() {
  return req<{ user: ApiUser }>("GET", "/me");
}

// ─── Rooms ───

export async function listRooms() {
  return req<{ rooms: ApiRoom[] }>("GET", "/rooms");
}

export async function createRoom(name: string) {
  return req<{ room: ApiRoom }>("POST", "/rooms", { name });
}

export async function getRoom(id: string) {
  return req<{ room: ApiRoom }>("GET", `/rooms/${id}`);
}

export async function joinRoom(id: string) {
  return req<{ room: ApiRoom }>("PATCH", `/rooms/${id}/join`);
}

export async function leaveRoom(id: string) {
  return req<{ room: ApiRoom | null; deleted: boolean }>("PATCH", `/rooms/${id}/leave`);
}

export async function deleteRoom(id: string) {
  return req<{ deleted: boolean }>("DELETE", `/rooms/${id}`);
}

// ─── Messages ───

export async function getMessages(roomId: string, since?: number) {
  const qs = since ? `?since=${since}` : "";
  return req<{ messages: ApiMessage[] }>("GET", `/rooms/${roomId}/messages${qs}`);
}

export async function sendMessage(roomId: string, text: string) {
  return req<{ message: ApiMessage }>("POST", `/rooms/${roomId}/messages`, { text });
}

// ─── Stats ───

export async function getStats() {
  return req<{ users: number; rooms: number; totalMessages: number; uptime: number }>("GET", "/stats");
}
