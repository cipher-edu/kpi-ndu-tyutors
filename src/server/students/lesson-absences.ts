/**
 * Talabaning har bir qoldirilgan darsi (kun, fan, para, o'qituvchi, sababli/sababsiz soat) — HEMIS `attendance-list?_student=<id>`.
 * Profil ochilganda talab bo'yicha (1–3 so'rov, global limitator orqali), jarayon xotirasida 30 daqiqa kesh. DB'ga yozilmaydi.
 */
import "server-only";
import { createHemisDataSource, type HemisDataSource } from "../sync/source";

export type LessonAbsence = {
  id: number;
  date: string; // YYYY-MM-DD (Toshkent)
  subject: string | null;
  trainingType: string | null;
  pair: string | null;
  time: string | null;
  teacher: string | null;
  semester: string | null;
  excused: number;
  unexcused: number;
};

const TTL_MS = 30 * 60_000;
const MAX_PAGES = 5;
const g = globalThis as unknown as { __lessonAbs?: Map<number, { at: number; rows: LessonAbsence[] }> };
const cache = (g.__lessonAbs ??= new Map());

type Raw = {
  id?: number;
  subject?: { name?: string } | null;
  employee?: { name?: string } | null;
  trainingType?: { name?: string } | null;
  semester?: { name?: string } | null;
  lessonPair?: { name?: string; start_time?: string; end_time?: string } | null;
  absent_on?: number | null;
  absent_off?: number | null;
  lesson_date?: number | null;
};

function tashkentDay(unix: number): string {
  return new Date(unix * 1000 + 5 * 3600_000).toISOString().slice(0, 10);
}

/** Kesh yozuvini o'chirish (profildagi "HEMIS'dan yangilash" — `refresh-one`). */
export function clearLessonAbsences(studentHemisId: number): void {
  cache.delete(studentHemisId);
}

export async function getLessonAbsences(studentHemisId: number, source?: HemisDataSource): Promise<{ rows: LessonAbsence[]; error: string | null }> {
  const hit = cache.get(studentHemisId);
  if (hit && Date.now() - hit.at < TTL_MS) return { rows: hit.rows, error: null };
  const src = source ?? createHemisDataSource();
  const rows: LessonAbsence[] = [];
  try {
    let page = 1;
    let pages = 1;
    do {
      const pg = await src.listPage("attendance-list" as never, { _student: studentHemisId, limit: 200 }, page);
      pages = pg.pageCount;
      for (const it of pg.items as Raw[]) {
        const exc = Math.max(0, Number(it.absent_on ?? 0));
        const unexc = Math.max(0, Number(it.absent_off ?? 0));
        if (!it.lesson_date || exc + unexc === 0) continue;
        rows.push({
          id: Number(it.id ?? rows.length),
          date: tashkentDay(it.lesson_date),
          subject: it.subject?.name ?? null,
          trainingType: it.trainingType?.name ?? null,
          pair: it.lessonPair?.name ?? null,
          time: it.lessonPair?.start_time ? `${it.lessonPair.start_time}–${it.lessonPair.end_time ?? ""}` : null,
          teacher: it.employee?.name ?? null,
          semester: it.semester?.name ?? null,
          excused: exc,
          unexcused: unexc,
        });
      }
      page++;
    } while (page <= pages && page <= MAX_PAGES);
  } catch (e) {
    return { rows: hit?.rows ?? [], error: e instanceof Error ? ((e as { code?: string }).code ?? e.name) : "error" };
  }
  rows.sort((a, b) => b.date.localeCompare(a.date) || (a.time ?? "").localeCompare(b.time ?? ""));
  cache.set(studentHemisId, { at: Date.now(), rows });
  return { rows, error: null };
}
