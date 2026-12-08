import { checkInTicket } from '../api.js';
import { clearSession, getToken, getSessionUser } from '../session.js';
import { el } from '../ui.js';

const form = document.querySelector('#checkin-form');
const status = document.querySelector('#checkin-status');
const eventIdInput = form.elements.eventId;
const codeInput = form.elements.code;
const submitButton = form.querySelector('button[type="submit"]');

function showStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle('error-message', isError);
  status.classList.toggle('success-message', !isError);
  status.setAttribute('role', isError ? 'alert' : 'status');
}

const selectedEventId = new URLSearchParams(window.location.search).get('eventId');

if (selectedEventId) {
  eventIdInput.value = selectedEventId;
}

if (!getToken()) {
  form.hidden = true;
  showStatus('Sign in with a staff account to check in tickets.', true);
  status.after(el('a', { className: 'button button-primary', href: '/login.html' }, 'Sign in'));
} else if (getSessionUser()?.role !== 'staff') {
  form.hidden = true;
  showStatus('This page is for staff accounts only.', true);
} else {
  showStatus('Ready to check in a ticket.');
  codeInput.focus();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (form.hidden || !form.reportValidity()) {
    return;
  }

  submitButton.disabled = true;
  showStatus('Verifying ticket…');

  try {
    const result = await checkInTicket({
      code: codeInput.value.trim(),
      eventId: eventIdInput.value.trim()
    });
    showStatus(
      `Admitted: ${result.reference} · checked in at ${new Date(result.checkedInAt).toISOString()}`
    );
    codeInput.value = '';
    codeInput.focus();
  } catch (error) {
    showStatus(error.message, true);
    codeInput.select();
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector('#logout').addEventListener('click', () => {
  clearSession();
  window.location.assign('/login.html');
});
