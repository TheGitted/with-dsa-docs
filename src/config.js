import { DomainError } from './domain/errors.js';

export function loadConfig(environment = process.env) {
  const rawPort = environment.PORT ?? '3000';

  if (typeof rawPort !== 'string' || !/^\d+$/.test(rawPort)) {
    throw new DomainError('VALIDATION', 'PORT must be an integer from 0 to 65535');
  }

  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new DomainError('VALIDATION', 'PORT must be an integer from 0 to 65535');
  }

  return Object.freeze({ port });
}

export const config = loadConfig();
