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

- **Every user signs in with email + password.** Logins live in the global `users` table. A user's role (`owner`, `manager`, `counter`, `operator`, `rider`, `warehouse`, `washing`) decides their interface, sidebar modules and API permissions. Staff cards without an email + password are team-only records (attendance, tasks, assignments) and cannot sign in.
- **Each login has its own isolated workspace.** Orders, customers, payments, inventory, catalogue changes, staff team list and settings are stored per user (`user_id` on every table). One account never sees another account's shop data. New accounts start with default settings + starter catalogue, no copied owner/demo business data, and only themselves on their team.
- **Riders are the exception.** A login with role `rider` works inside the workspace of the shop that created it, limited to the orders assigned to that rider. Riders can use only `GET /api/state` (a filtered snapshot), `/api/rider/*`, `/api/notifications` (their own only) and their own account; other routes return `403`. Their page is `/portal/rider`.
- **Warehouse and washing staff** (roles `warehouse` and `washing`) also work inside the shop that created their login. They can use only `GET /api/state` (the clothes of their place, its trips and the riders; no payments, prices or plans; only the warehouse gets phone, address, `total` and `paid`), `/api/portal/<their place>/*` and their own account. They have no permission keys. Their pages are `/portal/warehouse` and `/portal/washing`.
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
| `AUTH_DISABLED` | `true` | Anything but `false` skips the login screen and opens the app as the oldest active owner. Set `false` to require sign-in. Never leave it on for a public server |
| `LOGIN_MAX_ATTEMPTS` | `10` | Wrong passwords allowed per email+IP per window |
| `LOGIN_WINDOW_MINUTES` | `10` | Throttle window length |
| `RESET_MAX_REQUESTS` | `5` | Public demo-reset requests allowed per IP+window |
| `WEBSITE_OWNER_EMAIL` | empty | Login email of the shop that receives website pickup requests; empty means the oldest active owner |
| `WEBSITE_MAX_REQUESTS` | `5` | Website pickup requests allowed per IP per 10 minutes |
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
  - One collection table per workspace collection: `customers`, `staff`, `services`, `garments`, `addons`, `coupons`, `orders`, `payments`, `inventory`, `stock_moves`, `expenses`, `attendance`, `tasks`, `messages`, `notifications`, `plans`, `subscriptions`, `pickup_requests`, `warehouse_trips`, `rider_earnings`. Each has `user_id`, the record's `id` (primary key is `(user_id, id)`), its list `position`, and the full record as JSON in `data`. The same record id may therefore exist in different users' workspaces.
  - `activities` — the activity log, one row per save (`seq`, `user_id`, `id`, `at`, `actor_id`, `kinds`, `search`, `summary` JSON, `changes` JSON). It is written in the same transaction as the save, only grows, and is not part of `/api/state` or a backup. Clearing data or restoring a backup keeps it.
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
| `POST` | `/api/admin/website-prices` | Loads the shop price list: rates, garments, monthly plans and delivery rule (`src/models/websiteCatalogue.js`). Other services, garments and plans are switched off, not deleted. |
| `POST` | `/api/admin/clear-all` | Erases business data in the signed-in user's workspace; keeps staff, catalogue, inventory and settings. `nextNumber` resets to 1001. |
| `POST` | `/api/admin/reset-demo` | Public, rate-limited reset of the demo owner's workspace + demo credentials. When called with a valid bearer token, resets only that user's workspace (other accounts and logins are not touched). |

### Activity

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/activity` | `?from&to&kind&actor&q&limit` → `{ rows, total, people }`, newest first (`reports` permission). `from` and `to` are ISO times (`to` is left out), `kind` ∈ `orders`, `money`, `plans`, `riders`, `customers`, `stock`, `staff`, `prices`, `settings`, `actor` a person's id (`website` for the public form), `limit` 50 by default, at most 500. A row has `title`, `text`, `also`, `kinds`, `at`, `actorName`, `actorRole`, `customer` and `orderId`. |
| `GET` | `/api/activity/:id` | The same row with `changes`: every changed record with `fields: [{ label, from, to }]` as readable text |

Read only. Changes that only touch notifications or the order counter are not logged. The demo reset is not logged either.

### Rider pay

A rider whose `salary` is above 0 is on a monthly salary and earns nothing per job; their finished jobs are still saved, with `onSalary: true` and `rate` and `amount` 0, for the kg they carried. Every other rider earns rate × kg for each finished job, saved in `riderEarnings` with the rate of that moment: `{ id, work, riderId, orderId, customerId, tripId, at, unit, rate, kg, pieces, amount, fixed?, onSalary? }`. `work` is `pickup` (clothes at the store), `to_warehouse`, `to_washing`, `from_washing` (dropped) or `delivery` (delivered). `amount` is in whole rupees. Without a known weight `kg` is `null` and `amount` 0 until it is corrected. A pickup uses the weight of the basket when every line has one, else `pickup.kg`, and follows later edits of the order. All routes need the `staff` permission.

| Method | Path | Notes |
| --- | --- | --- |
| `PUT` | `/api/rider-pay/rates` | `{ [work]: { rate } }`: the shop's rates (`settings.riderPay`), for work finished from now on. Always per kg. |
| `PUT` | `/api/rider-pay/riders/:id` | `{ salary?, rates?: { [work]: rate } }`: `salary` 0 means paid by work; `rates` are the rider's own (saved as `riderRates`), a work left out uses the shop's rate |
| `PUT` | `/api/rider-pay/recount` | `{ from: 'YYYY-MM-DD' }` → `{ jobs, amount }`: counts the work finished from that day on again with the rates of now. Finished trips, pickups and deliveries that were never written down are added. Jobs corrected by hand and the earnings of riders on a salary do not change |
| `PATCH` | `/api/rider-pay/earnings/:id` | `{ qty, rate }`: corrects one job; order edits then no longer change it. The rate of an `onSalary` job stays 0 |

Money paid to a rider for work is an expense with `category: 'Salary'`, `staffId` and `payFor: 'rider_work'`; a salary has no `payFor`. A rider's own `/api/state` has only their `riderEarnings` and those expenses.

### Orders & payments

| Method | Path | Body / notes |
| --- | --- | --- |
| `GET` | `/api/orders` | All orders |
| `POST` | `/api/orders` | Create draft: `{ id?, customerId, items?, express?, dueAt, status?: 'received'\|'at_warehouse'\|'scheduled', discountType?, discountValue?, couponCode?, deliveryChargeOverride?, extraCharge?, extraChargeNote?, pickup?, delivery?, rack?, notes?, subscriptionId?, payment?: { id?, amount, method } }`. Totals are computed by the server. `rack` (max 20, saved upper case) is the rack or shelf where the clothes are kept. `extraCharge` (whole Rs, 0 or more) is a flat extra service charge with an optional reason in `extraChargeNote` (max 80); it is added to the total as `totals.extra` and is never discounted or covered by a plan. With `subscriptionId` the customer's active plan covers normal wash and one pickup. `pickup.pieces` and `pickup.kg` are the optional number of clothes and weight the customer said; they never affect the bill. `pickup.charge` and `delivery.charge` are the charge of that run; empty means the usual charge, which is taken once, on the delivery when there is one, else on the pickup. The totals carry them as `totals.pickupCharge` and `totals.deliveryCharge` (`totals.delivery` is the sum). `deliveryChargeOverride` is the older single charge; it replaces the usual one. `received` means at the store and not washed, `at_warehouse` at the warehouse and not washed, `ready` washed and back at the warehouse, `at_store` washed and back at the store. An item with a `weight` may carry `clothes: [{ name, qty }]` (max 50 kinds), the clothes inside the wash: they set the item's `qty`, never its price. An item without a `weight` may carry `kg`, the weight of those clothes together: only a record (and the kg riders are paid for), never part of the bill or of `totals.weight`. |
| `PUT` | `/api/orders/:id` | Full edit of editable fields (recalculates totals + adds a history entry) |
| `PATCH` | `/api/orders/:id` | Partial update of editable fields (no history entry) |
| `DELETE` | `/api/orders/:id` | Deletes the order and its linked payments |
| `POST` | `/api/orders/:id/status` | `{ status, note? }` — status flow with history, pickup/delivery flags, loyalty points, "Order ready" notification |
| `POST` | `/api/orders/bulk-status` | `{ ids, status, note? }` → `{ updated }` |
| `POST` | `/api/orders/bulk-assign` | `{ ids, leg: 'pickup'\|'delivery', riderId, date?, slot?, addresses?: { [orderId]: address } }` → `{ updated }`: `addresses` sets the delivery address of single orders (deliveries only; orders not named keep theirs). `date` and `slot` set the day and time of the run (without `date` each order keeps its own). Gives one active rider the pickup (booked, not collected yet) or delivery (not out, delivered or cancelled) of many orders. Orders that cannot take a rider are skipped; a self pick order becomes a home delivery, and an order without home delivery gets one with the usual charge |
| `POST` | `/api/warehouse-trips` | `{ ids, direction: 'to_warehouse'\|'to_washing'\|'from_washing'\|'to_store', riderId, date?, time? }` → `{ updated, trip }`: gives one rider many orders to carry (`orders` permission). `date` (`YYYY-MM-DD`) and `time` (`HH:MM`) say when the rider should go; without them, as soon as possible. The same rider with a new date or time gets a new trip and has to accept again. `to_warehouse` takes orders at `received`, `to_washing` takes `at_warehouse` (dropped: `washing`), `from_washing` takes `wash_completed` and `ironing` (dropped: `ready`), `to_store` takes `ready`; others are skipped. An order is on one open trip only, so giving it to another rider takes it off the first. It also leaves the trip when its status changes another way |
| `DELETE` | `/api/warehouse-trips/:id` | Cancels a trip that is not done; the orders stay where they are |
| `POST` | `/api/orders/:id/cancel` | `{ reason? }` — completed orders cannot be cancelled; cancelled orders stay cancelled |
| `POST` | `/api/orders/bulk-cancel` | `{ ids, reason? }` → `{ cancelled }` |
| `GET` | `/api/payments` | All payments |
| `POST` | `/api/payments` | `{ id?, kind?: 'order'\|'topup'\|'subscription', orderId?, subscriptionId?, customerId, amount, method, note?, heldBy? }` — validates balance due / wallet balance, deducts wallet for wallet payments, adds wallet for top-ups. `subscription` pays money still due on a sold plan. `heldBy` (a rider id) marks Cash on Delivery the rider still has: only for `cash`, on an order that went out for delivery (or was delivered) with that rider, else `400` |
| `POST` | `/api/payments/handover` | `{ riderId, paymentIds }`: the shop received this cash from the rider. Cash a rider records (or the shop records on a rider run, or with `heldBy` on `POST /api/payments`) carries `heldBy` until then; afterwards it also has `handover: { at, by }`. `409` if any listed payment is not held by that rider. Returns `{ riderId, count, amount }`. |
| `POST` | `/api/payments/from-rider` | `{ riderId, method?, orders: [{ orderId, amount }] }`: the money a rider gives the shop, one whole amount per order (`method` defaults to `cash`; no `wallet`). Cash the rider already holds on the order is handed over first (a payment is split when only a part is given), the rest is recorded as a new payment. Saved together or not at all. `400` if the order is not this rider's delivery, `409` if an amount is more than what is left. Returns `{ riderId, count, amount }`. |
| `DELETE` | `/api/payments/:id` | Reverses the payment (wallet refund / top-up clawback / order `paid` reduction). For a plan payment it cancels the plan; `409` if orders already use it. |
| `GET` | `/api/subscriptions` | All monthly subscriptions |
| `POST` | `/api/subscriptions` | `{ id?, paymentId?, customerId, planId, price?, amount?, startDate?, replaceCurrent?, method, note? }`: sells one month. `price` defaults to the plan's price. `amount` is the money received now and defaults to the full price; the rest stays due. Without `startDate` it starts today, or the day after the customer's current plan ends. `replaceCurrent` ends the current plan early. |
| `PATCH` | `/api/subscriptions/:id` | `{ price }`: changes the money agreed for one sold plan |
| `POST` | `/api/subscriptions/:id/cancel` | `{ reason? }`: stops a running or upcoming plan without a refund |

### Rider

Need the `delivery` permission. A rider can act only on their own orders. Payment methods are `cash`, `esewa`, `khalti` and `bank`.

| Method | Path | Body / notes |
| --- | --- | --- |
| `GET` | `/api/rider/history?riderId=` | Finished work, newest first: `{ type, at, orderId, number, code, status, customer, phone, address, pieces, kg, collected, due }`. `type` is `pickup`, `delivery`, the direction of a warehouse trip (one row for each order on it) or `task` (`customer` is then the title and `orderId` the task id). `kg` is 0 when nobody weighed the clothes. `code` is the customer's ID (`C004`, `S001`), which is what people see for an order; `number` is the order's own stored number. A rider always gets their own; the shop must send `riderId`. |
| `POST` | `/api/rider/pickups` | `{ id?, riderId?, name, phone, address?, date, slot?, pieces?, kg?, charge?, collected?, deliverBack?, notes? }`: a pickup the customer arranged with the rider. Creates a `scheduled` order without items. The customer is matched by phone, or created. `collected` (default `true`) needs `pieces`. `deliverBack` (default `true`) adds the return delivery: to the same rider when a rider adds it or the clothes are `collected`, else without a rider, who is chosen after washing. `kg` is the weight the customer said, saved as `pickup.kg`; it never affects the bill. `charge` is the pickup's own charge (`pickup.charge`). A running plan is applied. Sending the same `id` again returns the saved order. The shop must send `riderId`. |
| `POST` | `/api/rider/deliveries` | `{ number, riderId? }`: takes a washed home-delivery order that has no rider. Anything else returns `404`. The shop must send `riderId`. |
| `POST` | `/api/rider/accept` | `{ trips?, pickups?, deliveries?, tasks? }` → `{ accepted }`: lists of ids (trip ids; order ids for pickups and deliveries; task ids). Only the rider can answer, others get `403`; while `AUTH_DISABLED` is on the server cannot tell them apart and lets everybody answer. The rider says yes to work the shop gave them. A pickup or delivery that waits has `assignedAt` and `acceptedAt: null`. Until then `picked-up`, `start`, `drop` and the status `out_for_delivery` or `delivered` answer `409`. Work a rider adds or takes needs no accepting |
| `POST` | `/api/rider/reject` | Same lists plus `reason?` → `{ rejected }`: only work that is not accepted yet. The rider is taken off, the run keeps `rejected: { riderId, at, reason }` until another rider is chosen, a rejected trip is removed (the history entry of each of its orders keeps `rejectedTrip: { id, direction, riderId, reason }`), and the shop is notified. A rejected task loses its `assigneeId` and keeps `rejected` |
| `POST` | `/api/rider/tasks/:id/done` | The rider finished a task given to them; `409` before it is accepted |
| `POST` | `/api/rider/trips/:id/drop` | `{ items: [{ orderId, pieces }] }`: the rider dropped the clothes at the warehouse or the store and says how many came for each order. The orders move to the status of the place (see `/api/warehouse-trips`). The rider must have accepted first, whoever confirms the drop, else `409`. Orders not listed stay and are marked `left`. Returns the trip with `assignedAt`, `acceptedAt`, `doneAt` (server time) and each item's `pieces` (given) and `brought`. The shop is notified, in amber when the count differs. Sending it again changes nothing |
| `POST` | `/api/rider/orders/:id/picked-up` | `{ pieces? }`: marks the pickup done and saves the rider's count as `pickup.collectedPieces`, which order edits cannot change |
| `POST` | `/api/rider/orders/:id/dropped` | `{ pieces, kg?, note? }`: the rider brought the picked up clothes to the store. Only after `picked-up` and while `scheduled`, else `409`. The order becomes `received`, `pickup.dropped` = `{ at, pieces, kg, note, by }` (order edits cannot change it), and the shop is notified "Pickup arrived". |
| `POST` | `/api/rider/orders/:id/start` | Moves the order to `out_for_delivery` |
| `POST` | `/api/rider/orders/:id/deliver` | `{ payment?: { id?, amount, method, note? } }`: marks it delivered and records the COD payment in the same write. Without `payment` the balance stays due. |
| `POST` | `/api/rider/orders/:id/not-delivered` | `{ reason, date? }`: the rider came back without handing the order over. Only from `out_for_delivery`, else `409`. The order goes back to where it left from (`at_store`, else `ready`), `delivery.date` becomes `date` (default tomorrow), `{ at, reason, by }` is added to `delivery.missed` (last 20; order edits cannot change it), and the shop is notified "Not delivered". |
| `POST` | `/api/rider/orders/:id/collect` | `{ id?, amount, method, note? }`: records money received after delivery |

Payment methods: `cash`, `esewa`, `khalti`, `bank`, `wallet` (the app shows eSewa, Khalti and bank under one "Online" choice). Order statuses: `scheduled`, `received`, `at_warehouse`, `washing`, `wash_completed`, `ironing`, `ready`, `at_store`, `out_for_delivery`, `delivered`, `completed`, `cancelled`.

### Warehouse and washing portals

`:place` is `warehouse` or `washing`. A warehouse or washing login can use only its own place; staff with the `orders` permission can use both. Orders that already moved on are skipped.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/portal/:place/history` | Everything that came in, was finished or left there, newest first, one row for each order and step: `{ type, at, orderId, code, customer, status, rider, pieces, kg }`. `type` is a trip direction, `washed` (washing), or `out_for_delivery`, `delivered`, `self_picked` (warehouse). `rider` is empty when staff moved the order by hand |
| `POST` | `/api/portal/:place/trips` | As `POST /api/warehouse-trips`, but only `to_washing` from the warehouse and `from_washing` from washing |
| `DELETE` | `/api/portal/:place/trips/:id` | Cancels an open trip that starts at this place |
| `POST` | `/api/portal/:place/trips/:id/receive` | `{ items: [{ orderId, pieces, kg? }] }`: the clothes of a trip coming here arrived. Same as the rider's `drop`; `409` until the rider accepted |
| `POST` | `/api/portal/washing/ready` | `{ ids }` → `{ updated }`: washing is finished |
| `POST` | `/api/portal/warehouse/delivery-rider` | Body of `POST /api/orders/bulk-assign` with `leg: 'delivery'`, for washed orders at the warehouse |
| `POST` | `/api/portal/warehouse/send-out` | `{ ids }`: out for delivery; `409` when a rider has not accepted |
| `POST` | `/api/portal/warehouse/hand-over` | `{ ids }`: the customer collected them; `409` when an order is not fully paid, `400` for a home delivery |

### Collections (CRUD)

`GET /`, `POST /`, `PATCH /:id`, `DELETE /:id` for each of:

| Path | Collection | Create/update fields |
| --- | --- | --- |
| `/api/customers` | Customers | `name`, 10-digit `phone` (optional, unique when set), `email`, `address`, `area`, `notes`, `tags`, `wallet`, `points`, `calls` (call log from the Calls page, newest first, at most 100: `{ id, at, outcome, note?, followUp?: 'YYYY-MM-DD', pickupDate?: 'YYYY-MM-DD', pickupSlot?, by? }`, `outcome` one of `order_confirmed` (order confirmed, no pickup), `confirmed` (pickup confirmed, with day and time), `booked`, `interested`, `call_back`, `no_answer`, `unreachable`, `complaint`, `not_interested`, `stop_calling` (follow-up cancelled), `wrong_number`; sending `calls` replaces the whole list). Deleting a customer removes their messages and their plans; customers with an order that is not cancelled, a running plan, or a payment on a cancelled order cannot be deleted (409). Cancelled orders without payments are deleted with the customer. |
| `/api/services` | Services | `name`, `code`, `unit` (`kg`\|`piece`), `rate`, `turnaround`, `tone`, `active`, `description`, `normalWash` (covered by plans, counts towards free delivery), `flatDelivery` (delivery always charged) |
| `/api/plans` | Monthly plans | `name`, `price`, `kgLimit`, `pickupLimit`, `featured`, `active`, `description` |
| `/api/garments` | Garments | `name`, `category`, `prices` (`{ serviceId: price }`), `active` |
| `/api/addons` | Add-ons | `name`, `price`, `active` |
| `/api/coupons` | Coupons | `code` (unique), `type` (`percent`\|`flat`), `value`, `maxDiscount`, `minOrder`, `expiresOn`, `active`, `description` |
| `/api/inventory` | Inventory items | `name`, `unit`, `qty`, `reorderLevel`, `costPerUnit`, `supplier` |
| `/api/expenses` | Expenses | `date`, `category`, `amount`, `method`, `paidTo`, `note`, `staffId?` |
| `/api/tasks` | Tasks | `title`, `assigneeId`, `due`, `priority`, `done`, `doneAt`, `notes` (`createdAt`/`createdBy` set by the server). A task given to a rider also gets `assignedAt` and `acceptedAt`, and cannot be set done before the rider accepted (`409`) |
| `/api/pickupRequests` | Website pickup requests (`customers` permission) | Create (a request taken by hand): same fields as the public form below, saved with `source: 'manual'`. Update: only `status` (`new`, `assigned`, `closed`), `orderId` (the pickup order made from it) and `closeNote`; the customer's own fields cannot change. Leaving `new` sets `handledAt`/`handledBy`; back to `new` clears them. |

### Public website

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/public/pickup-requests` | No sign-in. The website's "Book a Doorstep Pickup" form. Body: `name` (required, max 80), `phone` (required, 10-digit mobile; `+977`/`977` and spaces are dropped), `address` (required, pickup area, max 200), `kg?`, `notes?` (max 500), `plan?` (plan name and price as text), `estimate?` (item lines as text, max 1500), `estimateTotal?`, `outsideRingRoad?`, `company` (hidden field: when filled the server answers 201 and saves nothing). Saved in the `pickupRequests` of the `WEBSITE_OWNER_EMAIL` shop (else the oldest active owner) with `status: 'new'`, `source: 'website'`; the shop gets a "Website pickup request" notification that links to `/calls`. Keeps the newest 500 per workspace (handled ones are dropped first). Rate limited per IP (`WEBSITE_MAX_REQUESTS` per 10 minutes, then 429). Answers `201 { ok, id }`. |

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
| `GET` | `/api/notifications` | Newest first, at most 60 per reader. The shop gets new orders, pickups, subscriptions, money received (not wallet payments), deliveries, ready orders and low stock. A rider gets only notifications with their own `staffId`: pickups, deliveries and tasks the shop assigned to them. A pickup or delivery message ends with the money, for example `delivery charge Rs 100 · service Rs 450 · collect Rs 550` (service only once the clothes are priced). When the shop changes the charge of an open pickup or delivery, the rider already on that run gets "Pickup charge changed" or "Delivery charge changed" with the same money line. When the shop sends an unpaid order out for delivery, its rider gets "COD to collect Rs 550" with the customer, phone and address. The routes below act on the same list. |
| `POST` | `/api/notifications/:id/read` | Mark one read |
| `POST` | `/api/notifications/read-all` | → `{ updated }` |
| `DELETE` | `/api/notifications` | Clear all → `{ cleared }` |

## Tests

```bash
npm test
```

- Integration tests start the real Express app on an ephemeral port against a throwaway MySQL database per test file (`test/helpers.js`) and exercise HTTP endpoints end to end.
- Coverage: email auth for every role (bootstrap, signup, login, throttling, account updates, logout, staff login creation/reset/removal), role-based access per interface, per-user workspace isolation in memory and MySQL (`user_id` scoping), the global `users` table, orders (create, edit, status flow, cancel, bulk actions, validation, rollback), payments & wallet rules, customers/catalogue/inventory/expenses/tasks, stock moves, attendance, messages/notifications, settings, backup/import/clear/reset, persistence & session hashing.
