# Authentication Setup Guide (Dolphin)

This repository uses **Supabase Auth** as the sole authentication provider:

- **App and website (`dolphin-app`):** Handles email/password and Google OAuth sign-in, stores sessions in Expo SecureStore on phones and in `localStorage` in browsers, and refreshes tokens automatically.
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
3. Keep **Confirm email** on. New users get a link that opens the app at `/auth/callback` and signs them in. The PostgreSQL `user_profiles` row is created on that first sign-in, when the app calls `GET /auth/me`.
4. Set **Minimum password length** to `8`, the same as the app. The app checks this first, but only Supabase can enforce it.
5. Set up **custom SMTP** before anyone outside your Supabase team signs up (**Authentication → Emails → SMTP Settings**). The built-in email service sends 2 emails an hour for the whole project, and only to members of your Supabase team.

To test sign-up without sending email, turn **Confirm email** off for a while. New accounts then sign in straight away, with no check that the address is real, so turn it back on before launch.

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

## 6. Configure Redirect URLs in Supabase

Email confirmation, password reset and Google sign-in all return to Dolphin through these URLs. Below, `https://SITE` is the address of your website, such as `https://dolphin.example`.

1. In Supabase, open **Authentication → URL Configuration**.
2. Set **Site URL** to:

   ```text
   https://SITE/auth/callback
   ```

   If a URL is missing from the list in the next step, Supabase sends people here instead. `dolphin://` would be a dead end on a computer. While there is no website yet, use `http://localhost:8081/auth/callback`.

3. Under **Redirect URLs**, add:

   ```text
   https://SITE/auth/callback*
   dolphin://auth/callback*
   ```

   Keep the `*` at the end, because the app adds an ID to each link. `dolphin://` is for the installed apps and matches `"scheme": "dolphin"` in `dolphin-app/app.json`.

   Only while you develop, and never in the project that real people use, add these too. The first is for Expo Go and the second for the web version on your computer:

   ```text
   exp://*.exp.direct/--/auth/callback*
   http://localhost:*/auth/callback*
   ```

4. Open **Authentication → Emails → Templates**, and put these links in the place of `{{ .ConfirmationURL }}`:

   | Template | Link |
   | --- | --- |
   | Confirm signup | `https://SITE/auth/callback?token_hash={{ .TokenHash }}&type=email&email={{ .Email }}` |
   | Reset password | `https://SITE/auth/callback?token_hash={{ .TokenHash }}&type=recovery&email={{ .Email }}` |

   They work in every browser. The usual links only work in the one that asked for them, and opening one anywhere else uses it up: mail apps on phones often have a browser of their own. `email` can be left out, but with it the page says which account it is for, and takes no other. On a phone they open the website too, and whoever uses the app signs in there afterwards. Links that were sent before go on working.

5. To test Google sign-in in Expo Go, start the app with `npx expo start --go --tunnel`. Supabase rejects redirects to an IP address, which is what Expo Go uses without a tunnel. Development and production builds don't need this.

### Before real people sign in

Look at each of these in the Supabase project that they will use:

- **Authentication → Sign In / Providers:** Confirm email is on. Anonymous sign-ins are off. The server refuses them as well.
- **Authentication → Attack Protection:** leave CAPTCHA off for now. The app cannot answer one yet, and nobody could sign in.
- **Authentication → Rate Limits:** raise how often sessions can be renewed. It is 150 times in 5 minutes for one address, and mobile networks in India put many people behind one.
- **Authentication → Emails → SMTP Settings:** your own mail service, see step 5 of [Enable Email + Password Authentication](#3-enable-email--password-authentication).
- **Database → Settings:** Enforce SSL is on.
- **Data API:** off, because nothing uses it. Whether or not it is, run [deploy/close-data-api.sql](deploy/close-data-api.sql) once.

## 7. Fill in Environment Variables

### Mobile (`dolphin-app/.env`)

Copy `dolphin-app/.env.example` to `dolphin-app/.env` and fill in:

```env
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your-publishable-key>
EXPO_PUBLIC_AUTH_REDIRECT_SCHEME=dolphin
EXPO_PUBLIC_API_URL=http://localhost:3000
```

> In development, the app puts the address of the computer that runs Expo in place of `localhost`, so a phone on the same network needs no change. With `--tunnel`, set an address of the server that the phone can reach.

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
