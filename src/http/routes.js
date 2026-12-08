import { createRouter } from './router.js';
import {
  addTicketTier,
  createEvent,
  getEvent,
  listOrganizerEvents,
  publishEvent,
  searchEventList
} from '../services/eventService.js';
import {
  cancelBooking,
  createBooking,
  getBookingForUser,
  listBookingsForUser,
  payForBooking
} from '../services/bookingService.js';
import {
  acceptWaitlistOffer,
  joinWaitlist,
  listWaitlistOffers
} from '../services/waitlistService.js';
import { registerAuthRoutes } from '../routes/auth.js';
import { requireRole, requireUser } from './guards.js';
import {
  CHECKIN_ATTEMPT_LIMIT,
  createRateLimiter,
  LOGIN_ATTEMPT_LIMIT,
  RATE_LIMIT_WINDOW_MS,
  clientIpAddress
} from '../lib/rateLimit.js';
import { checkInBooking } from '../services/checkinService.js';

function bookingResponse(booking) {
  return { ...booking, status: booking.status.toLowerCase() };
}

export function createApiRouter({
  repository,
  paymentGateway,
  clock,
  loginRateLimiter = createRateLimiter({
    limit: LOGIN_ATTEMPT_LIMIT,
    windowMs: RATE_LIMIT_WINDOW_MS,
    clock
  }),
  checkinRateLimiter = createRateLimiter({
    limit: CHECKIN_ATTEMPT_LIMIT,
    windowMs: RATE_LIMIT_WINDOW_MS,
    clock
  })
}) {
  const router = createRouter();

  registerAuthRoutes(router, repository, { loginRateLimiter });

  router.post('/api/events', async ({ request, body }) => {
    const user = requireRole(requireUser(request), 'organizer');
    return {
      status: 201,
      body: await createEvent(repository, user.id, body)
    };
  });

  router.post('/api/events/:id/tiers', async ({ request, params, body }) => {
    const user = requireRole(requireUser(request), 'organizer');
    return {
      status: 201,
      body: await addTicketTier(repository, user.id, params.id, body)
    };
  });

  router.post('/api/events/:id/publish', async ({ request, params }) => {
    const user = requireRole(requireUser(request), 'organizer');
    return {
      status: 200,
      body: await publishEvent(repository, user.id, params.id)
    };
  });

  router.get('/api/events', async ({ query }) => ({
    status: 200,
    body: await searchEventList(repository, query)
  }));

  router.get('/api/events/:id', async ({ params }) => ({
    status: 200,
    body: await getEvent(repository, params.id)
  }));

  router.get('/api/organizer/events', async ({ request }) => {
    const user = requireRole(requireUser(request), 'organizer');
    return {
      status: 200,
      body: await listOrganizerEvents(repository, user.id)
    };
  });

  router.post('/api/bookings', async ({ request, body }) => {
    const user = requireRole(requireUser(request), 'attendee');
    return {
      status: 201,
      body: bookingResponse(await createBooking(repository, user.id, body, { clock }))
    };
  });

  router.get('/api/bookings', async ({ request }) => {
    const user = requireRole(requireUser(request), 'attendee');
    return {
      status: 200,
      body: (await listBookingsForUser(repository, user.id, { clock })).map(bookingResponse)
    };
  });

  router.get('/api/bookings/:reference', async ({ request, params }) => {
    const user = requireRole(requireUser(request), 'attendee');
    return {
      status: 200,
      body: bookingResponse(await getBookingForUser(repository, user.id, params.reference))
    };
  });

  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => {
    const user = requireRole(requireUser(request), 'attendee');
    return {
      status: 200,
      body: bookingResponse(await payForBooking(
        repository,
        paymentGateway,
        user.id,
        params.reference,
        { decline: body?.decline ?? false, clock }
      ))
    };
  });

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => {
    const user = requireRole(requireUser(request), 'attendee');
    return {
      status: 200,
      body: bookingResponse(await cancelBooking(
        repository,
        paymentGateway,
        user.id,
        params.reference,
        { clock }
      ))
    };
  });

  router.post('/api/waitlist', async ({ request, body }) => {
    const user = requireRole(requireUser(request), 'attendee');
    return {
      status: 201,
      body: await joinWaitlist(repository, user.id, body, { clock })
    };
  });

  router.get('/api/waitlist', async ({ request }) => {
    const user = requireRole(requireUser(request), 'attendee');
    return {
      status: 200,
      body: await listWaitlistOffers(repository, user.id)
    };
  });

  router.post('/api/waitlist/:entryId/accept', async ({ request, params }) => {
    const user = requireRole(requireUser(request), 'attendee');
    return {
      status: 201,
      body: bookingResponse(await acceptWaitlistOffer(
        repository,
        user.id,
        params.entryId,
        { clock }
      ))
    };
  });

  router.post('/api/checkin', async ({ request, body }) => {
    checkinRateLimiter(clientIpAddress(request));
    requireRole(requireUser(request), 'staff');
    return {
      status: 200,
      body: await checkInBooking(repository, body, { clock })
    };
  });

  return router;
}
