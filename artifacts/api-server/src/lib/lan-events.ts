import crypto from "node:crypto";
import { db } from "./sqlite";

export interface SseClient {
  id: string;
  res: any;
  deviceId?: string;
  isAdmin?: boolean;
}

export const sseClients = new Map<string, SseClient>();

export function generateSseClientId(): string {
  return crypto.randomBytes(16).toString("hex");
}

export function broadcastLanEvent(eventType: string, data: any, targetDeviceId?: string) {
  const payload = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const [clientId, client] of sseClients.entries()) {
    try {
      if (targetDeviceId && client.deviceId && client.deviceId !== targetDeviceId) {
        continue;
      }
      client.res.write(payload);
    } catch {
      sseClients.delete(clientId);
    }
  }

  try {
    db.prepare(`
      INSERT INTO lan_sync_events (event_type, payload, created_by_device, created_by_user)
      VALUES (?, ?, ?, ?)
    `).run(
      eventType,
      typeof data === "string" ? data : JSON.stringify(data),
      data?.deviceId || "SERVER",
      data?.username || "SYSTEM"
    );
  } catch {}
}
