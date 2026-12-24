# 26 — AI client

`backend/services/aiClient.js` is the only place that talks to an AI service. It tries Kilo, Groq and Gemini in turn, as far as they are set up.

- Every request has a JSON schema. An answer that was cut off or does not fit is refused, and the next service is asked.
- When all fail it throws an `AiError` with a message for the person. Callers must show it and never make up an answer.
- `privateData: true` keeps private code away from services that may keep what they are sent (free Kilo models and Gemini).

The main server does all of this. `kilo-gateway-server.js`, the former separate service, is no longer used by the web app.

Setup: [GitHub App and AI setup](../guides/GITHUB_APP_AND_AI_SETUP.md)
