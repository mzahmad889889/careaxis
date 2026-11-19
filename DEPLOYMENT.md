# Coolify deployment

Create an application from the private GitHub repository `mzahmad889889/careaxis`, branch `main`, using the Dockerfile build pack. Base directory: `/`. Dockerfile: `/Dockerfile`. Exposed port: `4000`. Configure an HTTPS domain; production session cookies require HTTPS.

Create a MongoDB database with persistent storage in the same Coolify environment. Keep it private and use its internal connection URI. Configure database backups before using real records.

Set these runtime environment variables in Coolify (do not commit their values):

- `MONGODB_URI`: the internal authenticated MongoDB connection URI.
- `ADMIN_EMAIL`: the owner login address. It is the administrator of the default workspace and the super admin of the platform (`/#superadmin`, with an authenticator code).
- `ADMIN_PASSWORD`: a strong, unique password. Because it also opens the super admin console, use a password manager and do not share it with clinic staff.
- `ORGANIZATION_ID`: a stable identifier for this installation, such as `primary`. Changing it selects a different data partition.
- `ORGANIZATION_NAME`: the display name of the default workspace. Clinics that sign up use their own business name.
- `SUPERADMIN_RESET_2FA=true`: only if the authenticator phone is lost. It removes the saved authenticator on every start, so remove it again after setting up a new one.
- `NODE_ENV=production`, `DEMO_MODE=false`, `HOST=0.0.0.0`, `PORT=4000`, `TRUST_PROXY=1` (already supplied by the Dockerfile).

`TRUST_PROXY=1` tells the app that exactly one reverse proxy (Coolify's) sits in front of it, so login throttling counts failed attempts per visitor instead of locking everyone out together. Keep the app reachable only through Coolify's proxy: do not publish or map port 4000 directly to the internet, because a visitor reaching the app without the proxy could then set their own forwarding header. If you add another proxy in front (for example a CDN), increase the number to match the number of proxies.

The app sends security headers on every response, including a Content-Security-Policy, framing protection and, in production, `Strict-Transport-Security` (180 days, no subdomains); see "Security headers" in the README. Serve the site over HTTPS only before deploying: once a browser has seen the HSTS header it refuses plain HTTP for that domain. Do not add a proxy rule that strips or overrides these headers.

Health check: HTTP GET `/health` on port 4000. Do not expose MongoDB's port publicly. No application volume is required: records live in MongoDB. Sessions live in memory and users must sign in again after redeploys. Run one application replica until shared session storage is implemented.

After deployment, check HTTPS and the response headers, `/health`, owner login, super admin console sign-in, catalog creation, a staff user sign-in, a test clinic sign-up, patient/order persistence after restart, and the collection and result workflows. Production starts with an empty test catalog; the built-in starter medicine list loads into each pharmacy with stock 0. Staff accounts with roles are added under Administration → Users, and new clinics can sign up from the site while sign-up is open in the super admin console.

The container serves both the compiled React frontend and `/api` from Express. Development still uses Vite and binds localhost by default.
