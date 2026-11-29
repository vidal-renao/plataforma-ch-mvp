import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { routing, TIME_ZONE } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  // zona fija: servidor y navegador formatean igual
  return { locale, timeZone: TIME_ZONE, messages: (await import(`../../messages/${locale}.json`)).default };
});
