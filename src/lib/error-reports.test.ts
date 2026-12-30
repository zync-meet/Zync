import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Report = { url: string; event: { exception: { values: { value: string }[] }; tags: Record<string, string>; user?: unknown }; raw: string };
const sent: Report[] = [];

const load = async (dsn = 'https://key@o1.ingest.sentry.io/2') => {
  vi.resetModules();
  vi.stubEnv('VITE_SENTRY_DSN', dsn);
  return import('./error-reports');
};

beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal('fetch', async (url: string, { body }: { body: string }) => {
    sent.push({ url, raw: String(body), event: JSON.parse(String(body).split('\n')[2]) });
    return new Response('{}');
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('error reports of the web app', () => {
  it('sends an error once, with the page but without private data', async () => {
    const { reportError } = await load();
    window.history.pushState({}, '', '/dashboard/workspace/project/65f0c1aa65f0c1aa65f0c1aa?invite=abc');
    const error = new Error('No note for ana@example.com at https://zync.app/x?token=abc');
    reportError(error, 'Notes');
    reportError(error, 'Notes');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const [{ event, raw }] = sent;
    expect(event.exception.values[0].value).toBe('No note for [email] at https://zync.app/x');
    expect(event.tags).toEqual({ where: 'Notes', page: '/dashboard/workspace/project/:id' });
    expect(event.user).toBeUndefined();
    expect(raw).toContain('"infer_ip":"never"');
    expect(raw).not.toMatch(/ana@|65f0c1aa65|token=|invite=/);
  });

  it('does not report a lost connection, and stops after ten', async () => {
    const { reportError } = await load();
    reportError(new TypeError('Failed to fetch'), 'window');
    for (let i = 0; i < 30; i += 1) {
      reportError(new Error(`Problem ${i}`), 'window');
    }
    await vi.waitFor(() => expect(sent).toHaveLength(10));
    expect(sent[0].event.exception.values[0].value).toBe('Problem 0');
  });

  it('only listens to our own code', async () => {
    const { watchForErrors } = await load();
    watchForErrors();
    const fire = (filename: string, message: string) =>
      window.dispatchEvent(new ErrorEvent('error', { filename, error: new Error(message) }));
    fire('chrome-extension://abc/x.js', 'Not ours');
    fire(`${window.location.origin}/assets/a.js`, 'Ours');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].event.exception.values[0].value).toBe('Ours');
  });

  it('is off without a key', async () => {
    const { reportError } = await load('');
    reportError(new Error('x'), 'window');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent).toHaveLength(0);
  });
});
