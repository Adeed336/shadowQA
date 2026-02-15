/**
 * Sample app for testing ShadowQA missions.
 *
 * Usage:
 *   node sample-app/server.js
 *
 * Then run ShadowQA against it:
 *   node dist/index.js run \
 *     --repo . \
 *     --base-url http://localhost:3000 \
 *     --mission login-flow \
 *     --config-dir ./examples \
 *     --debug
 *
 * Valid credentials (set these in .env):
 *   STAGING_USER_EMAIL=test@example.com
 *   STAGING_USER_PASSWORD=password123
 */

import { createServer } from 'node:http';

const PORT = 3000;

// ---------- shared state ----------
let loggedIn = false;

// ---------- layout helpers ----------
function navBar() {
  return `
  <nav style="background:#1a1a2e;padding:12px 24px;display:flex;gap:16px;align-items:center;">
    <a data-testid="nav-home"     href="/"         style="color:#e0e0e0;text-decoration:none;">Home</a>
    <a data-testid="nav-projects" href="/projects"  style="color:#e0e0e0;text-decoration:none;">Projects</a>
    <div style="margin-left:auto;position:relative;">
      <button data-testid="user-menu" id="user-menu-btn"
        style="background:#16213e;color:#e0e0e0;border:1px solid #444;padding:6px 14px;border-radius:4px;cursor:pointer;">
        ☰ User
      </button>
      <div id="user-dropdown" style="display:none;position:absolute;right:0;top:36px;background:#16213e;border:1px solid #444;border-radius:4px;min-width:140px;z-index:10;">
        <a data-testid="nav-settings" href="/settings" style="display:block;padding:8px 14px;color:#e0e0e0;text-decoration:none;">Settings</a>
        <a data-testid="logout-button" href="/login?logout=1" style="display:block;padding:8px 14px;color:#e0e0e0;text-decoration:none;">Logout</a>
      </div>
    </div>
  </nav>
  <script>
    document.getElementById('user-menu-btn').addEventListener('click', function() {
      var dd = document.getElementById('user-dropdown');
      dd.style.display = dd.style.display === 'none' ? 'block' : 'none';
    });
  </script>`;
}

function spinner() {
  return `<div data-testid="loading-spinner" id="spinner" style="display:none;position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:100;">
    <div style="border:4px solid #f3f3f3;border-top:4px solid #3498db;border-radius:50%;width:40px;height:40px;animation:spin 1s linear infinite;"></div>
  </div>
  <style>@keyframes spin{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}</style>`;
}

function toast() {
  return `<div data-testid="toast-message" id="toast" style="display:none;position:fixed;bottom:24px;right:24px;background:#27ae60;color:#fff;padding:12px 24px;border-radius:6px;z-index:100;">
    Saved successfully!
  </div>`;
}

function layout(title, body) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>${title} – Sample App</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f0f1a; color: #e0e0e0; }
  .page { max-width: 720px; margin: 40px auto; padding: 0 24px; }
  h1 { margin-bottom: 16px; }
  input, textarea { display: block; width: 100%; padding: 10px; margin: 8px 0 16px; border: 1px solid #444; border-radius: 4px; background: #1a1a2e; color: #e0e0e0; font-size: 14px; }
  button.primary { background: #3498db; color: #fff; border: none; padding: 10px 24px; border-radius: 4px; cursor: pointer; font-size: 14px; }
  button.primary:hover { background: #2980b9; }
  .card { background: #16213e; padding: 16px; border-radius: 6px; margin-bottom: 12px; }
</style>
</head><body>
${navBar()}
${spinner()}
${toast()}
${body}
</body></html>`;
}

// ---------- page renderers ----------

function homePage() {
  return layout('Home', `
  <div class="page">
    <h1>Welcome to the Sample App</h1>
    <p>This is a demo application for testing ShadowQA missions.</p>
    <div style="margin-top:24px;display:flex;gap:12px;">
      <a href="/login"><button class="primary">Login</button></a>
      <a href="/register"><button class="primary" style="background:#8e44ad;">Register</button></a>
    </div>
  </div>`);
}

function loginPage(error = '') {
  const errorHtml = error
    ? `<div data-testid="login-error" style="background:#c0392b;padding:10px;border-radius:4px;margin-bottom:16px;">${error}</div>`
    : `<div data-testid="login-error" style="display:none;"></div>`;
  return layout('Login', `
  <div class="page">
    <h1>Login</h1>
    ${errorHtml}
    <form method="POST" action="/api/login">
      <label>Email</label>
      <input data-testid="login-email" type="email" name="email" placeholder="you@example.com" required>
      <label>Password</label>
      <input data-testid="login-password" type="password" name="password" placeholder="••••••••" required>
      <button data-testid="login-submit" class="primary" type="submit">Sign In</button>
    </form>
    <a data-testid="forgot-password-link" href="#" style="display:inline-block;margin-top:12px;color:#3498db;">Forgot password?</a>
  </div>`);
}

function registerPage() {
  return layout('Register', `
  <div class="page">
    <h1>Register</h1>
    <form method="POST" action="/api/register">
      <label>Email</label>
      <input data-testid="register-email" type="email" name="email" placeholder="you@example.com" required>
      <label>Password</label>
      <input data-testid="register-password" type="password" name="password" required>
      <label>Confirm Password</label>
      <input data-testid="register-confirm-password" type="password" name="confirmPassword" required>
      <button data-testid="register-submit" class="primary" type="submit">Create Account</button>
    </form>
  </div>`);
}

function dashboardPage() {
  return layout('Dashboard', `
  <div class="page">
    <div data-testid="dashboard-header">
      <h1>Dashboard</h1>
    </div>
    <div data-testid="welcome-message" style="margin:16px 0;font-size:18px;">
      Welcome back, test user!
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
      <h2>Your Projects</h2>
      <button data-testid="create-project-button" class="primary">+ New Project</button>
    </div>
    <div data-testid="project-list">
      <div class="card"><strong>Project Alpha</strong><p style="margin-top:4px;color:#aaa;">Last updated 2 hours ago</p></div>
      <div class="card"><strong>Project Beta</strong><p style="margin-top:4px;color:#aaa;">Last updated 1 day ago</p></div>
      <div class="card"><strong>Project Gamma</strong><p style="margin-top:4px;color:#aaa;">Last updated 3 days ago</p></div>
    </div>
  </div>`);
}

function projectsPage() {
  return layout('Projects', `
  <div class="page">
    <h1>All Projects</h1>
    <div data-testid="project-list" style="margin-top:16px;">
      <div class="card"><strong>Project Alpha</strong><p style="margin-top:4px;color:#aaa;">3 members · 12 tasks</p></div>
      <div class="card"><strong>Project Beta</strong><p style="margin-top:4px;color:#aaa;">5 members · 24 tasks</p></div>
      <div class="card"><strong>Project Gamma</strong><p style="margin-top:4px;color:#aaa;">2 members · 8 tasks</p></div>
      <div class="card"><strong>Project Delta</strong><p style="margin-top:4px;color:#aaa;">4 members · 16 tasks</p></div>
    </div>
  </div>`);
}

function profilePage() {
  return layout('Profile', `
  <div class="page">
    <h1>Profile</h1>
    <div style="display:flex;gap:24px;align-items:flex-start;margin-top:16px;">
      <div data-testid="profile-avatar" style="width:80px;height:80px;border-radius:50%;background:#3498db;display:flex;align-items:center;justify-content:center;font-size:32px;flex-shrink:0;">T</div>
      <form method="POST" action="/api/profile" style="flex:1;" id="profile-form">
        <label>Name</label>
        <input data-testid="profile-name" type="text" name="name" value="Test User">
        <label>Email</label>
        <input data-testid="profile-email" type="email" name="email" value="test@example.com">
        <label>Bio</label>
        <textarea data-testid="profile-bio" name="bio" rows="3" placeholder="Tell us about yourself..."></textarea>
        <button data-testid="profile-save" class="primary" type="submit">Save Changes</button>
      </form>
    </div>
  </div>
  <script>
    document.getElementById('profile-form').addEventListener('submit', function(e) {
      e.preventDefault();
      // Show spinner briefly
      document.getElementById('spinner').style.display = 'block';
      setTimeout(function() {
        document.getElementById('spinner').style.display = 'none';
        // Show toast
        var t = document.getElementById('toast');
        t.style.display = 'block';
        setTimeout(function() { t.style.display = 'none'; }, 4000);
      }, 500);
    });
  </script>`);
}

function settingsPage() {
  return layout('Settings', `
  <div class="page">
    <h1>Settings</h1>
    <div style="margin-top:16px;">
      <div data-testid="settings-notifications" class="card">
        <h3>Notifications</h3>
        <label style="display:flex;align-items:center;gap:8px;margin-top:8px;">
          <input type="checkbox" checked> Email notifications
        </label>
        <label style="display:flex;align-items:center;gap:8px;margin-top:8px;">
          <input type="checkbox"> Push notifications
        </label>
      </div>
      <div data-testid="settings-privacy" class="card">
        <h3>Privacy</h3>
        <label style="display:flex;align-items:center;gap:8px;margin-top:8px;">
          <input type="checkbox" checked> Public profile
        </label>
        <label style="display:flex;align-items:center;gap:8px;margin-top:8px;">
          <input type="checkbox"> Show activity status
        </label>
      </div>
      <button data-testid="settings-save" class="primary" style="margin-top:12px;">Save Settings</button>
    </div>
  </div>`);
}

function notFoundPage() {
  return layout('404', `
  <div class="page" style="text-align:center;margin-top:80px;">
    <h1>404 – Page Not Found</h1>
    <p style="margin-top:12px;">The page you're looking for doesn't exist.</p>
    <a href="/"><button class="primary" style="margin-top:24px;">Go Home</button></a>
  </div>`);
}

// ---------- body parser ----------
function parseBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      const params = new URLSearchParams(data);
      resolve(Object.fromEntries(params));
    });
  });
}

// ---------- server ----------
const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  const method = req.method;

  // --- API routes ---
  if (method === 'POST' && path === '/api/login') {
    const body = await parseBody(req);
    // Accept any non-empty email/password combo
    if (body.email && body.password) {
      loggedIn = true;
      res.writeHead(302, { Location: '/dashboard' });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(loginPage('Invalid email or password'));
    return;
  }

  if (method === 'POST' && path === '/api/register') {
    res.writeHead(302, { Location: '/login' });
    res.end();
    return;
  }

  if (method === 'POST' && path === '/api/profile') {
    res.writeHead(302, { Location: '/profile?saved=1' });
    res.end();
    return;
  }

  // --- Page routes ---
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });

  switch (path) {
    case '/':
      res.end(homePage());
      break;
    case '/login':
      if (url.searchParams.get('logout')) { loggedIn = false; }
      res.end(loginPage());
      break;
    case '/register':
      res.end(registerPage());
      break;
    case '/dashboard-new':
      res.end(dashboardPage());
      break;
    case '/projects':
      res.end(projectsPage());
      break;
    case '/profile':
      res.end(profilePage());
      break;
    case '/settings':
      res.end(settingsPage());
      break;
    default:
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(notFoundPage());
  }
});

server.listen(PORT, () => {
  console.log(`\n  Sample app running at http://localhost:${PORT}\n`);
  console.log('  Routes:');
  console.log('    /           Home');
  console.log('    /login      Login page');
  console.log('    /register   Register page');
  console.log('    /dashboard  Dashboard (after login)');
  console.log('    /projects   Projects list');
  console.log('    /profile    User profile');
  console.log('    /settings   Settings\n');
  console.log('  Ready for ShadowQA testing.\n');
});
