import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });
const config = [
  { ignores: ["next-env.d.ts", ".next/**", ".next-qa/**", "node_modules/**", ".data/**", "drizzle/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  // KPI dvigateli sof (ARCHITECTURE §3.1; B3 so'rovi, D-53 bo'yicha B1 qo'shdi): faqat zod va ./*
  {
    files: ["src/server/kpi/engine/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/*", "next", "next/*", "react", "drizzle-orm", "drizzle-orm/*", "node:*", "pg", "@electric-sql/*", "server-only"],
              message: "KPI dvigateli sof: faqat zod va ./* (ARCHITECTURE §3.1)",
            },
          ],
        },
      ],
    },
  },
];

export default config;
