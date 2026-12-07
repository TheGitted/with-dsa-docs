import { DomainError } from '../domain/errors.js';

const PARAMETER_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

function assertMethod(method) {
  if (typeof method !== 'string' || !/^[A-Za-z]+$/.test(method)) {
    throw new DomainError('VALIDATION', 'Route method must be a non-empty HTTP method');
  }

  return method.toUpperCase();
}

function pathSegments(path) {
  if (
    typeof path !== 'string'
    || !path.startsWith('/')
    || path.includes('?')
    || path.includes('#')
  ) {
    throw new DomainError('VALIDATION', 'Route paths must be absolute paths without a query or fragment');
  }

  if (path === '/') {
    return [];
  }

  const segments = path.slice(1).split('/');

  if (segments.some((segment) => segment.length === 0)) {
    throw new DomainError('VALIDATION', 'Route paths cannot contain empty segments');
  }

  return segments;
}

function routeKey(method, segments) {
  return `${method} ${segments.map((segment) => (
    segment.startsWith(':') ? ':' : segment
  )).join('/')}`;
}

export function createRouter() {
  const routes = [];
  const keys = new Set();
  const router = {
    add(method, path, handler) {
      const normalizedMethod = assertMethod(method);
      const segments = pathSegments(path);

      if (typeof handler !== 'function') {
        throw new DomainError('VALIDATION', 'Route handler must be a function');
      }

      const parameterNames = new Set();

      for (const segment of segments) {
        if (segment.startsWith(':')) {
          const name = segment.slice(1);

          if (!PARAMETER_NAME.test(name) || parameterNames.has(name)) {
            throw new DomainError('VALIDATION', 'Route parameter names must be unique identifiers');
          }

          parameterNames.add(name);
        }
      }

      const key = routeKey(normalizedMethod, segments);

      if (keys.has(key)) {
        throw new DomainError('VALIDATION', `Route "${normalizedMethod} ${path}" is already registered`);
      }

      keys.add(key);
      routes.push({ method: normalizedMethod, path, segments, handler });
      return router;
    },

    get(path, handler) {
      return router.add('GET', path, handler);
    },

    post(path, handler) {
      return router.add('POST', path, handler);
    },

    match(method, path) {
      const normalizedMethod = assertMethod(method);
      const actualSegments = pathSegments(path).map((segment) => {
        try {
          return decodeURIComponent(segment);
        } catch {
          throw new DomainError('VALIDATION', 'Request path contains invalid encoding');
        }
      });

      for (const route of routes) {
        if (route.method !== normalizedMethod || route.segments.length !== actualSegments.length) {
          continue;
        }

        const parameters = [];
        let matches = true;

        for (let index = 0; index < route.segments.length; index += 1) {
          const expected = route.segments[index];
          const actual = actualSegments[index];

          if (expected.startsWith(':')) {
            parameters.push([expected.slice(1), actual]);
          } else if (expected !== actual) {
            matches = false;
            break;
          }
        }

        if (matches) {
          return {
            method: route.method,
            path: route.path,
            handler: route.handler,
            params: Object.fromEntries(parameters)
          };
        }
      }

      return null;
    }
  };

  return router;
}
