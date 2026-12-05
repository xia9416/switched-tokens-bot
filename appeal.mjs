import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = 'https://panel.switched.cloud';
const USER = process.env.SC_USERNAME;
const PASS = process.env.SC_PASSWORD;
fs.mkdirSync('artifacts', { recursive: true });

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

async function dump(label, limit = 3000) {
  const info = await page.evaluate((limit) => {
    const clean = (s) => s.replace(/\s+/g, ' ').trim();
    const mask = (s) => s.replace(/[\w.+-]+@[\w.-]+\.\w+/g, '[email]');
    return {
      url: location.href,
      title: document.title,
      text: mask(clean(document.body.innerText)).slice(0, limit),
      links: [...document.querySelectorAll('a')]
        .map((a) => ({ text: clean(a.innerText), href: a.href }))
        .filter((x) => /support|ticket|discord|contact|appeal|review/i.test(x.text + ' ' + x.href))
        .slice(0, 20),
      fields: [...document.querySelectorAll('input,textarea,select,button')]
        .map((e) => ({
          tag: e.tagName,
          type: e.type || '',
          name: e.name || '',
          placeholder: e.placeholder || '',
          text: clean(e.innerText).slice(0, 80),
        }))
        .slice(0, 40),
    };
  }, limit).catch((e) => ({ error: e.message.split('\n')[0], url: page.url() }));
  console.log(`===== ${label} =====`);
  console.log(JSON.stringify(info, null, 2));
}

try {
  await page.goto(`${BASE}/tokens`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2000);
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
  }
  await page.goto(`${BASE}/tokens`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await dump('tokens');

  const support = await page.evaluate(() => {
    const a = [...document.querySelectorAll('a')].find((x) => /support|ticket|appeal|review/i.test((x.innerText || '') + ' ' + (x.href || '')));
    return a ? a.href : '';
  });
  if (support) {
    console.log(`support url: ${support}`);
    await page.goto(support, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(4000);
    await dump('support-page', 4000);
  } else {
    console.log('no support link found');
  }
} catch (error) {
  console.log(`ERROR: ${error.message.split('\n')[0]}`);
  await dump('error-page');
}

await page.screenshot({ path: 'artifacts/appeal-inspect.png', fullPage: true }).catch(() => {});
console.log('screenshot: artifacts/appeal-inspect.png (runner-local, not uploaded)');
await browser.close();
