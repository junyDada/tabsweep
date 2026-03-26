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
