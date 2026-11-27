# Send each role to its own page after sign-in, and link to it from the home page

## Problem
A signed-in coordinator can't find where to create drives. The feature already exists:
`/coordinator` → "Schedule a drive" (`app/(app)/coordinator/page.tsx:92-95`, `CreateDriveModal`,
`POST /api/drives` allowed for COORDINATOR|ADMIN in `server/src/routes/driveRoutes.js:11`).
Nothing points a signed-in user to it.

## Evidence (inspected)
- `app/(app)/login/page.tsx:39` — after a successful sign-in, `router.push('/')` (the home page).
- `app/(app)/login/page.tsx:57` — the verify step on the login page also goes to `'/'`.
- `components/Navbar.tsx:51` — on `/` the navbar shows only the home-page section links
  (`LandingLinks`). The role links (`RoleLinks`: Coordinator, Check-in desk, …) show only on the
  other pages. `nav__actions` shows only the bell, name/role and sign-out when signed in.
- `app/(app)/register/page.tsx` already goes to the right page via `homePathFor(profile.role)`
  (`lib/roles.ts`).
- `login()` already returns the `User` (`context/AuthContext.tsx:99-103`), and `VerifyEmailStep`'s
  `onVerified` receives the `User`.
- CSS (`public/assets/system.css:758-759`): below 1024px, only `.btn--primary` stays visible in
  `nav__actions` when the menu is closed, and every action shows when the phone menu is open.

## Changes (client only)
1. `lib/roles.ts` — add `portalLabelFor(role)`: DONOR → "Donor portal", COORDINATOR →
   "Coordinator", STAFF → "Check-in desk", ADMIN → "Admin" (the same words `RoleLinks` uses).
   Explicit return type, no `any`.
2. `app/(app)/login/page.tsx`
   - `const profile = await login(email, password); router.push(homePathFor(profile.role));`
   - The verify step: `onVerified={(profile) => router.push(homePathFor(profile.role))}`.
   - Leave the `?reset=1` notice, the error handling and the "not verified" handling as they are.
3. `components/Navbar.tsx` — only when signed in **and** on `/`: add
   `<Link className="btn btn--primary" href={homePathFor(user.role)}>{portalLabelFor(user.role)}</Link>`
   in `nav__actions`, before the bell. The primary-button class keeps it visible on phones.
   No change to `RoleLinks`, `LandingLinks`, or the signed-out navbar.

## Not changed
- The medical staff portal (`app/(app)/staff/page.tsx`) and every staff component are untouched.
  Staff simply land on `/staff` after sign-in, which is the page they already use.
- Server, roles/permissions, database, register page, coordinator page.
- STAFF still can't create drives (by design: AGENTS.md §2, `driveRoutes.js:11`).

## Checks
`npx eslint` on the changed files with `--max-warnings 0`, and `npx tsc --noEmit` in `client/my-app`.

## Test steps
1. Sign in as the coordinator → you land on `/coordinator` → "Schedule a drive" (top right) →
   fill in the form → "Publish the drive" → the drive appears in the Drive picker.
2. Click the logo to go to `/`. The navbar shows a red **Coordinator** button. Click it → `/coordinator`.
3. At 400px width: the button stays in the bar, and it also appears when the menu is open.
4. Sign in as medical staff → you land on `/staff`. The staff page looks and works as before.
   On `/`, the button reads **Check-in desk**.
5. Sign in as a donor → `/donor`, with the **Donor portal** button on `/`.
6. Signed out on `/`: the navbar shows "Sign in" and "Book a donation slot" as before.
7. Sign in with an unverified account → enter the code → you land on your role's page.
