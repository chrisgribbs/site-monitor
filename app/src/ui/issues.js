/* Turns a site's results into issue cards with plain-English fixes.
   Shared by the Windows app (main + window), the web page and the WordPress admin page. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SMIssues = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // sev: high | medium | low | info
  const GUIDES = {
    down: {
      sev: 'high', title: 'Site is down',
      why: 'Visitors and search engines can\'t reach the site right now.',
      steps: [
        'Open the site in your browser to confirm it\'s down for you too.',
        'Check your hosting provider\'s status page or control panel for outages.',
        'If you updated a plugin or theme recently, that is the most likely cause. Ask your host to restore yesterday\'s backup, or rename that plugin\'s folder in wp-content/plugins using the host\'s File Manager.',
        'Still down? Contact your host with the error shown on this card.'
      ]
    },
    slow: {
      sev: 'low', title: 'Site is slow to respond',
      why: 'Pages that take more than 2 seconds to start loading lose visitors and rank lower in Google.',
      steps: [
        'Install a caching plugin if you don\'t have one: Plugins → Add New → search "WP Super Cache" or "LiteSpeed Cache" (if your host uses LiteSpeed). Activate it and turn caching on.',
        'Deactivate plugins you no longer use: each one adds work to every page load.',
        'Ask your host whether the site is on an older PHP version or an overloaded server. PHP 8.1 or later is noticeably faster.',
        'If it stays slow, a CDN such as Cloudflare\'s free plan helps, especially for visitors far from your server.'
      ]
    },
    updates: {
      sev: 'medium', title: 'Updates waiting',
      why: 'Out-of-date plugins and themes are the most common way WordPress sites get hacked.',
      steps: [
        'Make sure a recent backup exists. Most hosts keep daily backups; check the host\'s control panel.',
        'Open WordPress updates (link below), tick everything and click Update.',
        'Visit the site afterwards and click through a couple of pages to check nothing broke.',
        'Come back here and click Mark as resolved.'
      ],
      link: 'updates'
    },
    wordfence: {
      sev: 'medium', title: 'Wordfence is not active',
      why: 'Wordfence is the firewall and login protection on your other sites. This one has none.',
      steps: [
        'In WordPress go to Plugins → Installed Plugins.',
        'If Wordfence Security is listed, click Activate. If not, go to Plugins → Add New, search "Wordfence", install and activate it.',
        'Follow its short setup and turn on email alerts.'
      ],
      link: 'admin'
    },
    nokey: {
      sev: 'info', title: 'Connect this site for update checks',
      why: 'Without the reporter plugin, Site Monitor can\'t see which plugins, themes or WordPress versions need updating.',
      steps: [
        'In WordPress go to Plugins → Add New → Upload Plugin and upload site-status-reporter.zip (from the GitHub release page).',
        'Activate it, then open Tools → Site Status Reporter and copy the access key.',
        'In Site Monitor click Settings, paste the key next to this site and click Save.'
      ],
      link: 'admin'
    },
    reporterror: {
      sev: 'medium', title: 'Can\'t read update information',
      why: 'The reporter plugin is set up but the latest request failed, so update information may be out of date.',
      steps: [
        'If the error says the key was rejected: open Tools → Site Status Reporter in WordPress, copy the key again and paste it into Settings.',
        'If it says the plugin wasn\'t found: check Site Status Reporter is installed and active under Plugins.',
        'If it can\'t reach the site, a security setting may be blocking it. In Wordfence → Firewall, check that the REST API isn\'t blocked for /wp-json/site-status/.'
      ],
      link: 'admin'
    },
    ssl: {
      sev: 'high', title: 'SSL certificate problem',
      why: 'When the certificate expires or isn\'t trusted, browsers show visitors a full-page security warning.',
      steps: [
        'Log in to your hosting control panel and open SSL/TLS (in cPanel: "SSL/TLS Status").',
        'Run AutoSSL or renew the Let\'s Encrypt certificate for this domain. Most hosts do this automatically, so a failing renewal often means a DNS change or a blocked validation file.',
        'If you use Cloudflare, check SSL/TLS → Edge Certificates is Active.',
        'Still failing after a day? Ask your host to check why the certificate isn\'t renewing.'
      ]
    },
    hsts: {
      sev: 'low', title: 'HSTS header missing',
      why: 'HSTS tells browsers to always use the secure (https) version of the site, which blocks some interception attacks.',
      steps: [
        'Make sure the whole site already works on https (it does if the SSL check passes).',
        'Easiest: install the plugin "Headers Security Advanced & HSTS WP" and turn on HSTS.',
        'Or, if you use Cloudflare: SSL/TLS → Edge Certificates → HTTP Strict Transport Security → Enable.',
        'Or ask your host to add this line to the site\'s .htaccess file:'
      ],
      code: 'Header always set Strict-Transport-Security "max-age=31536000"'
    },
    xcto: {
      sev: 'low', title: 'X-Content-Type-Options header missing',
      why: 'Stops browsers guessing file types, which closes off a class of script-injection tricks.',
      steps: [
        'Easiest: the plugin "Headers Security Advanced & HSTS WP" adds this header with one switch.',
        'Or ask your host to add this line to .htaccess:'
      ],
      code: 'Header always set X-Content-Type-Options "nosniff"'
    },
    frame: {
      sev: 'low', title: 'Clickjacking protection missing',
      why: 'Without it, another website can load your pages invisibly inside theirs and trick people into clicking things.',
      steps: [
        'Easiest: the plugin "Headers Security Advanced & HSTS WP" adds this header with one switch.',
        'Or ask your host to add this line to .htaccess:'
      ],
      code: 'Header always set X-Frame-Options "SAMEORIGIN"'
    },
    refpol: {
      sev: 'low', title: 'Referrer-Policy header missing',
      why: 'Controls how much of your page addresses are passed to other sites when visitors click links.',
      steps: [
        'Easiest: the plugin "Headers Security Advanced & HSTS WP" adds this header with one switch.',
        'Or ask your host to add this line to .htaccess:'
      ],
      code: 'Header always set Referrer-Policy "strict-origin-when-cross-origin"'
    },
    csp: {
      sev: 'low', title: 'Content-Security-Policy missing',
      why: 'An extra defence against injected scripts. Most WordPress sites don\'t have one because it\'s easy to break things with it.',
      steps: [
        'Safe to leave for now: click Ignore unless you want to work on it.',
        'If you do want one, start in "report-only" mode with a plugin such as "Headers Security Advanced & HSTS WP", and check the site still works before enforcing it.'
      ]
    },
    users: {
      sev: 'high', title: 'Usernames are public (REST API)',
      why: 'Anyone can list your login usernames, so attackers only have to guess passwords.',
      steps: [
        'In WordPress go to Wordfence → All Options → Brute Force Protection.',
        'Turn on "Prevent discovery of usernames through \'/?author=N\' scans, the oEmbed API, the WordPress REST API, and WordPress XML Sitemaps".',
        'Click Save Changes. This also fixes the "?author=" issue.',
        'While you\'re there, review Users and delete accounts that are no longer needed.'
      ],
      link: 'wordfence'
    },
    author: {
      sev: 'medium', title: 'Usernames are public (?author=)',
      why: 'Visiting yoursite/?author=1 reveals a login username.',
      steps: [
        'In WordPress go to Wordfence → All Options → Brute Force Protection.',
        'Turn on "Prevent discovery of usernames through \'/?author=N\' scans…".',
        'Click Save Changes.'
      ],
      link: 'wordfence'
    },
    xmlrpc: {
      sev: 'medium', title: 'XML-RPC logins allowed',
      why: 'xmlrpc.php lets attackers try many passwords in a single request, getting around normal login limits.',
      steps: [
        'In WordPress go to Wordfence → Login Security → Settings.',
        'Turn on "Disable XML-RPC authentication" and save.',
        'Using Jetpack or the WordPress phone app? They need XML-RPC, so click Ignore instead and keep two-factor login turned on.',
        'With the reporter plugin connected, Site Monitor detects this setting. If it still shows after you\'ve set it, click Ignore.'
      ],
      link: 'wordfence-ls'
    },
    readme: {
      sev: 'low', title: 'readme.html is public',
      why: 'It shows which WordPress version you run, which helps attackers pick known weaknesses.',
      steps: [
        'Delete readme.html from the site\'s main folder using your host\'s File Manager.',
        'WordPress puts it back after core updates, so to block it for good ask your host to add this to .htaccess:'
      ],
      code: '<Files "readme.html">\n  Require all denied\n</Files>'
    },
    debuglog: {
      sev: 'high', title: 'debug.log is public',
      why: 'The debug log can contain file paths, database details and error messages that help attackers.',
      steps: [
        'Using your host\'s File Manager, delete wp-content/debug.log.',
        'Open wp-config.php and change WP_DEBUG_LOG to false (or delete that line):',
      ],
      code: "define( 'WP_DEBUG_LOG', false );"
    }
  };

  const SEV_ORDER = { high: 0, medium: 1, low: 2, info: 3 };

  /* All current issues for one site (snapshot format). */
  function forSite(s) {
    const out = [];
    const add = (id, detail) => { const g = GUIDES[id]; if (g) out.push({ id, detail, ...g }); };
    if (s.status === 'down') add('down', s.error || 'No response');
    else if (s.status === 'up') {
      const recent = (s.history || []).slice(-6).map(h => h[1]).filter(v => v != null);
      if (recent.length >= 3) {
        const med = recent.slice().sort((a, b) => a - b)[Math.floor(recent.length / 2)];
        if (med > 2000) add('slow', `Typical response over the last ${recent.length} checks: ${med} ms`);
      }
    }
    if (s.wp) {
      const u = s.wp.updates || [];
      if (u.length) add('updates', `${u.length} waiting: ${u.slice(0, 4).map(x => x.name).join(', ')}${u.length > 4 ? '…' : ''}`);
      if (!s.wp.wordfence) add('wordfence', 'Wordfence is installed but inactive, or not installed');
      if (s.reportError) add('reporterror', s.reportError);
    } else if (s.nokey) add('nokey', 'No reporter key saved for this site');
    else if (s.reportError) add('reporterror', s.reportError);
    if (s.security && s.security.checks) {
      for (const c of s.security.checks) if (!c.pass && c.id && GUIDES[c.id]) add(c.id, c.detail);
    }
    return out.sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev]);
  }

  /* After a check: confirm or reopen issues the user marked resolved. Mutates and returns states. */
  /* checkStartedAt: when the check that produced `current` began. A check that
     started before the user clicked "Mark as resolved" can't confirm or reopen it. */
  function reconcile(states, current, checkStartedAt) {
    const now = Date.now();
    const ids = new Set(current.map(i => i.id));
    for (const [id, st] of Object.entries(states)) {
      if (st.status === 'resolved' || st.status === 'reopened') {
        if (checkStartedAt < st.at) continue;
        if (ids.has(id)) st.status = 'reopened';
        else states[id] = { status: 'fixed', at: now };
      } else if (st.status === 'fixed' && (ids.has(id) || now - st.at > 7 * 86400000)) {
        delete states[id];
      } else if (st.status === 'ignored' && !ids.has(id) && now - st.at > 30 * 86400000) {
        delete states[id];
      }
    }
    return states;
  }

  return { GUIDES, forSite, reconcile };
});
