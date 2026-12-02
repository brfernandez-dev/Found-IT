# Found IT! — Midterm Version (Weeks 1–8)

A campus Lost and Found website built with **Node.js, Express, EJS, and MySQL**. This version focuses on the foundational topics from Weeks 1–8: project setup, client/server requests, requirements, Express routes and middleware, EJS views, HTML forms, database CRUD, basic validation, error pages, and Git/AI documentation.

## Main functions

- Browse and filter lost/found reports.
- Submit a lost or found report using a form.
- View report details and uploaded item pictures.
- Sign in and use role-based staff pages to manage reports.
- Update item status and review claims.
- Store records in MySQL.

## Technology

- Node.js and npm
- Express.js routes and middleware
- EJS templates and shared partials
- MySQL with `mysql2`
- HTML forms and basic server-side validation
- Git workflow and AI-assisted development log

## Setup

1. Install Node.js and MySQL.
2. Open this project folder in VS Code or another editor.
3. Install dependencies:

   ```bash
   npm install
   ```

4. Copy `.env.example` to `.env` and enter your local MySQL settings.
5. Create the database tables:

   ```bash
   mysql -u root -p < sql/schema.sql
   ```

   If you already have an existing Found-It database, apply the new Trash column migration instead of rerunning the full schema:

   ```bash
   mysql -u root -p found_it < sql/migrations/004_item_trash.sql
   ```

   The migration adds `trashed_at`, which is required for the 30-day Trash and automatic cleanup.

   Then apply the notification sender migration, so notifications show who actually sent them (a student or the admin):

   ```bash
   mysql -u root -p found_it < sql/migrations/005_notification_sender.sql
   ```

   To show who is online (the "Online now" panel), also apply the last-seen migration. It is safe to skip: the site works without it, the panel just stays hidden.

   ```bash
   mysql -u root -p found_it < sql/migrations/006_user_last_seen.sql
   ```

   To turn on the claim message box (finder, claimant and admin can message each other about a claim), apply the messages migration. Until you do, the site works and the message box stays hidden.

   ```bash
   mysql -u root -p found_it < sql/migrations/007_claim_messages.sql
   ```

   **Required for admin approval of new reports** (students' lost/found reports wait for staff to approve them before they reach the campus board). Existing reports stay visible. Run this before starting the updated site:

   ```bash
   mysql -u root -p found_it < sql/migrations/008_item_approval.sql
   ```

   **Required for linked found-item conversations:** apply this migration to existing databases before deploying the updated site. Fresh installs already create the table from `sql/schema.sql`.

   Run it against the same database configured by the deployed app's `DB_NAME`:

   ```bash
   mysql -u YOUR_DB_USER -p YOUR_DB_NAME < sql/migrations/011_linked_found_messages.sql
   ```

   In phpMyAdmin, first select the database configured by `DB_NAME`, then run the migration in its SQL tab. The migration does not select a database itself, so it cannot silently create the table in a different schema.

   **Required for claimant return confirmation and staff approval:** apply the return-approval migration to existing databases before deploying. Fresh installs create the table from `sql/schema.sql`.

   ```bash
   mysql -u YOUR_DB_USER -p YOUR_DB_NAME < sql/migrations/012_claim_return_approvals.sql
   ```

6. Start the website:

   ```bash
   npm run dev
   ```

7. Open `http://localhost:3000`.

## Environment variables

Set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `PORT`, and `SESSION_SECRET` in `.env`. To enable Google sign-in, create a Google OAuth web client, add `<APP_URL>/auth/google/callback` as an authorized redirect URI, and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Set `GOOGLE_REDIRECT_URI` only if you need to override the callback derived from `APP_URL`. Google sign-in accepts verified addresses in the configured CSPC email domain; new users are created automatically. Existing users can sign in with Google when the verified Google email matches their account email. To deliver password-reset links and notification emails, also configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `MAIL_FROM` using your email provider's SMTP settings. Some providers require an app password. `APP_URL` must be the public website URL when deployed. Never upload your real `.env` file to Git.

Report photos are stored in `public/uploads/items` by default, and profile photos in `public/uploads/profiles`. If deployment replaces or does not preserve files inside the application directory, set `UPLOAD_DIR` and `PROFILE_UPLOAD_DIR` in the hosting environment to absolute, writable, persistent directories dedicated to their respective photos. These directories are served publicly at `/uploads/items` and `/uploads/profiles`. Photos already missing from the server must be uploaded again or restored to the matching directory; the database stores their URL, not a backup of the image.

Every image upload is checked on this server with the included [`OwenElliott/image-safety-classifier-xs`](https://huggingface.co/OwenElliott/image-safety-classifier-xs) model. Potentially explicit/adult or gore images are rejected with an error before a report or profile change is saved; uploaded images are not sent to an external moderation service. The model may miss non-gory violence or other inappropriate content and can make mistakes. Its MIT and Apache 2.0 notices are included in `models/IMAGE_SAFETY_MODEL_LICENSE` and `models/IMAGE_SAFETY_MODEL_BASE_APACHE_LICENSE`.

## Scope note

This midterm copy removes the automated Vitest/SuperTest test suite, the custom CSRF middleware, custom login-attempt rate limiter, and extra security-header layer to keep the implementation closer to the Week 1–8 foundations. It retains the app's core lost-and-found features, login/session flow, role checks, MySQL data handling, and image uploads where those are part of the system requirements. This is a classroom-scope version, not a production security baseline.
