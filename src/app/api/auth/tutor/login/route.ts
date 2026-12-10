/** POST /api/auth/tutor/login {login,password} — tyutor HEMIS login/parol (zaxira, §4.3). Origin + lockout (BRIEF 5). */
import { tutorPasswordLogin } from "@/server/auth";
import { route } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = route(({ req }) => tutorPasswordLogin(req));
