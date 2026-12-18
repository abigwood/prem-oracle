// A whole-app boot: the real index.html and app.js in JSDOM, talking to the
// REAL worker in-process (worker/test/slots_harness world: KV, Durable
// Objects, fixture feed), with Capacitor's push and app plugins simulated the
// way iOS delivers them:
//
//   closed app   the tap (or the link) exists BEFORE the page does. Capacitor
//                retains it and hands it to the first listener registered —
//                here, the moment app.js calls addListener — and a launch link
//                is read back with App.getLaunchUrl().
//   backgrounded the app is already running and idle; the tap fires the
//                registered listener, the link fires appUrlOpen.
//
// Nothing in app.js is stubbed. What a test reads back is what the app shows:
// the active tab, the header, the open screen, dialogs, the store.
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import worker from "../worker/src/worker.js";
import { after } from "node:test";

// Every booted device is closed when its test file ends, pass or fail: an
// open JSDOM window keeps its timers (the lock bar's countdown) — and so the
// test process — alive after an assertion throws before d.close().
const OPEN_DEVICES = new Set();
after(() => { for (const win of OPEN_DEVICES) { try { win.close(); } catch { /* already closed */ } } OPEN_DEVICES.clear(); });

const ROOT = new URL("..", import.meta.url);
const shell = (html) => html
  .replace(/<script[^>]*src=[^>]*><\/script>/g, "")
  .replace(/<script>window\.PREM_API[^<]*<\/script>/, "");
const INDEX = shell(readFileSync(new URL("index.html", ROOT), "utf8"));
const APP_JS = readFileSync(new URL("app.js", ROOT), "utf8");
// Compiled once and run in each device's own context: a boot is then the
// app's work, not 400 KB of parsing, which keeps this file from starving the
// timing-sensitive tests that run beside it.
const APP_SCRIPT = new vm.Script(APP_JS, { filename: "app.js" });

/**
 * Another build's shell and app, straight from git — e.g. the 1.9 app as
 * released (d0a5a7d) — or null when that commit is not in local history.
 */
export function buildFromGit(commit) {
  try {
    const show = (file) => execSync(`git show ${commit}:${file}`, { cwd: fileURLToPath(ROOT), maxBuffer: 1 << 26 }).toString();
    const app = show("app.js");
    return { index: shell(show("index.html")), script: new vm.Script(app, { filename: `app.js@${commit}` }) };
  } catch { return null; }
}
export const API = "https://api.test";

/**
 * Boot one device. `storage` seeds localStorage (a relaunch passes the last
 * boot's). `pushTap` / `launchUrl` are what iOS holds for a CLOSED app.
 */
export async function bootDevice(server, { storage = {}, pushTap = null, launchUrl = null, url = "https://abigwood.github.io/prem-oracle/", online = true, build = null,
  permission = "granted", afterAsk = "granted", apnsToken = null, net = null, now = null } = {}) {
  // Build 44 · 26: `net` = { delayMs(href) → ms, log: [], status?(href) → failing status } models a phone network
  // (scripts/perf/measure_screens.mjs): each worker request waits out its delay
  // and is logged with its start, end and in-process worker time.
  const dom = new JSDOM(build ? build.index : INDEX, { url, runScripts: "outside-only", pretendToBeVisual: true });
  const win = dom.window;
  for (const [key, value] of Object.entries(storage)) win.localStorage.setItem(key, value);
  win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  win.HTMLDialogElement.prototype.close = function () { if (!this.open) return; this.open = false; this.dispatchEvent(new win.Event("close")); };
  win.Element.prototype.scrollIntoView = function () {};
  win.Element.prototype.scrollTo = function () {};
  win.scrollTo = () => {};
  win.CSS = { escape: (v) => String(v).replace(/["\\]/g, "\\$&") };
  win.PREM_API = API;
  let isOnline = online;
  Object.defineProperty(win.navigator, "onLine", { configurable: true, get: () => isOnline });

  // --- Capacitor, as iOS drives it -------------------------------------------
  const listeners = { push: [], url: [], registration: [] };
  const notify = { permission, asks: 0, registers: 0 };
  let retainedTap = pushTap;
  const PushNotifications = {
    async addListener(name, fn) {
      if (name === "pushNotificationActionPerformed") {
        listeners.push.push(fn);
        // A tap that launched a closed app was retained; the first listener gets it.
        if (retainedTap) { const tap = retainedTap; retainedTap = null; setTimeout(() => fn(tap), 0); }
      }
      if (name === "registration") listeners.registration.push(fn);
      return { remove() {} };
    },
    // v1.10 F: iOS's notification permission, and every time the app asks it.
    async checkPermissions() { return { receive: notify.permission }; },
    async requestPermissions() { notify.asks += 1; notify.permission = afterAsk; return { receive: afterAsk }; },
    // With `apnsToken`, iOS answers register() with a token, as a signed build does.
    async register() { notify.registers += 1; if (apnsToken) for (const fn of listeners.registration) setTimeout(() => fn({ value: apnsToken }), 0); },
  };
  const App = {
    async addListener(name, fn) { if (name === "appUrlOpen") listeners.url.push(fn); return { remove() {} }; },
    async getLaunchUrl() { return launchUrl ? { url: launchUrl } : undefined; },
  };
  win.Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: { PushNotifications, App } };

  // --- the network: the real worker ------------------------------------------------
  let inflight = 0;
  const requests = [];
  // v1.10 Option B: every request to the worker must name the app's version.
  const unversioned = [];
  win.fetch = async (input, init = {}) => {
    const href = String(input?.url ?? input);
    requests.push(href.replace(API, ""));
    if (!isOnline) throw new win.TypeError("Load failed");
    if (href.startsWith(API)) {
      // 1.10.0, 1.11.0 from build 47 on, 1.12.0 from build 60, 1.12.1 from build 67, 1.12.2 from build 71, 1.12.3 from build 75 (an older build booted by buildFromGit still says 1.10.0).
      let named = /[?&]appVersion=1\.1[012]\.[0123](&|$)/.test(href);
      if (!named && init.body) { try { named = ["1.10.0", "1.11.0", "1.12.0", "1.12.1", "1.12.2", "1.12.3"].includes(JSON.parse(init.body).appVersion); } catch { /* not JSON */ } }
      if (!named) unversioned.push(`${init.method || "GET"} ${href.replace(API, "")}`);
      inflight++;
      const started = Date.now();
      try {
        // Build 46 · 32: `net.status(href)` → a status makes that read fail as
        // a server error would (a refresh that doesn't come back), after the delay.
        const failWith = net?.status?.(href);
        if (failWith) {
          await new Promise((r) => setTimeout(r, net.delayMs ? net.delayMs(href) : 0));
          return new Response(JSON.stringify({ error: "Service unavailable" }), { status: failWith, headers: { "content-type": "application/json" } });
        }
        const t0 = Date.now();
        // The app's AbortSignal belongs to the page's realm; Node's Request takes
        // only its own, so the in-process call goes without it (the app's own
        // timeout still applies to the promise it awaits).
        const { signal: _signal, ...plain } = init;
        const response = await server.call(() => worker.fetch(new Request(href, plain), server.env));
        const text = await response.text();
        const workerMs = Date.now() - t0;
        if (net) {
          await new Promise((r) => setTimeout(r, net.delayMs ? net.delayMs(href) : 0));
          if (init.signal?.aborted) throw new win.DOMException("The operation was aborted.", "AbortError");
          net.log.push({ path: href.replace(API, "").replace(/[?&]appVersion=[^&]*/, ""), start: started, end: Date.now(), workerMs });
        }
        return new Response(text, { status: response.status, headers: response.headers });
      } finally { inflight--; }
    }
    if (href.startsWith("data/") || href.includes("/data/")) {
      return new Response(readFileSync(new URL(`data/${href.split("data/").pop()}`, ROOT)), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };

  const context = dom.getInternalVMContext();
  // `now`: the page's clock starts at that instant and runs on from there. The
  // page has its own Date; with no `now`, a clock shifted by shiftClock() below
  // is carried over, so the page and the in-process worker agree.
  const pageNow = now ?? (shiftedBy != null ? realNow() + shiftedBy : null);
  if (pageNow != null) vm.runInContext(shiftClockSource(pageNow - realNow()), context);
  const errors = [];
  win.addEventListener("error", (event) => errors.push(event.message));
  (build ? build.script : APP_SCRIPT).runInContext(context);

  OPEN_DEVICES.add(win);
  const device = {
    dom, win, doc: win.document, requests, errors, listeners, unversioned, notify,
    peek: () => build ? vm.runInContext(`({ view: normaliseView(currentView), league: activeLeague, leagues: [...leagueCodes] })`, context) : vm.runInContext(`({
      view: normaliseView(currentView), league: activeLeague, leagues: [...leagueCodes],
      matchday: matchdayScreen ? { view: matchdayScreen.view, t: matchdayScreen.t ?? null, d: matchdayScreen.d ?? null } : null,
      expanded: expandedPickId ?? null, picker: pickerOpen ? String(pickerPeriod) : null,
      quickPick: quickPick ? { code: quickPick.code, i: quickPick.i, n: quickPick.ids ? quickPick.ids.length : null } : null,
      leagueManageOpen, launchRouted,
    })`, context),
    run: (code) => vm.runInContext(code, context),
    activeTab: () => win.document.querySelector(".bottom-nav button.active")?.dataset.view ?? null,
    headerLeague: () => win.document.querySelector("#tabHead .tab-league-name")?.textContent ?? null,
    headerTitle: () => win.document.querySelector("#tabHead .tab-title")?.textContent ?? null,
    storage: () => Object.fromEntries(Object.keys(win.localStorage).map((k) => [k, win.localStorage.getItem(k)])),
    setOnline: (value) => { isOnline = value; win.dispatchEvent(new win.Event(value ? "online" : "offline")); },
    /** Waits until the app has stopped asking the network for a while. */
    async settle(quiet = 6) {
      let still = 0;
      for (let i = 0; i < 400 && still < quiet; i++) {
        await new Promise((r) => setTimeout(r, 5));
        still = inflight === 0 ? still + 1 : 0;
      }
    },
    /** A user tap on whatever matches `selector`. */
    async tap(selector) {
      const el = win.document.querySelector(selector);
      if (!el) throw new Error(`nothing to tap: ${selector}`);
      el.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));
      await device.settle();
      return el;
    },
    /** A notification tapped while the app is running in the background. */
    async pushWhileRunning(tap) {
      for (const fn of listeners.push) await fn(tap);
      await device.settle();
    },
    async linkWhileRunning(href) {
      for (const fn of listeners.url) await fn({ url: href });
      await device.settle();
    },
    close: () => { OPEN_DEVICES.delete(win); win.close(); },
  };
  await device.settle();
  return device;
}

/** An APNs tap as Capacitor delivers it: the payload's custom keys under notification.data. */
export const tapOf = (payload) => ({ actionId: "tap", notification: { data: payload } });

// The real wall clock, whatever Date has been shifted to.
const realNow = () => performance.timeOrigin + performance.now();
// A clock that starts at a given instant and runs on in real time: the Date
// class (no-argument construction and Date.now) shifted by a fixed offset.
const shiftClockSource = (offset) => `(() => {
  const Real = Date, off = ${Number(offset)};
  class Shifted extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); }
    static now() { return Real.now() + off; }
  }
  globalThis.Date = Shifted;
})();`;

/**
 * Node's clock (the in-process worker, test worlds) starting at `at` (ms) and
 * running on in real time. Returns restore(). Devices booted meanwhile share it.
 */
let shiftedBy = null;
export function shiftClock(at) {
  const Real = globalThis.Date;
  shiftedBy = at - realNow();
  vm.runInThisContext(shiftClockSource(shiftedBy));
  return () => { globalThis.Date = Real; shiftedBy = null; };
}
