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
  cancelUnpaidBooking,
  createBooking,
  getBookingForUser,
  listBookingsForUser,
  payForBooking
} from '../services/bookingService.js';
import { registerAuthRoutes } from '../routes/auth.js';
import { requireRole, requireUser } from './guards.js';

function bookingResponse(booking) {
  return { ...booking, status: booking.status.toLowerCase() };
}

export function createApiRouter({ repository, paymentGateway }) {
  const router = createRouter();

  registerAuthRoutes(router, repository);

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
      body: bookingResponse(await createBooking(repository, user.id, body))
    };
  });

  router.get('/api/bookings', async ({ request }) => {
    const user = requireRole(requireUser(request), 'attendee');
    return {
      status: 200,
      body: (await listBookingsForUser(repository, user.id)).map(bookingResponse)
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
        { decline: body?.decline ?? false }
      ))
    };
  });

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => {
    const user = requireRole(requireUser(request), 'attendee');
    return {
      status: 200,
      body: bookingResponse(await cancelUnpaidBooking(
        repository,
        user.id,
        params.reference
      ))
    };
  });

  return router;
}
