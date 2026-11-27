import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * false en el HTML del servidor. Mientras tanto los botones quedan desactivados: un envío nativo
 * pondría los campos (datos personales) en la URL.
 */
export const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);
