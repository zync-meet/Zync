import { ApiError, OfflineError } from './api-request';
import { getAuthToken } from './auth-headers';
import { API_BASE_URL } from './utils';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export async function upload<T = any>(path: string, file: Blob, name: string): Promise<T> {
  const form = new FormData();
  form.append('file', file, name);
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getAuthToken()}` },
      body: form,
    });
  } catch {
    throw new OfflineError('Could not reach the server.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {throw new ApiError(data?.message || 'This file could not be uploaded.', response.status);}
  return data;
}

export const uploadChatFile = (file: File) => upload<{ fileUrl: string; originalname: string; size: number }>('/api/upload', file, file.name);
