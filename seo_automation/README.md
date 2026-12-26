# Everappliance — Autonomous Weekly AI SEO Agent (OpenRouter + Gemini)

Supports **OpenRouter Free API Keys** (`OPENROUTER_API_KEY`) as well as **Google Gemini** (`GEMINI_API_KEY`).

## Quick Setup (GitHub)
1. **Add API Secret (Choose One or Both)**:
   - Go to your GitHub repo -> **Settings -> Secrets and variables -> Actions -> New repository secret**.
   - **Option A (OpenRouter Free Key — Recommended)**: Add secret name `OPENROUTER_API_KEY` with your `sk-or-v1-...` key from [openrouter.ai/keys](https://openrouter.ai/keys).
     - The script automatically uses `openrouter/free` and rotates through free fallback models (`google/gemini-2.0-flash-exp:free`, `meta-llama/llama-3.3-70b-instruct:free`, `deepseek/deepseek-chat-v3-0324:free`, `qwen/qwen3-32b:free`, `mistralai/mistral-small-3.1-24b-instruct:free`) if any free model is temporarily rate-limited.
     - Even if you paste an `sk-or-...` key into `GEMINI_API_KEY`, the script auto-detects it and routes to OpenRouter automatically.
   - **Option B (Google Gemini Key)**: Add secret name `GEMINI_API_KEY` with your Google AI Studio key.
2. **Enable PR Creation Permission**: Go to **Settings -> Actions -> General -> Workflow permissions**:
   - Select **Read and write permissions**
   - Check **Allow GitHub Actions to create and approve pull requests** -> **Save**.
3. **Schedule & Manual Run**: `.github/workflows/auto_seo_cron.yml` runs automatically every **Monday at 13:00 UTC** (7:00 AM / 8:00 AM Chicago time), or anytime manually from **Actions -> Weekly Autonomous AI Illinois SEO Agent -> Run workflow**.

## What It Updates Automatically
- Fetches live 7-day Illinois weather from Open-Meteo (Naperville, Schaumburg & Aurora).
- Generates a fresh seasonal appliance guide in strict JSON mode (zero emails, zero forms, zero currency symbols, phone `+1 (877) 915-0217`).
- Updates `index.html` (`AUTO_SEO_ARTICLE_START`..`END` block + `article:modified_time`) and homepage `<lastmod>` in `sitemap.xml`, then opens a clean Pull Request for review.

## Local Verification
```bash
# Dry-run check (no API call)
python3 seo_automation/auto_seo_updater.py --dry-run

# Live run with OpenRouter free key
OPENROUTER_API_KEY="sk-or-v1-..." python3 seo_automation/auto_seo_updater.py
```
