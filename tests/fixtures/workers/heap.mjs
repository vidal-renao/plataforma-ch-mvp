// agota el montón de V8
const keep = [];
for (;;) keep.push(new Array(100_000).fill({ a: Math.random() }));
