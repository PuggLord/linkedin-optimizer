# LinkedIn AI Optimizer

AI rewrites your LinkedIn headline and About section, then uploads it automatically. No copy-pasting.

## Setup

```bash
git clone https://github.com/PuggLord/linkedin-optimizer
cd linkedin-optimizer
npm install
npx playwright install chromium
node optimize.js
```

You'll be prompted for your OpenAI API key and LinkedIn credentials. Nothing is stored or sent anywhere — everything runs locally on your machine.

## Requirements

- Node.js 18+
- [OpenAI API key](https://platform.openai.com/api-keys)
- LinkedIn account

## Modes

**Build from scratch** — Answer a few questions (name, degree, skills, target role, best project) and the AI builds a full profile.

**Upgrade existing** — Reads your current LinkedIn profile and rewrites it sharper. Optionally specify a target role.

## License

MIT
