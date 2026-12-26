/**
 * Tells Sentry when something breaks in somebody's browser, so we do not have
 * to wait for them to write to us. Off without VITE_SENTRY_DSN. Sentry's code
 * is only loaded when there is something to report.
 *
 * A report holds the error, the place in our code and which page was open.
 * Never who it was, what they wrote, or the rest of the address.
 */
const DSN: string = import.meta.env.VITE_SENTRY_DSN || '';
const MOST_PER_VISIT = 10;

// Not mistakes in Zync: no internet, a cancelled request, or a browser's own notice.
const EXPECTED =
  /failed to fetch|networkerror|network request failed|load failed|network error|aborterror|the operation was aborted|resizeobserver loop|auth\/network-request-failed|cannot reach/i;

type Send = (error: Error, where: string) => void;
let sender: Promise<Send> | null = null;
const reported = new Set<string>();

export const withoutPrivateData = (text: string) =>
  text
    .slice(0, 2000)
    .replace(/[\w.+%-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})*\.[a-z]{2,24}\b/gi, '[email]')
    .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, '[hidden]')
    .replace(/\b(bearer)\s+[\w.~+/=-]{8,}/gi, '$1 [hidden]')
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"')]*/g, '$1')
    .replace(/"[^"]*"\.{0,3} is not valid JSON/g, '[hidden] is not valid JSON');

/** "/dashboard/workspace/project/65f0c1…" is reported as "/dashboard/workspace/project/:id". */
export const pageName = (path: string) =>
  path.replace(/\/(?=[^/]*\d)[\w-]{12,}(?=\/|$)/g, '/:id');

const loadSender = async (): Promise<Send> => {
  const { BrowserClient, Scope, defaultStackParser, makeFetchTransport } = await import('@sentry/browser');
  const client = new BrowserClient({
    dsn: DSN,
    environment: import.meta.env.MODE,
    transport: makeFetchTransport,
    stackParser: defaultStackParser,
    integrations: [],
    // Otherwise Sentry also keeps the internet address.
    dataCollection: { userInfo: false },
    beforeSend: (event) => {
      delete event.user;
      delete event.request;
      for (const exception of event.exception?.values ?? []) {
        exception.value = withoutPrivateData(exception.value ?? '');
      }
      return event;
    },
  });
  const scope = new Scope();
  scope.setClient(client);
  client.init();
  return (error, where) => {
    const now = scope.clone();
    now.setTags({ where, page: pageName(window.location.pathname) });
    now.captureException(error);
  };
};

export const reportError = (cause: unknown, where: string) => {
  if (!DSN) {return;}
  const error = cause instanceof Error ? cause : new Error(String(cause));
  const key = `${error.name}: ${error.message}`;
  if (EXPECTED.test(key) || !navigator.onLine) {return;}
  if (reported.has(key) || reported.size >= MOST_PER_VISIT) {return;}
  reported.add(key);
  sender ??= loadSender();
  sender.then((send) => send(error, where)).catch(() => {
    // An old copy of the app, or a blocker: the next error may try again.
    sender = null;
  });
};

/** Reports what nothing else catches. Browser extensions also end up here, so look where it came from. */
export const watchForErrors = () => {
  window.addEventListener('error', ({ error, filename }) => {
    if (error && filename.startsWith(window.location.origin)) {reportError(error, 'window');}
  });
  window.addEventListener('unhandledrejection', ({ reason }) => {
    const fromUs = reason instanceof Error && (reason.stack ?? '').includes(window.location.origin);
    if (fromUs) {reportError(reason, 'promise');}
  });
};
