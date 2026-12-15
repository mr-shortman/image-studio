import { defineConfig } from "tsdown";

export default defineConfig([
  {
    entry: { react: "src/react/index.ts" },
    platform: "browser",
    target: "es2022",
    banner: { js: '"use client";' },
    dts: true,
    clean: true,
    minify: true,
  },
  {
    entry: { server: "src/server/index.ts" },
    platform: "node",
    target: "node22",
    dts: true,
    clean: false,
    fixedExtension: false,
  },
]);
