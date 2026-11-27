import { readFileSync } from "node:fs";

/** Lee un fixture JSON tolerando el BOM UTF-8 del archivo canónico. */
export function loadFixture<T = unknown>(name = "rav-temporal-basel.json"): T {
  const raw = readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
  return JSON.parse(raw.replace(/^﻿/, "")) as T;
}
