export async function run() {
  setTimeout(() => {
    throw new Error("excepción tardía con contenido sensible");
  }, 10);
  await new Promise(() => {});
}
