// A1: node:sqlite no debe poder cargarse (crearía archivos aunque no haya permiso de escritura)
export async function run() {
  try {
    await import("node:sqlite");
    return { ok: true, rows: [rowWith({ sqlite: "LOADED" })] };
  } catch (error) {
    return { ok: true, rows: [rowWith({ sqlite: error.code })] };
  }
}

// el hijo solo puede leer este archivo: la fila válida va en línea
const rowWith = (data) => ({ page: 1, text: JSON.stringify(data), cells: ["x"], box: { x: 0, y: 0, w: 0.1, h: 0.1 } });
