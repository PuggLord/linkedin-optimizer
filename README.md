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

## What it can do

- **Rewrite headline + about** — build from scratch or upgrade your existing profile
- **Add skills** — types each skill into LinkedIn's autocomplete and saves
- **Add projects** — fills in project name, description, and year
- **Write and post** — generates a LinkedIn post on any topic and publishes it

Pick any combination when you run it.

## License

MIT
