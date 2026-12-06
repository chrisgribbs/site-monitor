// Copies the shared dashboard renderer from the app into the plugin and web page,
// so all three always look the same. Run: node scripts/sync-assets.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const src = path.join(root, 'app', 'src', 'ui');
for (const dest of [path.join(root, 'plugin', 'site-status-reporter', 'assets'), path.join(root, 'web')]) {
  fs.mkdirSync(dest, { recursive: true });
  for (const f of ['issues.js', 'dashboard.js', 'dashboard.css']) fs.copyFileSync(path.join(src, f), path.join(dest, f));
}
console.log('Dashboard assets synced to plugin and web.');
