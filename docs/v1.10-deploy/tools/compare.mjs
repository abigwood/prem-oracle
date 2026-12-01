// node compare.mjs <dir> <labelA> <labelB>  — shape diff per endpoint
import { readFileSync, readdirSync } from "node:fs";
const [dir, a, b] = process.argv.slice(2);
let bad = 0;
for (const f of readdirSync(dir).filter((f) => f.startsWith(a + "-"))) {
  const name = f.slice(a.length + 1);
  const A = JSON.parse(readFileSync(`${dir}/${f}`)); const B = JSON.parse(readFileSync(`${dir}/${b}-${name}`));
  const sa = new Set(A.shape), sb = new Set(B.shape);
  const added = [...sb].filter((x) => !sa.has(x)), removed = [...sa].filter((x) => !sb.has(x));
  const ok = A.status === B.status && !added.length && !removed.length;
  if (!ok) bad++;
  console.log(`${ok ? "SAME" : "DIFF"} ${name} status ${A.status}->${B.status}` + (added.length ? `\n  + ${added.join("\n  + ")}` : "") + (removed.length ? `\n  - ${removed.join("\n  - ")}` : ""));
}
process.exitCode = bad ? 1 : 0;
