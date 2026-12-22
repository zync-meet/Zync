import { API_BASE_URL } from './utils';
import { getAuthHeaders } from './auth-headers';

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
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {throw new Error(data?.message || data?.error || 'Something went wrong. Please try again.');}
  return data as T;
}
