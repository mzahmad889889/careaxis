# Coolify deployment

Create an application from the private GitHub repository `mzahmad889889/careaxis`, branch `main`, using the Dockerfile build pack. Base directory: `/`. Dockerfile: `/Dockerfile`. Exposed port: `4000`. Configure an HTTPS domain; production session cookies require HTTPS.

Create a MongoDB database with persistent storage in the same Coolify environment. Keep it private and use its internal connection URI. Configure database backups before using real records.

Set these runtime environment variables in Coolify (do not commit their values):

- `MONGODB_URI`: the internal authenticated MongoDB connection URI.
- `ADMIN_EMAIL`: the administrator login address.
- `ADMIN_PASSWORD`: a strong, unique password.
- `ORGANIZATION_ID`: a stable identifier for this installation, such as `primary`. Changing it selects a different data partition.
- `ORGANIZATION_NAME`: the laboratory display name.
- `NODE_ENV=production`, `DEMO_MODE=false`, `HOST=0.0.0.0`, `PORT=4000` (already supplied by the Dockerfile).

Health check: HTTP GET `/health` on port 4000. Do not expose MongoDB's port publicly. No application volume is required: records live in MongoDB. Sessions live in memory and users must sign in again after redeploys. Run one application replica until shared session storage is implemented.

After deployment, check HTTPS, `/health`, login, catalog creation, patient/order persistence after restart, collection and result workflows. Production starts with an empty catalog. The application currently has one administrator and no separate staff roles.

The container serves both the compiled React frontend and `/api` from Express. Development still uses Vite and binds localhost by default.
