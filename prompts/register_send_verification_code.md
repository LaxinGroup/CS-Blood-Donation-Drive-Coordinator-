# Register: send the verification code right after sign-up

## Problem
After "Create an account", the verify step appears but no code arrives. A code only
arrives after pressing "Send a new code".

## Evidence (inspected, not assumed)
- `client/my-app/app/(app)/register/page.tsx:37` calls `register()` then shows `VerifyEmailStep`.
- `client/my-app/context/AuthContext.tsx:105-108` — `register()` only calls
  `authClient.signUp.email(...)`. The app never requests a code on sign-up; it relies entirely
  on Neon Auth's "Send verification email on sign-up" setting.
- That setting is ON with method = code (confirmed by the user), yet no code arrives. The reason
  sits inside Neon Auth and can't be seen from the app.
- "Send a new code" works: it calls `authClient.emailOtp.sendVerificationOtp({ type: 'email-verification' })`
  (`AuthContext.tsx:110-113`).
- The login page already does this explicitly (`login/page.tsx:23-30` → `startVerification()`).

## Change
Make registration request the code explicitly, matching the login flow, so delivery no longer
depends on that sign-up setting.

1. `client/my-app/app/(app)/register/page.tsx`
   - Take `sendVerificationCode` from `useAuth()`.
   - After `await register(...)` succeeds, call `await sendVerificationCode(email)` inside its own
     try/catch. If sending fails, still show the verify step (it has "Send a new code"), and pass a
     short notice that the code couldn't be sent.
   - Keep the sign-up error path unchanged: if `register()` fails, stay on the form.
2. No changes to `AuthContext.tsx`, `VerifyEmailStep.tsx`, the server, or the schema.

## Neon Console (user action, same branch as Vercel `NEON_AUTH_BASE_URL`)
Turn **OFF** "Send verification email on sign-up". Otherwise, if Neon's own send starts working,
users get two emails and the first code becomes invalid (only the newest one works).

## Out of scope
Login, forgot/reset password, Express API, rate limiting, SMTP setup.

## Checks
- `npm run lint` and `npx tsc --noEmit` in `client/my-app` (zero warnings).

## Test steps
1. Neon Console: turn off sign-up verification email (same branch as Vercel).
2. Deploy, open `/register`, register with a new email.
3. Network tab: `sign-up/email` → 200, then `email-otp/send-verification-otp` → 200.
4. Exactly one email with a 6-digit code arrives without pressing "Send a new code".
5. Enter the code → redirected to the role home page.
6. "Send a new code" still works, and the newest code is accepted.
7. Registering an email that already exists still shows the sign-up error and stays on the form.
