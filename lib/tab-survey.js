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

  async enrichWithCategories(surveyData) {
    // Filter out internal tabs for categorization
    const categorizableTabs = surveyData.allTabs.filter(
      t => t.domain !== "(internal)" && t.domain !== "(unknown)"
    );

    if (categorizableTabs.length === 0) return surveyData;

    // Batch in groups of 40 to avoid token limits
    const batchSize = 40;
    for (let i = 0; i < categorizableTabs.length; i += batchSize) {
      const batch = categorizableTabs.slice(i, i + batchSize);
      try {
        const categories = await ClaudeAPI.categorizeTabs(batch);
        categories.forEach(c => {
          if (batch[c.index]) {
            batch[c.index].category = c.category;
          }
        });
      } catch (err) {
        console.error("Categorization batch failed:", err);
        batch.forEach(t => { t.category = "Uncategorized"; });
      }
    }

    // Mark internal tabs
    surveyData.allTabs.forEach(t => {
      if (t.domain === "(internal)" || t.domain === "(unknown)") {
        t.category = "Browser Internal";
      }
    });

    // Recompute category stats
    const categoryCounts = {};
    surveyData.allTabs.forEach(t => {
      const cat = t.category || "Uncategorized";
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
