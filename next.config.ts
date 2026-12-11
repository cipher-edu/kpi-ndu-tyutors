import type { NextConfig } from "next";
// W4 (S-W4-03 qoldig'i): xavfsizlik sarlavhalari YAGONA manbadan — middleware bilan bir xil qiymatlar.
// CSP bu yerda YO'Q: nonce har so'rovga xos, faqat `src/middleware.ts` qo'yadi (S-W4-01).
import { staticHeaderRules } from "./src/server/security/headers";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  experimental: {
    // S-W4-04: middleware bor bo'lgani uchun Next so'rov tanasini shu hajmgacha buferlaydi va ORTIG'INI JIM KESADI (standart 10 MiB).
    // Dalil fayli 10 MiB (`UPLOAD_MAX_BYTES`) + multipart sarlavhalari undan katta → kesilgan tana 400 berardi. 11 MiB:
    // chegara (`uploadMaxBytes() + MULTIPART_OVERHEAD`) route'da 413 bilan ishlaydi; nginx `client_max_body_size 12m`.
    middlewareClientMaxBodySize: 11 * 1024 * 1024,
  },
  async headers() {
    // D-119: Permissions-Policy yo'lga bog'liq — camera/geolocation faqat `/visits*`.
    return staticHeaderRules(process.env.NODE_ENV === "production");
  },
};

export default nextConfig;
