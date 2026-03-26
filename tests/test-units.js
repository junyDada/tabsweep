#!/usr/bin/env node
// tests/test-units.js — Pure logic tests, zero dependencies

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, error: err.message });
    console.log(`  ✗ ${name}`);
    console.log(`    → ${err.message}`);
  }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg || "Assertion failed");
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(msg || `Expected "${expected}", got "${actual}"`);
  }
}

function assertDeepEqual(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(msg || `Expected ${b}, got ${a}`);
}

// ============================================================
// Load the modules (we extract the pure functions manually
// since they're written for browser globals)
// ============================================================

// --- extractDomain ---
function extractDomain(url) {
  try {
    if (!url || url.startsWith("about:") || url.startsWith("moz-extension:")) {
      return "(internal)";
    }
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "(unknown)";
  }
}

// --- computeStats ---
function computeStats(windows, allTabs) {
  const totalTabs = allTabs.length;
  const totalWindows = windows.length;

  const domainCounts = {};
  allTabs.forEach(t => {
    const d = t.domain;
    domainCounts[d] = (domainCounts[d] || 0) + 1;
  });

  const topDomains = Object.entries(domainCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([domain, count]) => ({ domain, count }));

  const pinnedCount = allTabs.filter(t => t.pinned).length;

  const internalCount = allTabs.filter(t =>
    t.url.startsWith("about:") || t.url.startsWith("moz-extension:") || !t.url
  ).length;

  const urlCounts = {};
  allTabs.forEach(t => {
    if (t.url && !t.url.startsWith("about:")) {
      urlCounts[t.url] = (urlCounts[t.url] || 0) + 1;
    }
  });
  const duplicates = Object.entries(urlCounts)
    .filter(([_, c]) => c > 1)
    .map(([url, count]) => ({ url, count }));

  const tabsPerWindow = windows.map(w => ({
    windowIndex: w.windowIndex,
    count: w.tabs.length
  }));

  return {
    totalTabs, totalWindows, topDomains, pinnedCount,
    internalCount, duplicates, tabsPerWindow
  };
}

// --- Action block parser (from background.js) ---
function parseActionBlock(reply) {
  const actionMatch = reply.match(/```tabsweep_action\s*\n([\s\S]*?)\n```/);
  let action = null;
  let cleanReply = reply.replace(/```tabsweep_action\s*\n[\s\S]*?\n```/g, "").trim();

  if (actionMatch) {
    try {
      action = JSON.parse(actionMatch[1]);
    } catch { }
  }

  return { cleanReply, action };
}

// --- Sheets row formatter (from sheets-api.js) ---
function formatTabRow(tab) {
  return [
    tab.title,
    tab.url,
    tab.category || "Uncategorized",
    `Window ${tab.windowIndex}`,
    tab.pinned ? "Yes" : "No",
    new Date().toISOString()
  ];
}


// ============================================================
// TESTS
// ============================================================

console.log("\n╔══════════════════════════════════════╗");
console.log("║        TabSweep Unit Tests           ║");
console.log("╚══════════════════════════════════════╝\n");


// --- extractDomain ---
console.log("▸ extractDomain");

test("extracts plain domain", () => {
  assertEqual(extractDomain("https://youtube.com/watch?v=abc"), "youtube.com");
});

test("strips www prefix", () => {
  assertEqual(extractDomain("https://www.google.com/search?q=test"), "google.com");
});

test("handles subdomains", () => {
  assertEqual(extractDomain("https://docs.google.com/document/d/123"), "docs.google.com");
});

test("returns (internal) for about: URLs", () => {
  assertEqual(extractDomain("about:blank"), "(internal)");
  assertEqual(extractDomain("about:newtab"), "(internal)");
  assertEqual(extractDomain("about:preferences"), "(internal)");
});

test("returns (internal) for moz-extension: URLs", () => {
  assertEqual(extractDomain("moz-extension://abc-123/popup.html"), "(internal)");
});

test("returns (internal) for empty/null URL", () => {
  assertEqual(extractDomain(""), "(internal)");
  assertEqual(extractDomain(null), "(internal)");
  assertEqual(extractDomain(undefined), "(internal)");
});

test("returns (unknown) for garbage URLs", () => {
  assertEqual(extractDomain("not a url at all"), "(unknown)");
});

test("handles HTTP (non-HTTPS)", () => {
  assertEqual(extractDomain("http://example.com/page"), "example.com");
});

test("handles ports", () => {
  assertEqual(extractDomain("http://localhost:3000/app"), "localhost");
});

test("handles file:// protocol", () => {
  // file URLs have empty hostname
  const result = extractDomain("file:///home/user/doc.html");
  assert(result === "" || result === "(unknown)", `Got: ${result}`);
});


// --- computeStats ---
console.log("\n▸ computeStats");

const mockWindows = [
  {
    windowIndex: 1,
    tabs: [
      { id: 1, domain: "youtube.com", url: "https://youtube.com/a", pinned: false },
      { id: 2, domain: "youtube.com", url: "https://youtube.com/b", pinned: false },
      { id: 3, domain: "google.com", url: "https://google.com/search", pinned: true },
      { id: 4, domain: "(internal)", url: "about:newtab", pinned: false },
    ]
  },
  {
    windowIndex: 2,
    tabs: [
      { id: 5, domain: "github.com", url: "https://github.com/repo", pinned: false },
      { id: 6, domain: "youtube.com", url: "https://youtube.com/a", pinned: false }, // dupe of id:1
      { id: 7, domain: "stackoverflow.com", url: "https://stackoverflow.com/q/123", pinned: true },
    ]
  }
];

const mockAllTabs = mockWindows.flatMap(w => w.tabs);
const stats = computeStats(mockWindows, mockAllTabs);

test("counts total tabs", () => {
  assertEqual(stats.totalTabs, 7);
});

test("counts total windows", () => {
  assertEqual(stats.totalWindows, 2);
});

test("counts pinned tabs", () => {
  assertEqual(stats.pinnedCount, 2);
});

test("counts internal tabs", () => {
  assertEqual(stats.internalCount, 1);
});

test("finds duplicates", () => {
  assertEqual(stats.duplicates.length, 1);
  assertEqual(stats.duplicates[0].url, "https://youtube.com/a");
  assertEqual(stats.duplicates[0].count, 2);
});

test("top domains sorted by frequency", () => {
  assertEqual(stats.topDomains[0].domain, "youtube.com");
  assertEqual(stats.topDomains[0].count, 3);
});

test("tabs per window is correct", () => {
  assertEqual(stats.tabsPerWindow[0].count, 4);
  assertEqual(stats.tabsPerWindow[1].count, 3);
});

test("handles empty input", () => {
  const emptyStats = computeStats([], []);
  assertEqual(emptyStats.totalTabs, 0);
  assertEqual(emptyStats.totalWindows, 0);
  assertEqual(emptyStats.duplicates.length, 0);
});

test("handles single tab", () => {
  const single = computeStats(
    [{ windowIndex: 1, tabs: [{ id: 1, domain: "x.com", url: "https://x.com", pinned: false }] }],
    [{ id: 1, domain: "x.com", url: "https://x.com", pinned: false }]
  );
  assertEqual(single.totalTabs, 1);
  assertEqual(single.duplicates.length, 0);
});


// --- Action block parser ---
console.log("\n▸ Action block parser");

test("parses close action with tab IDs", () => {
  const reply = `Sure, I'll close those YouTube tabs.\n\n\`\`\`tabsweep_action\n{"action": "close", "tab_ids": [1, 2, 6]}\n\`\`\``;
  const { cleanReply, action } = parseActionBlock(reply);
  assertEqual(action.action, "close");
  assertDeepEqual(action.tab_ids, [1, 2, 6]);
  assert(!cleanReply.includes("tabsweep_action"), "Should strip action block");
  assert(cleanReply.includes("YouTube"), "Should keep conversational text");
});

test("parses close_category action", () => {
  const reply = `Sweeping Social Media.\n\n\`\`\`tabsweep_action\n{"action": "close_category", "category": "Social Media"}\n\`\`\``;
  const { action } = parseActionBlock(reply);
  assertEqual(action.action, "close_category");
  assertEqual(action.category, "Social Media");
});

test("parses done action", () => {
  const reply = `All done! Your tabs are clean.\n\n\`\`\`tabsweep_action\n{"action": "done"}\n\`\`\``;
  const { action } = parseActionBlock(reply);
  assertEqual(action.action, "done");
});

test("returns null action when no block present", () => {
  const reply = "I think you should keep those tabs open.";
  const { cleanReply, action } = parseActionBlock(reply);
  assertEqual(action, null);
  assertEqual(cleanReply, reply);
});

test("handles malformed JSON in action block", () => {
  const reply = `Here.\n\n\`\`\`tabsweep_action\n{broken json\n\`\`\``;
  const { action } = parseActionBlock(reply);
  assertEqual(action, null);
});

test("strips action block but preserves surrounding text", () => {
  const reply = `Before text.\n\n\`\`\`tabsweep_action\n{"action": "done"}\n\`\`\`\n\nAfter text.`;
  const { cleanReply } = parseActionBlock(reply);
  assert(cleanReply.includes("Before text"), "Should keep before");
  assert(cleanReply.includes("After text"), "Should keep after");
});


// --- Row formatter ---
console.log("\n▸ Sheet row formatter");

test("formats a full tab row", () => {
  const tab = {
    title: "My Video - YouTube",
    url: "https://youtube.com/watch?v=abc",
    category: "Video",
    windowIndex: 2,
    pinned: false
  };
  const row = formatTabRow(tab);
  assertEqual(row[0], "My Video - YouTube");
  assertEqual(row[1], "https://youtube.com/watch?v=abc");
  assertEqual(row[2], "Video");
  assertEqual(row[3], "Window 2");
  assertEqual(row[4], "No");
  assert(row[5].includes("T"), "Should be ISO timestamp");
});

test("defaults category to Uncategorized", () => {
  const row = formatTabRow({ title: "x", url: "y", category: null, windowIndex: 1, pinned: false });
  assertEqual(row[2], "Uncategorized");
});

test("marks pinned tabs as Yes", () => {
  const row = formatTabRow({ title: "x", url: "y", category: "z", windowIndex: 1, pinned: true });
  assertEqual(row[4], "Yes");
});


// --- Edge cases ---
console.log("\n▸ Edge cases");

test("handles tab with extremely long title", () => {
  const longTitle = "A".repeat(500);
  const row = formatTabRow({ title: longTitle, url: "https://x.com", category: "Test", windowIndex: 1, pinned: false });
  assertEqual(row[0].length, 500);
});

test("handles tab with unicode in title", () => {
  const row = formatTabRow({
    title: "مقالات عربية — 日本語テスト",
    url: "https://example.com",
    category: "Reading",
    windowIndex: 1,
    pinned: false
  });
  assertEqual(row[0], "مقالات عربية — 日本語テスト");
});

test("handles URL with query params and fragments", () => {
  const domain = extractDomain("https://google.com/search?q=test&lang=en#results");
  assertEqual(domain, "google.com");
});

test("handles data: URLs", () => {
  const domain = extractDomain("data:text/html,<h1>hi</h1>");
  // data: URLs don't have hostnames
  assert(domain === "(unknown)" || domain === "", `Got: ${domain}`);
});


// ============================================================
// RESULTS
// ============================================================

console.log("\n══════════════════════════════════════");
console.log(`  Results: ${passed} passed, ${failed} failed`);
console.log("══════════════════════════════════════");

if (failures.length > 0) {
  console.log("\n  Failed tests:");
  failures.forEach(f => console.log(`    ✗ ${f.name}: ${f.error}`));
}

console.log("");
process.exit(failed > 0 ? 1 : 0);
