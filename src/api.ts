export class ApiError extends Error {
  status: number;
  code: string;
  problems?: string[];

  constructor(status: number, code: string, message: string, problems?: string[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.problems = problems;
  }
}

interface ApiOptions {
  method?: string;
  json?: unknown;
  body?: BodyInit | null;
  signal?: AbortSignal;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function announceUnauthorized(path: string) {
  if (typeof window === 'undefined') return;
  if (path.startsWith('/api/auth/')) return;
  window.dispatchEvent(new CustomEvent('spendsay:unauthorized'));
}

export function notifyDataChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('spendsay:data'));
}

async function parseError(res: Response): Promise<ApiError> {
  let code = 'REQUEST_FAILED';
  let message = res.status >= 500 ? 'Something went wrong on the server. Try again.' : 'That did not work. Try again.';
  let problems: string[] | undefined;
  try {
    const data = await res.json();
    if (data?.error?.message) message = data.error.message;
    if (data?.error?.code) code = data.error.code;
    if (Array.isArray(data?.error?.problems)) problems = data.error.problems;
  } catch {
    // Keep the fallback message.
  }
  return new ApiError(res.status, code, message, problems);
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { method, json, body, signal } = options;
  const headers: Record<string, string> = {};
  let finalBody: BodyInit | null | undefined = body;
  let finalMethod = method || 'GET';

  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    finalBody = JSON.stringify(json);
    finalMethod = method || 'POST';
  }

  let res: Response;
  try {
    res = await fetch(path, {
      method: finalMethod,
      headers,
      body: finalBody ?? null,
      credentials: 'same-origin',
      signal,
    });
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection and try again.');
  }

  if (!res.ok) {
    const error = await parseError(res);
    if (res.status === 401) announceUnauthorized(path);
    throw error;
  }

  if (res.status === 204) return undefined as T;
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(res.status, 'BAD_RESPONSE', 'The server sent an answer that could not be read. Try again.');
  }
}

/** Multipart upload with real progress (0–100) and the same error shape as api(). */
export function uploadWithProgress<T>(path: string, formData: FormData, onProgress?: (percent: number) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', path);
    xhr.withCredentials = true;
    xhr.responseType = 'text';

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection and try again.'));
    xhr.onabort = () => reject(new ApiError(0, 'ABORTED', 'The upload was cancelled.'));
    xhr.onload = () => {
      let data: unknown = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        if (onProgress) onProgress(100);
        resolve(data as T);
        return;
      }
      const payload = data as { error?: { code?: string; message?: string; problems?: string[] } } | null;
      const error = new ApiError(
        xhr.status,
        payload?.error?.code || 'UPLOAD_FAILED',
        payload?.error?.message || 'The upload failed. Try again.',
        Array.isArray(payload?.error?.problems) ? payload.error.problems : undefined
      );
      if (xhr.status === 401) announceUnauthorized(path);
      reject(error);
    };
    xhr.send(formData);
  });
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Try again.';
}
