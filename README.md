# Letustradenow

A self-hosted, visual trading-bot builder on the Deriv WebSocket API. Drag-and-drop
strategy building with Blockly, an interactive SmartCharts chart, automated strategy
execution, dashboard tooling, and a live-data Strategy Hub.

> **Note:** This is an **[Rsbuild](https://rsbuild.dev) + React Router** single-page
> app (not Next.js). The commands, build output, and environment variables below
> differ accordingly.

## Prerequisites

- Node.js 20.x

## Step 1: Register Your App ID

1. Log in to your Deriv account and go to the [API Token page](https://app.deriv.com/account/api-token) to create a token with the required scopes.
2. Navigate to [App Registration](https://developers.deriv.com/dashboard/) and register a new application.
3. Set the **Redirect URI** to the URL where you will host this app (e.g. `http://localhost:4003` for local development).
4. Copy the **App ID** shown after registration — you will need it in the next step.

## Step 2: Configure `.env`

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

```env
# Required: Deriv app id — drives OAuth login/sign-up and WebSocket connections.
NEXT_PUBLIC_DERIV_APP_ID=your_app_id_here

# Optional: environment + affiliate attribution.
NEXT_PUBLIC_DERIV_ENV=production
NEXT_PUBLIC_DERIV_REFERRAL_LINK=your_referral_link_here

# Optional: partner app name shown in the header and browser tab.
NEXT_PUBLIC_DERIV_APP_NAME=Letustradenow

# Optional: Google Drive integration (leave blank to disable).
GD_CLIENT_ID=
GD_APP_ID=
GD_API_KEY=
```

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_DERIV_APP_ID` | Deriv app id issued for your registered app. Drives OAuth login/sign-up and WebSocket connections. Without it, Log in / Sign up stay disabled. |
| `NEXT_PUBLIC_DERIV_ENV` | `production` for live Deriv endpoints; `preview` (or `staging`) for staging. Read by both the bot's URL resolver and `@deriv/core` for OAuth. |
| `NEXT_PUBLIC_DERIV_REFERRAL_LINK` | Affiliate referral link — appended as `affiliate_token` / `utm_campaign` on OAuth (optional). |
| `NEXT_PUBLIC_DERIV_APP_NAME` | Partner app name for the header mark and document title (optional; falls back to `brand.config.json`). |
| `GD_CLIENT_ID` / `GD_APP_ID` / `GD_API_KEY` | Google Drive integration credentials for saving/loading strategies (optional). |

> These variables are injected at **build time** via Rsbuild's `source.define`
> (see `rsbuild.config.ts`), so re-build after changing them.

## Step 3: Local Development

```bash
npm install
npm run dev
```

The app is available at `http://localhost:4003`. (`npm run dev` and `npm run build`
regenerate brand CSS via `predev` / `prebuild` — see Branding below.)

## Step 4: Build for Production

```bash
npm run build
```

This produces a static build in the `dist/` directory (Rsbuild output — there is no
`.next`/`out`). Serve the contents of `dist/` from any web server or static host.
Smartcharts engine assets are copied into `dist/js/smartcharts/` during the build.

## Google Drive integration (optional)

Saving/loading strategies to Google Drive stays disabled unless `GD_CLIENT_ID`,
`GD_APP_ID`, and `GD_API_KEY` are all set. **If it's not set up in your host
environment yet:**

1. **Get the credentials** — follow Google's [Picker set-up guide](https://developers.google.com/workspace/drive/picker/guides/web-picker#set-up-environment):
   enable the **Google Picker API** + **Drive API**, then create an **OAuth 2.0
   Client ID** (Web application) and an **API key**. Use the project number as `GD_APP_ID`.
2. **Authorize your domain** — add your deployed URL (e.g. `https://your-app.vercel.app`)
   to the OAuth client's **Authorized JavaScript origins** (exact origin; no wildcards).
3. **Set them in your host env — not in source** — add the three vars to your host
   (Vercel → Settings → Environment Variables; Heroku → Settings → Config Vars).
   Don't commit them to the repo.
4. **Rebuild** — they're baked in at build time (`source.define`), so trigger a new build/deploy.

> Deploying via Deriv App Builder? Open your app in **Edit** mode and enter these
> three values — App Builder injects them into your host environment for you
> (never into the app source).

## Branding & White-labeling

Branding (logo, primary color, fonts, app name) is driven by **`brand.config.json`**,
not Next.js config:

- **Colors / fonts / app name** — edit `brand.config.json`, then run
  `npm run generate:brand-css` to bake the values into the theme CSS variables. This
  runs automatically on `npm run dev` and `npm run build`.
- **Logo** — drop a `public/logo.<png|jpg|jpeg|webp>` to set the header logo; it is also
  used as the favicon. Without it, a letter badge (the app name's first letter) is shown.
- **Theme** — a light/dark toggle lives in the header; the chart re-themes with it.

When assembled by the App Builder, these are configured for you (logo upload, color,
font, and app name are injected at deploy time).

## Odd Even Bot

Select **Odd Even Bot** in Free Bots and load it into Bot Builder. Choose a supported market and connect a Deriv demo or real account. The supplied trading parameters and recovery settings remain configurable in the workspace. If both contract types are enabled, set `Even_Or_Odd??_For_Even(0)_For_Odd(1)` to `0` for Digit Even or `1` for Digit Odd; selecting a single contract type uses that type. Set `Consecutive_digits` to the number of consecutive matching digits required, from 1 to 1000; the default is 1.

The bot buys Digit Even after the configured number of even digits, or Digit Odd after the configured number of odd digits. It uses the market's price precision and waits for a fresh streak after a connection change. The shared feed discards ticks with duplicate timestamps; after a discarded update, the bot waits for a streak of retained ticks so it does not mistake non-consecutive digits for a signal. Markets with multiple ticks in the same second may therefore produce missed signals. The existing purchase and recovery safeguards remain in effect.

## Matching Pair Over 2 Under 7 Bot

Select **Matching Pair Over 2 Under 7 Bot** in Free Bots, connect a demo or real account and configure the market and trade settings in Bot Builder. Keep the contract type set to **Both** and use a stake-based trade. It keeps the configurable stake, duration, profit threshold, consecutive-loss limit and loss-recovery settings from the previous bot. An optional monetary stop loss defaults to 0 (disabled). Martingale defaults to off and its multiplier defaults to 2; when enabled it uses the previous confirmed buy price after a loss and resets to the base stake after a win. When off, the original recovery formula remains active and can increase the stake after a loss. Review the settings before running it.

Set **Volatility markets (ALL, CURRENT or symbols)** to `ALL` to scan available Volatility markets, `CURRENT` to use the market in Trade parameters, or a comma-separated list such as `R_10,1HZ75V`. The bot takes the first valid live signal on its originating market and permits one active contract across the scan. It waits for two live ticks on each market before using that market. If the connection or account changes, it stops; check the account and any open contract before restarting.

Two identical consecutive even digits trigger Digit Over 2; two identical consecutive odd digits trigger Digit Under 7. Any two different digits produce no trade, including digits of the same parity. The bot fixes the barrier at 2 or 7 for each respective purchase, regardless of the trade-parameter prediction value. It selects the contract automatically, analyses the latest pair once per signal, and uses single-attempt purchase and settlement handling. Payout-based blocks are not supported because both contracts require different barriers. The duplicate-timestamp and reconnect behavior described above also applies to this bot.

## Digit Over 2 Odd Digit Trigger

When **Digit Over 2 Odd Digit Trigger** is loaded into Bot Builder, choose a supported market and connect a Deriv demo or real account. Set the duration in Trade parameters (default two ticks) and adjust the initial stake (default 0.50), take profit, stop loss, Martingale toggle, multiplier (default 2), maximum steps and maximum stake in the initialization blocks. The standard Run and Stop controls operate the bot. A limit of zero disables take profit or stop loss; Martingale is off by default.

The bot reads the market's displayed tick precision and buys a Digit Over 2 contract after an odd live digit when no contract is active. It ignores signals while a purchase or contract is outstanding. After a loss, enabled Martingale multiplies the last stake, subject to the configured step, maximum stake and stop-loss exposure limits; a win resets the stake. Every recovery still requires a fresh odd digit. The session stops if the next stake would breach a limit. Trading uses actual account contracts; no simulated contracts are generated.

The bot uses the application's authenticated WebSocket and rechecks confirmed open contracts on reconnection before resuming. If a purchase is unconfirmed when the connection fails, it stops and requires the account to be checked before restarting. The run panel shows live digits, trade results, risk settings and signal-to-purchase-confirmation latency. Deriv may reject a stake or market that is unavailable to the selected account.
