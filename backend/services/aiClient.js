const axios = require('axios');
const { RequestError } = require('../utils/requestError');

const MESSAGES = {
  unset: 'AI is not set up on this Zync server yet.',
  privateOnly:
    'This repository is private, and the AI set up on this Zync server may keep what it is sent. Ask the person who runs the server to set GROQ_API_KEY.',
  busy: 'The AI is busy right now. Nothing was changed. Please try again in a few minutes.',
  unusable: 'The AI gave an answer that Zync could not use. Nothing was changed. Please try again.',
  down: 'The AI did not answer. Nothing was changed. Please try again in a few minutes.',
};

class AiError extends RequestError {
  constructor(reason) {
    super(503, MESSAGES[reason]);
    this.reason = reason;
  }
}

const providers = ({ fast = false } = {}) => {
  const env = process.env;
  const list = [];
  if (env.KILO_CODE_GATEWAY_URL && env.KILO_CODE_GATEWAY_API_KEY) {
    const model = env.KILO_CODE_GATEWAY_MODEL || 'kilo-auto/free';
    list.push({
      name: 'kilo',
      url: `${env.KILO_CODE_GATEWAY_URL.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/chat/completions`,
      key: env.KILO_CODE_GATEWAY_API_KEY,
      model,
      contextChars: 120000,
      // Kilo's documentation says its free models may log prompts and answers.
      mayKeepData: /free/i.test(model),
    });
  }
  if (env.GROQ_API_KEY) {
    list.push({
      name: 'groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      key: env.GROQ_API_KEY,
      model: fast ? env.GROQ_FAST_MODEL || 'openai/gpt-oss-20b' : env.GROQ_MODEL || 'openai/gpt-oss-120b',
      contextChars: 24000,
      structured: true,
      options: { reasoning_effort: 'low' },
    });
  }
  const gemini = env.GEMINI_API_KEY || env.GEMINI_API_KEY_SECONDARY;
  if (gemini) {
    list.push({
      name: 'gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      key: gemini,
      model: env.GEMINI_MODEL || 'gemini-3.8-flash',
      contextChars: 120000,
      structured: true,
      mayKeepData: true,
    });
  }
  return list;
};

const isAiConfigured = () => providers().length > 0;

/** Reads the JSON object in a reply, also when the model wrapped it in text or a code block. */
const parseJson = (text) => {
  const body = String(text || '');
  const candidates = [body.trim(), body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1)];
  for (const candidate of candidates) {
    for (const attempt of [candidate, candidate.replace(/,\s*([}\]])/g, '$1')]) {
      try {
        const parsed = JSON.parse(attempt);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      } catch {
        // Try the next form.
      }
    }
  }
  throw new AiError('unusable');
};

const reasonOf = (error) => {
  if (error instanceof AiError) return error.reason;
  return error.response?.status === 429 ? 'busy' : 'down';
};

const call = async (provider, { system, history, prompt, schema, maxTokens, timeout }, contextChars) => {
  const { data } = await axios.post(
    provider.url,
    {
      model: provider.model,
      messages: [
        {
          role: 'system',
          content: provider.structured
            ? system
            : `${system}\n\nAnswer with one JSON object and nothing else. It must match this JSON schema:\n${JSON.stringify(schema)}`,
        },
        ...history,
        { role: 'user', content: typeof prompt === 'function' ? prompt(contextChars) : prompt },
      ],
      temperature: 0.2,
      max_completion_tokens: maxTokens,
      ...(provider.structured
        ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } } }
        : {}),
      ...provider.options,
    },
    { headers: { Authorization: `Bearer ${provider.key}`, 'Content-Type': 'application/json' }, timeout }
  );
  const choice = data?.choices?.[0];
  // A reply that was cut off is not a finished answer, even if it can be read.
  if (!choice?.message?.content || choice.finish_reason === 'length') throw new AiError('unusable');
  return parseJson(choice.message.content);
};

/**
 * Asks the configured AI services in turn and returns the first usable answer.
 * `clean` turns the reply into what the caller needs and throws when it cannot.
 * When every service fails this throws an AiError: callers must show it, and
 * never make up an answer in its place.
 */
const askAi = async ({
  system, prompt, schema, clean = (value) => value,
  history = [], privateData = false, fast = false, maxTokens = 4000, timeout = 60000,
}) => {
  const configured = providers({ fast });
  if (configured.length === 0) throw new AiError('unset');
  const usable = configured.filter((provider) => !(privateData && provider.mayKeepData));
  if (usable.length === 0) throw new AiError('privateOnly');

  const reasons = [];
  for (const provider of usable) {
    const request = { system, history, prompt, schema, maxTokens, timeout };
    try {
      const reply = await call(provider, request, provider.contextChars).catch((error) => {
        if (error.response?.status !== 413 || typeof prompt !== 'function') throw error;
        return call(provider, request, Math.floor(provider.contextChars / 3));
      });
      try {
        return clean(reply);
      } catch {
        throw new AiError('unusable');
      }
    } catch (error) {
      reasons.push(reasonOf(error));
      console.warn(`[ai] ${provider.name} failed: ${error.response?.status || ''} ${error.message}`);
    }
  }
  throw new AiError(['busy', 'unusable', 'down'].find((reason) => reasons.includes(reason)));
};

module.exports = { AiError, askAi, isAiConfigured, parseJson };
