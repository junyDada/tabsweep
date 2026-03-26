#!/usr/bin/env node
// tests/test-integration.js — Tests against real APIs
// Run: CLAUDE_API_KEY=sk-ant-... GOOGLE_ACCESS_TOKEN=ya29... node test-integration.js

const CLAUDE_KEY = process.env.CLAUDE_API_KEY;
const GOOGLE_TOKEN = process.env.GOOGLE_ACCESS_TOKEN;

let passed = 0;
let failed = 0;
let skipped = 0;

async function test(name, fn, requires) {
  if (requires && !requires()) {
    skipped++;
    console.log(`  ⊘ ${name} (skipped — missing credentials)`);
    return;
  }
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

// ============================================================
// Claude API Tests
// ============================================================

console.log("\n╔══════════════════════════════════════╗");
console.log("║     TabSweep Integration Tests       ║");
console.log("╚══════════════════════════════════════╝\n");

console.log("▸ Claude API");

async function callClaude(messages, system, maxTokens = 512) {
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": CLAUDE_KEY,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: maxTokens,
      system,
      messages
    })
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(`API ${resp.status}: ${err.error?.message || "unknown"}`);
  }

  const data = await resp.json();
  return data.content.map(b => b.text || "").join("");
}

await test("Claude API responds to simple message", async () => {
  const result = await callClaude(
    [{ role: "user", content: "Say 'hello' and nothing else." }],
    "You are a test bot. Respond with exactly what's asked."
  );
  assert(result.toLowerCase().includes("hello"), `Expected 'hello', got: ${result}`);
}, () => CLAUDE_KEY);

await test("Claude categorizes tabs as JSON array", async () => {
  const system = `You are a tab organizer. Given tabs, assign categories. Respond ONLY with a JSON array: [{"index": N, "category": "Label"}]. No markdown, no explanation.`;
  const tabs = `0. "How to make pasta" — https://youtube.com/watch?v=abc
1. "React Hooks Guide" — https://reactjs.org/docs/hooks
2. "Amazon.com: Headphones" — https://amazon.com/dp/abc
3. "Gmail" — https://mail.google.com/mail`;

  const result = await callClaude(
    [{ role: "user", content: `Categorize:\n\n${tabs}` }],
    system
  );

  const cleaned = result.replace(/```json\s*|```/g, "").trim();
  const parsed = JSON.parse(cleaned);

  assert(Array.isArray(parsed), "Should return array");
  assert(parsed.length === 4, `Expected 4 items, got ${parsed.length}`);
  assert(parsed[0].category, "Each item should have category");
  assert(typeof parsed[0].index === "number", "Each item should have index");

  console.log(`    Categories: ${parsed.map(p => p.category).join(", ")}`);
}, () => CLAUDE_KEY);

await test("Claude chat produces action block", async () => {
  const system = `You are TabSweep. Current tabs:
TOTAL: 5 tabs across 1 window
FULL TAB LIST:
  [ID:1] YouTube video A
  [ID:2] YouTube video B
  [ID:3] Gmail inbox
  [ID:4] GitHub repo
  [ID:5] YouTube video C

When user asks to close tabs, respond with text AND a fenced block:
\`\`\`tabsweep_action
{"action": "close", "tab_ids": [...]}
\`\`\``;

  const result = await callClaude(
    [{ role: "user", content: "Close all YouTube tabs" }],
    system
  );

  const actionMatch = result.match(/```tabsweep_action\s*\n([\s\S]*?)\n```/);
  assert(actionMatch, "Should contain tabsweep_action block");

  const action = JSON.parse(actionMatch[1]);
  assert(action.action === "close", `Expected close action, got: ${action.action}`);
  assert(Array.isArray(action.tab_ids), "Should have tab_ids array");
  assert(action.tab_ids.length >= 2, `Expected ≥2 YouTube tabs, got ${action.tab_ids.length}`);

  console.log(`    Action: close tabs ${action.tab_ids.join(", ")}`);
}, () => CLAUDE_KEY);

await test("Claude handles 'done' command", async () => {
  const system = `You are TabSweep. If user says "done", respond with:
\`\`\`tabsweep_action
{"action": "done"}
\`\`\``;

  const result = await callClaude(
    [{ role: "user", content: "done" }],
    system
  );

  const actionMatch = result.match(/```tabsweep_action\s*\n([\s\S]*?)\n```/);
  assert(actionMatch, "Should contain done action");
  const action = JSON.parse(actionMatch[1]);
  assert(action.action === "done", "Action should be 'done'");
}, () => CLAUDE_KEY);


// ============================================================
// Google Sheets Tests
// ============================================================

console.log("\n▸ Google Sheets API");

async function sheetsRequest(url, method = "GET", body = null) {
  const resp = await fetch(url, {
    method,
    headers: {
      "Authorization": `Bearer ${GOOGLE_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: body ? JSON.stringify(body) : null
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(`Sheets ${resp.status}: ${err.error?.message || "unknown"}`);
  }

  return resp.json();
}

let testSheetId = null;

await test("Google token is valid", async () => {
  const resp = await fetch(
    `https://www.googleapis.com/oauth2/v1/tokeninfo?access_token=${GOOGLE_TOKEN}`
  );
  const data = await resp.json();
  assert(!data.error, `Token invalid: ${data.error_description || data.error}`);
  console.log(`    Scopes: ${data.scope}`);
}, () => GOOGLE_TOKEN);

await test("Create a new spreadsheet", async () => {
  const data = await sheetsRequest(
    "https://sheets.googleapis.com/v4/spreadsheets",
    "POST",
    {
      properties: { title: `TabSweep Test — ${new Date().toISOString()}` },
      sheets: [{ properties: { title: "Archived Tabs" } }]
    }
  );

  testSheetId = data.spreadsheetId;
  assert(testSheetId, "Should return spreadsheet ID");
  console.log(`    Sheet ID: ${testSheetId}`);
}, () => GOOGLE_TOKEN);

await test("Append header row", async () => {
  assert(testSheetId, "Need sheet from previous test");

  await sheetsRequest(
    `https://sheets.googleapis.com/v4/spreadsheets/${testSheetId}/values/A:F:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    "POST",
    { values: [["Title", "URL", "Category", "Window", "Pinned", "Archived At"]] }
  );
}, () => GOOGLE_TOKEN && testSheetId);

await test("Append tab data rows", async () => {
  assert(testSheetId, "Need sheet from previous test");

  const rows = [
    ["Test Video - YouTube", "https://youtube.com/watch?v=test", "Video", "Window 1", "No", new Date().toISOString()],
    ["React Docs", "https://react.dev/learn", "Dev Docs", "Window 2", "Yes", new Date().toISOString()],
    ["مقالات عربية", "https://example.com/arabic", "Reading", "Window 1", "No", new Date().toISOString()],
  ];

  const result = await sheetsRequest(
    `https://sheets.googleapis.com/v4/spreadsheets/${testSheetId}/values/A:F:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    "POST",
    { values: rows }
  );

  assert(result.updates, "Should confirm update");
  console.log(`    Rows appended: ${result.updates.updatedRows}`);
}, () => GOOGLE_TOKEN && testSheetId);

await test("Read back written data", async () => {
  assert(testSheetId, "Need sheet from previous test");

  const result = await sheetsRequest(
    `https://sheets.googleapis.com/v4/spreadsheets/${testSheetId}/values/A1:F10`
  );

  assert(result.values, "Should have values");
  assert(result.values.length === 4, `Expected 4 rows (1 header + 3 data), got ${result.values.length}`);
  assert(result.values[0][0] === "Title", "Header should be 'Title'");
  assert(result.values[1][0] === "Test Video - YouTube", "First data row title");
  assert(result.values[3][0] === "مقالات عربية", "Unicode row preserved");

  console.log(`    Read back ${result.values.length} rows successfully`);
}, () => GOOGLE_TOKEN && testSheetId);

// Cleanup
if (testSheetId) {
  console.log(`\n  ℹ Test sheet: https://docs.google.com/spreadsheets/d/${testSheetId}`);
  console.log(`    (Delete manually when done reviewing)`);
}


// ============================================================
// RESULTS
// ============================================================

console.log("\n══════════════════════════════════════");
console.log(`  Results: ${passed} passed, ${failed} failed, ${skipped} skipped`);
console.log("══════════════════════════════════════\n");

process.exit(failed > 0 ? 1 : 0);
