// memoria fuera del montón (como una bomba de descompresión): el montón de V8 no la ve
export async function run() {
  const keep = [];
  await new Promise(() => {
    const grow = () => {
      keep.push(Buffer.alloc(32 * 1024 * 1024, 1));
      setTimeout(grow, 10);
    };
    grow();
  });
}
