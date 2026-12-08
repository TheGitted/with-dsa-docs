import { currentUser, login, signup } from '../services/authService.js';
import { requireUser } from '../http/guards.js';
import { clientIpAddress } from '../lib/rateLimit.js';

export function registerAuthRoutes(router, repository, { loginRateLimiter } = {}) {
  router.post('/api/auth/signup', async ({ body }) => ({
    status: 201,
    body: await signup(repository, body)
  }));

  router.post('/api/auth/login', async ({ request, body }) => {
    loginRateLimiter?.(clientIpAddress(request));
    return {
      status: 200,
      body: await login(repository, body)
    };
  });

  router.get('/api/auth/me', async ({ request }) => ({
    status: 200,
    body: await currentUser(repository, requireUser(request).id)
  }));

  return router;
}
