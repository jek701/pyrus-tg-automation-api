import { AxiosError, isAxiosError } from 'axios';

export function safeErrorContext(error: unknown): Record<string, unknown> {
  if (isAxiosError(error)) return safeAxiosError(error);
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack
    };
  }
  return { message: String(error) };
}

function safeAxiosError(error: AxiosError): Record<string, unknown> {
  return {
    name: error.name,
    message: error.message,
    status: error.response?.status,
    statusText: error.response?.statusText,
    method: error.config?.method,
    url: error.config?.url,
    response: error.response?.data,
    requestId: error.response?.headers?.['pyrus-request-id']
  };
}
