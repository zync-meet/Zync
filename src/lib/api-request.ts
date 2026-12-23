import { API_BASE_URL } from './utils';
import { getAuthHeaders } from './auth-headers';

/** The server could not be reached; the same request may work later. */
export class OfflineError extends Error {}

/** The server answered, but with a refusal. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/**
 * Calls the Zync API as the signed-in person and returns the parsed answer.
 * A refusal becomes an Error carrying the server's own explanation, so screens
 * can show why something did not work.
 */
export async function apiRequest<T = any>(path: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: await getAuthHeaders(),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new OfflineError('Could not reach the server. Check your connection and try again.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(data?.message || data?.error || 'Something went wrong. Please try again.', response.status);
  }
  return data as T;
}
