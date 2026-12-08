import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './http/app.js';
import { config } from './config.js';
import { createApiRouter } from './http/routes.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { mockPaymentGateway } from './lib/mockPaymentGateway.js';
import { getTokenSecret } from './lib/token.js';
import { assertTicketSigningSecret } from './lib/ticketToken.js';
import { systemClock } from './lib/clock.js';
import { MAINTENANCE_INTERVAL_MS } from './lib/timing.js';
import { runMaintenance } from './jobs/maintenance.js';

export function startServer(port = config.port, dependencies = {}) {
  getTokenSecret();
  assertTicketSigningSecret();
  const ownsRepository = dependencies.repository === undefined;
  const repository = dependencies.repository
    ?? createSqliteRepository({ path: dependencies.databasePath });
  const paymentGateway = dependencies.paymentGateway ?? mockPaymentGateway;
  const clock = dependencies.clock ?? systemClock;
  const router = createApiRouter({
    repository,
    paymentGateway,
    clock,
    loginRateLimiter: dependencies.loginRateLimiter,
    checkinRateLimiter: dependencies.checkinRateLimiter
  });
  const server = createApp({ router });
  const maintenanceTimer = setInterval(() => {
    runMaintenance(repository, { clock }).catch((error) => {
      console.error(`Maintenance job failed: ${error.message}`);
    });
  }, MAINTENANCE_INTERVAL_MS);
  maintenanceTimer.unref();
  server.once('close', () => clearInterval(maintenanceTimer));

  if (ownsRepository) {
    server.once('close', () => repository.close());
  }

  server.on('error', (error) => {
    console.error(`Server failed: ${error.message}`);
    process.exitCode = 1;
  });

  server.listen(port, () => {
    console.log(`Ticketing server listening on port ${server.address().port}`);
  });

  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer();
}
