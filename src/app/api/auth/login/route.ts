/** POST /api/auth/login — favqulodda lokal superadmin kirishi; EMERGENCY_LOGIN_ENABLED=1 bo'lmasa 404 (§4.1). */
import { emergencyLogin } from "@/server/auth";
import { route } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = route(({ req }) => emergencyLogin(req));
