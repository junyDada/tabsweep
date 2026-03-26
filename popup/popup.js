// popup/popup.js — Main UI controller

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const BAR_COLORS = [
  "#d4915e", "#7ec89b", "#7ba4d4", "#a68bd4",
  "#d47272", "#d4c872", "#72b8d4", "#d472a6",
  "#8fd472", "#72d4bf"
];

let surveyData = null;
let pendingAction = null;

// ===== INIT =====
document.addEventListener("DOMContentLoaded", async () => {
  try {
    const status = await browser.runtime.sendMessage({ type: "get_status" });

    if (!status || !status.claude || !status.google) {
      showPanel("settings-panel");
      // Restore all saved fields from storage
      await restoreSettings();
    } else {
      showPanel("main-panel");
      startScan();
    }
  } catch (err) {
    console.error("Init error:", err);
    showPanel("settings-panel");
    await restoreSettings();
  }

  bindEvents();
});

// Restore saved field values so the popup survives being closed/reopened
async function restoreSettings() {
  try {
    const stored = await browser.storage.local.get([
      "claude_api_key", "google_client_id", "google_client_secret",
      "setup_awaiting_code"
    ]);
    if (stored.claude_api_key) $("#claude-key-input").value = "••••••••••";
    if (stored.google_client_id) $("#google-client-id").value = stored.google_client_id;
    if (stored.google_client_secret) $("#google-client-secret").value = "••••••••••";

    // If we were waiting for the user to paste a Google auth code, show that step
    if (stored.setup_awaiting_code) {
      $("#code-step").classList.remove("hidden");
      showStatus("Paste the code from the Google tab below ↓", "success");
    }
  } catch (e) {
    console.warn("Could not restore settings:", e);
  }
}

// Auto-save a field to storage on every input event
function autosave(inputId, storageKey) {
  const el = $(inputId);
  el.addEventListener("input", () => {
    const val = el.value.trim();
    if (val && !val.startsWith("••")) {
      browser.storage.local.set({ [storageKey]: val });
    }
  });
}

function showPanel(id) {
  // Hide the loading fallback
  const fallback = $("#js-fallback");
  if (fallback) fallback.style.display = "none";

  $$("#settings-panel, #main-panel").forEach(p => p.classList.add("hidden"));
  $(`#${id}`).classList.remove("hidden");
}

// ===== EVENT BINDING =====
function bindEvents() {
  // Auto-save fields as user types (survives popup close/reopen)
  autosave("#claude-key-input", "claude_api_key");
  autosave("#google-client-id", "google_client_id");
  autosave("#google-client-secret", "google_client_secret");

  // Settings
  $("#toggle-key-vis").addEventListener("click", () => {
    const inp = $("#claude-key-input");
    inp.type = inp.type === "password" ? "text" : "password";
  });

  $("#save-settings-btn").addEventListener("click", saveSettings);
  $("#submit-code-btn").addEventListener("click", submitGoogleCode);

  // Main panel
  $("#settings-btn").addEventListener("click", () => showPanel("settings-panel"));
  $("#rescan-btn").addEventListener("click", startScan);

  // Chat
  $("#send-btn").addEventListener("click", sendChat);
  $("#chat-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
  });
}

// ===== SETTINGS =====
async function saveSettings() {
  const statusEl = $("#settings-status");
  statusEl.classList.remove("hidden", "error", "success");

  try {
    // Read from inputs, falling back to already-stored values for masked fields
    let claudeKey = $("#claude-key-input").value;
    let googleClientId = $("#google-client-id").value.trim();
    let googleClientSecret = $("#google-client-secret").value.trim();

    // If showing masked value, pull real value from storage
    const stored = await browser.storage.local.get([
      "claude_api_key", "google_client_id", "google_client_secret"
    ]);
    if (claudeKey.startsWith("••") && stored.claude_api_key) claudeKey = stored.claude_api_key;
    if (googleClientSecret.startsWith("••") && stored.google_client_secret) googleClientSecret = stored.google_client_secret;
    if (!googleClientId && stored.google_client_id) googleClientId = stored.google_client_id;

    if (!claudeKey || claudeKey.startsWith("••")) {
      showStatus("Please enter your Claude API key", "error");
      return;
    }

    if (googleClientId && !googleClientSecret) {
      showStatus("Client Secret is required along with Client ID", "error");
      return;
    }

    if (!googleClientId) {
      showStatus("Please enter the Google Client ID", "error");
      return;
    }

    if (!googleClientSecret || googleClientSecret.startsWith("••")) {
      showStatus("Please enter the Google Client Secret (clear the field and re-paste)", "error");
      return;
    }

    // Save all keys via background
    await browser.runtime.sendMessage({
      type: "save_settings",
      claudeKey,
      googleClientId,
      googleClientSecret
    });

    showStatus("Opening Google sign-in in a new tab...", "success");
    const result = await browser.runtime.sendMessage({ type: "google_start_login" });

    if (!result || !result.success) {
      showStatus("Failed to open Google sign-in: " + (result?.error || "unknown error"), "error");
      return;
    }

    // Mark that we're awaiting a code (survives popup close)
    await browser.storage.local.set({ setup_awaiting_code: true });
    // Show the code paste step
    $("#code-step").classList.remove("hidden");
    showStatus("Authorize in the Google tab, then paste the code below ↓", "success");

  } catch (err) {
    showStatus("Error: " + err.message, "error");
    console.error("saveSettings error:", err);
  }
}

async function submitGoogleCode() {
  try {
    const code = $("#google-auth-code").value.trim();
    if (!code) {
      showStatus("Please paste the authorization code from Google", "error");
      return;
    }

    showStatus("Exchanging code for tokens...", "success");

    const result = await browser.runtime.sendMessage({
      type: "google_exchange_code",
      code
    });

    if (!result || !result.success) {
      showStatus("Failed: " + (result?.error || "unknown error"), "error");
      return;
    }

    // Clear the awaiting flag
    await browser.storage.local.remove("setup_awaiting_code");

    showStatus("Connected! Starting scan...", "success");
    setTimeout(() => {
      showPanel("main-panel");
      startScan();
    }, 600);
  } catch (err) {
    showStatus("Error: " + err.message, "error");
    console.error("submitGoogleCode error:", err);
  }
}

function showStatus(msg, type) {
  const el = $("#settings-status");
  el.textContent = msg;
  el.className = `status-msg ${type}`;
  el.classList.remove("hidden");
}

// ===== TAB SCANNING =====
async function startScan() {
  // Show loading
  $("#loading-survey").classList.remove("hidden");
  $("#survey-dashboard").classList.add("hidden");
  $("#chat-section").classList.add("hidden");
  $("#chat-divider").classList.add("hidden");
  $("#chat-messages").innerHTML = "";

  const result = await browser.runtime.sendMessage({ type: "scan_tabs" });

  $("#loading-survey").classList.add("hidden");

  if (!result.success) {
    $("#survey-dashboard").classList.remove("hidden");
    $("#survey-dashboard").innerHTML = `<p style="color:var(--red);text-align:center;padding:20px;">Scan failed: ${result.error}</p>`;
    return;
  }

  surveyData = result.survey;
  renderDashboard(result.survey);

  // Show chat
  setTimeout(() => {
    $("#chat-divider").classList.remove("hidden");
    $("#chat-section").classList.remove("hidden");
    addMessage("assistant", `I've scanned ${surveyData.stats.totalTabs} tabs across ${surveyData.stats.totalWindows} windows. What would you like to sweep? You can say things like "close all Social Media tabs" or "get rid of duplicates" or ask me what I'd recommend.`);
    $("#chat-input").focus();
  }, 300);
}

// ===== DASHBOARD RENDERING =====
function renderDashboard(survey) {
  const s = survey.stats;

  $("#stat-total").textContent = s.totalTabs;
  $("#stat-windows").textContent = s.totalWindows;
  $("#stat-dupes").textContent = s.duplicates.length;
  $("#stat-pinned").textContent = s.pinnedCount;

  // Category bars
  const catContainer = $("#category-bars");
  catContainer.innerHTML = "";

  if (s.categories && s.categories.length > 0) {
    const maxCount = s.categories[0].count;
    s.categories.forEach((c, i) => {
      const pct = Math.max(8, (c.count / maxCount) * 100);
      const color = BAR_COLORS[i % BAR_COLORS.length];

      const row = document.createElement("div");
      row.className = "cat-bar-row";
      row.innerHTML = `
        <span class="cat-label" title="${c.category}">${c.category}</span>
        <div class="cat-bar-track">
          <div class="cat-bar-fill" style="width:${pct}%;background:${color};"></div>
        </div>
        <span class="cat-count">${c.count}</span>
      `;
      catContainer.appendChild(row);
    });
    $("#categories-section").classList.remove("hidden");
  } else {
    $("#categories-section").classList.add("hidden");
  }

  // Domain list
  const domContainer = $("#domain-list");
  domContainer.innerHTML = "";
  s.topDomains.slice(0, 6).forEach(d => {
    const row = document.createElement("div");
    row.className = "domain-row";
    row.innerHTML = `
      <span class="domain-name">${d.domain}</span>
      <span class="domain-count">${d.count}</span>
    `;
    domContainer.appendChild(row);
  });

  $("#survey-dashboard").classList.remove("hidden");
}

// ===== CHAT =====
function addMessage(role, text) {
  const container = $("#chat-messages");
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.textContent = text;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

function addSystemMessage(text, isError = false) {
  const container = $("#chat-messages");
  const div = document.createElement("div");
  div.className = `msg system${isError ? " error-msg" : ""}`;
  div.innerHTML = text;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

function showTyping() {
  const container = $("#chat-messages");
  const div = document.createElement("div");
  div.className = "typing-indicator";
  div.id = "typing";
  div.innerHTML = "<span></span><span></span><span></span>";
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

function hideTyping() {
  const el = $("#typing");
  if (el) el.remove();
}

async function sendChat() {
  const input = $("#chat-input");
  const text = input.value.trim();
  if (!text) return;

  input.value = "";
  addMessage("user", text);
  showTyping();

  const result = await browser.runtime.sendMessage({ type: "chat", message: text });
  hideTyping();

  if (!result.success) {
    addSystemMessage("Error: " + result.error, true);
    return;
  }

  addMessage("assistant", result.reply);

  // Handle action
  if (result.action) {
    await handleAction(result.action);
  }
}

async function handleAction(action) {
  if (action.action === "done") {
    addSystemMessage("Session complete. Reopen TabSweep anytime to scan again.");
    return;
  }

  if (action.action === "close" || action.action === "close_category") {
    addSystemMessage("Archiving to Google Sheets and closing tabs...");

    const result = await browser.runtime.sendMessage({
      type: "execute_action",
      action
    });

    if (!result.success) {
      addSystemMessage("Failed: " + result.error, true);
      return;
    }

    const link = `<a class="sheet-link" href="${result.sheetUrl}" target="_blank">View Sheet</a>`;
    addSystemMessage(
      `✓ Archived ${result.archived} tab${result.archived !== 1 ? "s" : ""} → ${link}<br>` +
      `✓ Closed ${result.closed} tab${result.closed !== 1 ? "s" : ""}`
    );

    showToast(`${result.closed} tabs swept!`);
  }
}

function showToast(text) {
  const toast = $("#action-toast");
  toast.textContent = text;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 3000);
}
