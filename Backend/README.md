# Civara Laundry CRM — Backend

**Node.js + Express + MySQL/MariaDB** API for the Civara Laundry CRM. All CRM data and login sessions are persisted in the **`civara_laundry`** MySQL database (XAMPP/MariaDB by default). The Vite/React frontend in `../frontend` uses this API as its system of record.

## Quick start

```bash
cd Backend
npm install
npm start          # http://localhost:5000
```

- Health check: `GET http://localhost:5000/api/health`
- If `../frontend/dist` has been built (`cd ../frontend && npm run build`), the API server also serves the built frontend at `http://localhost:5000/`.
- For frontend development run `npm run dev` in `frontend/` (Vite proxies `/api` to `http://localhost:5000`).

### Demo admin login

On first run (an empty database) demo data is created, including one admin (owner) account:

| Email | Password |
| --- | --- |
| `admin@civara.com` | `admin123` |

- **Every user signs in with email + password.** Logins live in the global `users` table. A user's role (`owner`, `manager`, `counter`, `operator`, `rider`) decides their interface, sidebar modules and API permissions. Staff cards without an email + password are team-only records (attendance, tasks, assignments) and cannot sign in.
- **Each login has its own isolated workspace.** Orders, customers, payments, inventory, catalogue changes, staff team list and settings are stored per user (`user_id` on every table). One account never sees another account's shop data. New accounts start with default settings + starter catalogue, no copied owner/demo business data, and only themselves on their team.
- Owners create or reset staff logins from **Staff**. Those changes update the global `users` row; a newly provisioned login gets its own fresh workspace the first time they sign in. Deactivating or removing a login revokes its sessions.
- New owners can **create an account (sign up)** from the login screen. Every account created this way is an owner with full access to its own separate workspace.
- The public `GET /api/auth/bootstrap` response includes the demo credentials **only while the demo admin still uses them unchanged**, so the login screen can show a hint. Change the email or password and the hint disappears.
- Passwords are stored as salted **scrypt** hashes (`scrypt$<salt>$<hash>`), never in plain text. Session tokens are random 32-byte strings; only their SHA-256 hashes are written to the `sessions` table.

## Scripts

```bash
npm start          # run the API server
npm run dev        # run with Node --watch (auto restart on source changes)
npm test           # run the full node:test suite (uses throwaway MySQL test databases)
```

Requires **Node.js 22.5+** (uses `process.loadEnvFile`), **MySQL/MariaDB** running (XAMPP: start MySQL on port 3306) and the `mysql2` package (installed by `npm install`).

## Configuration

Copy `.env.example` to `.env` (optional) or set environment variables. Real environment variables win over `.env`. Start MySQL first (XAMPP Control Panel → Start MySQL).

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `5000` | Port the API listens on |
| `HOST` | `0.0.0.0` | Bind address |
| `DB_HOST` | `127.0.0.1` | MySQL/MariaDB host |
| `DB_PORT` | `3306` | MySQL/MariaDB port |
| `DB_USER` | `root` | MySQL user (XAMPP default `root`) |
| `DB_PASSWORD` | *(empty)* | MySQL password (XAMPP default empty) |
| `DB_NAME` | `civara_laundry` | Database name (created automatically if missing) |
| `DATA_FILE` | `./data/civara-data.json` | Legacy JSON snapshot, imported into MySQL only when the database is empty |
| `CORS_ORIGIN` | `*` | Allowed browser origins (comma separated) or `*` |
| `SESSION_TTL_HOURS` | `168` | Session lifetime in hours |
| `LOGIN_MAX_ATTEMPTS` | `10` | Wrong passwords allowed per email+IP per window |
| `LOGIN_WINDOW_MINUTES` | `10` | Throttle window length |
| `RESET_MAX_REQUESTS` | `5` | Public demo-reset requests allowed per IP+window |
| `JSON_LIMIT` | `25mb` | Maximum JSON request body (backups are uploaded as JSON) |

## Folder structure

```text
Backend/
├─ src/
│  ├─ server.js              # Entry point: starts HTTP server, graceful shutdown
│  ├─ app.js                 # Express app factory (CORS, JSON, routes, static frontend, errors)
│  ├─ config/index.js        # Env configuration
│  ├─ db/
│  │  ├─ mysqlDatabase.js    # MySQL store: per-user workspaces, global users/sessions, transactions, legacy import
│  │  ├─ jsonDatabase.js     # Old JSON file store (kept for reference, no longer used)
│  │  └─ seed.js             # Demo data (customers, orders, staff, catalogue, settings...)
│  ├─ models/
│  │  ├─ stateModel.js       # Workspace state shape, fresh workspace builder, public/backup snapshots
│  │  ├─ staffModel.js       # Staff sanitisation
│  │  ├─ settingsModel.js    # Settings defaults + normalisation
│  │  └─ orderModel.js       # Order record builder + editable fields
│  ├─ repositories/
│  │  ├─ stateRepository.js  # Per-request user workspace access + global users + hashed session store
│  │  ├─ collectionRepository.js
│  │  └─ index.js
│  ├─ services/              # Business rules (auth, orders, payments, catalog, admin...)
│  ├─ controllers/           # Thin HTTP handlers
│  ├─ routes/                # Express routers mounted under /api
│  ├─ middlewares/           # authenticate/requirePermission, error handler, rate limits, validate
│  ├─ validators/            # Input validation (JSON errors as { message })
│  └─ utils/                 # auth (scrypt), pricing, errors, request user context, shared helpers
├─ test/                     # node:test integration tests against a real HTTP server
├─ data/                     # Runtime data file (created automatically)
├─ .env.example
└─ package.json
```

## Data persistence

- Everything lives in the MySQL database `civara_laundry` (override with `DB_NAME`). Tables are created automatically on startup:
  - `users` — global login accounts (`id`, `name`, `email`, `password_hash`, `role`, `active`, `phone`, `home_user_id`, timestamps). Email is unique.
  - `sessions` — global hashed session tokens (`staff_id` points at a `users.id`).
  - `settings` — one row per user (`user_id` primary key, `data` JSON).
  - One collection table per workspace collection: `customers`, `staff`, `services`, `garments`, `addons`, `coupons`, `orders`, `payments`, `inventory`, `stock_moves`, `expenses`, `attendance`, `tasks`, `messages`, `notifications`. Each has `user_id`, the record's `id` (primary key is `(user_id, id)`), its list `position`, and the full record as JSON in `data`. The same record id may therefore exist in different users' workspaces.
- Every authenticated request runs inside an `AsyncLocalStorage` user context set by the auth middleware, so all state reads and writes automatically target the signed-in user's workspace.
- Every mutation runs against a **deep clone** of that user's in-memory workspace inside a serialized queue. It is committed to MySQL in a transaction (only changed collections are rewritten, scoped by `user_id`) before it becomes live; a failed validation or write rolls back completely (no half-applied state, no consumed order number).
- On first start with an empty database: if a legacy `data/civara-data.json` exists it is imported into MySQL for the primary owner; otherwise demo data is seeded for the demo owner (`admin@civara.com`). All later accounts start with their own fresh, empty workspace (default settings + starter catalogue).
- Upgrading an older shared-data database adds `user_id` columns/keys automatically and assigns legacy rows to the primary owner account; other existing accounts get fresh empty workspaces.
- On load, workspace shapes are normalised: defaults filled in, legacy PIN/password fields stripped from workspace staff records, team emails de-duplicated. Login credentials are never stored in workspace tables or backups — only in the global `users` table.
- Tests run against a throwaway MySQL database per test process (created automatically and dropped on close), so they never touch `civara_laundry`.

## Authentication & access

- Send the session token on every authenticated request: `Authorization: Bearer <token>`.
- Any active user in `users` with a valid email + password can sign in; their role decides the interface and permissions, and their workspace data is isolated from every other account. Secrets are never returned by the API.
- All API errors are JSON `{ "message": "…" }` with an appropriate status (400 validation, 401 unauthenticated/wrong credentials, 403 inactive/forbidden, 404 missing, 409 conflict, 413 too large, 429 throttled, 500 unexpected).
- Permissions per role are stored in `settings.permissions` and enforced server-side by `requirePermission(key)` — owners always have `'*'`. Changing a user's role changes their permissions immediately on existing sessions and in the frontend sidebar/routes; owners can edit the matrix in Settings → Roles & access.
- Deactivating a user, removing their login or deleting them revokes their sessions. A role change keeps the login and switches their interface. You cannot deactivate/delete your own account, and at least one active owner always remains.

### Auth endpoints

| Method | Path | Auth | Body | Notes |
| --- | --- | --- | --- | --- |
| `GET` | `/api/auth/bootstrap` | public | — | `{ shop, demo: { email, password } \| null }` — `demo` only while demo credentials are unchanged |
| `POST` | `/api/auth/signup` | public | `{ name, email, password }` | Creates a new **admin (owner)** account with its own fresh workspace, returns `201 { token, expiresAt, user }`. Email must be unique (case-insensitive). Password ≥ 6 chars. |
| `POST` | `/api/auth/login` | public | `{ email, password }` | `{ token, expiresAt, user }`. Wrong email/password → `401 "Wrong email or password."`; inactive account → `403 "This account is not active."`; throttled → `429`. |
| `POST` | `/api/auth/logout` | bearer | `{}` | Invalidates the current session token |
| `GET` | `/api/auth/me` | bearer | — | `{ user }` |
| `PATCH` | `/api/auth/account` | bearer | `{ name?, email?, currentPassword?, newPassword? }` | Change name freely. Changing email or password requires `currentPassword`. Returns `{ user }`. |

`user` is the sanitised staff record (`id`, `name`, `email`, `role`, `phone`, `salary`, `joinedOn`, `active`, …) and never includes hashes or passwords.

## REST API overview

All routes below (except `/api/health`, `/api/auth/bootstrap`, `/api/auth/signup`, `/api/auth/login` and `/api/admin/reset-demo`) require a bearer token.

### State, settings & admin

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/state` | Full snapshot of the signed-in user's workspace (`version: 2`, no login secrets) |
| `GET` | `/api/settings` | Settings object for the signed-in user's workspace |
| `PATCH` | `/api/settings` | `{ section, patch }`; `section` ∈ `shop`, `billing`, `slots`, `templates`, `permissions`, or `null` for `receiptFooter`. Updates only this workspace's settings. Returns the full settings object. |
| `GET` | `/api/admin/backup` | Backup snapshot of the signed-in user's workspace (data only; never contains password hashes or secrets) |
| `POST` | `/api/admin/import` | Body is the backup JSON itself (must be `version: 2` with all collections as arrays). Replaces all workspace data for the signed-in user; global logins are unchanged. Legacy `pin`/`password` fields on staff records are stripped. |
| `POST` | `/api/admin/clear-all` | Erases business data in the signed-in user's workspace; keeps staff, catalogue, inventory and settings. `nextNumber` resets to 1001. |
| `POST` | `/api/admin/reset-demo` | Public, rate-limited reset of the demo owner's workspace + demo credentials. When called with a valid bearer token, resets only that user's workspace (other accounts and logins are not touched). |

### Orders & payments

| Method | Path | Body / notes |
| --- | --- | --- |
| `GET` | `/api/orders` | All orders |
| `POST` | `/api/orders` | Create draft: `{ id?, customerId, items?, express?, dueAt, status?: 'received'\|'scheduled', discountType?, discountValue?, couponCode?, deliveryChargeOverride?, pickup?, delivery?, notes?, payment?: { id?, amount, method } }`. Totals are computed by the server. |
| `PUT` | `/api/orders/:id` | Full edit of editable fields (recalculates totals + adds a history entry) |
| `PATCH` | `/api/orders/:id` | Partial update of editable fields (no history entry) |
| `DELETE` | `/api/orders/:id` | Deletes the order and its linked payments |
| `POST` | `/api/orders/:id/status` | `{ status, note? }` — status flow with history, pickup/delivery flags, loyalty points, "Order ready" notification |
| `POST` | `/api/orders/bulk-status` | `{ ids, status, note? }` → `{ updated }` |
| `POST` | `/api/orders/:id/cancel` | `{ reason? }` — completed orders cannot be cancelled; cancelled orders stay cancelled |
| `POST` | `/api/orders/bulk-cancel` | `{ ids, reason? }` → `{ cancelled }` |
| `GET` | `/api/payments` | All payments |
| `POST` | `/api/payments` | `{ id?, kind?: 'order'\|'topup', orderId?, customerId, amount, method, note? }` — validates balance due / wallet balance, deducts wallet for wallet payments, adds wallet for top-ups |
| `DELETE` | `/api/payments/:id` | Reverses the payment (wallet refund / top-up clawback / order `paid` reduction) |

Payment methods: `cash`, `upi`, `card`, `bank`, `wallet`. Order statuses: `scheduled`, `received`, `washing`, `wash_completed`, `ironing`, `ready`, `out_for_delivery`, `delivered`, `completed`, `cancelled`.

### Collections (CRUD)

`GET /`, `POST /`, `PATCH /:id`, `DELETE /:id` for each of:

| Path | Collection | Create/update fields |
| --- | --- | --- |
| `/api/customers` | Customers | `name`, 10-digit `phone` (unique), `email`, `address`, `area`, `notes`, `tags`, `wallet`, `points`. Deleting a customer removes their messages; customers with orders cannot be deleted (409). |
| `/api/services` | Services | `name`, `code`, `unit` (`kg`\|`piece`), `rate`, `turnaround`, `tone`, `active`, `description` |
| `/api/garments` | Garments | `name`, `category`, `prices` (`{ serviceId: price }`), `active` |
| `/api/addons` | Add-ons | `name`, `price`, `active` |
| `/api/coupons` | Coupons | `code` (unique), `type` (`percent`\|`flat`), `value`, `maxDiscount`, `minOrder`, `expiresOn`, `active`, `description` |
| `/api/inventory` | Inventory items | `name`, `unit`, `qty`, `reorderLevel`, `costPerUnit`, `supplier` |
| `/api/expenses` | Expenses | `date`, `category`, `amount`, `method`, `paidTo`, `note`, `staffId?` |
| `/api/tasks` | Tasks | `title`, `assigneeId`, `due`, `priority`, `done`, `doneAt`, `notes` (`createdAt`/`createdBy` set by the server) |

Create endpoints accept an optional client-generated `id` (`[A-Za-z0-9][A-Za-z0-9_-]{0,63}`) so the optimistic frontend can reference the new record immediately.

### Staff & user logins

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/staff` | Sanitised staff team list for the signed-in user's workspace (includes login `email` when the staff member has one; never hashes) |
| `POST` | `/api/staff` | `{ id?, name, phone, role, salary?, joinedOn?, active?, email?, password? }` — `email` + `password` (≥ 6 chars) are optional together; with them a global login in `users` is created (with its own fresh isolated workspace), without them the record is team-only. Login emails are unique. Legacy `pin` fields are rejected/ignored. |
| `PATCH` | `/api/staff/:id` | Update any of the above. Sending `password` resets the login password; sending `email: ""` removes the login and revokes sessions. Role changes keep the login and switch the user's interface/permissions. Owner safeguards apply (last active owner, self-deactivate). Deactivating revokes sessions. |
| `DELETE` | `/api/staff/:id` | Cannot delete yourself or the last active owner; staff with order history get `409` (deactivate instead). Deleting a staff record created by this workspace also removes their global `users` row, sessions and workspace. |

### Inventory, attendance, messages, notifications

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/inventory/:id/stock-moves` | `{ qty, reason? }` — `qty` positive = stock in, negative = stock out (clamped at 0). Logs a move; crossing `reorderLevel` downwards raises one `Stock running low` notification. |
| `GET` | `/api/attendance` | Attendance records |
| `PUT` | `/api/attendance` | `{ staffId, date, patch: { status?, in?, out? } }` — upserts by staff + date. Statuses: `present`, `half`, `leave`, `absent`. |
| `GET` | `/api/messages` | All messages |
| `POST` | `/api/messages` | `{ customerId, text, channel?: 'whatsapp'\|'sms', direction?: 'out'\|'in' }` (outgoing messages are read, incoming unread) |
| `POST` | `/api/messages/read-thread` | `{ customerId }` → `{ updated }` |
| `GET` | `/api/notifications` | Newest first |
| `POST` | `/api/notifications/:id/read` | Mark one read |
| `POST` | `/api/notifications/read-all` | → `{ updated }` |
| `DELETE` | `/api/notifications` | Clear all → `{ cleared }` |

## Tests

```bash
npm test
```

- Integration tests start the real Express app on an ephemeral port against a throwaway MySQL database per test file (`test/helpers.js`) and exercise HTTP endpoints end to end.
- Coverage: email auth for every role (bootstrap, signup, login, throttling, account updates, logout, staff login creation/reset/removal), role-based access per interface, per-user workspace isolation in memory and MySQL (`user_id` scoping), the global `users` table, orders (create, edit, status flow, cancel, bulk actions, validation, rollback), payments & wallet rules, customers/catalogue/inventory/expenses/tasks, stock moves, attendance, messages/notifications, settings, backup/import/clear/reset, persistence & session hashing.
