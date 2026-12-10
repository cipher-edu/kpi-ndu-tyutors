/**
 * B3 · Ish handlerlari reyestri. Har modul o'z handlerini ro'yxatga oladi
 * (B1: `sync:*`, `metrics:build`; B2: `hemis:tutor-token-refresh`; B3: qolganlari).
 * Ro'yxatga olish faqat worker jarayonida (`src/worker.ts` → `registerAll`) — Next.js ichida emas.
 */
import type { JobDefinition, JobKind } from "./types";

const registry = new Map<string, JobDefinition<unknown>>();

export function registerJob<P>(def: JobDefinition<P>): void {
  if (registry.has(def.kind)) throw new Error(`Job handler already registered: ${def.kind}`);
  registry.set(def.kind, def as JobDefinition<unknown>);
}

export function getJobDefinition(kind: string): JobDefinition<unknown> | undefined {
  return registry.get(kind);
}

export function registeredKinds(): JobKind[] {
  return [...registry.keys()] as JobKind[];
}

/** Faqat testlar uchun. */
export function clearRegistry(): void {
  registry.clear();
}
