import { defineRouting } from "next-intl/routing";

export const TIME_ZONE = "Europe/Zurich";

export const routing = defineRouting({ locales: ["de", "en", "es"], defaultLocale: "de" });
