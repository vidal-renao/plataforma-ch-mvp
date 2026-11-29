"use client";

import { StatusBadge } from "./status-badge";

export interface DocumentListItem {
  id: string;
  href: string;
  label: string;
  status: string;
  statusLabel: string;
}

/**
 * Client Component a propósito: recibe datos, no un árbol de elementos. Observado: pintada en el servidor, una
 * lista larga llega troceada en el payload RSC. Hipótesis: es la condición del React #418 visto en las cuatro
 * capas (ver `tests/e2e/hydration.spec.ts`).
 */
export function DocumentList({ items }: { items: DocumentListItem[] }) {
  return (
    <ul className="card mt-4 divide-y divide-slate-200 text-sm empty:hidden">
      {items.map((d) => (
        <li key={d.id} data-testid="document-row" data-status={d.status} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <a className="btn-link min-w-0 break-words" href={d.href}>{d.label}</a>
          <StatusBadge status={d.status} label={d.statusLabel} />
        </li>
      ))}
    </ul>
  );
}
