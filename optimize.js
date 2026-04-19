#!/usr/bin/env node
'use strict';

const { chromium } = require('playwright');
const readline = require('readline');
const https = require('https');

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, ans => { rl.close(); resolve(ans.trim()); }));
}

function callOpenAI(apiKey, messages) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ model: 'gpt-4o-mini', max_tokens: 1500, messages });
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
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.error) { reject(new Error(parsed.error.message)); return; }
          const text = parsed.choices[0].message.content.trim();
          const match = text.match(/\{[\s\S]*\}/);
          resolve(JSON.parse(match ? match[0] : text));
        } catch { reject(new Error('AI returned invalid response. Try again.')); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function typeInField(page, text) {
  await page.evaluate(({ text }) => {
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
    document.execCommand('insertText', false, text);
    document.activeElement?.dispatchEvent(new Event('input', { bubbles: true }));
    document.activeElement?.dispatchEvent(new Event('change', { bubbles: true }));
  }, { text });
  await page.waitForTimeout(300);
}

async function clickSave(page) {
  const btn = await page.$('button:has-text("Save")');
  if (!btn) throw new Error('Save button not found');
  await btn.click();
  await page.waitForTimeout(2500);
}

async function login(page, email, password) {
  process.stdout.write('Logging in... ');
  await page.goto('https://www.linkedin.com/login');
  await page.fill('#username', email);
  await page.fill('#password', password);
  await page.click('[type="submit"]');
  await page.waitForTimeout(4000);
  if (page.url().includes('checkpoint') || page.url().includes('challenge')) {
    console.log('\n2FA required — complete it in the browser, then press Enter...');
    await ask('Press Enter when done: ');
  }
  console.log('done.');
}

async function readProfile(page) {
  await page.goto('https://www.linkedin.com/in/me/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  return page.evaluate(() => {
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
}

// ── UPDATE HEADLINE + ABOUT ──
async function updateHeadlineAndAbout(page, headline, about) {
  // Headline
  process.stdout.write('Updating headline... ');
  await page.goto('https://www.linkedin.com/in/me/edit/intro/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const d = document.querySelector('[role="dialog"] .artdeco-modal__content');
    if (d) d.scrollTop = 500;
    window.scrollBy(0, 500);
  });
  await page.waitForTimeout(1500);

  const fields = await page.$$('[contenteditable="true"], [contenteditable=""]');
  let headlineEl = null;
  for (const f of fields) {
    const txt = await page.evaluate(el => el.textContent.trim(), f);
    if (txt.length > 5 && txt.length < 300) { headlineEl = f; break; }
  }
  if (!headlineEl) throw new Error('Headline field not found');
  await headlineEl.click();
  await typeInField(page, headline);
  await clickSave(page);
  console.log('done.');

  // About
  process.stdout.write('Updating about... ');
  await page.goto('https://www.linkedin.com/in/me/edit/forms/summary/new/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const aboutFields = await page.$$('textarea, [contenteditable="true"], [contenteditable=""]');
  if (!aboutFields.length) throw new Error('About field not found');
  await aboutFields[0].click();
  await typeInField(page, about);
  await clickSave(page);
  console.log('done.');
}

// ── ADD SKILLS ──
async function addSkills(page, skills) {
  console.log(`\nAdding ${skills.length} skill(s)...`);
  for (const skill of skills) {
    process.stdout.write(`  + ${skill}... `);
    try {
      await page.goto('https://www.linkedin.com/in/me/edit/forms/skill/new/', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(3000);

      // Type skill name into the autocomplete input
      const input = await page.$('input[id*="skill"], input[placeholder*="skill"], input[placeholder*="Skill"]');
      if (!input) { console.log('field not found, skipping'); continue; }

      await input.click();
      await input.fill(skill);
      await page.waitForTimeout(1500);

      // Pick first suggestion
      const suggestion = await page.$('[role="option"]:first-child, .basic-typeahead__selectable:first-child, li[role="option"]:first-child');
      if (suggestion) {
        await suggestion.click();
      } else {
        // No suggestion, try pressing Enter
        await page.keyboard.press('Enter');
      }
      await page.waitForTimeout(800);
      await clickSave(page);
      console.log('done.');
    } catch (e) {
      console.log(`failed (${e.message})`);
    }
  }
}

// ── ADD PROJECT ──
async function addProject(page, project) {
  process.stdout.write(`\nAdding project "${project.name}"... `);
  try {
    await page.goto('https://www.linkedin.com/in/me/edit/forms/project/new/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);

    await page.waitForSelector('[role="dialog"], form', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1000);

    // Project name (first text input in the form)
    const nameInput = page.locator('input[type="text"]').first();
    if (await nameInput.isVisible({ timeout: 5000 }).catch(() => false)) {
      await nameInput.click();
      await nameInput.fill(project.name);
      await page.waitForTimeout(500);
    }

    // Description — LinkedIn project form uses a plain textarea
    // URL goes in description since the form has no URL field
    const fullDesc = project.url
      ? `${project.description}\n\n${project.url}`
      : project.description;
    const descField = page.locator('textarea').first();
    if (await descField.isVisible({ timeout: 3000 }).catch(() => false)) {
      await descField.click();
      await descField.fill(fullDesc);
      await page.waitForTimeout(500);
    }

    await clickSave(page);
    console.log('done.');
  } catch (e) {
    console.log(`failed (${e.message})`);
  }
}

// ── CREATE POST ──
async function createPost(page, content) {
  process.stdout.write('\nCreating LinkedIn post... ');
  try {
    await page.goto('https://www.linkedin.com/feed/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);

    // Click "Start a post" — LinkedIn renders this as a non-button element
    const startPost = page.getByText('Start a post').first();
    if (!await startPost.isVisible({ timeout: 5000 }).catch(() => false)) throw new Error('"Start a post" element not found');
    await startPost.click();
    await page.waitForTimeout(2000);

    // Type post content
    const postField = page.locator('[contenteditable="true"][role="textbox"], .ql-editor, [contenteditable="true"][data-placeholder]').first();
    if (!await postField.isVisible({ timeout: 5000 }).catch(() => false)) throw new Error('Post field not found');
    await postField.click();
    await typeInField(page, content);
    await page.waitForTimeout(500);

    // Click Post button
    const postBtn = page.locator('button').filter({ hasText: /^Post$/ }).first();
    const postBtnAlt = page.locator('button.share-actions__primary-action').first();
    const btn = await postBtn.isVisible({ timeout: 3000 }).catch(() => false)
      ? postBtn
      : await postBtnAlt.isVisible({ timeout: 2000 }).catch(() => false) ? postBtnAlt : null;
    if (!btn) throw new Error('Post button not found');

    const confirm = await ask('Post is ready. Publish it? (y/n): ');
    if (confirm.toLowerCase() === 'y') {
      await btn.click();
      await page.waitForTimeout(3000);
      console.log('done.');
    } else {
      console.log('cancelled.');
    }
  } catch (e) {
    console.log(`failed (${e.message})`);
  }
}

// ── MAIN ──
(async () => {
  console.log('\n═══════════════════════════════════');
  console.log('   LinkedIn AI Optimizer');
  console.log('═══════════════════════════════════\n');

  const openaiKey = await ask('OpenAI API key (sk-...): ');
  const linkedinEmail = await ask('LinkedIn email: ');
  const linkedinPassword = await ask('LinkedIn password: ');

  console.log('\nWhat would you like to do? (you can pick multiple)\n');
  console.log('  1. Rewrite headline + about');
  console.log('  2. Add skills');
  console.log('  3. Add a project');
  console.log('  4. Write and post a LinkedIn post');
  console.log('  5. All of the above');
  const choice = await ask('\nEnter numbers separated by commas (e.g. 1,2,3): ');
  const choices = choice === '5' ? ['1','2','3','4'] : choice.split(',').map(s => s.trim());

  // Collect info
  let userData = {};
  let profileMode = 'upgrade';

  if (choices.includes('1')) {
    console.log('\nProfile mode:');
    console.log('  1. Build from scratch');
    console.log('  2. Upgrade my existing profile');
    profileMode = await ask('Enter 1 or 2: ');
    if (profileMode === '1') {
      userData.name = await ask('Your name: ');
      userData.degree = await ask('Degree & major: ');
      userData.school = await ask('School: ');
      userData.role = await ask('Target role: ');
      userData.skills = await ask('Top skills (comma separated): ');
      userData.project = await ask('Best project or experience: ');
    } else {
      userData.role = await ask('Target role (optional, press Enter to skip): ');
    }
  }

  let skillsToAdd = [];
  if (choices.includes('2')) {
    const s = await ask('\nSkills to add (comma separated): ');
    skillsToAdd = s.split(',').map(x => x.trim()).filter(Boolean);
  }

  let projectData = null;
  if (choices.includes('3')) {
    console.log('\nProject details:');
    projectData = {
      name: await ask('Project name: '),
      description: await ask('Short description: '),
      url: await ask('Project URL (optional, press Enter to skip): '),
      year: await ask('Year (optional): '),
    };
  }

  let postTopic = '';
  if (choices.includes('4')) {
    postTopic = await ask('\nWhat should the post be about? (e.g. "just finished my stock prediction project"): ');
  }

  // Launch browser
  console.log('\nLaunching browser...');
  const browser = await chromium.launch({ headless: false, slowMo: 60 });
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);

  try {
    await login(page, linkedinEmail, linkedinPassword);

    // Generate AI content
    let generatedProfile = null;
    let generatedPost = null;

    if (choices.includes('1')) {
      let prompt;
      if (profileMode === '1') {
        prompt = `Write an optimized LinkedIn profile.
Person: Name: ${userData.name}, Degree: ${userData.degree}, School: ${userData.school}, Target role: ${userData.role}, Skills: ${userData.skills}, Project: ${userData.project}
Return ONLY valid JSON: {"headline":"...","about":"..."}
Headline max 220 chars with | separators. About: 3 short real paragraphs.`;
      } else {
        process.stdout.write('Reading current profile... ');
        const current = await readProfile(page);
        console.log('done.');
        prompt = `Improve this LinkedIn profile${userData.role ? ` for ${userData.role} roles` : ''}.
Current: Name: "${current.name}", Headline: "${current.headline || 'none'}", About: "${current.about || 'none'}"
Return ONLY valid JSON: {"headline":"...","about":"..."}
Keep real background. Headline max 220 chars with | separators. About: 3 punchy paragraphs.`;
      }
      process.stdout.write('Generating profile content... ');
      generatedProfile = await callOpenAI(openaiKey, [{ role: 'user', content: prompt }]);
      console.log('done.');
      console.log('\n── Headline ──\n' + generatedProfile.headline);
      console.log('\n── About ──\n' + generatedProfile.about);
    }

    if (choices.includes('4')) {
      process.stdout.write('Generating post... ');
      const postResult = await callOpenAI(openaiKey, [{
        role: 'user',
        content: `Write a LinkedIn post about: "${postTopic}".
Keep it short (3-5 sentences), genuine, no hashtag spam (max 3 relevant hashtags at the end), no cringe.
Return ONLY valid JSON: {"post":"..."}`
      }]);
      generatedPost = postResult.post;
      console.log('done.');
      console.log('\n── Post ──\n' + generatedPost);
    }

    const go = await ask('\nLooks good? Proceed with all updates? (y/n): ');
    if (go.toLowerCase() !== 'y') {
      console.log('Cancelled.');
      await browser.close();
      return;
    }

    if (generatedProfile) await updateHeadlineAndAbout(page, generatedProfile.headline, generatedProfile.about);
    if (skillsToAdd.length) await addSkills(page, skillsToAdd);
    if (projectData) await addProject(page, projectData);
    if (generatedPost) await createPost(page, generatedPost);

    console.log('\n✓ All done! Check linkedin.com to see your updated profile.\n');
  } catch (e) {
    console.error('\nError:', e.message);
  }

  await ask('Press Enter to close the browser: ');
  await browser.close();
})();
