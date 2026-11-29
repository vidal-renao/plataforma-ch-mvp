import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // cada lectura de PDF arranca un worker: con la máquina cargada supera los 5 s por defecto
  test: { include: ["tests/unit/**/*.test.ts"], testTimeout: 20_000 },
});
