# Security checklist

- [ ] Keep `JWT_SECRET` and `TICKET_SIGNING_SECRET` in the deployment
  environment; never commit real values. They must be distinct and at least
  32 bytes.
- [ ] Keep ticket QR payloads to the booking reference and issue time. HMAC
  signatures use SHA-256 and are compared in constant time.
- [ ] Require staff authentication for check-in. Update only a paid booking
  for the selected event with one conditional SQL statement; record the
  successful check-in time.
- [ ] Reject invalid, cancelled, refunded, wrong-event and repeated tickets.
- [ ] Apply per-IP attempt limits to login and check-in. Do not trust
  `X-Forwarded-For` unless the server is configured behind a trusted proxy.
- [ ] Send a restrictive Content-Security-Policy without inline scripts,
  `X-Content-Type-Options: nosniff`, and a `Referrer-Policy`.
- [ ] Keep CI enabled for pushes and pull requests so `npm test` must pass.
