import { login, signup } from '../api.js';
import { saveSession } from '../session.js';
import { el } from '../ui.js';

const loginForm = document.querySelector('#login-form');
const signupForm = document.querySelector('#signup-form');

function showStatus(id, message, isError = false) {
  const status = document.querySelector(`#${id}`);
  status.textContent = message;
  status.classList.toggle('error-message', isError);
  status.setAttribute('role', isError ? 'alert' : 'status');
}

function destination(role) {
  if (role === 'organizer') {
    return '/organizer.html';
  }

  return role === 'staff' ? '/checkin.html' : '/tickets.html';
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (!loginForm.reportValidity()) {
    return;
  }

  const button = loginForm.querySelector('button[type="submit"]');
  const values = new FormData(loginForm);
  button.disabled = true;
  showStatus('login-status', 'Signing in…');

  try {
    const session = await login({
      email: values.get('email'),
      password: values.get('password')
    });
    saveSession(session);
    loginForm.reset();
    window.location.assign(destination(session.user.role));
  } catch (error) {
    showStatus('login-status', error.message, true);
    button.disabled = false;
  }
});

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (!signupForm.reportValidity()) {
    return;
  }

  const button = signupForm.querySelector('button[type="submit"]');
  const values = new FormData(signupForm);
  button.disabled = true;
  showStatus('signup-status', 'Creating your account…');

  try {
    const session = await signup({
      email: values.get('email'),
      password: values.get('password'),
      role: values.get('role')
    });
    saveSession(session);
    signupForm.reset();
    window.location.assign(destination(session.user.role));
  } catch (error) {
    showStatus('signup-status', error.message, true);
    button.disabled = false;
  }
});

document.querySelector('.account-page').prepend(
  el('p', { className: 'account-intro' }, 'Sign in to manage bookings, or create an account to get started.')
);
