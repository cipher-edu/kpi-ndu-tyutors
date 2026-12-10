/**
 * B1 — sxema uchun umumiy yordamchilar (ARCHITECTURE §6 konventsiyalari).
 * PK uuid · timestamptz · enum o'rniga text + CHECK · ko'p tilli nom jsonb {uz, ru?, en?}.
 */
import { boolean, integer, jsonb, numeric, timestamp, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { sql, type SQL } from "drizzle-orm";

/** Ko'p tilli nom: `uz` majburiy, `ru`/`en` ixtiyoriy. */
export type I18n = { uz: string; ru?: string; en?: string };

/** uuid PK (gen_random_uuid()). */
export const pk = () => uuid("id").primaryKey().defaultRandom();

/** jsonb {uz, ru?, en?} ustuni. */
export const i18n = (name: string) => jsonb(name).$type<I18n>();

/** timestamptz qisqartmasi. */
export const tstz = (name: string) => timestamp(name, { withTimezone: true });

/** created_at / updated_at. */
export const timestamps = {
  createdAt: tstz("created_at").notNull().defaultNow(),
  updatedAt: tstz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** Yumshoq o'chirish. */
export const softDelete = { deletedAt: tstz("deleted_at") };

/** Optimistik qulf (409 CONFLICT). */
export const versioned = { version: integer("version").notNull().default(1) };

/** Tahrirlanadigan obyektlar: timestamps + deleted_at + version. */
export const editable = { ...timestamps, ...softDelete, ...versioned };

/**
 * HEMIS keshidagi obyektlar: `hemis_id integer UNIQUE NOT NULL`, `hemis_updated_at`, `synced_at`, `hemis_active`.
 * Sync bizning ma'lumotni o'chirmaydi — faqat `hemis_active=false` (ARCHITECTURE §2 tamoyil 3).
 */
export const hemisCache = () => ({
  hemisId: integer("hemis_id").notNull().unique(),
  hemisUpdatedAt: tstz("hemis_updated_at"),
  syncedAt: tstz("synced_at"),
  hemisActive: boolean("hemis_active").notNull().default(true),
});

/** Ball: numeric(6,2). */
export const score = (name: string) => numeric(name, { precision: 6, scale: 2, mode: "number" });
/** Foiz / koeffitsient: numeric(6,4). */
export const ratio = (name: string) => numeric(name, { precision: 6, scale: 4, mode: "number" });
/** Geo koordinata: numeric(9,6). */
export const geo = (name: string) => numeric(name, { precision: 9, scale: 6, mode: "number" });

/** Matn ustuni uchun `IN (...)` CHECK ifodasi (enum o'rniga). Qiymatlar faqat kod konstantalari. */
export function inList(column: AnyPgColumn, values: readonly string[]): SQL {
  return sql`${column} in (${sql.join(
    values.map((v) => sql.raw(`'${v.replace(/'/g, "''")}'`)),
    sql`, `,
  )})`;
}
