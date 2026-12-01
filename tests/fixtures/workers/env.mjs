export async function run(bytes) {
  return { ok: true, rows: [{ env: Object.keys(process.env), bytes: bytes.length }] };
}
