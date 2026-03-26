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
