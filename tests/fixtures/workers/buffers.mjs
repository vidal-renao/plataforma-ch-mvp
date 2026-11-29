// memoria fuera del montón (como una bomba de descompresión): resourceLimits no la ve
const keep = [];
const grow = () => {
  keep.push(Buffer.alloc(32 * 1024 * 1024, 1));
  if (keep.length < 40) setTimeout(grow, 10);
};
grow();
setInterval(() => {}, 1_000);
