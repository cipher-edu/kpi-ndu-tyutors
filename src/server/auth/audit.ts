/**
 * Audit yozuvchi (§12): append-only `audit_log`; `before/after` redakt qilinadi (pass|secret|token|hash|…).
 * Audit xatosi asosiy amalni buzmaydi (server logiga yoziladi). B3 servislari ham shu funksiyani ishlatadi.
 */
import "server-only";
import { db } from "../../db/client";
import { auditLog } from "../../db/schema/auth";
import { redact } from "../security/redact";

export type AuditInput = {
  action: string;
  entity: string;
  entityId?: string | null;
  actorUserId?: string | null;
  actorLabel?: string | null;
  actorRoles?: string[] | null;
  facultyId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
};

export async function writeAudit(e: AuditInput): Promise<void> {
  try {
    await db.insert(auditLog).values({
      action: e.action.slice(0, 100),
      entity: e.entity.slice(0, 100),
      entityId: e.entityId ?? null,
      actorUserId: e.actorUserId ?? null,
      actorLabel: e.actorLabel?.slice(0, 200) ?? null,
      actorRoles: e.actorRoles ?? null,
      facultyId: e.facultyId ?? null,
      before: e.before ? redact(e.before) : null,
      after: e.after ? redact(e.after) : null,
      ip: e.ip?.slice(0, 64) ?? null,
      userAgent: e.userAgent?.slice(0, 300) ?? null,
      requestId: e.requestId?.slice(0, 64) ?? null,
    });
  } catch (err) {
    process.stderr?.write?.(`[audit] write failed: ${err instanceof Error ? err.name : "error"}\n`);
  }
}
