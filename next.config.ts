import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const config: NextConfig = {
  reactStrictMode: true,
  // la ruta de exportación lee estas fuentes en ejecución
  outputFileTracingIncludes: {
    "/api/export": ["./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans{,-Bold}.ttf"],
    // el subproceso del parser se carga desde disco, no del paquete compilado
    "/api/documents/**": [
      "./src/services/extraction/pdf-{child,watchdog,read}.mjs",
      "./node_modules/pdfjs-dist/legacy/build/{pdf,pdf.worker}.mjs",
    ],
  },
  // las rutas /api fijan sus propias cabeceras
  headers: async () => [
    {
      source: "/((?!api/).*)",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    },
  ],
};

export default createNextIntlPlugin("./src/i18n/request.ts")(config);
