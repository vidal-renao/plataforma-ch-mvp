// agota el montón de V8
export async function run() {
  const keep = [];
  for (;;) keep.push(new Array(100_000).fill({ a: Math.random() }));
}
