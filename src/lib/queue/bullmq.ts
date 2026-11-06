import "server-only";
import type { Queue } from "bullmq";
import { env } from "@/lib/env";
import type { QueueName } from "./index";

const queues = new Map<string, Queue>();

export function redisConnection() {
  const url = new URL(env().REDIS_URL!);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    tls: url.protocol === "rediss:" ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}

export async function bullQueue(name: QueueName): Promise<Queue> {
  const existing = queues.get(name);
  if (existing) return existing;
  const { Queue } = await import("bullmq");
  const q = new Queue(name, { connection: redisConnection() });
  queues.set(name, q);
  return q;
}
