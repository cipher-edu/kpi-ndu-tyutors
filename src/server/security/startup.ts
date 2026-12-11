/**
 * S-W4-05: start paytidagi konfiguratsiya tekshiruvi (fail fast). `APP_ORIGIN` — CSRF Origin tekshiruvi
 * (`originAllowed`/`expectedOrigin`), HEMIS OAuth `redirect_uri` va redirect manzillari manbasi. U bo'lmasa kod so'rovning
 * o'z origin'iga (Host sarlavhasi) qaytadi — prod'da bu jim noto'g'ri konfiguratsiya. Shuning uchun:
 * - production: yo'q/noto'g'ri → aniq xato, jarayon to'xtaydi (`instrumentation.ts`);
 * - boshqa muhit (dev/test): ogohlantirish.
 * Sof funksiya (`checkStartupConfig`) + kichik ijrochi — unit test qilinadi. Sir qiymatlari logga chiqmaydi.
 */
export type StartupCheck = { errors: string[]; warnings: string[] };

type Env = Record<string, string | undefined>;

/** APP_ORIGIN: http(s) va faqat origin (yo'l/query/hash'siz). Qiymat xabarga kiradi — u sir emas (ommaviy domen). */
function appOriginProblem(raw: string | undefined): string | null {
  const v = raw?.trim();
  if (!v) return "APP_ORIGIN o'rnatilmagan (masalan https://tyutor.nspi.uz) — Origin/CSRF tekshiruvi va HEMIS redirect_uri shundan olinadi";
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return `APP_ORIGIN noto'g'ri URL: "${v.slice(0, 200)}"`;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return `APP_ORIGIN http(s) bo'lishi kerak: "${v.slice(0, 200)}"`;
  if ((u.pathname !== "/" && u.pathname !== "") || u.search || u.hash || u.username || u.password) {
    return `APP_ORIGIN faqat origin bo'lishi kerak (yo'l/query'siz): "${v.slice(0, 200)}"`;
  }
  return null;
}

export function checkStartupConfig(env: Env = process.env): StartupCheck {
  const prod = env.NODE_ENV === "production";
  const out: StartupCheck = { errors: [], warnings: [] };
  const problem = appOriginProblem(env.APP_ORIGIN);
  if (problem) (prod ? out.errors : out.warnings).push(problem);
  else if (prod && new URL(env.APP_ORIGIN!.trim()).protocol !== "https:") {
    out.warnings.push("APP_ORIGIN production'da https emas — Secure cookie/HSTS bilan mos kelmasligi mumkin");
  }
  return out;
}

type Io = { warn: (msg: string) => void; error: (msg: string) => void; exit: (code: number) => never };
const defaultIo: Io = {
  warn: (m) => console.warn(m),
  error: (m) => console.error(m),
  exit: (c) => process.exit(c),
};

/** Tekshiruvni bajaradi: ogohlantirishlar — log; xato (faqat production) — log + `exit(1)` (fail fast). */
export function enforceStartupConfig(env: Env = process.env, io: Io = defaultIo): StartupCheck {
  const r = checkStartupConfig(env);
  for (const w of r.warnings) io.warn(JSON.stringify({ level: "warn", event: "startup.config", message: w }));
  if (r.errors.length) {
    for (const e of r.errors) io.error(JSON.stringify({ level: "fatal", event: "startup.config", message: e }));
    io.exit(1);
  }
  return r;
}
