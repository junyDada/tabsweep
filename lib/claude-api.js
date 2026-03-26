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
