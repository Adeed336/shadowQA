# ShadowQA

AI-powered exploratory QA tool with automatic Linear ticketing for frontend applications.

ShadowQA runs "missions" against your staging environment, detects failures (including backend 5xx errors during UI flows), and automatically creates detailed bug tickets in Linear.

## Features

- **Mission-based testing**: Define high-level user journeys in YAML
- **AI-powered test planning**: LLM converts missions to executable test plans
- **Playwright-based execution**: Reliable E2E testing with trace/screenshot artifacts
- **Invariant checking**: Detect 5xx errors, uncaught exceptions, stuck spinners
- **Automatic failure analysis**: LLM analyzes failures and suggests root causes
- **Linear integration**: Auto-create detailed bug tickets with reproduction steps
- **Multi-project support**: Run against any frontend repo with portable configs

## Prerequisites

- Node.js 20+
- npm or yarn
- OpenAI API key (for LLM features)
- Linear API key (optional, for auto-ticketing)

## Installation

```bash
# Clone or download shadowqa-cli
cd shadowqa-cli

# Install dependencies
npm install

# Build
npm run build

# Link globally (optional)
npm link
```

## Quick Start

### 1. Create Configuration in Target Repo

Create the following structure in your target repository:

```
your-frontend-repo/
├── shadowqa/
│   ├── appmap.json
│   ├── missions/
│   │   └── login-flow.yaml
│   └── fixtures/          # optional
```

Or use `--config-dir` to point to a separate configuration directory.

### 2. Set Environment Variables

You can set environment variables in two ways:

#### Option A: Using a `.env` file (recommended)

Create a `.env` file in the ShadowQA project root (same directory as `package.json`):

```bash
# .env file in shadowqa-cli/
OPENAI_API_KEY=sk-...
SHADOWQA_LLM_MODEL=gpt-4o

# For auto-ticketing (optional)
LINEAR_API_KEY=lin_api_...
LINEAR_TEAM_ID=team-uuid
LINEAR_PROJECT_ID=project-uuid

# For login steps (optional)
STAGING_USER_EMAIL=test@example.com
STAGING_USER_PASSWORD=testpassword

# URL allowlist (optional)
SHADOWQA_ALLOWED_BASEURL_REGEX=.*staging.*|localhost|127\.0\.0\.1
```

> **Note:** The `.env` file is automatically loaded when you run any ShadowQA command. It is already in `.gitignore` so your secrets won't be committed.

#### Option B: Export in shell

```bash
# Required for LLM features
export OPENAI_API_KEY="sk-..."

# Required for login step (if your mission uses it)
export STAGING_USER_EMAIL="test@example.com"
export STAGING_USER_PASSWORD="testpassword"

# Optional - for auto-ticketing
export LINEAR_API_KEY="lin_api_..."
export LINEAR_TEAM_ID="team-uuid"
export LINEAR_PROJECT_ID="project-uuid"  # optional

# Optional - customize URL allowlist (default requires 'staging' or localhost)
export SHADOWQA_ALLOWED_BASEURL_REGEX=".*staging.*|localhost|127\\.0\\.0\\.1"

# Optional - customize LLM model (default: gpt-4o)
export SHADOWQA_LLM_MODEL="gpt-4o"
```

### 3. Validate Configuration

```bash
shadowqa validate --repo /path/to/your-frontend-repo --mission login-flow
```

### 4. Run a Mission

```bash
shadowqa run \
  --repo /path/to/your-frontend-repo \
  --base-url https://staging.example.com \
  --mission login-flow
```

## Configuration Files

### appmap.json

Maps logical names to routes and selectors:

```json
{
  "routes": {
    "home": "/",
    "login": "/login",
    "dashboard": "/dashboard",
    "settings": "/settings"
  },
  "selectors": {
    "login.email": "[data-testid=\"email-input\"]",
    "login.password": "[data-testid=\"password-input\"]",
    "login.submit": "[data-testid=\"login-button\"]",
    "dashboard.welcome": "[data-testid=\"welcome-message\"]",
    "ui.spinner": "[data-testid=\"loading-spinner\"]",
    "nav.settings": "[data-testid=\"nav-settings\"]"
  },
  "apiPatterns": ["**/api/**", "**/graphql"]
}
```

### Mission YAML

Defines a user journey to test:

```yaml
name: login-flow
start: login
role: standard user

steps:
  - action: goto
    target: login

  - action: login
    # Uses STAGING_USER_EMAIL and STAGING_USER_PASSWORD
    # Fills login.email, login.password, clicks login.submit

  - action: waitForVisible
    target: dashboard.welcome
    timeout: 10000

  - action: assertRoute
    target: dashboard

  - action: click
    target: nav.settings

  - action: assertVisible
    target: settings.form

invariants:
  no_5xx: true
  no_uncaught_exceptions: true
  no_spinner_over_ms: 5000
  spinner_selector: ui.spinner

probes: []
```

## Supported Actions

| Action           | Description                      | Parameters                              |
| ---------------- | -------------------------------- | --------------------------------------- |
| `goto`           | Navigate to a route              | `target`: route key                     |
| `click`          | Click an element                 | `target`: selector key                  |
| `fill`           | Fill an input field              | `target`: selector key, `value`: text   |
| `assertVisible`  | Assert element is visible        | `target`: selector key                  |
| `assertRoute`    | Assert current URL matches route | `target`: route key                     |
| `waitForVisible` | Wait for element with timeout    | `target`: selector key, `timeout`: ms   |
| `login`          | Convenience login action         | Uses env vars, fills login.\* selectors |

## Invariants

Invariants are checked continuously during execution:

- **no_5xx**: Fail if any API response returns 5xx status
- **no_uncaught_exceptions**: Fail on JavaScript errors (pageerror)
- **no_spinner_over_ms**: Fail if spinner stays visible beyond threshold

## CLI Commands

### `shadowqa run`

Execute a mission against a staging environment.

```bash
shadowqa run \
  --repo <path>           # Path to target repository
  --base-url <url>        # Base URL of staging environment
  --mission <name>        # Mission name (without .yaml extension)
  [--config-dir <path>]   # Custom config directory
  [--debug]               # Enable debug logging
```

### `shadowqa validate`

Validate configuration without running tests.

```bash
shadowqa validate \
  --repo <path>           # Path to target repository
  --mission <name>        # Mission name to validate
  [--config-dir <path>]   # Custom config directory
  [--debug]               # Enable debug logging
```

## Artifacts

Artifacts are stored in `<config-dir>/artifacts/<run-id>/`:

```
artifacts/
└── 2026-01-31T10-30-00_abc12345/
    ├── test-plan.json        # Generated test plan
    ├── evidence.json         # Console/network errors collected
    ├── run-summary.json      # Run metadata and results
    ├── trace.zip             # Playwright trace (viewable with trace viewer)
    ├── failure-screenshot.png # Screenshot at failure (if failed)
    └── failure-summary.json  # AI analysis of failure (if failed)
```

### Viewing Traces

```bash
npx playwright show-trace artifacts/<run-id>/trace.zip
```

## Linear Ticket Behavior

When a run fails and Linear is configured:

1. ShadowQA analyzes the failure using LLM
2. Creates a Linear issue with:
   - Descriptive title based on failure
   - Priority based on severity (5xx = urgent)
   - Detailed reproduction steps
   - Evidence summary (console errors, network failures)
   - Artifact paths for investigation

If Linear is not configured, ShadowQA prints:

```
Linear not configured; skipping ticket creation.
```

## Using --config-dir

For shared configs across repos or keeping configs separate:

```bash
# Create config directory anywhere
mkdir -p /path/to/configs/my-app
cd /path/to/configs/my-app

# Add appmap.json and missions/
touch appmap.json
mkdir missions
touch missions/smoke-test.yaml

# Run with --config-dir
shadowqa run \
  --repo /path/to/any-frontend-repo \
  --base-url https://staging.example.com \
  --mission smoke-test \
  --config-dir /path/to/configs/my-app
```

Artifacts will be written to `/path/to/configs/my-app/artifacts/`.

## Security

- **URL Allowlist**: Only staging-like URLs are allowed by default
- **Redaction**: Secrets are redacted from LLM calls and logs
- **No secret persistence**: Credentials never saved to artifact files

## Development

```bash
# Build in watch mode
npm run dev

# Run directly
npm start -- run --repo ... --base-url ... --mission ...

# Or after linking
shadowqa run --repo ... --base-url ... --mission ...
```

## Sample Configuration

### appmap.json

```json
{
  "routes": {
    "home": "/",
    "login": "/login",
    "register": "/register",
    "dashboard": "/dashboard",
    "profile": "/profile",
    "settings": "/settings"
  },
  "selectors": {
    "login.email": "[data-testid=\"login-email\"]",
    "login.password": "[data-testid=\"login-password\"]",
    "login.submit": "[data-testid=\"login-submit\"]",
    "login.error": "[data-testid=\"login-error\"]",
    "dashboard.header": "[data-testid=\"dashboard-header\"]",
    "dashboard.userMenu": "[data-testid=\"user-menu\"]",
    "profile.name": "[data-testid=\"profile-name\"]",
    "profile.save": "[data-testid=\"profile-save\"]",
    "ui.spinner": ".loading-spinner",
    "ui.toast": "[data-testid=\"toast-message\"]"
  },
  "apiPatterns": ["**/api/**", "**/graphql"]
}
```

### missions/login-flow.yaml

```yaml
name: login-flow
start: login
role: authenticated user

steps:
  - action: goto
    target: login

  - action: assertVisible
    target: login.email

  - action: login

  - action: waitForVisible
    target: dashboard.header
    timeout: 15000

  - action: assertRoute
    target: dashboard

  - action: click
    target: dashboard.userMenu

  - action: assertVisible
    target: profile.name

invariants:
  no_5xx: true
  no_uncaught_exceptions: true
  no_spinner_over_ms: 8000
  spinner_selector: ui.spinner

probes: []
```

## Troubleshooting

### "Base URL does not match allowed pattern"

Set `SHADOWQA_ALLOWED_BASEURL_REGEX` to match your staging URL:

```bash
export SHADOWQA_ALLOWED_BASEURL_REGEX=".*your-domain.*"
```

### "OPENAI_API_KEY environment variable is required"

LLM features require an OpenAI API key. The tool will fall back to deterministic test plan generation if not set.

### "Login selectors must be defined"

Ensure your appmap.json has these selectors:

- `login.email`
- `login.password`
- `login.submit`

### Viewing detailed logs

Use `--debug` flag:

```bash
shadowqa run --debug --repo ... --base-url ... --mission ...
```

## License

MIT
