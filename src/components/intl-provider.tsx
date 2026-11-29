"use client";

import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import type { ReactNode } from "react";

/**
 * Provider propio para controlar el ORDEN de serialización: `children` antes que `messages`. Observado: con el
 * catálogo (varios KB) por delante, el hijo de `body` llegaba aplazado. Preventivo: ahí no se vio fallar; es
 * el patrón asociado al React #418.
 */
export function IntlProvider(props: { children: ReactNode; locale: string; messages: AbstractIntlMessages; timeZone: string }) {
  return (
    <NextIntlClientProvider locale={props.locale} messages={props.messages} timeZone={props.timeZone}>
      {props.children}
    </NextIntlClientProvider>
  );
}
