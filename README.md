# switched-tokens-bot

Claims the **Daily streak** Cloud Token and completes the sponsored-link tasks (Linkvertise, Cuty, AdFoc.us) on https://panel.switched.cloud/tokens. One workflow run does everything: a main job claims streak/Cuty/AdFoc.us, then eight parallel WARP workers finish Linkvertise and pick up any remaining AdFoc.us quota.

## How it works

1. Opens `panel.switched.cloud/tokens` in a real headed Chromium (under Xvfb).
2. Follows the Zaleris SSO redirect, fills the credentials, completes the Cloudflare Turnstile widget, and signs in.
3. Claims the Daily streak card when it is available.
4. Reads the "Ways to earn" cards and completes every task that still has quota:
   - **AdFoc.us** — waits out the interstitial, follows the skip link back to the panel.
   - **Cuty** — clears the ad ladder, solves the inline Cloudflare Turnstile by clicking the challenge frame itself, waits out the countdown, and follows the final `Go` link.
   - **Linkvertise** — opens the link, chooses the **Watch Ads** option when it is offered, clicks the ad's own CTA (for example `Learn more` or `Compare VPNs`), clears the three ad steps, then presses **Open here** on the post page to return to the panel. When only the 60-minute **Wait** option is offered, the bot waits out the timer and then continues with the unlocked ads option.
5. Re-reads the tokens page and logs the final balance.

Every step is idempotent: a task that is already claimed is a no-op, and a link that does not complete is retried or skipped without failing the run.

## Repository secrets

| Secret | Value |
| --- | --- |
| `SC_USERNAME` | switched.cloud / Zaleris username |
| `SC_PASSWORD` | switched.cloud / Zaleris password |
| `NOTIFY_WEBHOOK` | Optional Discord-compatible webhook URL for result summaries |

Credentials are read from the environment and never written to disk or logs.

## Schedule

- `.github/workflows/claim-all.yml` runs at `00:12` and `12:12` UTC. Each run first claims the Daily streak, Cuty and AdFoc.us, then starts eight parallel Linkvertise workers behind the official Cloudflare WARP client. The second time is only a fallback; the run is idempotent and exits early when the daily quota is already full.
- Each WARP worker claims up to two Linkvertise links per attempt and can rotate to a new WARP IP up to two more times, so one run covers the per-visitor Linkvertise wait without manual re-triggering. Workers 1 and 2 also retry AdFoc.us on a fresh WARP IP, because AdFoc.us appears to allow only about two links per egress IP per day.
- `.github/workflows/keepalive.yml` touches `.github/keepalive` weekly. The commit keeps GitHub from disabling scheduled workflows after 60 days of repository inactivity. GitHub schedules remain best-effort, so they can still be delayed or dropped.
- The workflow also supports manual `workflow_dispatch`. Edit the `cron` entries to change the timing.

## Reliability

- Navigation retries twice; the Turnstile checkbox is clicked up to 3 times with 15s polling.
- The streak POST retries up to 3 times on `419` (CSRF refresh), `5xx`, and network errors, then verifies the card state.
- Ad providers are processed independently: one provider failing does not stop the others.
- Linkvertise has per-link "action walls". The bot handles the `Watch Ads` wall, the resumed-in-progress wall, and the `Wait` wall (by waiting for the timer to unlock the ads option). Ad CTAs vary by advertiser (`Learn more`, `Compare VPNs`, ...), so the bot detects and clicks the visible ad CTA instead of relying on one label.
- Cuty's inline Turnstile widget can be taller than its visible checkbox; the bot clicks the Cloudflare challenge frame directly, which is more reliable than guessing the container center.
- The WARP job fixes DNS (`1.1.1.1`, `8.8.8.8`, plus IPv6 `2606:4700:4700::1111` and `::1001`) before downloading the client, resolves every package version from the apt repository, falls back to a cached `.deb` when the repository is unavailable, retries registration/connect, staggers workers, and verifies `warp=on` before running. WARP comes up dual-stack: the log prints `WARP_IPV4`, `WARP_IPV6`, the WARP resolver list, and a `curl -6` trace; an IPv6 failure only warns because IPv4 still works. When a worker earns fewer than two links, quota remains, and the log shows a wait or unreflected completion, it rotates WARP and retries, up to three attempts. Duplicate WARP IPs can still hit the 60-minute Linkvertise wait; the run is best-effort and the next scheduled run tops up.
- Chrome is provisioned by `browser-actions/setup-chrome`; the runner's preinstalled Chrome is the fallback.
- The bot writes the `RESULT`/`FINAL` summary to the Actions job summary. If `NOTIFY_WEBHOOK` is set, the same summary is posted to the webhook.
- All jobs share the `switched-token-account` concurrency group, so a run never mutates the account at the same time as another run.
- The run is idempotent, so a duplicate or delayed scheduled run is harmless.
- Missing credentials fail before the browser starts. Failures save a screenshot on the runner and exit non-zero with a clear message; screenshots are not uploaded because the repository is public.

## Optional environment overrides

| Variable | Default | Purpose |
| --- | --- | --- |
| `PROVIDERS` | `streak,linkvertise,adfocus,cuty` | Comma-separated subset to run |
| `MAX_LINKVERTISE` | `10` | Upper bound on Linkvertise links per run |
| `MAX_ADFOCUS` | `4` | Upper bound on AdFoc.us links per run |
| `MAX_CUTY` | `2` | Upper bound on Cuty links per run |
| `LINKVERTISE_WAIT_MIN` | `65` | Longest Linkvertise `Wait` counter (minutes) to wait out; `0` skips wait-only links |
| `CHROME_PATH` | auto | Explicit Chrome/Chromium binary |

## Run locally

```bash
npm ci
SC_USERNAME='...' SC_PASSWORD='...' xvfb-run -a -s "-screen 0 1440x900x24" node bot.mjs
```

A display is required because the script launches a headed browser; on a desktop session `xvfb-run` can be omitted.
