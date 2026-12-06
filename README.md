# Site Monitor

Watches your WordPress sites from a Windows PC: up/down checks every few minutes, response times, plugin, theme and core updates, and a daily passive security check. Results can also be viewed online.

| Folder | What it is |
|---|---|
| `app/` | The Windows app (Electron). Runs in the system tray, checks your sites and shows Windows notifications. |
| `plugin/site-status-reporter/` | The WordPress plugin. Install it on every site. It reports updates to the app and, on one site, hosts the online dashboard. |
| `web/` | A stand-alone web page that shows the same dashboard from anywhere, published with GitHub Pages. |
| `scripts/sync-assets.js` | Copies the shared dashboard look (`app/src/ui/dashboard.*`) into the plugin and the web page. |

## How the pieces fit

```
 Windows app ──checks every 5 min──▶ your sites (homepage, plugin report, daily security scan)
      │
      └──after each check──▶ "online dashboard site" (plugin stores a summary, no keys)
                                 ├─ WordPress admin → Site Monitor  (admins only)
                                 └─ web page (GitHub Pages) using the read-only view key
```

The app only checks while the PC is on, awake and online. If the PC has no internet, it pauses instead of reporting every site as down. For 24/7 history, add an optional UptimeRobot read-only key in Settings.

## Setup

1. **Plugin:** on each site, go to Plugins → Add New → Upload and install `site-status-reporter.zip` from the latest release. Activate it, then copy the key shown under Tools → Site Status Reporter.
2. **App:** download `Site-Monitor-Setup-x.y.z.exe` from the latest release and run it. Windows may show "Windows protected your PC" because the app is not code-signed. Click **More info → Run anyway**. Then open Settings and paste each site's key.
3. **Online dashboard (optional):** in the app's Settings, choose an *Online dashboard site*. After the next check, that site's WordPress admin shows a **Site Monitor** menu, and Tools → Site Status Reporter shows a **view key** for the web page.

## Phone alerts (optional)

Under **Settings → Phone alerts**, the app can message your phone when a site goes down or comes back up, or when an SSL certificate is about to expire. Alerts are sent from the PC running the app, so that PC has to be on.

- **WhatsApp:** uses CallMeBot's free personal API. Message their bot once to get a key. Their bot is sometimes full, and their setup page says when it is.
- **ntfy:** install the free ntfy app and subscribe to the private topic shown in Settings. No account is needed.

## AI help (optional)

Every issue card has an **Ask AI** button. It opens a chat that already knows the site's WordPress version, plugins and check results, and gives step-by-step advice for that site.

Turn it on under **Settings → AI help → Sign in with OpenRouter**. Your browser opens, you approve, and the app gets its own OpenRouter key, which is stored encrypted on the PC. Pasting an API key also works. Questions are billed to your OpenRouter credit. The model defaults to `openrouter/auto`, and you can change it in Settings. Passwords and site keys are never sent.

## Updates

Everything updates from this repo's GitHub Releases:

- **Windows app:** checks for new versions on start and every 6 hours, then downloads in the background. A **Restart to update** button appears when the update is ready, or it installs the next time the app quits. The portable exe does not update itself.
- **WordPress plugin:** new versions appear under Dashboard → Updates like any other plugin, checked every 6 hours.
- **Web page:** redeployed automatically when `web/` or the dashboard files change on `main`.

### Releasing a new version

1. Bump `version` in `app/package.json`. If the plugin changed, also bump `Version:` and `SSR_VERSION` in `plugin/site-status-reporter/site-status-reporter.php`.
2. Commit and push to `main`.
3. The **Release** workflow sees a version with no release yet, builds the installer on Windows, and publishes release `vX.Y.Z` with the app, portable exe and plugin zip. Pushes that don't change the version publish nothing.

The repo must stay **public** so the app and plugin can download updates without a login.

## Development

```
cd app
npm install
npm start                 # run the app
node ../scripts/sync-assets.js
```

Building the Windows installer needs Windows (or a working Wine), which is why releases are built by GitHub Actions.
