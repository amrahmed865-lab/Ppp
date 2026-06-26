# Parts Requests PWA

Simple installable web app for a small team to create and track parts requests.

## Features
- Login screen with JWT auth
- Mobile-first dashboard
- Browse/search parts requests
- New request form
- Status updates
- SQLite storage
- PWA manifest + service worker for install-to-home-screen
- Web Push subscription endpoint and notification dispatch on create/update

## Run locally
```bash
npm install
npm start
```
Open `http://localhost:3000`.

Default login:
- Email: `admin@example.com`
- Password: `admin12345`

Set production values before deployment:
```bash
export JWT_SECRET="use-a-long-random-secret"
export ADMIN_EMAIL="your@email.com"
export ADMIN_PASSWORD="strong-password"
```

## Enable push notifications
Web Push requires HTTPS in production, or `localhost` for local testing.

Generate VAPID keys:
```bash
npx web-push generate-vapid-keys
```
Then run with:
```bash
export VAPID_PUBLIC_KEY="..."
export VAPID_PRIVATE_KEY="..."
npm start
```

Users can press **Enable notifications** from the dashboard. The app asks for permission, registers the service worker, stores the push subscription, and sends notifications when requests are created or updated.

## Deploy notes
Use any Node.js host with HTTPS enabled. The service worker, install prompt, and push notifications are browser-controlled features, so they work reliably only from HTTPS origins, except local development on `localhost`.

For a real team, change the seeded admin credentials, add a proper user-management page, and store secrets outside source control.
