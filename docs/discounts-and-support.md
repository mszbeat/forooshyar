# Sellora: product discounts and support

The existing subscription `DiscountCode` is unchanged. The new `ProductDiscount` belongs to a shop and has a case-insensitive, normalized unique code within that shop. Integer percentage discounts round each unit to the nearest toman. Final-price discounts are set per product and apply to each active variant; only the displayed percentage is rounded. If an all-products fixed-price offer acquires a new product or a price is edited below its fixed final price, the seller must update the offer before it can apply to that product. Deleting a code is a soft-delete; its code stays reserved for history.

Checkout occurs in the existing messenger order confirmation (Telegram/Instagram and channels sharing that flow). Customers send `کد SAVE10` or `حذف کد`. The server recomputes from current variant prices, checks shop and product scope, dates and limits, and presents the discount before confirmation. At order creation the same code row is locked with PostgreSQL FOR UPDATE, validated again, and a redemption plus stock movements and order are committed atomically. The original amount and exact discounted unit amount stay on each order line; the order stores the applied code string. Usage is counted at order creation, including unpaid and later cancelled orders; this prevents parallel reservations from bypassing limits. Per-user limits identify a buyer by the merchant's authenticated messaging-channel conversation ID (no cross-channel customer accounts currently exist).

## Support
- Seller: /app/support (seller JWT, owner scoped).
- Guest/customer: /support; a randomly generated ticket-specific private tracking key enables access. Keep the key securely to recover the ticket on another browser. Only its SHA-256 hash is stored by the backend. No customer authentication system exists in the project.
- Administrator: /admin/support; filter and search tickets, respond, close/reopen, edit public contact details. All-role API routes are separated by guards and guest capability checks.
- Attachments: PNG/JPEG/PDF, at most 2 MiB, MIME and signature validated; served as authenticated downloads, never inline. Messages are plain text rendered as escaped React text; control/bidi overrides removed. Unread indicators poll while the tab is visible.
- Contact info is saved in AppSetting as SUPPORT_CONTACTS. Empty fields remain hidden from the public support page.

## Database and release
Apply the additive Prisma migration using the existing deploy process (`npm run prisma:deploy`). Test concurrency separately against a migrated disposable PostgreSQL test database via `TEST_DATABASE_URL=... npm run test:integration`. Do not use the production database for integration testing. Unit tests: `npm test`. Frontend build and browser tests: `npm run build` and `npm run test:e2e`.

Branch synchronization: see AGENTS.md and the main-to-develop workflow. Conflicts stop automation; they require human review. No forced update or history rewrite.
