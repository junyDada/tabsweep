# TabSweep — AI-Powered Firefox Tab Manager

An intelligent Firefox extension that scans all your open tabs across all windows, categorizes them using Claude, lets you chat about what to keep or close, and archives everything neatly to Google Sheets before closing.

## How It Works

1. **Click the extension icon** → TabSweep immediately scans ALL open windows and tabs
2. **Dashboard appears** → Shows total tabs, duplicates, categories (AI-classified), top domains
3. **Chat interface** → Claude asks pointed questions based on your actual tab data
4. **You decide** → Say things like "close all YouTube tabs" or "sweep the Social Media category"
5. **Archive & Close** → Tabs are recorded in Google Sheets (title, URL, category) BEFORE being closed

## Setup

### 1. Get a Claude API Key

- Go to [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys)
- Create a new API key
- Copy it — you'll paste it into the extension

### 2. Create Google OAuth Credentials

This lets the extension write to Google Sheets using YOUR Google account.

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project (or use an existing one)
3. Enable the **Google Sheets API**:
   - Go to APIs & Services → Library
   - Search "Google Sheets API" → Enable it
4. Create OAuth credentials:
   - Go to APIs & Services → Credentials
   - Click "Create Credentials" → "OAuth client ID"
   - **Application type: Desktop app** ← THIS IS IMPORTANT (not "Web application")
   - Name: "TabSweep"
   - Click Create
   - Copy the **Client ID** and **Client Secret**
5. Configure the OAuth consent screen:
   - Go to APIs & Services → OAuth consent screen
   - Set to "External" (or "Internal" if using Google Workspace)
   - Add your email as a test user

### 3. Install the Extension in Firefox

1. Open Firefox, go to `about:debugging#/runtime/this-firefox`
2. Click "Load Temporary Add-on..."
3. Navigate to the `tabsweep` folder and select `manifest.json`
4. The extension icon (🧹) will appear in your toolbar

### 4. Configure TabSweep

1. Click the 🧹 icon in the toolbar
2. Paste your **Claude API key**
3. Paste your **Google Client ID** and **Client Secret**
4. Click "Save & Open Google Sign-in" — a new tab opens with Google authorization
5. Authorize the Sheets permission → Google will display an authorization code
6. Copy that code, go back to the TabSweep popup, paste it in the code field
7. Click "Connect Google Sheets"
8. TabSweep will immediately scan your tabs!

## Usage Tips

- **"Close all [Category] tabs"** — Closes an entire category (e.g., Social Media, Shopping)
- **"Get rid of duplicates"** — Ask Claude to identify and close duplicate tabs
- **"What do you recommend?"** — Claude will suggest tabs to close based on patterns
- **"Done"** — Ends the session
- **Re-scan** — Click the ↻ button to re-scan after closing tabs
- **Google Sheet** — Each session creates a new sheet. All archived tabs have clickable links.

## File Structure

```
tabsweep/
├── manifest.json            # Extension manifest (Manifest V2 for Firefox)
├── icons/
│   ├── icon-48.svg
│   └── icon-96.svg
├── lib/
│   ├── config.js            # Credential storage
│   ├── google-auth.js       # Google OAuth2 flow
│   ├── claude-api.js        # Claude API integration
│   ├── tab-survey.js        # Tab scanning + categorization
│   └── sheets-api.js        # Google Sheets read/write
├── background/
│   └── background.js        # Message router between popup and APIs
├── popup/
│   ├── popup.html           # Extension popup UI
│   ├── popup.css            # Styling
│   └── popup.js             # UI controller
└── README.md
```

## Architecture Notes

- **Manifest V2**: Firefox still primarily uses MV2 for extensions. The `browser.identity` API handles OAuth.
- **Claude Sonnet**: Used for both tab categorization (batch JSON) and conversational chat.
- **No data leaves your control**: API keys stored in local extension storage, Google Sheets in your own Drive.
- **Batch categorization**: Tabs are sent in groups of 40 to avoid token limits.
- **Action protocol**: Claude embeds structured JSON actions in chat responses, which the extension parses and executes.

## Troubleshooting

- **Google sign-in fails**: Make sure the redirect URI matches exactly. Check the Browser Console for errors.
- **Claude errors**: Verify your API key is valid and has credits.
- **Tabs not closing**: The extension cannot close the last tab in a window (Firefox prevents this). It will close all others.
- **Categories say "Uncategorized"**: This means the Claude categorization call failed — check your API key.

## Privacy

- Your tab data is sent to Claude's API for categorization and chat. No data is stored by Claude.
- Google Sheets access is limited to creating/writing spreadsheets — no read access to your existing sheets.
- All credentials are stored locally in Firefox's extension storage.
