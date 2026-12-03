// Renders scripts/og/invite.html to og/invite.png (1200×630) with headless Chrome.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const ROOT = new URL("../..", import.meta.url).pathname;
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--window-size=1200,630",
  `--screenshot=${join(ROOT, "og", "invite.png")}`, `file://${join(ROOT, "scripts", "og", "invite.html")}`], { stdio: "ignore" });
console.log("og/invite.png");
