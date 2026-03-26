#!/usr/bin/env node
// tests/test-extension-mock.js — Tests extension logic with mocked browser APIs
// No real APIs needed — everything is simulated

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}`);
    console.log(`    → ${err.message}`);
  }
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }
function assertEqual(a, b, msg) { if (a !== b) throw new Error(msg || `Expected "${b}", got "${a}"`); }

// ============================================================
// Mock browser.* APIs
// ============================================================

const mockStorage = {};

const browser = {
  storage: {
    local: {
      async get(key) {
        if (typeof key === "string") return { [key]: mockStorage[key] || null };
        const result = {};
        for (const k of (Array.isArray(key) ? key : Object.keys(key))) {
          result[k] = mockStorage[k] || null;
        }
        return result;
      },
      async set(obj) {
        Object.assign(mockStorage, obj);
      },
      async remove(key) {
        delete mockStorage[key];
      }
    }
  },
  identity: {
    getRedirectURL() {
      return "https://mock-extension-id.extensions.allizom.org/";
    }
  },
  windows: {
    async getAll({ populate }) {
      return MOCK_WINDOWS;
    }
  },
  tabs: {
    removed: [],
    async remove(tabIds) {
      const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
      this.removed.push(...ids);
    }
  }
};

// Simulated tab data — 4 windows, ~40 tabs total
const MOCK_WINDOWS = [
  {
    id: 100, focused: true,
    tabs: [
      { id: 1, title: "YouTube - Cat Videos", url: "https://www.youtube.com/watch?v=cats", pinned: false, active: true, lastAccessed: Date.now(), favIconUrl: null },
      { id: 2, title: "YouTube - Music Mix", url: "https://www.youtube.com/watch?v=music", pinned: false, active: false, lastAccessed: Date.now() - 3600000, favIconUrl: null },
      { id: 3, title: "Gmail - Inbox", url: "https://mail.google.com/mail/u/0/#inbox", pinned: true, active: false, lastAccessed: Date.now(), favIconUrl: null },
      { id: 4, title: "React Hooks – React", url: "https://react.dev/reference/react/hooks", pinned: false, active: false, lastAccessed: Date.now() - 7200000, favIconUrl: null },
      { id: 5, title: "Amazon.com: Wireless Headphones", url: "https://www.amazon.com/dp/B09XYZ", pinned: false, active: false, lastAccessed: Date.now() - 86400000, favIconUrl: null },
      { id: 6, title: "New Tab", url: "about:newtab", pinned: false, active: false, lastAccessed: Date.now(), favIconUrl: null },
      { id: 7, title: "Stack Overflow - React useEffect", url: "https://stackoverflow.com/questions/12345", pinned: false, active: false, lastAccessed: Date.now() - 3600000, favIconUrl: null },
      { id: 8, title: "Twitter / X", url: "https://x.com/home", pinned: false, active: false, lastAccessed: Date.now() - 1800000, favIconUrl: null },
      { id: 9, title: "ChatGPT", url: "https://chatgpt.com/", pinned: false, active: false, lastAccessed: Date.now() - 7200000, favIconUrl: null },
      { id: 10, title: "YouTube - Cat Videos", url: "https://www.youtube.com/watch?v=cats", pinned: false, active: false, lastAccessed: Date.now() - 600000, favIconUrl: null }, // DUPLICATE of id:1
    ]
  },
  {
    id: 200, focused: false,
    tabs: [
      { id: 11, title: "GitHub - my-project", url: "https://github.com/user/my-project", pinned: false, active: true, lastAccessed: Date.now(), favIconUrl: null },
      { id: 12, title: "VS Code - Settings Sync", url: "https://code.visualstudio.com/docs/editor/settings-sync", pinned: false, active: false, lastAccessed: Date.now() - 3600000, favIconUrl: null },
      { id: 13, title: "MDN - Array.prototype.map()", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map", pinned: false, active: false, lastAccessed: Date.now() - 7200000, favIconUrl: null },
      { id: 14, title: "npm - lodash", url: "https://www.npmjs.com/package/lodash", pinned: false, active: false, lastAccessed: Date.now() - 86400000, favIconUrl: null },
      { id: 15, title: "Google Docs - Meeting Notes", url: "https://docs.google.com/document/d/abc123", pinned: true, active: false, lastAccessed: Date.now(), favIconUrl: null },
      { id: 16, title: "Reddit - r/programming", url: "https://www.reddit.com/r/programming/", pinned: false, active: false, lastAccessed: Date.now() - 1800000, favIconUrl: null },
      { id: 17, title: "Hacker News", url: "https://news.ycombinator.com/", pinned: false, active: false, lastAccessed: Date.now() - 3600000, favIconUrl: null },
    ]
  },
  {
    id: 300, focused: false,
    tabs: [
      { id: 18, title: "Google Sheets - Budget", url: "https://docs.google.com/spreadsheets/d/xyz789", pinned: false, active: true, lastAccessed: Date.now(), favIconUrl: null },
      { id: 19, title: "Udemy - AI Course", url: "https://www.udemy.com/course/ai-fundamentals", pinned: false, active: false, lastAccessed: Date.now() - 172800000, favIconUrl: null },
      { id: 20, title: "Khan Academy - Algebra", url: "https://www.khanacademy.org/math/algebra", pinned: false, active: false, lastAccessed: Date.now() - 172800000, favIconUrl: null },
      { id: 21, title: "Coursera - Machine Learning", url: "https://www.coursera.org/learn/machine-learning", pinned: false, active: false, lastAccessed: Date.now() - 259200000, favIconUrl: null },
      { id: 22, title: "Wikipedia - Transformer (deep learning)", url: "https://en.wikipedia.org/wiki/Transformer_(deep_learning_architecture)", pinned: false, active: false, lastAccessed: Date.now() - 86400000, favIconUrl: null },
      { id: 23, title: "arXiv - Attention Is All You Need", url: "https://arxiv.org/abs/1706.03762", pinned: false, active: false, lastAccessed: Date.now() - 604800000, favIconUrl: null },
    ]
  },
  {
    id: 400, focused: false,
    tabs: [
      { id: 24, title: "Facebook", url: "https://www.facebook.com/", pinned: false, active: true, lastAccessed: Date.now() - 3600000, favIconUrl: null },
      { id: 25, title: "Instagram", url: "https://www.instagram.com/", pinned: false, active: false, lastAccessed: Date.now() - 7200000, favIconUrl: null },
      { id: 26, title: "WhatsApp Web", url: "https://web.whatsapp.com/", pinned: true, active: false, lastAccessed: Date.now(), favIconUrl: null },
      { id: 27, title: "LinkedIn - Feed", url: "https://www.linkedin.com/feed/", pinned: false, active: false, lastAccessed: Date.now() - 1800000, favIconUrl: null },
      { id: 28, title: "Amazon.com: Kitchen Gadgets", url: "https://www.amazon.com/kitchen-gadgets", pinned: false, active: false, lastAccessed: Date.now() - 86400000, favIconUrl: null },
    ]
  }
];


// ============================================================
// Replicate TabSurvey logic (copied to avoid module loading issues)
// ============================================================

function extractDomain(url) {
  try {
    if (!url || url.startsWith("about:") || url.startsWith("moz-extension:")) return "(internal)";
    return new URL(url).hostname.replace(/^www\./, "");
  } catch { return "(unknown)"; }
}

async function scanTabs() {
  const allWindows = await browser.windows.getAll({ populate: true });
  const windows = allWindows.map((win, wi) => ({
    windowId: win.id,
    windowIndex: wi + 1,
    focused: win.focused,
    tabs: win.tabs.map(tab => ({
      id: tab.id,
      windowId: win.id,
      windowIndex: wi + 1,
      title: tab.title || "(Untitled)",
      url: tab.url || "",
      domain: extractDomain(tab.url),
      pinned: tab.pinned,
      active: tab.active,
      lastAccessed: tab.lastAccessed || null,
      favIconUrl: tab.favIconUrl || null,
      category: null
    }))
  }));
  return { windows, allTabs: windows.flatMap(w => w.tabs) };
}


// ============================================================
// TESTS
// ============================================================

console.log("\n╔══════════════════════════════════════╗");
console.log("║    TabSweep Extension Mock Tests     ║");
console.log("╚══════════════════════════════════════╝\n");


console.log("▸ Tab scanning (mocked browser.windows)");

await test("Scans all 4 windows", async () => {
  const { windows } = await scanTabs();
  assertEqual(windows.length, 4);
});

await test("Scans all 28 tabs across windows", async () => {
  const { allTabs } = await scanTabs();
  assertEqual(allTabs.length, 28);
});

await test("Assigns correct window indices", async () => {
  const { windows } = await scanTabs();
  assertEqual(windows[0].windowIndex, 1);
  assertEqual(windows[3].windowIndex, 4);
});

await test("Extracts domains correctly from all tabs", async () => {
  const { allTabs } = await scanTabs();
  const youtubes = allTabs.filter(t => t.domain === "youtube.com");
  assertEqual(youtubes.length, 3, `Expected 3 YouTube tabs, got ${youtubes.length}`);
});

await test("Identifies internal tabs", async () => {
  const { allTabs } = await scanTabs();
  const internal = allTabs.filter(t => t.domain === "(internal)");
  assertEqual(internal.length, 1); // about:newtab
});

await test("Preserves pinned status", async () => {
  const { allTabs } = await scanTabs();
  const pinned = allTabs.filter(t => t.pinned);
  assertEqual(pinned.length, 3); // Gmail, Google Docs, WhatsApp
});

await test("Identifies duplicate URLs", async () => {
  const { allTabs } = await scanTabs();
  const urlCounts = {};
  allTabs.forEach(t => {
    if (!t.url.startsWith("about:")) {
      urlCounts[t.url] = (urlCounts[t.url] || 0) + 1;
    }
  });
  const dupes = Object.entries(urlCounts).filter(([_, c]) => c > 1);
  assertEqual(dupes.length, 1); // youtube.com/watch?v=cats
  assertEqual(dupes[0][1], 2);
});


console.log("\n▸ Tab closing (mocked browser.tabs)");

await test("Closes tabs by ID list", async () => {
  browser.tabs.removed = [];
  await browser.tabs.remove([1, 2, 10]);
  assertEqual(browser.tabs.removed.length, 3);
  assert(browser.tabs.removed.includes(1));
  assert(browser.tabs.removed.includes(10));
});

await test("Closes tabs by category filter", async () => {
  browser.tabs.removed = [];
  const { allTabs } = await scanTabs();

  // Simulate closing all YouTube tabs
  const mockCategories = { 1: "Video", 2: "Video", 10: "Video", 8: "Social Media", 24: "Social Media" };
  allTabs.forEach(t => { t.category = mockCategories[t.id] || "Other"; });

  const videoTabs = allTabs.filter(t => t.category === "Video");
  await browser.tabs.remove(videoTabs.map(t => t.id));

  assertEqual(browser.tabs.removed.length, 3);
});


console.log("\n▸ Storage (mocked browser.storage)");

await test("Stores and retrieves API key", async () => {
  await browser.storage.local.set({ claude_api_key: "sk-test-123" });
  const result = await browser.storage.local.get("claude_api_key");
  assertEqual(result.claude_api_key, "sk-test-123");
});

await test("Removes stored values", async () => {
  await browser.storage.local.set({ temp_key: "value" });
  await browser.storage.local.remove("temp_key");
  const result = await browser.storage.local.get("temp_key");
  assertEqual(result.temp_key, null);
});

await test("Retrieves multiple keys", async () => {
  await browser.storage.local.set({ a: "1", b: "2" });
  const result = await browser.storage.local.get(["a", "b", "c"]);
  assertEqual(result.a, "1");
  assertEqual(result.b, "2");
  assertEqual(result.c, null);
});


console.log("\n▸ Message flow simulation");

await test("Full scan → category → close flow", async () => {
  browser.tabs.removed = [];

  // Step 1: Scan
  const { allTabs } = await scanTabs();
  assert(allTabs.length === 28);

  // Step 2: Mock categorization
  allTabs.forEach(t => {
    if (t.domain === "youtube.com") t.category = "Video";
    else if (["facebook.com", "instagram.com", "x.com", "linkedin.com"].includes(t.domain)) t.category = "Social Media";
    else if (["github.com", "stackoverflow.com", "developer.mozilla.org", "npmjs.com", "code.visualstudio.com"].includes(t.domain)) t.category = "Dev Tools";
    else if (t.domain === "amazon.com") t.category = "Shopping";
    else t.category = "Other";
  });

  // Step 3: Simulate "close Social Media" action
  const socialTabs = allTabs.filter(t => t.category === "Social Media");
  assertEqual(socialTabs.length, 4); // x.com, facebook, instagram, linkedin

  // Step 4: Archive (mock — just verify row format)
  const rows = socialTabs.map(t => [
    t.title, t.url, t.category, `Window ${t.windowIndex}`, t.pinned ? "Yes" : "No", new Date().toISOString()
  ]);
  assertEqual(rows.length, 4);
  assertEqual(rows[0][2], "Social Media");

  // Step 5: Close
  await browser.tabs.remove(socialTabs.map(t => t.id));
  assertEqual(browser.tabs.removed.length, 4);

  // Step 6: Verify remaining tabs
  const remaining = allTabs.filter(t => !browser.tabs.removed.includes(t.id));
  assertEqual(remaining.length, 24);
});

await test("Handles edge case: closing 0 tabs", async () => {
  browser.tabs.removed = [];
  const { allTabs } = await scanTabs();
  const nonexistent = allTabs.filter(t => t.category === "Nonexistent Category");
  assertEqual(nonexistent.length, 0);
  // Should not crash
  await browser.tabs.remove(nonexistent.map(t => t.id));
  assertEqual(browser.tabs.removed.length, 0);
});


console.log("\n▸ Summary text generation");

await test("Generates readable Claude summary", async () => {
  const { windows, allTabs } = await scanTabs();

  // Quick stats
  const totalTabs = allTabs.length;
  const totalWindows = windows.length;
  const pinned = allTabs.filter(t => t.pinned).length;

  let summary = `TOTAL: ${totalTabs} tabs across ${totalWindows} windows\n`;
  summary += `Pinned: ${pinned}\n`;

  assert(summary.includes("28 tabs"), `Got: ${summary}`);
  assert(summary.includes("4 windows"));
  assert(summary.includes("Pinned: 3"));
  assert(summary.length > 30, "Summary should be non-trivial");
});


// ============================================================
// RESULTS
// ============================================================

console.log("\n══════════════════════════════════════");
console.log(`  Results: ${passed} passed, ${failed} failed`);
console.log("══════════════════════════════════════\n");

process.exit(failed > 0 ? 1 : 0);
