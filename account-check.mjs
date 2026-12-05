import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = 'https://panel.switched.cloud';
const USER = process.env.SC_USERNAME;
const PASS = process.env.SC_PASSWORD;
const ARTIFACTS = 'artifacts';
fs.mkdirSync(ARTIFACTS, { recursive: true });

const browser = await chromium.launch({
  headless: false,
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=en-US'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
await context.addInitScript(() => {
  Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
});
const page = await context.newPage();

async function report(label) {
  const info = await page.evaluate(() => {
    const clean = (s) => s.replace(/\s+/g, ' ').trim();
    const alerts = [...document.querySelectorAll('[role="alert"], .alert, .alert-danger, .alert-warning, .error, .notice, .flash, h1, h2')]
      .map((e) => clean(e.innerText)).filter(Boolean).slice(0, 12);
    const lines = document.body.innerText.split('\n').map(clean).filter(Boolean);
    const hits = lines
      .filter((l) => /suspend|disabled|banned|locked|terminated|deactivated|blocked|closed|violat|abuse/i.test(l))
      .slice(0, 20);
    const rows = [...document.querySelectorAll('.ph-earn-row')].map((r) => clean(r.innerText));
    const body = clean(document.body.innerText).replace(/[\w.+-]+@[\w.-]+\.\w+/g, '[email]').slice(0, 1500);
    return {
      url: location.href,
      title: document.title,
      alerts,
      hits,
      balance: document.querySelector('.ph-eco-value')?.textContent || null,
      streak: rows.find((r) => r.startsWith('Daily streak')) || null,
      providers: rows.filter((r) => /^(Linkvertise|Cuty|AdFoc\.us)/.test(r)),
      body,
    };
  }).catch((e) => ({ error: e.message.split('\n')[0], url: page.url() }));
  console.log(`===== ${label} =====`);
  console.log(JSON.stringify(info, null, 2));
}

try {
  await page.goto(`${BASE}/tokens`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2000);
  await report('landing');

  if (await page.locator('#login').count()) {
    await page.fill('#login', USER);
    await page.fill('#password', PASS);
    await page.check('#remember').catch(() => {});
    await page.waitForTimeout(1000);
    for (let i = 0; i < 15; i++) {
      const token = await page.$eval('input[name="cf-turnstile-response"]', (el) => el.value).catch(() => '');
      if (token) break;
      const box = await page.locator('.cf-turnstile').boundingBox().catch(() => null);
      if (box) await page.mouse.click(box.x + 30, box.y + box.height / 2);
      await page.waitForTimeout(2000);
    }
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForTimeout(5000);
    await report('after-login');
    if (!page.url().includes('panel.switched.cloud')) {
      await page.waitForTimeout(10000);
      await report('after-wait');
    }
    if (page.url().includes('panel.switched.cloud')) {
      await page.goto(`${BASE}/tokens`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
      await page.waitForTimeout(2500);
      await report('tokens');
    }
  }
} catch (error) {
  console.log(`ERROR: ${error.message.split('\n')[0]}`);
  await report('error-page');
}

await page.screenshot({ path: `${ARTIFACTS}/account-check.png`, fullPage: true }).catch(() => {});
console.log('screenshot: artifacts/account-check.png (runner-local, not uploaded)');
await browser.close();
