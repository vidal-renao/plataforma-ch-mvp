// un hijo comprometido manda un segundo mensaje: solo cuenta el primero y la lectura falla
export async function run() {
  process.send({ ok: true, rows: [rowWith({ first: true })] });
  return { ok: true, rows: [rowWith({ second: true })] };
}

// el hijo solo puede leer este archivo: la fila válida va en línea
const rowWith = (data) => ({ page: 1, text: JSON.stringify(data), cells: ["x"], box: { x: 0, y: 0, w: 0.1, h: 0.1 } });
