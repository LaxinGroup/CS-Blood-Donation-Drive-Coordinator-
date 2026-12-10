# API Test Case Documentation

**Project:** CS Blood Donation Drive Coordinator  
**API:** Express REST API  
**Base path:** `/api`  
**Document status:** Test plan derived from the current server routes, controllers, and `server/test_sprints.js`.

## 1. Purpose and coverage labels

This document describes API checks for the system’s health, authentication, drive scheduling, donor appointments, staff operations, analytics, notifications, and administration.

- **Existing automated assertion** means `server/test_sprints.js` contains an assertion for the stated behavior. It does not imply that the test was executed as part of producing this document.
- **Recommended** means the route or behavior exists in the code, but the current integration script does not assert the case.
- Expected outcomes below follow the current route/controller behavior. Where a controller delegates failure handling to the data store or centralized error handler, confirm the precise error response against that implementation before treating it as a stable API contract.

## 2. Execution setup

1. Configure the server environment using `server/.env.example`: a test database through `DATABASE_URL`, and the Neon Auth settings `NEON_AUTH_BASE_URL` (and `NEON_AUTH_JWKS_URL` if it differs from the default) so Express can verify Neon-issued JWTs. Never use production donor data.
2. Create four verified test users by signing up through the app (`/register`) with synthetic emails: two donors, one coordinator and one medical staff member. Sign-up always creates donors, so give the coordinator and staff users their roles on the Admin page (`/admin`), or with SQL on the test database.
3. For each test user, sign in and copy a Neon JWT from the browser console:

   ```js
   (await (await fetch('/api/auth/token')).json()).token
   ```

   Tokens last about 15 minutes, so fetch them right before running the suite.
4. Start the backend integration suite from the repository with the tokens set:

   ```powershell
   cd server
   $env:TEST_DONOR_TOKEN = "<donor jwt>"
   $env:TEST_DONOR2_TOKEN = "<second donor jwt>"
   $env:TEST_COORDINATOR_TOKEN = "<coordinator jwt>"
   $env:TEST_STAFF_TOKEN = "<staff jwt>"
   node test_sprints.js
   ```

   Without all four tokens, only the health, CORS and token-rejection checks (API-001 to API-005) run; the remaining phases are reported as skipped.
5. The integration script binds its test requests to `http://127.0.0.1:5099/api` and creates synthetic drive and booking data. Keep the database isolated from production and clean up test records as appropriate.
6. For manual requests, use `http://localhost:5000/api` by default, unless `PORT` is configured otherwise. Supply a Neon JWT to protected endpoints:

   ```http
   Authorization: Bearer <neon-jwt>
   Content-Type: application/json
   ```

7. Do not put real passwords, Neon JWTs, `NEON_API_KEY`, or donor health answers into reports or source control.

## 3. Existing automated integration assertions

These cases are asserted by `server/test_sprints.js`.

### API-001 — Health endpoint responds
- **Request:** `GET /api/health`
- **Auth / data:** None.
- **Expected:** HTTP `200`.
- **Assertions in suite:** Response status is `200`.
- **Coverage note:** The script does not assert the health response body or database-connected flag.

### API-002 — CORS allows configured Vercel origin
- **Request:** `GET /api/health` with `Origin: https://campus-blood.vercel.app`
- **Auth / data:** None.
- **Expected:** Response allows that origin.
- **Assertions in suite:** `Access-Control-Allow-Origin` exactly matches the request origin.

### API-003 — CORS allows configured Render origin
- **Request:** `GET /api/health` with `Origin: https://blood-api.onrender.com`
- **Auth / data:** None.
- **Expected:** Response allows that origin.
- **Assertions in suite:** `Access-Control-Allow-Origin` exactly matches the request origin.

### API-004 — Request without a token is rejected
- **Request:** `GET /api/auth/me` with no `Authorization` header
- **Auth / data:** None.
- **Expected:** HTTP `401`.
- **Assertions in suite:** Status is `401`. Runs even when no test tokens are set.

### API-005 — Forged token is rejected
- **Request:** `GET /api/auth/me` with `Authorization: Bearer not.a.jwt`
- **Auth / data:** A garbage token that is not a Neon-issued JWT.
- **Expected:** HTTP `401`.
- **Assertions in suite:** Status is `401`. Runs even when no test tokens are set.

### API-006 — Test users’ Neon tokens are verified and profiles linked
- **Request:** `POST /api/auth/profile` once for each of the four test tokens
- **Auth / data:** `TEST_DONOR_TOKEN`, `TEST_DONOR2_TOKEN`, `TEST_COORDINATOR_TOKEN`, `TEST_STAFF_TOKEN` (Neon JWTs for verified users).
- **Expected:** HTTP `200` (profile already linked) or `201` (profile created).
- **Assertions in suite:** Each status is `200` or `201`.
- **Coverage note:** The suite does not check the returned role; the later RBAC cases depend on the coordinator and staff users already having those roles.

### API-007 — Donor cannot create a drive
- **Request:** `POST /api/drives`
- **Auth / data:** Authenticated donor; test body includes a drive title.
- **Expected:** HTTP `403`.
- **Assertions in suite:** Donor role is forbidden from creating a drive.

### API-008 — Coordinator creates a drive and generated slots
- **Request:** `POST /api/drives`
- **Auth / data:** Coordinator token; synthetic two-hour drive, 30-minute duration, capacity one.
- **Expected:** HTTP `201`; four generated slots.
- **Assertions in suite:** Response status is `201`; `drive.slots.length` is `4`.

### API-009 — Competing bookings do not overfill a slot
- **Request:** Two simultaneous `POST /api/appointments` requests against the same capacity-one slot.
- **Auth / data:** Two distinct donor tokens; the drive/slot created by API-008.
- **Expected:** Exactly one booking succeeds with HTTP `201`; the losing request returns HTTP `409 Conflict`.
- **Assertions in suite:** The two statuses include both `201` and `409`.
- **Concurrency requirement:** The database transaction/row lock must preserve capacity under concurrent requests; both calls must not succeed.

### API-010 — Eligible donor passes pre-screening
- **Request:** `POST /api/appointments/pre-screen`
- **Auth / data:** No authentication required; synthetic answers represent an eligible adult donor.
- **Expected:** HTTP `200`; `eligible` is `true`.
- **Assertions in suite:** The body contains `eligible === true`.

### API-011 — Underage and underweight donor fails pre-screening
- **Request:** `POST /api/appointments/pre-screen`
- **Auth / data:** No authentication required; synthetic age 15 and weight 45 kg.
- **Expected:** HTTP `200`; `eligible` is `false`; at least two reasons are returned.
- **Assertions in suite:** `eligible === false` and `reasons.length >= 2`.

### API-012 — Staff checks in the successful booking
- **Request:** `PUT /api/staff/appointments/{appointmentId}/checkin`
- **Auth / data:** Staff token; appointment created by the winning API-009 request.
- **Expected:** HTTP `200`; appointment status becomes `CHECKED_IN`.
- **Assertions in suite:** Status is `200`; response appointment status is `CHECKED_IN`.

### API-013 — Staff records a completed donation
- **Request:** `POST /api/staff/appointments/{appointmentId}/complete`
- **Auth / data:** Staff token; checked-in appointment; synthetic one-unit outcome.
- **Expected:** HTTP `200`; donation record has `units_collected` equal to `1`.
- **Assertions in suite:** Status is `200`; response record contains one unit.

### API-014 — Drive analytics reflect the recorded donation
- **Request:** `GET /api/analytics/drives/{driveId}`
- **Auth / data:** Coordinator token; drive and donation from preceding cases.
- **Expected:** HTTP `200`; `analytics.metrics.total_units_collected` equals `1`.
- **Assertions in suite:** Status is `200`; collected-unit metric equals `1`.

### API-015 — CSV export returns report content
- **Request:** `GET /api/analytics/drives/{driveId}/export/csv`
- **Auth / data:** Coordinator token; drive with the completed donation.
- **Expected:** HTTP `200`; CSV text contains the report title.
- **Assertions in suite:** Status is `200`; body is a string containing `CS Blood Donation Drive Coordinator`.
- **Coverage note:** The script does not validate CSV headers, escaping, download headers, or row-level values.

### API-016 — Coordinator broadcasts a donor alert
- **Request:** `POST /api/notifications/broadcast`
- **Auth / data:** Coordinator token; synthetic title, message, and target blood groups.
- **Expected:** HTTP `200`; `sent_count` is at least one when the test database has a donor matching the target blood groups.
- **Assertions in suite:** Status is `200`; `sent_count >= 1`.

## 4. Recommended test cases not currently asserted by the integration script

### Authentication and profile

Sign-up, sign-in, email verification and sign-out are Neon Auth endpoints reached through the Next.js proxy (`/api/auth/[...path]` on the frontend origin, called by `authClient` in `context/AuthContext.tsx`), not Express routes. Express only links the verified Neon identity to the app's `users` row (`POST /api/auth/profile`) and serves the profile (`GET|PUT /api/auth/me`). Status codes below are Express's; for Neon Auth steps, assert on the returned `error` object rather than a specific status code.

**API-101 — Verified sign-up creates a donor profile.** Sign up through Neon Auth with a synthetic email, verify the emailed 6-digit code, then call `POST /api/auth/profile` with the resulting Neon JWT; expect `201`, `user.role` equal to `DONOR`, `user.auth_user_id` set to the token's `sub`, and no `password_hash` in the response. Call it again; expect `200` with the same `user.id` (idempotent, no second row).

**API-102 — Profile sync rejects missing, invalid or unverified tokens.** `POST /api/auth/profile` with no `Authorization` header, with a garbage or forged token, and with an expired token; expect `401` for each (the expired case says "Session expired. Please sign in again."). With a valid Neon JWT whose `emailVerified` is `false`, expect `403` with `code: "EMAIL_NOT_VERIFIED"`. Verify no `users` row was created in any case.

**API-103 — An existing email is linked, not duplicated.** Create an unlinked `users` row for a synthetic email (for example a walk-in from `POST /api/staff/drives/{drive_id}/walkin`), then sign up and verify that email through Neon Auth and call `POST /api/auth/profile`; expect `200`, `linked: true`, the same `user.id` as the existing row, and its existing role kept. If that row is already linked to a different Neon identity, expect `409`. Signing up through Neon Auth twice with the same email returns an `error` and creates no second Neon user. Two simultaneous first `POST /api/auth/profile` calls for the same new identity must end with exactly one `users` row.

**API-104 — Failed sign-in, and a session without a profile.** Neon Auth sign-in with a wrong password or an unknown email returns an `error` and no session. Sign-in for an unverified email returns `code: "EMAIL_NOT_VERIFIED"`, and the client switches to the verify-code step. For a verified identity that has no linked `users` row yet, `GET /api/auth/me` returns `403` with `code: "PROFILE_REQUIRED"` until `POST /api/auth/profile` is called, after which it returns `200`.

**API-105 — Authenticated user can read and update own profile.** `GET /api/auth/me` then `PUT /api/auth/me` with a new `full_name`; expect `200` and safe user data without a password hash. Also verify missing/invalid bearer tokens are rejected by the authentication middleware.

**API-129 — Profile sync ignores a requested role.** `POST /api/auth/profile` with a verified Neon JWT for a new identity and `role` set to `ADMIN`, `COORDINATOR`, or `STAFF`; expect `201` and `user.role` equal to `DONOR`. Elevated roles are assigned only by an admin through `PUT /api/admin/users/{id}/role`.

**API-106 — Sign-out ends the Neon session.** Sign out through Neon Auth (`authClient.signOut()` via the frontend proxy); expect no `error`, and `authClient.getSession()` then returns no user. The client also clears its cached API token. Express has no logout route: a Neon JWT issued before sign-out is stateless and stays valid for protected Express endpoints until it expires (about 15 minutes), so verify that separately rather than expecting an immediate `401`.

### Drive management

**API-107 — Public drive browsing works.** `GET /api/drives` and `GET /api/drives/{id}`; expect `200` for existing data and `404` for an unknown drive ID.

**API-108 — Drive creation validates required fields.** `POST /api/drives` as coordinator/admin with required fields omitted; expect `400`.

**API-109 — Drive update is limited to organizer/admin.** `PUT /api/drives/{id}`; verify coordinator owner and admin can update, a different coordinator gets `403`, and a missing drive returns `404`.

**API-110 — Drive deletion is limited to organizer/admin.** `DELETE /api/drives/{id}`; verify owner/admin succeeds with `200`, another coordinator gets `403`, and a missing drive returns `404`.

### Donor appointments and capacity

**API-111 — Booking requires drive and slot IDs.** `POST /api/appointments` as authenticated donor with either identifier omitted; expect `400`.

**API-112 — Booking requires authentication.** `POST /api/appointments` without a bearer token; expect rejection by authentication middleware.

**API-113 — Donor lists personal appointments only.** `GET /api/appointments/my-appointments`; verify authenticated donor receives their own appointments and not another donor’s records.

**API-114 — Cancellation releases slot capacity.** `PUT /api/appointments/{id}/cancel`; verify appointment is cancelled and its slot can accept a subsequent booking. Verify a donor cannot cancel another donor’s appointment.

**API-115 — Rescheduling validates target slot and ownership.** `PUT /api/appointments/{id}/reschedule` with `new_slot_id`; expect `400` when omitted, and verify successful reschedule updates capacity on both slots atomically.

**API-116 — ICS invite belongs to the authenticated donor.** `GET /api/appointments/{id}/ics`; verify valid calendar content for an owned appointment and `404` for an appointment not in the user’s appointment list.

**API-117 — Full slot rejects additional booking.** After filling a slot, attempt another booking and verify conflict response plus unchanged capacity. The automated concurrency test covers a race; this sequential boundary case is additional coverage.

### Pre-screening, staff operations, and reporting

**API-118 — Pre-screening rejects each disqualifying condition.** Exercise age, weight, wellness, recent tattoos, antibiotics, pregnancy, and the 56-day cooldown independently; verify `eligible` and relevant reason(s).

**API-119 — Staff queue requires an authorized role.** `GET /api/staff/drives/{drive_id}/queue`; verify STAFF/COORDINATOR/ADMIN access, donor denial, and `404` for an unknown drive.

**API-120 — Walk-in validation and registration.** `POST /api/staff/drives/{drive_id}/walkin`; expect `400` when name/email are missing and `201` for valid synthetic input; check returned appointment and queue state.

**API-121 — Queue status validates supported values.** `PUT /api/staff/appointments/{id}/status`; expect `400` for an unsupported status and verify a supported status updates the appointment.

**API-122 — Donation outcome handles deferral and invalid outcomes.** `POST /api/staff/appointments/{id}/complete`; verify `DEFERRED` records a reason and invalid outcomes return `400`. For completed donations, verify the donor’s `last_donation_date` is updated as required.

**API-123 — Analytics rejects unauthorized roles and unknown drives.** `GET /api/analytics/drives/{id}`; verify donor denial and `404` for an unknown drive.

**API-124 — CSV download is structurally valid.** `GET /api/analytics/drives/{id}/export/csv`; verify `Content-Type`, `Content-Disposition`, headers, escaping of commas/quotes/newlines, and that expected report values correspond to the drive.

### Notifications and administration

**API-125 — Users can access and mark their own notifications.** `GET /api/notifications`, `PUT /api/notifications/{id}/read`, and `PUT /api/notifications/read-all`; verify unread counts update and one user cannot change another user’s notification.

**API-126 — Broadcast validates payload and role.** `POST /api/notifications/broadcast`; missing title/message should return `400`; donors and staff should be denied; coordinator/admin should succeed.

**API-127 — Admin user listing and role update are protected.** `GET /api/admin/users`, `PUT /api/admin/users/{id}/role`; verify non-admin denial, valid role update with `200`, invalid role with `400`, unknown user with `404`, and no password hashes in output.

**API-128 — Admin audit log access is protected.** `GET /api/admin/audit-logs`; verify admin access, non-admin denial, and that expected sensitive operations generate audit entries.

**API-130 — Admin can delete a user, including the Neon Auth login.** `DELETE /api/admin/users/{id}`; with `NEON_API_KEY`, `NEON_PROJECT_ID` and `NEON_AUTH_BRANCH_ID` set, expect `200`, the user's Neon Auth login removed (they can no longer sign in), their appointments, donation records and notifications gone, and `slots.current_bookings` reduced by their non-cancelled bookings. Expect `400` when an admin targets their own id (also for `PUT /api/admin/users/{own id}/role`), `404` for an unknown user, `503` with nothing deleted when the Neon settings are missing, `502` with nothing deleted when the Neon API rejects the delete, and `403` for non-admins. A repeat delete after a partial failure succeeds because Neon's `404` counts as already deleted.

**API-131 — Admin can delete a drive; booked donors are notified.** `DELETE /api/admin/drives/{id}`; verify `200` with `notified_count` equal to the number of distinct donors with `CONFIRMED`, `CHECKED_IN` or `IN_CHAIR` bookings, that each receives a "Drive cancelled" notification, that the drive, slots and appointments are gone, `404` for an unknown drive, and `403` for non-admins.

## 5. Route inventory

| Area | Method and path |
|---|---|
| Health | `GET /api/health` |
| Auth | `POST /api/auth/profile`, `GET /api/auth/me`, `PUT /api/auth/me` (Express). Sign-up, sign-in, email verification, password reset and sign-out are Neon Auth endpoints behind the frontend proxy `/api/auth/[...path]`, not Express routes. |
| Drives | `GET /api/drives`, `GET /api/drives/{id}`, `POST /api/drives`, `PUT /api/drives/{id}`, `DELETE /api/drives/{id}` |
| Appointments | `POST /api/appointments/pre-screen`, `POST /api/appointments`, `GET /api/appointments/my-appointments`, `PUT /api/appointments/{id}/cancel`, `PUT /api/appointments/{id}/reschedule`, `GET /api/appointments/{id}/ics` |
| Staff | `GET /api/staff/drives/{drive_id}/queue`, `POST /api/staff/drives/{drive_id}/walkin`, `PUT /api/staff/appointments/{id}/checkin`, `PUT /api/staff/appointments/{id}/status`, `POST /api/staff/appointments/{id}/complete` |
| Analytics | `GET /api/analytics/overview`, `GET /api/analytics/drives/{id}`, `GET /api/analytics/drives/{id}/export/csv` |
| Notifications | `GET /api/notifications`, `PUT /api/notifications/{id}/read`, `PUT /api/notifications/read-all`, `POST /api/notifications/broadcast` |
| Admin | `GET /api/admin/users`, `PUT /api/admin/users/{id}/role`, `DELETE /api/admin/users/{id}`, `DELETE /api/admin/drives/{id}`, `GET /api/admin/audit-logs` |

## 6. Important test-data and safety notes

- Use a disposable test database and synthetic donors only.
- Keep the two actors in the concurrency test distinct; same-user duplicate rules are not a substitute for testing two simultaneous transactions.
- Assert persisted slot capacity and appointment count after concurrent booking, in addition to HTTP statuses, when adding deeper integration coverage.
- Store test credentials in local environment configuration, not in this document.
- Pre-screening responses may be sensitive. Keep fixtures synthetic and avoid logging or retaining full health-answer payloads unnecessarily.
- Test server/database failures and error response formatting without exposing stack traces, SQL details, `NEON_API_KEY`, `NEON_AUTH_COOKIE_SECRET`, Neon JWTs, or `password_hash`.
