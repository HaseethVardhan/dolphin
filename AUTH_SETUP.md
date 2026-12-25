# Authentication Setup Guide (Dolphin)

This repository uses **Supabase Auth** as the sole authentication provider:

- **Mobile app (`dolphin-app`):** Handles email/password and Google OAuth sign-in, stores sessions in Expo SecureStore, and refreshes tokens automatically.
- **Backend (`server`):** Verifies Supabase access tokens locally using `jose` and Supabase's JWKS endpoint (`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`).
- **Database (Prisma + PostgreSQL):** Stores application profiles in `user_profiles`, keyed by the Supabase Auth user UUID (`id`).

No passwords, access tokens, or refresh tokens are stored in PostgreSQL or managed by NestJS.

---

## 1. Create a Supabase Project

1. Go to [https://supabase.com/dashboard](https://supabase.com/dashboard) and create a new project.
2. Wait for the project to finish provisioning.

## 2. Get Your Supabase URL and Publishable Key

1. In your Supabase project dashboard, open **Project Settings → API** (or **API Keys**).
2. Copy:
   - **Project URL** (e.g., `https://<project-ref>.supabase.co`).
   - **Publishable key** (safe for client-side mobile use).
3. Never place the `service_role` or secret key in `dolphin-app`.

### Asymmetric JWT Signing Keys

The NestJS backend verifies access tokens using Supabase's asymmetric JWKS endpoint (`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`).

- Modern Supabase projects use asymmetric signing keys (e.g., ES256 or RS256) by default.
- In **Authentication → JWT Keys**, confirm your project has an active asymmetric signing key published in JWKS.
- Legacy symmetric (`HS256`) tokens are intentionally rejected by `SupabaseAuthGuard`. If your project still uses legacy `HS256`, migrate it to asymmetric JWT Signing Keys in Supabase before using the backend.

## 3. Enable Email + Password Authentication

1. In Supabase, open **Authentication → Sign In / Providers**.
2. Ensure **Email** is enabled.
3. Optional: Configure **Confirm email** as desired. The mobile app handles both immediate sign-in and the email-confirmation notice. When email confirmation is enabled, the user is created in Supabase `auth.users` immediately, and the PostgreSQL `user_profiles` row is created as soon as they confirm their email and sign in (when the mobile app receives a session and calls `GET /auth/me`).

## 4. Configure Google OAuth in Google Cloud Console

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a project.
3. Configure the **OAuth consent screen** (External or Internal, app name, support email).
4. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**.
5. Choose **Web application**.
6. Under **Authorized redirect URIs**, add the **Google OAuth provider callback URL** from Supabase:

   ```text
   https://<project-ref>.supabase.co/auth/v1/callback
   ```

7. Save and copy the **Client ID** and **Client Secret**.

> **Important distinction:**
> - **Google OAuth provider callback URL** (configured in Google Cloud Console): `https://<project-ref>.supabase.co/auth/v1/callback`
> - **Mobile application OAuth redirect URL** (configured in Supabase): `dolphin://auth/callback` (and your Expo Go URL when testing in Expo Go, if applicable)

## 5. Configure Google Credentials in Supabase

1. In Supabase, open **Authentication → Sign In / Providers → Google**.
2. Enable **Google**.
3. Paste the **Client ID** and **Client Secret** from Google Cloud Console.
4. Save. Do **not** add the Google Client Secret to `dolphin-app`.

## 6. Configure Mobile Redirect URLs in Supabase

1. In Supabase, open **Authentication → URL Configuration**.
2. Under **Redirect URLs**, add:

   ```text
   dolphin://auth/callback
   ```

3. If you test OAuth with Expo Go during development, also add the `exp://.../--/auth/callback` URL printed by Expo when launching the app. For production/dev builds, `dolphin://auth/callback` matches `"scheme": "dolphin"` in `dolphin-app/app.json`.

## 7. Fill in Environment Variables

### Mobile (`dolphin-app/.env`)

Copy `dolphin-app/.env.example` to `dolphin-app/.env` and fill in:

```env
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your-publishable-key>
EXPO_PUBLIC_AUTH_REDIRECT_SCHEME=dolphin
EXPO_PUBLIC_API_URL=http://localhost:3000
```

> On a physical device, replace `localhost` with your machine's LAN IP (or tunnel URL). On the Android emulator, `http://10.0.2.2:3000` is used automatically in dev when `EXPO_PUBLIC_API_URL` is unset.

### Backend (`server/.env`)

Update `server/.env` (see `server/.env.example`) to include:

```env
SUPABASE_URL=https://<project-ref>.supabase.co
```

Keep your existing `DATABASE_URL`, `PORT`, and `NODE_ENV` values in `server/.env`.

## 8. Expo Development Build / Deep-Link Notes

- `dolphin-app/app.json` is configured with `"scheme": "dolphin"` and includes the `expo-secure-store` and `expo-web-browser` config plugins.
- If you change `EXPO_PUBLIC_AUTH_REDIRECT_SCHEME`, also update `"scheme"` in `dolphin-app/app.json` and rebuild native dev clients.
- To create a native development build (recommended for testing custom URL scheme OAuth redirects):

  ```bash
  cd dolphin-app
  npx expo run:android   # or npx expo run:ios
  ```

## 9. Run Database Migrations and Start Both Apps

### Backend

```bash
cd server
npm install
npm run contract:emit
npm run migrate
npm run dev
```

Verify the protected endpoint with a valid Supabase access token:

```bash
curl -H "Authorization: Bearer <supabase-access-token>" http://localhost:3000/auth/me
```

### Mobile

```bash
cd dolphin-app
npm install
npx expo start
```
