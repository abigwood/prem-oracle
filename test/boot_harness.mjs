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
import worker from "../worker/src/worker.js";

const ROOT = new URL("..", import.meta.url);
const INDEX = readFileSync(new URL("index.html", ROOT), "utf8")
  .replace(/<script[^>]*src=[^>]*><\/script>/g, "")
  .replace(/<script>window\.PREM_API[^<]*<\/script>/, "");
const APP_JS = readFileSync(new URL("app.js", ROOT), "utf8");
// Compiled once and run in each device's own context: a boot is then the
// app's work, not 400 KB of parsing, which keeps this file from starving the
// timing-sensitive tests that run beside it.
const APP_SCRIPT = new vm.Script(APP_JS, { filename: "app.js" });
export const API = "https://api.test";

/**
 * Boot one device. `storage` seeds localStorage (a relaunch passes the last
 * boot's). `pushTap` / `launchUrl` are what iOS holds for a CLOSED app.
 */
export async function bootDevice(server, { storage = {}, pushTap = null, launchUrl = null, url = "https://abigwood.github.io/prem-oracle/", online = true } = {}) {
  const dom = new JSDOM(INDEX, { url, runScripts: "outside-only", pretendToBeVisual: true });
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
  const listeners = { push: [], url: [] };
  let retainedTap = pushTap;
  const PushNotifications = {
    async addListener(name, fn) {
      if (name === "pushNotificationActionPerformed") {
        listeners.push.push(fn);
        // A tap that launched a closed app was retained; the first listener gets it.
        if (retainedTap) { const tap = retainedTap; retainedTap = null; setTimeout(() => fn(tap), 0); }
      }
      return { remove() {} };
    },
    async checkPermissions() { return { receive: "granted" }; },
    async requestPermissions() { return { receive: "granted" }; },
    async register() {},
  };
  const App = {
    async addListener(name, fn) { if (name === "appUrlOpen") listeners.url.push(fn); return { remove() {} }; },
    async getLaunchUrl() { return launchUrl ? { url: launchUrl } : undefined; },
  };
  win.Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: { PushNotifications, App } };

  // --- the network: the real worker ------------------------------------------------
  let inflight = 0;
  const requests = [];
  win.fetch = async (input, init = {}) => {
    const href = String(input?.url ?? input);
    requests.push(href.replace(API, ""));
    if (!isOnline) throw new win.TypeError("Load failed");
    if (href.startsWith(API)) {
      inflight++;
      try {
        const response = await server.call(() => worker.fetch(new Request(href, init), server.env));
        const text = await response.text();
        return new Response(text, { status: response.status, headers: response.headers });
      } finally { inflight--; }
    }
    if (href.startsWith("data/") || href.includes("/data/")) {
      return new Response(readFileSync(new URL(`data/${href.split("data/").pop()}`, ROOT)), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };

  const context = dom.getInternalVMContext();
  const errors = [];
  win.addEventListener("error", (event) => errors.push(event.message));
  APP_SCRIPT.runInContext(context);

  const device = {
    dom, win, doc: win.document, requests, errors, listeners,
    peek: () => vm.runInContext(`({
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
    close: () => win.close(),
  };
  await device.settle();
  return device;
}

/** An APNs tap as Capacitor delivers it: the payload's custom keys under notification.data. */
export const tapOf = (payload) => ({ actionId: "tap", notification: { data: payload } });
