# API examples (Build 9)

Set `JWT_SECRET` to a private random value of at least 32 bytes before starting
the server. Never commit the secret. The server stores application data and
password hashes in SQLite.

```bash
npm start
```

All errors use this shape:

```json
{ "error": { "code": "SOLD_OUT", "message": "There are not enough seats remaining" } }
```

## 1. Create an organizer account

```bash
curl -s -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"organizer@example.test","password":"replace-with-a-long-password","role":"organizer"}'
```

Save the returned token as `ORGANIZER_TOKEN`. Signup roles are `attendee`,
`organizer` and `staff`.

## 2. Create an event

```bash
curl -s -X POST http://localhost:3000/api/events \
  -H 'content-type: application/json' -H "authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Landmark Centre","date":"2026-12-05T17:00:00Z"}'
```

Copy the response `id` into `EVENT_ID`.

## 3. Add a ticket tier

Prices are whole cents.

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/tiers" \
  -H 'content-type: application/json' -H "authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

Copy the tier `id` into `TIER_ID`.

## 4. Publish the event

```bash
curl -s -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" \
  -H "authorization: Bearer $ORGANIZER_TOKEN"
```

An event needs at least one tier before it can be published.

## 5. Log in

Signup also returns a token. To get a fresh token later:

```bash
curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"organizer@example.test","password":"replace-with-a-long-password"}'
```

The wrong password and an unknown email both return `INVALID_CREDENTIALS`.

## 6. Get the current user

```bash
curl -s http://localhost:3000/api/auth/me \
  -H "authorization: Bearer $ORGANIZER_TOKEN"
```

## 7. Search and view events

Available search parameters are `q`, `city`, `from`, `to`, `maxPriceCents`,
`onlyAvailable=true|false`, and `sortBy=date|price|availability`.

```bash
curl -s 'http://localhost:3000/api/events?city=lagos&maxPriceCents=600000&sortBy=price'
curl -s "http://localhost:3000/api/events/$EVENT_ID"
```

## 8. Create an attendee account

```bash
curl -s -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"ada@example.test","password":"another-long-password","role":"attendee"}'
```

Save the returned token as `ATTENDEE_TOKEN`.

## 9. Book tickets

```bash
curl -s -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' -H "authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

Copy the booking `reference` into `REFERENCE`.

## 10. List and read your bookings

```bash
curl -s http://localhost:3000/api/bookings \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
curl -s "http://localhost:3000/api/bookings/$REFERENCE" \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

An attendee sees only their own bookings. Looking up someone else's reference
returns `NOT_FOUND`.

## 11. Pay for a booking

The mock gateway receives only a `decline` flag, never a card number. A decline
leaves the booking pending, so the same booking can be retried:

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REFERENCE/pay" \
  -H 'content-type: application/json' -H "authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"decline":true}'
```

Retry with `"decline":false` to simulate successful payment.

## 12. Cancel a booking

The tickets page previews the refund before confirmation. Paid cancellations
refund 100% at least seven days before the event, 50% at least two days before,
and 0% less than two days before. Seats are released in each case.

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REFERENCE/cancel" \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

An event that has already started cannot be cancelled. A booking can only be
cancelled once. Unpaid bookings can also be cancelled; their seats are released
without a refund.

## 13. Join a waitlist and accept an offer

Join when the tier is sold out. A repeat join returns `ALREADY_ON_WAITLIST`;
joining while any seats remain returns `NOT_SOLD_OUT`.

```bash
curl -s -X POST http://localhost:3000/api/waitlist \
  -H 'content-type: application/json' -H "authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":1}"
```

Save the returned entry `id` as `WAITLIST_ENTRY_ID`. When seats are released,
the first person in line receives a five-minute offer once all of their
requested seats are available; the offer holds those seats. List your active
offers and accept one with:

```bash
curl -s http://localhost:3000/api/waitlist \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
curl -s -X POST "http://localhost:3000/api/waitlist/$WAITLIST_ENTRY_ID/accept" \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

An accepted offer creates a pending booking that must be paid before its
five-minute booking hold expires. An expired offer returns `OFFER_EXPIRED` and
the seats are offered to the next person in line when their full requested
quantity is available.

## 14. List your organizer events

```bash
curl -s http://localhost:3000/api/organizer/events \
  -H "authorization: Bearer $ORGANIZER_TOKEN"
```

## 15. Check in a ticket

Sign in as a staff account and save its token as `STAFF_TOKEN`. The attendee's
paid-booking QR code contains the signed ticket code, not personal details.
Submit the code and the event ID selected by staff:

```bash
curl -s -X POST http://localhost:3000/api/checkin \
  -H 'content-type: application/json' -H "authorization: Bearer $STAFF_TOKEN" \
  -d "{\"eventId\":\"$EVENT_ID\",\"code\":\"$TICKET_CODE\"}"
```

Only a paid ticket for that event can be checked in. A repeated scan returns
`DUPLICATE_SCAN` with the first check-in time; an invalid, cancelled, refunded
or wrong-event code returns `INVALID`.
