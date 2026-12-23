# GitHub App and AI setup

What the person who runs a Zync server has to do before pull requests, commits, Issues sync and the AI features work.

## 1. GitHub App

Open the App on GitHub: **Settings → Developer settings → GitHub Apps → your app → Permissions & events**.

| Repository permission | Access | Used for |
|---|---|---|
| Metadata | Read | Always needed |
| Contents | Read and write | Reading code, branches, merging |
| Pull requests | Read and write | Pull request status, merging |
| Issues | Read and write | Issues sync |
| Administration | Read and write | Repository settings and new repositories |

Subscribe to these events: **Push**, **Pull request**, **Issues**, **Repository**, **Member**.

- Webhook URL: `https://<your backend>/api/github-app/webhook`
- Webhook secret: the same value as `GITHUB_WEBHOOK_SECRET`

After you add a permission, **every person who already installed the App has to accept it** on GitHub
(Settings → Applications → Zync). Until then Zync says that the permission is missing.

## 2. Database index

The Issues sync needs a new index. Run this once after the deploy:

```bash
node backend/scripts/ops/ensure-indexes.js
```

## 3. AI services

Zync tries the services that are set up in this order: Kilo, Groq, Gemini. When one fails it asks the next one.
When all fail, the person sees an error. Zync never shows a made-up answer.

| Variable | Meaning |
|---|---|
| `GROQ_API_KEY` | Recommended. The only service used for private code by default. |
| `GROQ_MODEL`, `GROQ_FAST_MODEL` | Optional. Defaults: `openai/gpt-oss-120b` and `openai/gpt-oss-20b`. |
| `KILO_CODE_GATEWAY_URL`, `KILO_CODE_GATEWAY_API_KEY`, `KILO_CODE_GATEWAY_MODEL` | Optional. |
| `GEMINI_API_KEY` or `GEMINI_API_KEY_SECONDARY`, `GEMINI_MODEL` | Optional. Default model: `gemini-3.8-flash`. |

**Private repositories:** the free Kilo models and Gemini may keep what they are sent. Zync therefore never sends code or
commit messages from a private repository to them. Without `GROQ_API_KEY` (or a paid Kilo model) the AI refuses private
repositories and says why.
