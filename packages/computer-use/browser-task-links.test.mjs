// An observation gives each web link the address it opens, so an agent can report a permalink or profile URL
// without clicking. Only http(s) addresses, without query or fragment: tokens and tracking stay on the page.
import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { createPage } from "./browser-page-stand-in.mjs";
import { createBrowserTaskHost } from "./browser-task.mjs";

const SESSION = "s1";
const TAB = "tab-1";

function world() {
  const page = createPage([], { url: "https://www.linkedin.com/feed/", title: "Feed" });
  const contents = {
    isDestroyed: () => false, isLoading: () => false,
    getURL: () => page.url, getTitle: () => page.title,
    async executeJavaScriptInIsolatedWorld(_world, [{ code }]) {
      page.scripts.push(code);
      return structuredClone(await vm.runInContext(code, page.context));
    },
    captureObservation: async () => Buffer.from("stand-in image"),
    debugger: { isAttached: () => true, attach() {}, detach() {}, on() {}, removeListener() {}, async sendCommand() {} },
  };
  const tab = { tabId: TAB, webMcpRevision: 1, webMcpToolCount: 0, view: { webContents: contents } };
  const host = createBrowserTaskHost({
    getTab: (id) => id === TAB ? tab : null, tabsFor: (sessionId) => sessionId === SESSION ? [tab] : [], ownerOf: (id) => id === TAB ? SESSION : null,
    activeFor: () => TAB, isVisible: () => true, openTab: async () => { throw new Error("This test opens no tab."); }, navigate: async () => {},
    allowed: async () => true, enabled: () => true, changed: () => {},
    siteTools: async () => ({ ok: true, tools: [] }), runSiteTool: async () => ({ ok: true }),
  });
  const observe = (mode) => host.request({ sessionId: SESSION, operation: "observe", args: { mode } });
  return { page, observe };
}

const byName = (observation, name) => observation.elements.find((element) => element.name === name);

test("a link carries its http(s) address without query or fragment, in both observe modes", async () => {
  const w = world();
  w.page.element("a", { href: "/in/zacharyking1/?trk=feed#about" }, { href: "https://www.linkedin.com/in/zacharyking1/?trk=feed#about", text: "Zachary King" });
  w.page.element("a", { href: "javascript:void(0)" }, { href: "javascript:void(0)", text: "Script link" });
  w.page.element("button", {}, { text: "Follow" });
  for (const mode of ["interactive", "full"]) {
    const observation = await w.observe(mode);
    assert.equal(observation.ok, true);
    assert.equal(byName(observation, "Zachary King").href, "https://www.linkedin.com/in/zacharyking1/");
    assert.ok(!("href" in byName(observation, "Script link")));
    assert.ok(!("href" in byName(observation, "Follow")));
  }
});

test("a very long address is cut to 500 characters", async () => {
  const w = world();
  const long = `https://www.linkedin.com/feed/update/${"x".repeat(900)}/`;
  w.page.element("a", { href: long }, { href: long, text: "Long" });
  const href = byName(await w.observe("interactive"), "Long").href;
  assert.equal(href.length, 500);
  assert.ok(long.startsWith(href));
});
