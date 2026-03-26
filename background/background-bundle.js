// lib/config.js — Manages stored credentials (Claude API key, Google OAuth token)
var Config = {
  GOOGLE_SCOPES: "https://www.googleapis.com/auth/spreadsheets",
  GOOGLE_CLIENT_ID: "", // Set by user in settings

  async get(key) {
    const result = await browser.storage.local.get(key);
    return result[key] || null;
  },

  async set(key, value) {
    await browser.storage.local.set({ [key]: value });
  },

  async remove(key) {
    await browser.storage.local.remove(key);
  },

  async getClaudeKey() {
    return this.get("claude_api_key");
  },

  async setClaudeKey(key) {
    return this.set("claude_api_key", key);
  },

  async getGoogleToken() {
    return this.get("google_access_token");
  },

  async setGoogleToken(token) {
    return this.set("google_access_token", token);
  },

  async getGoogleRefreshToken() {
    return this.get("google_refresh_token");
  },

  async setGoogleRefreshToken(token) {
    return this.set("google_refresh_token", token);
  },

  async getGoogleClientId() {
    return this.get("google_client_id");
  },

  async setGoogleClientId(id) {
    return this.set("google_client_id", id);
  },

  async getGoogleClientSecret() {
    return this.get("google_client_secret");
  },

  async setGoogleClientSecret(secret) {
    return this.set("google_client_secret", secret);
  },

  async getSheetId() {
    return this.get("sheet_id");
  },

  async setSheetId(id) {
    return this.set("sheet_id", id);
  },

  async isConfigured() {
    const claude = await this.getClaudeKey();
    const gToken = await this.getGoogleToken();
    return { claude: !!claude, google: !!gToken };
  }
};

// lib/google-auth.js — Google OAuth2 for Firefox extensions
//
// Google rejects moz-extension:// and .allizom.org redirect URIs.
// Solution: Use Desktop app type in Google Cloud Console, which allows
// a manual copy-paste auth code flow.
//
// Flow:
// 1. Extension opens Google auth page in a new tab
// 2. User authorizes → Google shows a code on screen
// 3. User copies the code and pastes it into the extension
// 4. Extension exchanges the code for access + refresh tokens

var GoogleAuth = {

  // Step 1: Open Google auth page in a new tab
  async startLogin() {
    const clientId = await Config.getGoogleClientId();
    if (!clientId) throw new Error("Google Client ID not set");

    // Use the special redirect for desktop/native apps
    const redirectUri = "urn:ietf:wg:oauth:2.0:oob";

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: Config.GOOGLE_SCOPES,
      access_type: "offline",
      prompt: "consent"
    });

    const authURL = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;

    // Open in a new tab for the user
    await browser.tabs.create({ url: authURL });

    return { success: true };
  },

  // Step 2: Exchange the code the user pasted for tokens
  async exchangeCode(code) {
    try {
      const clientId = await Config.getGoogleClientId();
      const clientSecret = await Config.getGoogleClientSecret();
      const redirectUri = "urn:ietf:wg:oauth:2.0:oob";

      const tokenResp = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code: code.trim(),
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code"
        })
      });

      const tokens = await tokenResp.json();

      if (tokens.error) {
        throw new Error(tokens.error_description || tokens.error);
      }

      await Config.setGoogleToken(tokens.access_token);
      if (tokens.refresh_token) {
        await Config.setGoogleRefreshToken(tokens.refresh_token);
      }

      return { success: true };
    } catch (err) {
      console.error("Token exchange error:", err);
      return { success: false, error: err.message };
    }
  },

  async refreshAccessToken() {
    try {
      const refreshToken = await Config.getGoogleRefreshToken();
      const clientId = await Config.getGoogleClientId();
      const clientSecret = await Config.getGoogleClientSecret();

      if (!refreshToken) throw new Error("No refresh token stored");

      const resp = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          refresh_token: refreshToken,
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "refresh_token"
        })
      });

      const data = await resp.json();
      if (data.error) throw new Error(data.error_description || data.error);

      await Config.setGoogleToken(data.access_token);
      return data.access_token;
    } catch (err) {
      console.error("Token refresh failed:", err);
      return null;
    }
  },

  async getValidToken() {
    let token = await Config.getGoogleToken();
    if (!token) return null;

    try {
      const test = await fetch("https://www.googleapis.com/oauth2/v1/tokeninfo?access_token=" + token);
      if (test.ok) return token;
    } catch {}

    return this.refreshAccessToken();
  },

  async logout() {
    await Config.remove("google_access_token");
    await Config.remove("google_refresh_token");
  }
};

// lib/claude-api.js — Claude API wrapper for tab categorization + chat
var ClaudeAPI = {

  async call(messages, systemPrompt, maxTokens = 1024) {
    const apiKey = await Config.getClaudeKey();
    if (!apiKey) throw new Error("Claude API key not configured");

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true"
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: maxTokens,
        system: systemPrompt,
        messages
      })
    });

    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error?.message || `API error ${resp.status}`);
    }

    const data = await resp.json();
    return data.content.map(b => b.text || "").join("");
  },

  async categorizeTabs(tabs) {
    const systemPrompt = `You are a tab organizer. Given a list of browser tabs (title + URL), assign each a short category label. Categories should be concise and descriptive (e.g., "Social Media", "Dev Docs", "Shopping", "News", "Email", "Video", "Research", "Work Tools", "Finance", "Reading").

Respond with ONLY a JSON array where each element is: {"index": <number>, "category": "<label>"}
No explanation, no markdown fences, just the JSON array.`;

    const tabList = tabs.map((t, i) =>
      `${i}. "${t.title}" — ${t.url}`
    ).join("\n");

    const result = await this.call(
      [{ role: "user", content: `Categorize these tabs:\n\n${tabList}` }],
      systemPrompt,
      2048
    );

    try {
      const cleaned = result.replace(/```json\s*|```/g, "").trim();
      return JSON.parse(cleaned);
    } catch {
      console.error("Failed to parse categories:", result);
      return tabs.map((_, i) => ({ index: i, category: "Uncategorized" }));
    }
  },

  async chat(conversationHistory, tabSummary) {
    const systemPrompt = `You are TabSweep, a friendly and efficient browser tab assistant inside a Firefox extension. The user has opened the extension and you've already surveyed their tabs.

Here is the current tab survey data:
${tabSummary}

Your job:
1. You've already shown the user a visual summary. Now help them decide which tabs to close.
2. Ask pointed, specific questions based on what you see (e.g., "You have 12 YouTube tabs — want to archive and close all of them?", "There are 5 tabs from last week's research on X — keep or sweep?")
3. When the user confirms which tabs to close, respond with a JSON block at the END of your message, fenced like:
\`\`\`tabsweep_action
{"action": "close", "tab_ids": [1, 5, 12, ...]}
\`\`\`
4. You can also suggest: "archive_all_category" action:
\`\`\`tabsweep_action
{"action": "close_category", "category": "Social Media"}
\`\`\`
5. Be conversational but efficient. Don't ramble. Use the stats you have.
6. If the user says "done" or "that's all", respond with:
\`\`\`tabsweep_action
{"action": "done"}
\`\`\`

Never fabricate tab data. Only reference tabs that exist in the survey.`;

    return this.call(conversationHistory, systemPrompt, 1024);
  }
};

// lib/tab-survey.js — Scans all Firefox windows + tabs, builds structured data
var TabSurvey = {

  async scan() {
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
        domain: TabSurvey.extractDomain(tab.url),
        pinned: tab.pinned,
        active: tab.active,
        lastAccessed: tab.lastAccessed || null,
        favIconUrl: tab.favIconUrl || null,
        category: null // Will be filled by Claude
      }))
    }));

    const allTabs = windows.flatMap(w => w.tabs);

    return {
      windows,
      allTabs,
      stats: this.computeStats(windows, allTabs)
    };
  },

  extractDomain(url) {
    try {
      if (!url || url.startsWith("about:") || url.startsWith("moz-extension:")) {
        return "(internal)";
      }
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "(unknown)";
    }
  },

  computeStats(windows, allTabs) {
    const totalTabs = allTabs.length;
    const totalWindows = windows.length;

    // Domain frequency
    const domainCounts = {};
    allTabs.forEach(t => {
      const d = t.domain;
      domainCounts[d] = (domainCounts[d] || 0) + 1;
    });

    const topDomains = Object.entries(domainCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([domain, count]) => ({ domain, count }));

    // Pinned count
    const pinnedCount = allTabs.filter(t => t.pinned).length;

    // Internal/blank tabs
    const internalCount = allTabs.filter(t =>
      t.url.startsWith("about:") || t.url.startsWith("moz-extension:") || !t.url
    ).length;

    // Duplicate URLs
    const urlCounts = {};
    allTabs.forEach(t => {
      if (t.url && !t.url.startsWith("about:")) {
        urlCounts[t.url] = (urlCounts[t.url] || 0) + 1;
      }
    });
    const duplicates = Object.entries(urlCounts)
      .filter(([_, c]) => c > 1)
      .map(([url, count]) => ({ url, count }));

    // Tabs per window
    const tabsPerWindow = windows.map(w => ({
      windowIndex: w.windowIndex,
      count: w.tabs.length
    }));

    return {
      totalTabs,
      totalWindows,
      topDomains,
      pinnedCount,
      internalCount,
      duplicates,
      tabsPerWindow
    };
  },

  // Rule-based domain → category mapping (no API needed)
  categorizeByDomain(domain, title) {
    const d = domain.toLowerCase();
    const t = (title || "").toLowerCase();

    // Video & Streaming
    if (["youtube.com", "vimeo.com", "twitch.tv", "dailymotion.com", "netflix.com", "disneyplus.com", "hulu.com", "primevideo.com", "hbomax.com", "crunchyroll.com", "spotify.com", "music.youtube.com", "soundcloud.com"].some(s => d.includes(s))) return "Video & Streaming";

    // Social Media
    if (["facebook.com", "instagram.com", "x.com", "twitter.com", "linkedin.com", "reddit.com", "tiktok.com", "snapchat.com", "threads.net", "mastodon.social", "bsky.app", "pinterest.com", "tumblr.com"].some(s => d.includes(s))) return "Social Media";

    // Messaging
    if (["whatsapp.com", "web.whatsapp.com", "telegram.org", "web.telegram.org", "discord.com", "slack.com", "messenger.com", "signal.org", "teams.microsoft.com"].some(s => d.includes(s))) return "Messaging";

    // Email
    if (["mail.google.com", "outlook.live.com", "outlook.office.com", "mail.yahoo.com", "protonmail.com", "proton.me", "fastmail.com", "zoho.com/mail"].some(s => d.includes(s))) return "Email";
    if (d.includes("mail") || t.includes("inbox")) return "Email";

    // Dev & Code
    if (["github.com", "gitlab.com", "bitbucket.org", "stackoverflow.com", "stackexchange.com", "developer.mozilla.org", "npmjs.com", "pypi.org", "crates.io", "codepen.io", "codesandbox.io", "replit.com", "jsfiddle.net", "code.visualstudio.com", "vercel.com", "netlify.com", "heroku.com", "docker.com", "hub.docker.com", "aws.amazon.com", "cloud.google.com", "azure.microsoft.com", "console.anthropic.com", "platform.openai.com"].some(s => d.includes(s))) return "Dev & Code";
    if (t.match(/\b(api|sdk|docs|documentation|reference|tutorial|github|react|python|javascript|node|npm|git|deploy|docker|kubernetes)\b/i)) return "Dev & Code";

    // Job Boards & Careers
    if (["linkedin.com/jobs", "indeed.com", "glassdoor.com", "greenhouse.io", "lever.co", "workday.com", "jobs.lever.co", "boards.greenhouse.io", "angel.co", "wellfound.com", "ziprecruiter.com", "monster.com", "dice.com", "hired.com", "simplyhired.com", "careerbuilder.com", "remoteok.com", "weworkremotely.com", "flexjobs.com", "unjobs.org", "devex.com", "idealist.org", "rozee.pk", "mustakbil.com", "bayrozgar.com"].some(s => d.includes(s))) return "Job Boards";
    if (t.match(/\b(job|career|hiring|apply|application|resume|position|vacancy|recruit|openings?)\b/i)) return "Job Boards";

    // Google Workspace
    if (d === "docs.google.com") {
      if (t.includes("spreadsheet") || t.includes("sheet")) return "Spreadsheets";
      if (t.includes("presentation") || t.includes("slides")) return "Presentations";
      return "Documents";
    }
    if (d === "drive.google.com") return "Cloud Storage";
    if (d === "calendar.google.com" || d === "outlook.office.com/calendar") return "Calendar";
    if (d === "meet.google.com" || d === "zoom.us" || d.includes("zoom.us")) return "Video Calls";

    // Shopping
    if (["amazon.com", "amazon.co.uk", "amazon.de", "ebay.com", "walmart.com", "target.com", "etsy.com", "aliexpress.com", "shopify.com", "flipkart.com", "daraz.pk", "alibaba.com"].some(s => d.includes(s))) return "Shopping";
    if (t.match(/\b(cart|checkout|order|buy|shop|price|deal|discount|coupon)\b/i)) return "Shopping";

    // News & Media
    if (["news.google.com", "cnn.com", "bbc.com", "bbc.co.uk", "reuters.com", "apnews.com", "nytimes.com", "washingtonpost.com", "theguardian.com", "aljazeera.com", "dawn.com", "geo.tv", "express.pk", "thenews.com.pk", "ary.news", "news.ycombinator.com", "techcrunch.com", "theverge.com", "arstechnica.com", "wired.com", "engadget.com", "gizmodo.com", "mashable.com"].some(s => d.includes(s))) return "News & Media";
    if (d.includes("news") || t.match(/\b(breaking|headline|report|latest)\b/i)) return "News & Media";

    // Education & Learning
    if (["coursera.org", "udemy.com", "edx.org", "khanacademy.org", "skilljar.com", "udacity.com", "pluralsight.com", "codecademy.com", "freecodecamp.org", "brilliant.org", "duolingo.com", "quizlet.com", "scholar.google.com", "jstor.org", "researchgate.net", "academia.edu", "arxiv.org", "sciencedirect.com", "springer.com", "wiley.com", "ieee.org", "pubmed.ncbi.nlm.nih.gov"].some(s => d.includes(s))) return "Education & Learning";
    if (t.match(/\b(course|lecture|lesson|tutorial|learn|study|certificate|mooc|syllabus)\b/i)) return "Education & Learning";

    // Reference & Knowledge
    if (["wikipedia.org", "wikimedia.org", "britannica.com", "quora.com", "medium.com", "substack.com", "wordpress.com", "blogger.com", "notion.so", "obsidian.md"].some(s => d.includes(s))) return "Reference & Reading";

    // Finance
    if (["paypal.com", "stripe.com", "wise.com", "revolut.com", "robinhood.com", "coinbase.com", "binance.com", "tradingview.com", "finance.yahoo.com", "bloomberg.com", "investopedia.com"].some(s => d.includes(s))) return "Finance";
    if (d.includes("bank") || t.match(/\b(banking|payment|invoice|transaction)\b/i)) return "Finance";

    // AI & Tools
    if (["chatgpt.com", "chat.openai.com", "claude.ai", "gemini.google.com", "perplexity.ai", "poe.com", "huggingface.co", "midjourney.com", "canva.com", "figma.com", "notion.so", "trello.com", "asana.com", "jira.atlassian.com", "monday.com"].some(s => d.includes(s))) return "AI & Tools";

    // Government & Services
    if (d.endsWith(".gov") || d.endsWith(".gov.pk") || d.endsWith(".edu") || d.endsWith(".edu.pk")) return "Government & Education";

    return "Other";
  },

  async enrichWithCategories(surveyData) {
    // First pass: rule-based categorization (instant, free, always works)
    surveyData.allTabs.forEach(t => {
      if (t.domain === "(internal)" || t.domain === "(unknown)") {
        t.category = "Browser Internal";
      } else {
        t.category = this.categorizeByDomain(t.domain, t.title);
      }
    });

    // Optional: try Claude for "Other" tabs to get better labels
    const otherTabs = surveyData.allTabs.filter(t => t.category === "Other");
    if (otherTabs.length > 0) {
      try {
        const batchSize = 40;
        for (let i = 0; i < otherTabs.length; i += batchSize) {
          const batch = otherTabs.slice(i, i + batchSize);
          const categories = await ClaudeAPI.categorizeTabs(batch);
          categories.forEach(c => {
            if (batch[c.index]) {
              batch[c.index].category = c.category;
            }
          });
        }
      } catch (err) {
        // Claude unavailable — that's fine, rule-based categories still work
        console.log("Claude categorization skipped:", err.message);
      }
    }

    // Recompute category stats
    const categoryCounts = {};
    surveyData.allTabs.forEach(t => {
      const cat = t.category || "Other";
      categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
    });

    surveyData.stats.categories = Object.entries(categoryCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([category, count]) => ({ category, count }));

    return surveyData;
  },

  buildSummaryForClaude(surveyData) {
    const s = surveyData.stats;
    let summary = `TOTAL: ${s.totalTabs} tabs across ${s.totalWindows} windows\n`;
    summary += `Pinned: ${s.pinnedCount} | Internal/blank: ${s.internalCount}\n\n`;

    summary += `TABS PER WINDOW:\n`;
    s.tabsPerWindow.forEach(w => {
      summary += `  Window ${w.windowIndex}: ${w.count} tabs\n`;
    });

    if (s.categories && s.categories.length > 0) {
      summary += `\nCATEGORIES:\n`;
      s.categories.forEach(c => {
        summary += `  ${c.category}: ${c.count}\n`;
      });
    }

    summary += `\nTOP DOMAINS:\n`;
    s.topDomains.forEach(d => {
      summary += `  ${d.domain}: ${d.count}\n`;
    });

    if (s.duplicates.length > 0) {
      summary += `\nDUPLICATES: ${s.duplicates.length} URLs open more than once\n`;
      s.duplicates.slice(0, 5).forEach(d => {
        summary += `  (${d.count}x) ${d.url.slice(0, 80)}\n`;
      });
    }

    summary += `\nFULL TAB LIST:\n`;
    surveyData.allTabs.forEach(t => {
      summary += `  [ID:${t.id}] [Win${t.windowIndex}] [${t.category || "?"}] ${t.pinned ? "📌 " : ""}${t.title.slice(0, 60)} — ${t.url.slice(0, 80)}\n`;
    });

    return summary;
  }
};

// lib/sheets-api.js — Create/append to Google Sheets
var SheetsAPI = {

  async apiRequest(url, method = "GET", body = null) {
    let token = await GoogleAuth.getValidToken();
    if (!token) throw new Error("Google not authenticated");

    let resp = await fetch(url, {
      method,
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: body ? JSON.stringify(body) : null
    });

    // If 401, try refreshing token once
    if (resp.status === 401) {
      token = await GoogleAuth.refreshAccessToken();
      if (!token) throw new Error("Google token expired — please re-authenticate");
      resp = await fetch(url, {
        method,
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: body ? JSON.stringify(body) : null
      });
    }

    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error?.message || `Sheets API error ${resp.status}`);
    }

    return resp.json();
  },

  async createSheet(title) {
    const data = await this.apiRequest(
      "https://sheets.googleapis.com/v4/spreadsheets",
      "POST",
      {
        properties: { title },
        sheets: [{
          properties: {
            title: "Archived Tabs",
            gridProperties: { frozenRowCount: 1 }
          }
        }]
      }
    );

    const sheetId = data.spreadsheetId;
    await Config.setSheetId(sheetId);

    // Add header row
    await this.appendRows(sheetId, [
      ["Title", "URL", "Category", "Window", "Pinned", "Archived At"]
    ]);

    // Bold the header row
    const sheetGid = data.sheets[0].properties.sheetId;
    await this.apiRequest(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}:batchUpdate`,
      "POST",
      {
        requests: [
          {
            repeatCell: {
              range: { sheetId: sheetGid, startRowIndex: 0, endRowIndex: 1 },
              cell: {
                userEnteredFormat: {
                  textFormat: { bold: true },
                  backgroundColor: { red: 0.15, green: 0.15, blue: 0.18 },
                  horizontalAlignment: "CENTER"
                }
              },
              fields: "userEnteredFormat(textFormat,backgroundColor,horizontalAlignment)"
            }
          },
          {
            updateDimensionProperties: {
              range: { sheetId: sheetGid, dimension: "COLUMNS", startIndex: 0, endIndex: 1 },
              properties: { pixelSize: 300 },
              fields: "pixelSize"
            }
          },
          {
            updateDimensionProperties: {
              range: { sheetId: sheetGid, dimension: "COLUMNS", startIndex: 1, endIndex: 2 },
              properties: { pixelSize: 400 },
              fields: "pixelSize"
            }
          },
          {
            updateDimensionProperties: {
              range: { sheetId: sheetGid, dimension: "COLUMNS", startIndex: 2, endIndex: 3 },
              properties: { pixelSize: 150 },
              fields: "pixelSize"
            }
          }
        ]
      }
    );

    return sheetId;
  },

  async appendRows(sheetId, rows) {
    return this.apiRequest(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/A:F:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      "POST",
      { values: rows }
    );
  },

  async archiveTabs(tabs) {
    let sheetId = await Config.getSheetId();

    if (!sheetId) {
      const now = new Date().toLocaleDateString("en-US", {
        month: "short", day: "numeric", year: "numeric"
      });
      sheetId = await this.createSheet(`TabSweep Archive — ${now}`);
    }

    const rows = tabs.map(t => [
      t.title,
      t.url,
      t.category || "Uncategorized",
      `Window ${t.windowIndex}`,
      t.pinned ? "Yes" : "No",
      new Date().toISOString()
    ]);

    await this.appendRows(sheetId, rows);

    return {
      sheetId,
      sheetUrl: `https://docs.google.com/spreadsheets/d/${sheetId}`,
      archivedCount: rows.length
    };
  }
};

// Local command parser — works when Claude API is unavailable
function localChatParse(message, survey) {
  const msg = message.toLowerCase().trim();
  const tabs = survey ? survey.allTabs : [];
  const categories = {};
  tabs.forEach(t => {
    const cat = (t.category || "Other").toLowerCase();
    if (!categories[cat]) categories[cat] = [];
    categories[cat].push(t);
  });

  // "done" / "that's all" / "exit"
  if (msg.match(/^(done|that'?s all|exit|quit|bye|finish|stop)$/i)) {
    return { reply: "Session complete! Reopen TabSweep anytime.", action: { action: "done" } };
  }

  // "close all [category] tabs"
  const catMatch = msg.match(/(?:close|remove|sweep|archive|get rid of|clear|delete)\s+(?:all\s+)?(?:the\s+)?(?:tabs?\s+)?(?:(?:related to|about|from|in|under|of|for)\s+)?(.+?)(?:\s+tabs?)?$/i);
  if (catMatch) {
    const query = catMatch[1].trim().toLowerCase();

    // Match against categories (fuzzy)
    let matchedCategory = null;
    let matchedTabs = [];

    for (const [cat, catTabs] of Object.entries(categories)) {
      if (cat.includes(query) || query.includes(cat) ||
          cat.replace(/[&\s]+/g, "").includes(query.replace(/[&\s]+/g, ""))) {
        matchedCategory = catTabs[0].category; // Use original case
        matchedTabs = catTabs;
        break;
      }
    }

    // Also match against domains
    if (!matchedCategory) {
      const domainTabs = tabs.filter(t =>
        t.domain.toLowerCase().includes(query) ||
        t.title.toLowerCase().includes(query) ||
        t.url.toLowerCase().includes(query)
      );
      if (domainTabs.length > 0) {
        matchedTabs = domainTabs;
        matchedCategory = null; // Using IDs instead
      }
    }

    if (matchedTabs.length > 0) {
      const tabIds = matchedTabs.map(t => t.id);
      const label = matchedCategory || query;
      const reply = `Found ${matchedTabs.length} tab${matchedTabs.length !== 1 ? "s" : ""} matching "${label}". Archiving to Google Sheets and closing them now.`;
      return { reply, action: { action: "close", tab_ids: tabIds } };
    } else {
      // List available categories to help the user
      const catList = Object.entries(categories)
        .sort((a, b) => b[1].length - a[1].length)
        .map(([_, catTabs]) => `${catTabs[0].category} (${catTabs.length})`)
        .join(", ");
      return {
        reply: `Couldn't find tabs matching "${query}". Here are your current categories: ${catList}. Try "close all [category name]" or use a keyword from a tab title/URL.`,
        action: null
      };
    }
  }

  // "duplicates"
  if (msg.includes("duplicate")) {
    const urlCounts = {};
    tabs.forEach(t => {
      if (!t.url.startsWith("about:")) {
        urlCounts[t.url] = (urlCounts[t.url] || []);
        urlCounts[t.url].push(t);
      }
    });
    const dupeIds = [];
    Object.values(urlCounts).forEach(group => {
      if (group.length > 1) {
        // Keep the first, close the rest
        group.slice(1).forEach(t => dupeIds.push(t.id));
      }
    });
    if (dupeIds.length > 0) {
      return {
        reply: `Found ${dupeIds.length} duplicate tab${dupeIds.length !== 1 ? "s" : ""}. Archiving and closing the extras (keeping one copy of each).`,
        action: { action: "close", tab_ids: dupeIds }
      };
    }
    return { reply: "No duplicate tabs found!", action: null };
  }

  // "recommend" / "suggest" / "what should I close" / "help"
  if (msg.match(/recommend|suggest|what should|help|what do you|advise/i)) {
    const catList = Object.entries(categories)
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 6)
      .map(([_, catTabs]) => `• ${catTabs[0].category}: ${catTabs.length} tabs`)
      .join("\n");

    return {
      reply: `Here's what I see:\n\n${catList}\n\nYou can say "close all [category]" to archive and close any group, or use a keyword like "close all youtube" to target specific sites. Say "done" when you're finished.`,
      action: null
    };
  }

  // "list [category]"
  if (msg.match(/^(list|show|what'?s in)\s+/i)) {
    const query = msg.replace(/^(list|show|what'?s in)\s+/i, "").trim();
    const matching = tabs.filter(t =>
      (t.category || "").toLowerCase().includes(query) ||
      t.domain.toLowerCase().includes(query) ||
      t.title.toLowerCase().includes(query)
    );
    if (matching.length > 0) {
      const list = matching.slice(0, 15).map(t =>
        `• ${t.title.slice(0, 50)} (${t.domain})`
      ).join("\n");
      const extra = matching.length > 15 ? `\n...and ${matching.length - 15} more` : "";
      return { reply: `${matching.length} tabs matching "${query}":\n\n${list}${extra}`, action: null };
    }
    return { reply: `No tabs matching "${query}".`, action: null };
  }

  // Default — show help
  const catList = Object.entries(categories)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 6)
    .map(([_, catTabs]) => `• ${catTabs[0].category}: ${catTabs.length}`)
    .join("\n");

  return {
    reply: `I'm running in offline mode (Claude API unavailable). Here's what I can do:\n\n` +
      `• "close all [category]" — archive & close a category\n` +
      `• "close all [keyword]" — match by domain or title\n` +
      `• "get rid of duplicates" — close duplicate tabs\n` +
      `• "list [keyword]" — see matching tabs\n` +
      `• "recommend" — see category breakdown\n` +
      `• "done" — finish\n\n` +
      `Your categories:\n${catList}`,
    action: null
  };
}

// background/background.js — Central message handler
let currentSurvey = null;
let conversationHistory = [];
let tabSummaryText = "";

browser.runtime.onMessage.addListener((msg, sender) => {
  switch (msg.type) {

    case "scan_tabs":
      return (async () => {
        try {
          const survey = await TabSurvey.scan();
          const enriched = await TabSurvey.enrichWithCategories(survey);
          currentSurvey = enriched;
          tabSummaryText = TabSurvey.buildSummaryForClaude(enriched);
          conversationHistory = [];
          return { success: true, survey: enriched };
        } catch (err) {
          return { success: false, error: err.message };
        }
      })();

    case "chat":
      return (async () => {
        try {
          conversationHistory.push({ role: "user", content: msg.message });

          // Try Claude first
          try {
            const reply = await ClaudeAPI.chat(conversationHistory, tabSummaryText);
            conversationHistory.push({ role: "assistant", content: reply });

            const actionMatch = reply.match(/```tabsweep_action\s*\n([\s\S]*?)\n```/);
            let action = null;
            let cleanReply = reply.replace(/```tabsweep_action\s*\n[\s\S]*?\n```/g, "").trim();

            if (actionMatch) {
              try { action = JSON.parse(actionMatch[1]); } catch { }
            }

            return { success: true, reply: cleanReply, action };
          } catch (claudeErr) {
            // Claude unavailable — use local command parser
            console.log("Claude unavailable, using local parser:", claudeErr.message);
            const result = localChatParse(msg.message, currentSurvey);
            conversationHistory.push({ role: "assistant", content: result.reply });
            return { success: true, reply: result.reply, action: result.action };
          }
        } catch (err) {
          return { success: false, error: err.message };
        }
      })();

    case "execute_action":
      return (async () => {
        try {
          const action = msg.action;
          let tabsToClose = [];

          if (action.action === "close" && action.tab_ids) {
            tabsToClose = currentSurvey.allTabs.filter(t => action.tab_ids.includes(t.id));
          } else if (action.action === "close_category" && action.category) {
            tabsToClose = currentSurvey.allTabs.filter(
              t => t.category && t.category.toLowerCase() === action.category.toLowerCase()
            );
          }

          if (tabsToClose.length === 0) {
            return { success: true, archived: 0, closed: 0 };
          }

          // Archive to Google Sheets first
          const archiveResult = await SheetsAPI.archiveTabs(tabsToClose);

          // Now close the tabs
          const tabIds = tabsToClose.map(t => t.id);
          await browser.tabs.remove(tabIds);

          // Update local survey
          currentSurvey.allTabs = currentSurvey.allTabs.filter(t => !tabIds.includes(t.id));

          return {
            success: true,
            archived: archiveResult.archivedCount,
            closed: tabIds.length,
            sheetUrl: archiveResult.sheetUrl
          };
        } catch (err) {
          return { success: false, error: err.message };
        }
      })();

    case "google_start_login":
      return (async () => {
        try {
          return await GoogleAuth.startLogin();
        } catch (err) {
          return { success: false, error: err.message };
        }
      })();

    case "google_exchange_code":
      return (async () => {
        try {
          return await GoogleAuth.exchangeCode(msg.code);
        } catch (err) {
          return { success: false, error: err.message };
        }
      })();

    case "google_logout":
      return GoogleAuth.logout().then(() => ({ success: true }));

    case "save_settings":
      return (async () => {
        if (msg.claudeKey) await Config.setClaudeKey(msg.claudeKey);
        if (msg.googleClientId) await Config.setGoogleClientId(msg.googleClientId);
        if (msg.googleClientSecret) await Config.setGoogleClientSecret(msg.googleClientSecret);
        return { success: true };
      })();

    case "get_status":
      return Config.isConfigured();

    case "reset_sheet":
      return Config.remove("sheet_id").then(() => ({ success: true }));

    default:
      return Promise.resolve({ error: "Unknown message type" });
  }
});
