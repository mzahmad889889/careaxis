# Coolify deployment

Create an application from the private GitHub repository `mzahmad889889/careaxis`, branch `main`, using the Dockerfile build pack. Base directory: `/`. Dockerfile: `/Dockerfile`. Exposed port: `4000`. Configure an HTTPS domain; production session cookies require HTTPS.

Create a MongoDB database with persistent storage in the same Coolify environment. Keep it private and use its internal connection URI. Configure database backups before using real records.

Set these runtime environment variables in Coolify (do not commit their values):

- `MONGODB_URI`: the internal authenticated MongoDB connection URI.
- `ADMIN_EMAIL`: the administrator login address.
- `ADMIN_PASSWORD`: a strong, unique password.
- `ORGANIZATION_ID`: a stable identifier for this installation, such as `primary`. Changing it selects a different data partition.
- `ORGANIZATION_NAME`: the laboratory display name.
- `NODE_ENV=production`, `DEMO_MODE=false`, `HOST=0.0.0.0`, `PORT=4000`, `TRUST_PROXY=1` (already supplied by the Dockerfile).

`TRUST_PROXY=1` tells the app that exactly one reverse proxy (Coolify's) sits in front of it, so login throttling counts failed attempts per visitor instead of locking everyone out together. Keep the app reachable only through Coolify's proxy: do not publish or map port 4000 directly to the internet, because a visitor reaching the app without the proxy could then set their own forwarding header. If you add another proxy in front (for example a CDN), increase the number to match the number of proxies.

Health check: HTTP GET `/health` on port 4000. Do not expose MongoDB's port publicly. No application volume is required: records live in MongoDB. Sessions live in memory and users must sign in again after redeploys. Run one application replica until shared session storage is implemented.

After deployment, check HTTPS, `/health`, login, catalog creation, patient/order persistence after restart, collection and result workflows. Production starts with an empty catalog. The application currently has one administrator and no separate staff roles.

The container serves both the compiled React frontend and `/api` from Express. Development still uses Vite and binds localhost by default.
