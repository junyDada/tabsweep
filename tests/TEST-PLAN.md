# TabSweep — Test Plan

## Testing Layers

There are 4 layers to test, each requiring a different approach:

### Layer 1: Unit Tests (run anywhere — Node.js)
Logic that doesn't depend on browser APIs:
- `TabSurvey.extractDomain()` — URL parsing
- `TabSurvey.computeStats()` — stats computation from mock data
- `TabSurvey.buildSummaryForClaude()` — text formatting
- Claude response parsing (action block extraction)
- Sheets row formatting

### Layer 2: Integration Tests (require API keys)
- Claude API categorization with real tabs
- Claude chat with real conversation flow
- Google Sheets creation and row appending
- Google OAuth token refresh

### Layer 3: Extension Tests (require Firefox)
- `browser.tabs` scanning across multiple windows
- `browser.identity` OAuth flow
- Message passing between popup ↔ background
- Tab closing behavior
- Popup UI rendering and interaction

### Layer 4: End-to-End (manual, in Firefox)
- Full workflow: open extension → scan → chat → archive → close
- Edge cases: pinned tabs, about: pages, 100+ tabs, single-tab windows

---

## How to Run

```bash
# Layer 1 — Unit tests (no setup needed)
cd tabsweep/tests
node test-units.js

# Layer 2 — Integration tests (needs .env with API keys)
# Create tests/.env with:
#   CLAUDE_API_KEY=sk-ant-...
#   GOOGLE_ACCESS_TOKEN=ya29...
node test-integration.js

# Layer 3 — Extension mock tests (simulates browser APIs)
node test-extension-mock.js

# Layer 4 — Manual in Firefox
# See checklist at bottom of this file
```

---

## Manual E2E Checklist

- [ ] Load extension in about:debugging
- [ ] Open 3+ windows with various tabs (mix of YouTube, Google, news, docs)
- [ ] Click extension icon — dashboard loads with correct counts
- [ ] Categories appear and look reasonable
- [ ] Domain list matches what you see
- [ ] Duplicate count is correct
- [ ] Chat input is focused
- [ ] Type "close all YouTube tabs" — Claude responds with action
- [ ] Tabs are archived to Google Sheets (check the sheet link)
- [ ] Sheet has correct columns: Title, URL, Category, Window, Pinned, Archived At
- [ ] Tabs actually close in Firefox
- [ ] Re-scan shows updated counts
- [ ] Type "done" — session ends gracefully
- [ ] Pinned tabs: verify they're flagged but still closable if requested
- [ ] about: tabs: verify they appear as "Browser Internal" category
- [ ] Single-tab window: verify extension doesn't crash when closing last tab
