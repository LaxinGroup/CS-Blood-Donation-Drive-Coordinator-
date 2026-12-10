# Re-apply admin console + donor-only sign-up on top of Neon Auth

## Context
The earlier work (backed up on branch `backup/admin-console`, commit `ca0a24c`) was written
before the teammates' Neon Auth migration (`576fe45`..`b82a9be`). `dev` was reset to
`origin/dev`. This prompt re-applies the same features, adapted to the new auth model:
- Neon Auth (Managed Better Auth) owns the email and password. The app's `users` row holds the
  role and app data, linked by `users.auth_user_id` (= JWT `sub`).
- After a verified sign-in, `POST /api/auth/profile` → `linkOrCreateUserForIdentity` links the
  row or creates it.

## Decisions (from the user)
| Topic | Decision |
|---|---|
| Self sign-up | **Donor only.** This reverses the teammates' `SELF_ASSIGNABLE_ROLES` (DONOR/COORDINATOR/STAFF). |
| Reaching admin | Already done upstream: `homePathFor('ADMIN') → /admin` in `lib/roles.ts`. **No change.** |
| Delete user | Delete the app data **and the Neon Auth login**. |
| Delete drive | Delete, and notify donors with active bookings first. |
| Role options | Keep Donor / Coordinator / Medical staff / Admin. |
| Self-protection | An admin can't delete themselves or change their own role. |
| Register label | "Campus email" → "Email". The subtitle stays as it is. |

## 1. Donor-only sign-up
- `server/src/db/store.js`: remove `SELF_ASSIGNABLE_ROLES`. `linkOrCreateInTransaction` always
  inserts `'DONOR'` and ignores `requestedRole`. Update the comment to: "New profiles are always
  DONOR; elevated roles are granted by an admin."
- `server/src/controllers/authController.js`: stop reading `req.body.role` in `syncProfile`.
- Client: remove the "Account type" select and the `role` state from
  `app/(app)/register/page.tsx`. Remove `SelfAssignableRole` and the `role` parameter from
  `AuthContext.completeProfile`, `VerifyEmailStep` (prop) and `api.syncProfile`. Change the
  "Campus email" label to "Email".
- The redirect after verification stays `homePathFor(profile.role)`. This still works for an
  older account that already had a higher role and gets linked.

## 2. Delete drive (unchanged design from `ca0a24c`)
- `store.deleteDriveAndNotify(driveId)`, in one transaction:
  1. Lock the drive `FOR UPDATE`.
  2. Lock all its slots `ORDER BY id FOR UPDATE`. This also blocks new bookings.
  3. Find distinct donors with `CONFIRMED`/`CHECKED_IN`/`IN_CHAIR` bookings.
  4. Insert one "Drive cancelled" `INFO` notification per donor.
  5. Delete the drive (cascades slots, appointments, donation records).
  6. Return `{ title, notified_count }`.
- `DELETE /api/admin/drives/:id` → `AdminController.deleteDrive`, with audit `DRIVE_DELETED`.
- The coordinator's `DELETE /api/drives/:id` is unchanged.

## 3. Delete user, including the Neon Auth login
### Neon API (verified in the docs; endpoint is **beta**, and the delete "cannot be undone")
`DELETE https://console.neon.tech/api/v2/projects/{project_id}/branches/{branch_id}/auth/users/{auth_user_id}`
with header `Authorization: Bearer <NEON_API_KEY>`. It removes the user from the branch's Neon
Auth directory.
Sources: https://neon.com/docs/reference/api/auth/delete-branch-neon-auth-user,
https://neon.com/docs/auth/guides/manage-auth-api

### New server env (server only; never `NEXT_PUBLIC_`)
- `NEON_API_KEY`: a Neon API key. Treat it like the database password.
- `NEON_PROJECT_ID`, `NEON_AUTH_BRANCH_ID`: the project and branch that host Neon Auth.
- Add these to `server/.env.example` with comments. If any is missing, the user-delete endpoint
  returns 503 "User deletion isn't configured" **before** touching the database. Nothing else is
  affected.

### `server/src/services/neonAuthAdmin.js` (new, small)
- `deleteNeonAuthUser(authUserId)`: calls the endpoint with `fetch` and a 10 s timeout.
  - A 2xx response, or a 404 (user already gone), counts as success.
  - Anything else throws a 502 error ("Could not delete the sign-in account. Nothing was
    deleted.").
  - The key and the response body are never logged; only the status code is logged.

### `store.deleteUserCascade(userId)`: same as `ca0a24c`
One transaction:
1. Lock the user row `FOR UPDATE`.
2. Lock the slots they hold (`ORDER BY id FOR UPDATE OF s`).
3. Decrement `current_bookings` for their non-cancelled appointments.
4. Delete the user (cascades appointments, donation records, notifications).
5. Return `id, full_name, email, role, auth_user_id`.

### `AdminController.deleteUser`, in this order
1. If `id === req.user.id`, return 400 "You cannot delete your own account."
2. Load the user. If they don't exist, return 404.
3. If `auth_user_id` is set, call `deleteNeonAuthUser` **first**. If it fails, return 502 with
   nothing deleted.
4. Call `deleteUserCascade`. If this fails after the Neon login is gone, the person can no
   longer sign in. The admin can press Delete again: Neon returns 404, which counts as
   success, and the app data is removed.
5. Write audit `USER_DELETED` `{ target_user_id, email, role, neon_login_deleted }`.

**Why Neon first:** if the app row were deleted first and the Neon call then failed, the person
would sign in again and be re-created as a fresh donor. That's the exact outcome the user
rejected.

### Known limitation (in the UI text and README)
The docs don't say whether an already-issued session or JWT is revoked. If the deleted person
still has a valid session, they could keep calling the API until it expires. Because their
app row is gone, the profile sync could even re-create a donor row during that window. It
cannot happen after the session expires, because Neon will refuse to issue a new one.

### Unverified assumption, checked during testing
The docs don't state that `auth_user_id` in this API equals the JWT `sub` that we store in
`users.auth_user_id`. Better Auth's user id is the `sub`, so this is expected. Test step 6
confirms it.

## 4. Role change
`updateUserRole`: add a 400 "You cannot change your own role." when `id === req.user.id`.

## 5. Client admin page
Restore `app/(app)/admin/page.tsx` from `ca0a24c`. This file is unchanged upstream, so it
applies cleanly. It includes:
- the Users table with Delete buttons and the "You" marker
- the Drives section
- the confirm pop-up and success/error notices

Change the user-delete pop-up text to: "Delete <name>? Their sign-in account, bookings,
donation history and notifications will be deleted permanently. They will no longer be able
to sign in. This can't be undone." Add `api.adminDeleteUser` and `api.adminDeleteDrive` to
`lib/api.ts`.

## 6. Docs
- AGENTS.md §6:
  - `POST /api/auth/profile` always creates DONOR.
  - The two admin DELETE endpoints.
  - The admin can't change their own role.
- `docs/api-test-cases.md`: restore API-130/131 and the route table from `ca0a24c`. Update
  API-130 for the Neon login delete (502 path, 404-is-success). Add API-129, re-worded for
  `POST /api/auth/profile` ignoring `role`.
- README §3 "Accounts":
  - sign-up creates donors only
  - how an admin promotes people on `/admin`
  - the one-time first-admin SQL (`UPDATE users SET role = 'ADMIN' WHERE LOWER(email) = LOWER('...')`, then sign out and back in)
  - the new server env vars for user deletion

## Concurrency (AGENTS.md §9)
- **Drive delete vs. a booking:** slot locks serialize them. No donor loses a booking without
  a notification. A late booking gets 404 because the slot is gone.
- **User delete vs. their own booking or cancel:** the user row and their slots are locked, in
  `ORDER BY id`. Capacity is freed in the same transaction as the cascade.
- **Two admins deleting the same user:**
  - Both may call Neon: one gets 2xx, the other 404, and both count as success.
  - Only one wins the row lock. The other then finds no row and gets 404.
- **Profile sync vs. delete:** these are serialized on the user row lock. Re-creation is only
  possible while the deleted person's old session lasts (see the limitation above).

## Checks
- `client/my-app`: `tsc --noEmit`, and ESLint on the changed files (no new problems).
- `server`: `node --check` on the changed files, and require the routes.

## Manual test steps
1. Add `NEON_API_KEY`, `NEON_PROJECT_ID`, `NEON_AUTH_BRANCH_ID` to `server/.env`, then restart
   the API.
2. Go to `/register`. There is no "Account type" field, and the label says "Email". Sign up
   and verify. You land on `/donor` as a Donor.
3. Sign in as admin. You land on `/admin`. Your row shows "You", with the role select and
   Delete disabled.
4. Change the test user to Coordinator. You see a success notice and an audit entry.
5. Book a slot as a test donor, then delete that donor on `/admin`. The slot's
   `current_bookings` drops by 1.
6. Before step 5, compare `users.auth_user_id` with the user's id in Neon Console → Auth →
   Users. They must match. After step 5, the user is gone from that list, and signing in with
   their email and password fails.
7. Book on a test drive, then delete the drive. The notice says "1 donor(s) notified", and the
   donor sees "Drive cancelled".
8. Remove `NEON_API_KEY` and restart. Deleting a user shows "User deletion isn't configured"
   and nothing is deleted.
