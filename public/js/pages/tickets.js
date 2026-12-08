import {
  acceptWaitlistOffer,
  cancelBooking,
  listBookings,
  listWaitlistOffers
} from '../api.js';
import { clearSession, getToken } from '../session.js';
import { el, formatEventDate, formatPrice } from '../ui.js';
import { renderQr } from '../qr.js';

const status = document.querySelector('#tickets-status');
const ticketList = document.querySelector('#ticket-list');
const offerTimers = new Set();

function showStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle('error-message', isError);
  status.setAttribute('role', isError ? 'alert' : 'status');
}

function clearOfferTimers() {
  for (const timer of offerTimers) {
    window.clearInterval(timer);
  }

  offerTimers.clear();
}

function bookingCard(booking) {
  const card = el('article', { className: 'account-card ticket-card' }, [
    el('h2', {}, `Booking ${booking.reference}`),
    el('p', {}, booking.eventTitle),
    el('p', {}, booking.eventDate ? formatEventDate(booking.eventDate) : 'Event date unavailable'),
    el('p', {}, `${booking.quantity} ticket(s) · ${booking.status}`),
    el('p', {}, `Total: ${formatPrice(booking.totalCents)}`)
  ]);
  const ticketCodeIsActive = ['paid', 'checked_in'].includes(booking.status);

  if (ticketCodeIsActive && typeof booking.ticketCode === 'string') {
    const canvas = el('canvas', {
      className: 'ticket-qr-canvas',
      role: 'img',
      'aria-label': `QR ticket for booking ${booking.reference}`
    });
    const qrPanel = el('div', { className: 'ticket-qr' }, [
      canvas,
      el('p', {}, 'Show this QR code to staff at check-in.')
    ]);
    renderQr(canvas, booking.ticketCode);
    card.append(qrPanel);
  }

  const isPending = booking.status === 'pending';
  const isPaid = booking.status === 'paid';
  const canCancel = isPending || (isPaid && !booking.eventStarted);

  if (isPaid) {
    card.append(el('p', { className: 'refund-preview' }, booking.eventStarted
      ? 'The event has started; cancellation is no longer available.'
      : `Refund if cancelled now: ${formatPrice(booking.refundCents)}`));
  }

  if (canCancel) {
    const cancel = el('button', {
      className: 'button button-quiet',
      type: 'button'
    }, isPaid ? 'Cancel and refund' : 'Cancel booking');

    cancel.addEventListener('click', async () => {
      const refundAmount = isPaid ? formatPrice(booking.refundCents) : 'no refund';
      const confirmation = window.confirm(
        `Cancel this booking? ${isPaid ? `Refund amount: ${refundAmount}.` : 'This is an unpaid booking.'}`
      );

      if (!confirmation) {
        return;
      }

      cancel.disabled = true;
      showStatus('Cancelling booking…');

      try {
        await cancelBooking(booking.reference);
        await renderTickets('Booking cancelled. Seats have been released.');
      } catch (error) {
        showStatus(error.message, true);
        cancel.disabled = false;
      }
    });

    card.append(cancel);
  }

  return card;
}

function offerCard(offer) {
  const countdown = el('p', { className: 'countdown', 'aria-live': 'polite' });
  const card = el('article', { className: 'account-card waitlist-offer' }, [
    el('h2', {}, 'A ticket is available for you'),
    el('p', {}, offer.eventTitle),
    el('p', {}, `${offer.quantity} × ${offer.tierName}`),
    countdown
  ]);
  const accept = el('button', {
    className: 'button button-primary',
    type: 'button'
  }, 'Accept offer');

  function updateCountdown() {
    const secondsLeft = Math.max(0, Math.ceil((offer.offerExpiresAt - Date.now()) / 1000));
    const minutes = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
    const seconds = String(secondsLeft % 60).padStart(2, '0');
    countdown.textContent = secondsLeft > 0
      ? `Offer expires in ${minutes}:${seconds}`
      : 'The offer deadline has passed. Accept to check whether it can still be claimed.';
  }

  accept.addEventListener('click', async () => {
    accept.disabled = true;
    showStatus('Accepting your offer…');

    try {
      const booking = await acceptWaitlistOffer(offer.id);
      await renderTickets(`Offer accepted. Booking ${booking.reference} is ready for payment.`);
    } catch (error) {
      showStatus(error.message, true);
      await renderTickets();
    }
  });

  card.append(accept);
  updateCountdown();
  const timer = window.setInterval(updateCountdown, 1000);
  offerTimers.add(timer);
  return card;
}

async function renderTickets(message) {
  clearOfferTimers();
  ticketList.replaceChildren();

  try {
    const [bookings, offers] = await Promise.all([
      listBookings(),
      listWaitlistOffers()
    ]);
    const cards = [
      ...bookings.map(bookingCard),
      ...offers.map(offerCard)
    ];
    ticketList.replaceChildren(...cards);

    if (cards.length === 0) {
      ticketList.append(el('p', { className: 'empty-state' }, 'You have no bookings or active offers.'));
    }

    showStatus(message ?? `${bookings.length} booking(s) · ${offers.length} active offer(s)`);
  } catch (error) {
    showStatus(error.message, true);
  }
}

document.querySelector('#logout').addEventListener('click', () => {
  clearSession();
  window.location.assign('/login.html');
});

if (!getToken()) {
  showStatus('Sign in to view your tickets.', true);
  ticketList.replaceChildren(el('a', { className: 'button button-primary', href: '/login.html' }, 'Sign in'));
} else {
  renderTickets();
}
