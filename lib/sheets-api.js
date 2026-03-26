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
