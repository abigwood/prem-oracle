// Renders the invite banners (1200×630) with headless Chrome:
//   scripts/og/invite.html       → og/invite.png      (Prem Oracle)
//   scripts/og/invite-darts.html → og/og-darts.png    (Darts Oracle, v1.12)
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const ROOT = new URL("../..", import.meta.url).pathname;
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const only = process.argv[2];
for (const [src, out] of [["invite.html", "invite.png"], ["invite-darts.html", "og-darts.png"]]) {
  if (only && !out.startsWith(only)) continue;
  execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--window-size=1200,630",
    `--screenshot=${join(ROOT, "og", out)}`, `file://${join(ROOT, "scripts", "og", src)}`], { stdio: "ignore" });
  console.log(`og/${out}`);
}
