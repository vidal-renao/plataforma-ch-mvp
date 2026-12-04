export async function run() {
  const row = { page: 1, text: "x", cells: ["x"], box: { x: 0, y: 0, w: 0.1, h: 0.1 } };
  return { ok: true, rows: Array.from({ length: 60_000 }, () => row) };
}
