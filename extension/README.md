# SocialSense Companion (Chrome Manifest V3)

## Install
1. Open Chrome and visit chrome://extensions.
2. Enable Developer mode.
3. Select Load unpacked.
4. Choose this repository's extension folder.
5. Open https://vistaar-crm.vercel.app and sign in.
6. Open the extension and select Pair / Refresh Login.

## Features
- Quick lead capture into a selected Vistaar workspace.
- Create CRM tasks.
- Save CRM notes and local content ideas.
- WhatsApp shortcut.
- UTM link builder.
- User-triggered visible-tab screenshot download.

## Security
- The extension requests the Wix member session only after the user presses Pair.
- The session is stored in chrome.storage.session and cleared when the extension session ends or the user disconnects.
- API requests go to the Vistaar server, which revalidates the Wix member token and workspace role.
- No browsing history is collected. Screenshot capture requires an explicit click.
- The extension is source code; Chrome Web Store publication and review are separate steps.
