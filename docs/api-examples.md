# API examples (Build 7)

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

## 12. Cancel an unpaid booking

```bash
curl -s -X POST "http://localhost:3000/api/bookings/$REFERENCE/cancel" \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

Only the attendee who created a booking can pay for or cancel it. Paid bookings
cannot be cancelled in this build.

## 13. List your organizer events

```bash
curl -s http://localhost:3000/api/organizer/events \
  -H "authorization: Bearer $ORGANIZER_TOKEN"
```
