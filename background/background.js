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
          const reply = await ClaudeAPI.chat(conversationHistory, tabSummaryText);
          conversationHistory.push({ role: "assistant", content: reply });

          // Parse any action blocks
          const actionMatch = reply.match(/```tabsweep_action\s*\n([\s\S]*?)\n```/);
          let action = null;
          let cleanReply = reply.replace(/```tabsweep_action\s*\n[\s\S]*?\n```/g, "").trim();

          if (actionMatch) {
            try {
              action = JSON.parse(actionMatch[1]);
            } catch { }
          }

          return { success: true, reply: cleanReply, action };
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
