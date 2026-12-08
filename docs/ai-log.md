# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

### Prompt 2:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** The Build 4 prompt: an in-memory repository, event and booking services, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, wiring in `src/server.js`, an error-code-to-status map in `src/http/app.js`, `docs/api-examples.md` and `test/api.test.js`.
- **What was wrong (or "nothing"):** In the Build 3 code, every DomainError came back as 400, so `SOLD_OUT` and `NOT_FOUND` would have had the wrong status; added one code-to-status map in `app.js`. The validation helpers lived privately inside `inventory.js`, so reusing them meant moving them to `src/domain/validation.js` rather than copying. Known gap left on purpose: two bookings at the same moment can both take the last seat (Build 5). *(My own review: add what you find when you read the code.)*
- **Rules I was unsure about:** whether `venue` is required (kept optional, as in Build 2); whether a stranger paying someone else's booking should get 403 or 404 (chose 403 `FORBIDDEN`); added `unpublish`, `GET /api/events/:id` and `GET /api/bookings/:reference`, which the prompt did not list but S04 and the curl examples need.

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** `src/db/schema.sql` and `src/db/connection.js` on `node:sqlite`, a SQLite repository with the same methods as `memory.js`, `scripts/seed.js`, and `scripts/oversell-demo.js` firing 50 bookings at the last seat with `Promise.all`.
- **What came back:** The schema (users, events, ticket_tiers, bookings with PRIMARY KEY, FOREIGN KEY, UNIQUE and CHECK, including `CHECK (sold >= 0 AND sold <= capacity)`), `src/repositories/sqlite.js` with prepared `?` statements, the seed and oversell scripts, and `seed`/`oversell` in `package.json`.
- **What was wrong (or "nothing"):** The CHECK on `sold` did **not** catch the bug: every racing request saved `sold = 9 + 1 = 10`, so the column looked right while 50 bookings existed for 1 seat (a lost update). The demo had to count rows in `bookings`, not just read `sold`. SQLite also ignores FOREIGN KEY unless `PRAGMA foreign_keys = ON` is set on every connection. There is no signup yet, so bookings would fail their FOREIGN KEY on `users`; the repository inserts a bare user row the first time an id is seen (`INSERT OR IGNORE`).
- **Rules I was unsure about:** whether `users` should exist before Build 7 (kept the table and let the repository create minimal user rows from the existing x-user-id identity; signup remains out of scope).

### Prompt 2: fix it
- **What I asked:** Reserve seats with one atomic UPDATE and use the changed-row count; add `test/oversell.test.js`; show the demo before and after.
- **What came back:** `reserveSeats` and `releaseSeats` in both repositories, `createBooking` using atomic reservation, cancellation releasing inventory, and `test/oversell.test.js`. The demo observed 50 successes and 59 bookings for 10 seats through the old memory read/check/write path; SQLite produced 1 success, 49 `SOLD_OUT`, and 10 total bookings for 10 seats.
- **Why a lock variable or a second check does not work:** A lock variable protects only one Node process, so another server process or script can bypass it. A separate read followed by an update is still racy because another request can change `sold` between them; the conditional update and its changed-row count must make the decision atomically.
- **What was wrong (or "nothing"):** The original service made the capacity decision from a read snapshot, so the schema CHECK alone could not prevent duplicate bookings when concurrent writes left `sold` within capacity. The service now asks the repository to reserve seats, and SQLite makes the capacity decision in one conditional UPDATE; if saving the booking fails, the service releases the reservation. The oversell test asserts one success, 49 `SOLD_OUT`, and one stored booking, so bypassing the conditional update fails those assertions. The demo and all tests passed. Known gap for Build 8: two cancel requests at the same moment could both pass the status check (refunds must release seats exactly once).

## Build 6

### Prompt 1: frontend on mock data (docs/build-6.md)
- **What I asked:** Add the event browsing and checkout pages, a safe DOM helper, mock data and API modules, and responsive styling with labeled controls.
- **What came back:** A searchable event list, event detail and ticket selection, mock booking/payment functions, sold-out handling, and a five-minute checkout countdown.
- **What was wrong (or "nothing"):** The first homepage title no longer included “Event Ticketing,” which broke the existing static-page regression test; restored that title text. Added mock API tests and checked the browse filters, quantity cap, sold-out state, payment decline/retry, and labels in a browser.
- **Rules I was unsure about:** The prompt did not specify the hold duration, so I chose five minutes. Build 6 uses a mock payment outcome selector rather than collecting card details; no real payment data is needed.

## Build 7

### Prompt 1: login, roles and a connected app (docs/build-7.md)
- **What I asked:** Add password hashing, signed expiring HS256 tokens, signup/login/current-user endpoints, role and ownership guards, authenticated browser API calls, account pages, and real HTTP tests.
- **What came back:** Scrypt password hashes, bearer-token authentication, role-checked API routes, private booking reads and cancellation, organizer event management, and browser login/ticket/organizer screens connected to the SQLite-backed API.
- **What was wrong (or "nothing"):** The Build 6 frontend still used mock data and the API still trusted `x-user-id`; both were replaced. Build 4 tests were updated to use signed bearer tokens, and the SQLite restart test now signs up an organizer and reuses its token after restart.
- **Rules I was unsure about:** The Build 7 prompt requires `NOT_FOUND` for another attendee's booking, while the initial S13 story said `FORBIDDEN`; followed the explicit Build 7 prompt and updated that acceptance criterion. Signup accepts all three requested roles, so a deployed version should restrict organizer/staff onboarding to an approved process.

## Build 8

### Prompt 1: refunds, waitlist and expiry (docs/build-8.md)
- **What I asked:** Add the clock and refund policy, exactly-once cancellation, timed FIFO waitlist offers, unpaid-booking expiry, API/UI flows, and focused tests.
- **What came back:** Refund calculation and previews, compare-and-set booking transitions, waitlist seat holds and acceptance, maintenance expiry, authenticated waitlist routes, and UI countdowns.
- **What was wrong (or "nothing"):** The first full test run exposed async service failures checked with synchronous `assert.throws`, so those checks did not await their promises. Replaced them with `assert.rejects` and added an HTTP test for joining, listing and accepting a waitlist offer. The focused and full test suites pass.
- **Rules I was unsure about:** The prompt did not specify hold or offer durations; both use five minutes, matching the existing checkout hold. Offers are for the entry's full requested quantity; strict FIFO means later entries do not leapfrog a first-in-line request that needs more seats.

## Build 9

### Prompt 1: ticket QR codes and staff check-in (docs/build-9.md)
- **What I asked:** Add separate HMAC-signed ticket tokens, QR codes, atomic staff check-in, security headers, per-IP rate limits, CI, security documentation and focused tests.
- **What came back:** Ticket signing and verification, a local QR encoder, persisted atomic check-in, a staff check-in page, HTTP security headers, rate limits, a CI workflow, an environment template and security checklist.
- **What was wrong (or "nothing"):** The requested vendored QR encoder was absent, so I asked before substituting; the user chose a local no-dependency encoder. Initial verification used an unrealistically long sample reference that exceeded the encoder's capacity; actual generated references are nine characters, and the test now encodes a real-format signed ticket. The browser's `BarcodeDetector` API was unavailable, so independent QR decoding could not be run. The full test suite passes.
- **Rules I was unsure about:** The prompt did not set rate-limit thresholds; login is limited to 10 attempts per IP per minute and check-in to 30. The current QR encoder supports the app's generated booking references, but a separate QR decoder was unavailable for interoperability testing.

