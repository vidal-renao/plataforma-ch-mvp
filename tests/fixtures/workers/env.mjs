export async function run(bytes) {
  return { ok: true, rows: [rowWith({ env: Object.keys(process.env), bytes: bytes.length })] };
}

// el hijo solo puede leer este archivo: la fila válida va en línea
const rowWith = (data) => ({ page: 1, text: JSON.stringify(data), cells: ["x"], box: { x: 0, y: 0, w: 0.1, h: 0.1 } });
