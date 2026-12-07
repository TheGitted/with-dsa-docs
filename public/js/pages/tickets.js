import { cancelBooking, listBookings } from '../api.js';
import { clearSession, getToken } from '../session.js';
import { el } from '../ui.js';

const status = document.querySelector('#tickets-status');
const ticketList = document.querySelector('#ticket-list');

function showStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle('error-message', isError);
  status.setAttribute('role', isError ? 'alert' : 'status');
}

function ticketCard(booking) {
  const card = el('article', { className: 'account-card ticket-card' }, [
    el('h2', {}, `Booking ${booking.reference}`),
    el('p', {}, `Event: ${booking.eventId}`),
    el('p', {}, `${booking.quantity} ticket(s) · ${booking.status}`)
  ]);
  const cancel = el('button', {
    className: 'button button-quiet',
    type: 'button',
    disabled: booking.status !== 'pending'
  }, booking.status === 'pending' ? 'Cancel booking' : 'No action available');

  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    showStatus('Cancelling booking…');

    try {
      await cancelBooking(booking.reference);
      showStatus('Booking cancelled.');
      await renderTickets();
    } catch (error) {
      showStatus(error.message, true);
      cancel.disabled = false;
    }
  });

  card.append(cancel);
  return card;
}

async function renderTickets() {
  ticketList.replaceChildren();

  try {
    const bookings = await listBookings();
    ticketList.replaceChildren(...bookings.map(ticketCard));
    showStatus(bookings.length === 0 ? 'You have no bookings yet.' : `${bookings.length} booking(s)`);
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
