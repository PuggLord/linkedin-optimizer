#!/usr/bin/env node
'use strict';

/**
 * LinkedIn AI Optimizer
 * Automatically rewrites your LinkedIn headline and About section using AI.
 * Usage: node optimize.js
 */

const { chromium } = require('playwright');
const readline = require('readline');
const https = require('https');
const path = require('path');

function ask(question, hidden = false) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  if (hidden) process.stdout.write(question);
  return new Promise(resolve => {
    if (hidden) {
      process.stdin.setRawMode(true);
      let input = '';
      process.stdin.on('data', function handler(ch) {
        ch = ch.toString();
        if (ch === '\n' || ch === '\r') {
          process.stdin.setRawMode(false);
          process.stdin.removeListener('data', handler);
          process.stdout.write('\n');
          rl.close();
          resolve(input);
        } else if (ch === '\u0003') {
          process.exit();
        } else {
          input += ch;
          process.stdout.write('*');
        }
      });
    } else {
      rl.question(question, ans => { rl.close(); resolve(ans.trim()); });
    }
  });
}

function callOpenAI(apiKey, prompt) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      model: 'gpt-4o-mini',
      max_tokens: 1024,
      messages: [{ role: 'user', content: prompt }],
    });
    const req = https.request({
      hostname: 'api.openai.com',
      path: '/v1/chat/completions',
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    }, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.error) { reject(new Error(parsed.error.message)); return; }
          const text = parsed.choices[0].message.content.trim();
          const match = text.match(/\{[\s\S]*\}/);
          resolve(JSON.parse(match ? match[0] : text));
        } catch (e) { reject(new Error('AI returned invalid response')); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function fillField(page, el, text) {
  await el.focus();
  await page.waitForTimeout(200);
  await page.evaluate(e => {
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
    document.execCommand('insertText', false, e._fillText);
    e.dispatchEvent(new Event('input', { bubbles: true }));
  }, Object.assign(el, { _fillText: text }));
  // Use evaluate with args instead
  await page.evaluate(({ text }) => {
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
    document.execCommand('insertText', false, text);
    const active = document.activeElement;
    active?.dispatchEvent(new Event('input', { bubbles: true }));
  }, { text });
  await page.waitForTimeout(300);
}

async function findAndFillActiveField(page, text) {
  await page.evaluate(({ text }) => {
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
    document.execCommand('insertText', false, text);
    const active = document.activeElement;
    active?.dispatchEvent(new Event('input', { bubbles: true }));
  }, { text });
}

(async () => {
  console.log('\n═══════════════════════════════════');
  console.log('   LinkedIn AI Optimizer');
  console.log('═══════════════════════════════════\n');

  const openaiKey = await ask('OpenAI API key (sk-...): ');
  const linkedinEmail = await ask('LinkedIn email: ');
  const linkedinPassword = await ask('LinkedIn password: ');

  console.log('\nWhat would you like to do?');
  console.log('  1. Build my profile from scratch');
  console.log('  2. Upgrade my existing profile');
  const mode = await ask('\nEnter 1 or 2: ');

  let prompt;
  if (mode === '1') {
    console.log('\nAnswer a few questions:\n');
    const name = await ask('Your name: ');
    const degree = await ask('Degree & major: ');
    const school = await ask('School: ');
    const role = await ask('Target role: ');
    const skills = await ask('Top skills (comma separated): ');
    const project = await ask('Best project or experience: ');

    prompt = `You are a professional LinkedIn profile writer.
Person: Name: ${name}, Degree: ${degree}, School: ${school}, Target role: ${role}, Skills: ${skills}, Project: ${project}
Return ONLY valid JSON: {"headline":"...","about":"..."}
Headline: max 220 chars, | separators, include role + top 2-3 skills.
About: 3 short paragraphs, specific and real, end with what they're looking for.`;
  } else {
    const targetRole = await ask('Target role (optional, press Enter to skip): ');
    prompt = null; // will be set after reading profile
    console.log('\nWill read your current profile and improve it.');
    if (targetRole) prompt = `__targetRole__${targetRole}`;
  }

  console.log('\nLaunching browser...');
  const browser = await chromium.launch({ headless: false, slowMo: 60 });
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);

  try {
    // Login
    process.stdout.write('Logging in... ');
    await page.goto('https://www.linkedin.com/login');
    await page.fill('#username', linkedinEmail);
    await page.fill('#password', linkedinPassword);
    await page.click('[type="submit"]');
    await page.waitForTimeout(4000);

    if (page.url().includes('checkpoint') || page.url().includes('challenge')) {
      console.log('\n2FA required — complete it in the browser, then press Enter here...');
      await ask('Press Enter when done: ');
    }
    console.log('done.');

    // Read profile if upgrading
    if (mode === '2') {
      process.stdout.write('Reading your profile... ');
      await page.goto('https://www.linkedin.com/in/me/', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(2000);

      const profileData = await page.evaluate(() => {
        const name = document.querySelector('h1')?.textContent?.trim() || '';
        const headline = document.querySelector('.text-body-medium.break-words')?.textContent?.trim() || '';
        let about = '';
        const aboutEl = document.getElementById('about');
        if (aboutEl) {
          const section = aboutEl.closest('section') || aboutEl.parentElement;
          about = section?.querySelector('span[aria-hidden="true"]')?.textContent?.trim() || '';
        }
        return { name, headline, about };
      });
      console.log('done.');

      const targetRole = prompt?.replace('__targetRole__', '') || '';
      prompt = `You are a professional LinkedIn optimizer.${targetRole ? ` Target role: ${targetRole}.` : ''}
Current: Name: "${profileData.name}", Headline: "${profileData.headline || 'none'}", About: "${profileData.about || 'none'}"
Return ONLY valid JSON: {"headline":"...","about":"..."}
Keep their real background. Make it sharper. Headline max 220 chars with | separators. About: 3 punchy paragraphs.`;
    }

    // Generate content
    process.stdout.write('Generating optimized profile with AI... ');
    const result = await callOpenAI(openaiKey, prompt);
    console.log('done.\n');
    console.log('─── Generated Headline ───');
    console.log(result.headline);
    console.log('\n─── Generated About ───');
    console.log(result.about);

    const confirm = await ask('\nLook good? Upload to LinkedIn? (y/n): ');
    if (confirm.toLowerCase() !== 'y') {
      console.log('Cancelled. No changes made.');
      await browser.close();
      return;
    }

    // Update headline
    process.stdout.write('\nUpdating headline... ');
    await page.goto('https://www.linkedin.com/in/me/edit/intro/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);
    await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"] .artdeco-modal__content');
      if (dialog) dialog.scrollTop = 500;
      window.scrollBy(0, 500);
    });
    await page.waitForTimeout(1500);

    const fields = await page.$$('input[type="text"], textarea, [contenteditable="true"], [contenteditable=""]');
    let headlineEl = null;
    for (const f of fields) {
      const txt = await page.evaluate(el => (el.value || el.textContent || '').trim(), f);
      const tag = await page.evaluate(el => el.tagName, f);
      if (tag === 'DIV' && txt.length > 5 && txt.length < 300) { headlineEl = f; break; }
    }
    if (!headlineEl) throw new Error('Could not find headline field');

    await headlineEl.click();
    await page.waitForTimeout(200);
    await page.evaluate(({ text }) => {
      document.execCommand('selectAll', false, null);
      document.execCommand('delete', false, null);
      document.execCommand('insertText', false, text);
      document.activeElement?.dispatchEvent(new Event('input', { bubbles: true }));
    }, { text: result.headline });
    await page.waitForTimeout(400);
    const saveBtn1 = await page.$('button:has-text("Save")');
    await saveBtn1?.click();
    await page.waitForTimeout(2000);
    console.log('done.');

    // Update about
    process.stdout.write('Updating about section... ');
    await page.goto('https://www.linkedin.com/in/me/edit/forms/summary/new/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);

    const aboutFields = await page.$$('textarea, [contenteditable="true"], [contenteditable=""]');
    if (!aboutFields.length) throw new Error('Could not find About field');
    await aboutFields[0].click();
    await page.waitForTimeout(200);
    await page.evaluate(({ text }) => {
      document.execCommand('selectAll', false, null);
      document.execCommand('delete', false, null);
      document.execCommand('insertText', false, text);
      document.activeElement?.dispatchEvent(new Event('input', { bubbles: true }));
    }, { text: result.about });
    await page.waitForTimeout(400);
    const saveBtn2 = await page.$('button:has-text("Save")');
    await saveBtn2?.click();
    await page.waitForTimeout(2000);
    console.log('done.');

    console.log('\n✓ Profile updated successfully!');
    console.log('Check linkedin.com to see your new profile.\n');
  } catch (e) {
    console.error('\nError:', e.message);
  }

  await ask('Press Enter to close the browser: ');
  await browser.close();
})();
