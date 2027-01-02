# Hotel shop: setup guide

What you get: a shop page (`/`), an admin page (`/admin`), Razorpay payments, and an automatic WhatsApp message to you for every paid order.

```
public/        shop (index.html), admin (admin.html), policy pages, glass.css, config.js with your keys
functions/     server code that runs on Cloudflare: /api/checkout, /api/verify, /api/webhook
supabase/      schema.sql: database tables, security rules, photo storage
```

Do the steps in order. Total time: about 1 to 2 hours, plus waiting for Razorpay live approval.

## Already set up an earlier version? Do only this

0. Supabase > SQL Editor > run `supabase/upgrade-002.sql` (receipts, order delete and cancel, staff notes, category on order lines). If you never ran `upgrade-001.sql`, run that first.

1. Supabase > SQL Editor > run `supabase/upgrade-001.sql` (adds product details, categories, store settings, optional name and phone).
2. Replace all files in your GitHub repository with the new ones. Cloudflare redeploys by itself.
3. Open `/admin` > **Settings** and fill in your hotel phone, support email and address. Save.
4. Open **Room QR codes**, enter your room numbers, print the sheet.

New installs: just follow steps 1 to 6 below. `schema.sql` already includes the upgrade.

## What is new in this version

- **Guest receipt**: after paying, the guest sees a receipt with order number, room, items, total and Razorpay payment ID, and can download it as a PDF or print it. Add your GSTIN in Settings to show it on receipts.
- **Orders** (admin): filter by status and dates, sort, search, open any order for its receipt, staff note, delivery slip and cancel with restock, delete selected orders, or delete by date range (with a CSV backup and a type-DELETE check), export CSV, and an optional sound when a new paid order arrives.
- **What "Unpaid" means**: the guest tapped Pay but never finished paying (closed the payment window, payment failed, lost connection). No money was taken and stock was not reduced, so it is not a real order and is safe to delete.
- **Overview filters** (admin): period (today, 7, 30, 90 days, this or last month, custom dates) and category. Tiles with change versus the previous period, a chart by day, week or month for revenue, orders or items, top sellers, sales by category, top rooms and busiest hours.

- **Glass design** on the shop, admin and policy pages (follows the guest's light or dark mode).
- **Product details**: tap any product for a large photo, size, full details and stock.
- **Room QR codes**: each QR opens `https://shop.rshotels.co.in/?room=204`. The room is filled in and locked ("Delivering to Room 204"). Name and mobile number are optional.
- **Footer and policy pages**: Contact Us, Terms & Conditions, Privacy Policy, Refund & Cancellation Policy. They open as pop-ups on the shop and also have their own addresses for Razorpay: `/contact`, `/terms`, `/privacy`, `/refund`. Your phone, email and address come from **Admin > Settings**.
- **Admin**: Overview (sales, 7 day chart, top sellers, low stock), Orders (search, CSV export), Products, Categories (add, rename, reorder, hide, delete), Room QR codes, Settings (hotel details, shop name, tagline, banner, minimum order, accent colour, open/closed switch).

## 1. Supabase (database and photos)

1. Create a free project at supabase.com. Pick the Mumbai region.
2. Open **SQL Editor > New query**, paste all of `supabase/schema.sql`, press **Run**.
3. Open **Authentication > Users > Add user**. Enter your email and a strong password, and tick **Auto confirm user**.
4. Back in SQL Editor, run this with your own email:
   `insert into public.admins (email) values ('you@example.com');`
5. Open **Authentication > Sign In / Providers** and turn **off** "Allow new users to sign up".
6. Open **Project Settings > API** and copy three values:
   - Project URL
   - `anon` public key (goes in `public/config.js`)
   - `service_role` key (secret: only goes into Cloudflare, step 4)

## 2. Edit `public/config.js`

Put in your shop name, tagline, Project URL and `anon` key.

## 3. Razorpay

1. Create an account at razorpay.com. Start in **Test mode**.
2. **Account & Settings > API Keys > Generate key.** Copy the Key ID and Key Secret.
3. Complete business verification for live payments (can take a few days; start now).
4. After your site is live (step 4), go to **Webhooks > Add new webhook**:
   - URL: `https://shop.rshotels.co.in/api/webhook` (or your pages.dev address)
   - Secret: make up a long random text and keep it
   - Events: `payment.captured` and `order.paid`

## 4. Cloudflare Pages (hosting and server code)

1. Put this folder in a GitHub repository (github.com > New repository > upload the files).
2. Cloudflare dashboard > **Workers & Pages > Create > Pages > Connect to Git**, choose the repository.
3. Build settings: **Framework: None. Build command: empty. Output directory: `public`.**
4. After the first deploy, open the project > **Settings > Variables and Secrets** and add these as **Secrets**, then redeploy:

| Name | Value |
|---|---|
| `SUPABASE_URL` | your Project URL |
| `SUPABASE_SERVICE_KEY` | the `service_role` key |
| `RAZORPAY_KEY_ID` | Razorpay Key ID |
| `RAZORPAY_KEY_SECRET` | Razorpay Key Secret |
| `RAZORPAY_WEBHOOK_SECRET` | the webhook secret from step 3 |
| `WA_PHONE_NUMBER_ID` | from step 5 |
| `WA_ACCESS_TOKEN` | from step 5 |
| `OWNER_WHATSAPP` | your number, digits only with country code, e.g. `919876543210` |
| `WA_TEMPLATE_NAME` | template name from step 5 (recommended) |

Do not paste any secret into the code files or into `config.js`.

## 5. WhatsApp alerts (Meta Cloud API)

1. Go to developers.facebook.com > **Create app > Business** and add the **WhatsApp** product.
2. Under **WhatsApp > API Setup** you get a test number, a **Phone number ID** and a temporary token. Add your own number as a recipient and verify it.
3. Make a **permanent token**: Business Settings > Users > System users > add a system user > generate a token with `whatsapp_business_messaging` permission. Use this as `WA_ACCESS_TOKEN`. The temporary token expires in 24 hours.
4. **Message template (recommended).** WhatsApp only lets a business message you first with an approved template. In WhatsApp Manager > Message templates, create a **Utility** template named `new_order`, language English, with this body:
   `New shop order. {{1}}`
   When it is approved, set `WA_TEMPLATE_NAME` to `new_order`.
5. **Quick test without a template:** leave `WA_TEMPLATE_NAME` empty and send "hi" to your business number from your WhatsApp. For the next 24 hours, order alerts arrive as normal messages. After that they stop, so use the template for real use.
6. To use your own shop number instead of Meta's test number, add and verify it in the WhatsApp Manager.

## 6. Test it

1. Open `https://YOUR-SITE.pages.dev/admin`, sign in, add a product with a photo.
2. Open the shop, order it, pay with Razorpay test details (their dashboard lists test UPI and card numbers).
3. You should get a WhatsApp message, the order appears in admin under **To deliver**, and the stock goes down.
4. If the WhatsApp message fails, the order still saves. Admin shows a yellow warning with the reason on that order.
5. When happy, switch Razorpay to live keys (update the two Razorpay secrets, and create the webhook again in live mode).

## Good to know

- Prices and stock are always checked on the server, so customers cannot change a price from their phone.
- Stock goes down when payment is confirmed. The shop and Razorpay's webhook both confirm it, and the database makes sure it only counts once.
- Refunds are done in the Razorpay dashboard. They do not put stock back automatically; use the **+** buttons in admin.
- Admin photos are resized to 900 px automatically, so phone photos upload fast.
- You can use your own domain: Cloudflare Pages > Custom domains.

## Razorpay compliance checklist

- Footer links to Contact, Terms, Privacy and Refund & Cancellation are on every shop page.
- Give Razorpay these page addresses: `https://shop.rshotels.co.in/terms`, `/privacy`, `/refund`, `/contact`.
- Fill phone, email and address in Admin > Settings, or the Contact page will say "to be added".
- The policy wording is a standard template. Read it once, change anything that does not match how you work (for example the 24 hour refund window), and have it checked by your own advisor if you can.

---

## Security checklist (do these before going live)

**Must do**
1. Secrets only in Cloudflare (Settings > Variables and Secrets). Only the Supabase anon key goes in `config.js`. Never share the service key, Razorpay secret or WhatsApp token.
2. Supabase > Authentication: turn **sign-ups off**, create only your own admin user, use a long unique password, and add that email to the `admins` table.
3. Run `supabase/upgrade-003.sql` if you installed earlier (a fresh `schema.sql` already includes it).
4. Razorpay Dashboard > Settings > Payment Capture: set to **Automatic**. The server now refuses to mark an order paid unless Razorpay says the payment is captured, for the right order and the right amount.
5. Razorpay webhook: URL `https://shop.rshotels.co.in/api/webhook`, events `payment.captured` and `order.paid`, secret equal to `RAZORPAY_WEBHOOK_SECRET`.
6. Test with Razorpay test keys first, then switch to live keys and redo one small real payment.

**Strongly recommended**
7. Cloudflare Zero Trust > Access: put `/admin*` behind a login (free for up to 50 users). This adds a second lock in front of the admin page.
8. Cloudflare > Security > WAF > Rate limiting: limit `/api/checkout` to about 10 requests per minute per IP. Add Turnstile (free CAPTCHA) if you see spam.
9. `public/_headers` ships a CSP in **report-only** mode. Open the shop, admin and a test payment with the browser console open; if nothing is reported, change `Content-Security-Policy-Report-Only` to `Content-Security-Policy`.
10. Supabase backups: enable daily backups (paid plan) or export orders CSV from Admin monthly.
11. Rotate the Razorpay, WhatsApp and Supabase keys every few months, and immediately if a phone or laptop is lost.
12. Delete old Unpaid orders every month (Admin > Orders > Delete by range) to keep guest phone numbers no longer than needed.

**Known limits**
- Refunds are done in the Razorpay dashboard; cancelling in admin does not refund.
- If two guests pay for the last item together, the order is flagged "STOCK WAS SHORT" in its note so you can refund.
- If WhatsApp fails after payment, the order still appears in Admin > Orders (it polls every 30 s).

---

## Upgrade 004: hours, menu times, rooms, staff, alerts

1. **Database.** Supabase > SQL Editor > run `supabase/upgrade-004.sql` (a fresh install of `schema.sql` already includes it). Your existing login stays the **owner**.
2. **Redeploy** the project to Cloudflare Pages (new files: `functions/api/staff.js`, `functions/api/daily-summary.js`).
3. **Staff accounts.** Admin > Settings > Staff > Add staff. Give a name, email and password, tap a quick role (Delivery, Shop assistant, Manager) or tick exactly what they may do. They sign in on the same `/admin` page and only see the tabs you allowed. You can switch an account off or remove it any time.
   - Staff cannot change an order's total. They only use narrow, safe actions (mark delivered, add a note, change stock).
   - "Sales figures" hides the Overview tab. It hides the page, not the data: someone who knows how to call the database directly could still read order totals. Only give trusted people the Orders permission.
4. **Rooms.** Admin > Rooms > add rooms (for example `101-120, 201-220, Lobby`). Turn on "Only these rooms can order" once the list is complete.
5. **Opening hours.** Admin > Settings > Hours & menu times. The shop shows as closed and refuses payments outside these hours. "Accepting orders" in General is still the master off switch.
6. **Menu times (breakfast, lunch, dinner...).** In the same place, add or edit times. Then pick a time on a product (Products > Edit > Available) or on a whole category (Categories). Items outside their time stay visible but cannot be ordered, on the shop and on the server. "Unavailable right now" on a product is a quick manual pause; the Pause button on the Products list does the same in one tap.
7. **Low-stock alert.** Settings > Alerts & summary. After each paid order you get a WhatsApp message if any ordered item is at or under the level you set.
8. **Daily summary.** Needs a timer, because Cloudflare Pages cannot run on a schedule by itself:
   - Cloudflare > Settings > Variables and Secrets: add a secret `CRON_SECRET` (any long random text), then redeploy.
   - In a terminal, in the `cron-worker/` folder: `npx wrangler deploy`, then `npx wrangler secret put SHOP_URL` (your shop address, e.g. `https://shop.rshotels.co.in`) and `npx wrangler secret put CRON_SECRET` (the same text).
   - Settings > Alerts & summary: turn it on, pick the hour, and press "Send a test summary now".
   - Alternative to the worker: a free timer site such as cron-job.org calling `https://YOUR-SHOP/api/daily-summary` every hour with the header `x-cron-key: YOUR_CRON_SECRET`.
9. Reminder: WhatsApp alerts and summaries follow the same rule as orders. They arrive reliably only through an approved template with one `{{1}}` variable (set `WA_TEMPLATE_NAME`).

---

## Upgrade 005: live tracking, ratings, offer codes, live board

1. **Database.** Supabase > SQL Editor > run `supabase/upgrade-005.sql` (a fresh `schema.sql` already includes it). Then redeploy to Cloudflare (new files: `functions/api/track.js`, `feedback.js`, `coupon.js`, and the page `public/track.html`).
2. **Live order tracking.** After paying, the guest gets a **Track my order** button. The tracking page (`/track.html?o=...`) shows Received > Preparing > On the way > Delivered, updating by itself every few seconds. The shop also shows a small "Order #12 is being prepared" bar on that phone for 12 hours. Staff move an order along with one button on each order (Start preparing > Out for delivery > Mark delivered) or on the Live board.
3. **Ratings.** Once delivered, the tracking page asks for 1 to 5 stars and an optional comment. Ratings show on the order card and as the "Guest rating" tile in Overview. Each order can be rated once.
4. **Offer codes.** Admin > Offers > Create an offer: percent or rupees off, a cap, a minimum order, a use limit and a last day. Guests type the code in their cart. The server re-checks the code at payment, always leaves at least Rs 1 to pay, and counts a use only when the order is paid. Needs the "Products and menu" permission.
5. **Live board.** The **Live board** button (top of admin) opens a full-screen kitchen view with three columns (New, Preparing, On the way). It refreshes every 8 seconds, beeps on a new order and outlines orders waiting over 15 minutes. Press Esc to close.
6. **Guest extras (no setup).** Search, Favourites (saved on the phone), "Available now" filter, one-tap Order again, add-to-cart flight, confetti on payment and delivery, card glow and tilt on desktop, count-up numbers in Overview. Everything animated switches off for people whose phone is set to "reduce motion".

---

## Upgrade 006: feature switches

1. Run `supabase/upgrade-006.sql` in Supabase, then redeploy.
2. Admin > Settings > **Features**: switches for Order tracking, Guest ratings, Offer codes, Menu times, Search, Favourites, Available now, Order again, Live board, and Animations. Press **Save settings** after changing them.
3. Off means it disappears for guests and the server refuses it as well (for example, an offer code is rejected at payment even if someone tries). The Offers tab and the Live board button disappear from admin too. Nothing is deleted: switching a feature back on restores your offers, menu times and ratings.
4. Features that already had their own switch stay where they were: Opening hours (Hours & menu times), "Only these rooms can order" (Rooms), Low-stock alerts and Daily summary (Alerts & summary), "Accepting orders" (General).

## Upgrade 007: scheduled delivery, popular items, quick notes, delivery estimate, refunds

1. Open the Supabase SQL Editor and run `supabase/upgrade-007.sql` (safe to run twice). New installs already have it in `schema.sql`.
2. Redeploy the site to Cloudflare Pages (the `functions/` folder has two new files: `api/resend.js` and `api/refund.js`).
3. No new secrets are needed. Refunds use the same `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. The key must be allowed to create refunds (a normal live or test key can).
4. In **Admin > Settings > Features** every new feature has its own switch:
   - **Scheduled delivery**: guests may pick "in 30 min / 1 hour / 2 hours" or a clock time (20 minutes to 12 hours ahead). The server checks that the shop is open, and every item is on sale, at that time. Orders show a "Deliver at" badge and the WhatsApp message says DELIVER AT.
   - **Popular items row**: tick "Popular" on a product (Products > Edit) to show it in the top row of the shop.
   - **Add a little extra**: suggestions inside the cart.
   - **Quick note buttons**: edit the buttons in Settings > General (comma separated).
   - **Delivery time estimate**: set the minutes in Settings > General.
   - **Cancel and refund button**: on an order's Details screen. It refunds the full amount on Razorpay, cancels the order and puts the stock back. Needs the "cancel" right.
5. **Send WhatsApp again** appears on every paid order's Details screen (needs the "orders" right). Use it if the first message failed.

Good to know: an item can only be scheduled if it can be added to the cart now (an item that is outside its meal time cannot be added yet). Refunds take 5 to 7 working days to reach the guest's bank, as Razorpay decides.

## Upgrade 008: themes, seasonal banner, swipe, new animations

1. In Supabase, open SQL Editor and run `supabase/upgrade-008.sql`. Then redeploy.
2. Admin > Settings > General: pick a colour theme (Ocean, Sunset, Mint, Midnight). Ocean uses your accent colour.
3. Same page: type a seasonal banner message and the dates. It shows on top of the shop in those dates and hides itself afterwards (shop time zone).
4. Admin > Settings > Features: new switches "Seasonal banner" and "Swipe on order cards".
5. On a phone, swipe an order card right for the next step, left for details.
6. Buttons now press with a spring and a tiny vibration on phones. Busy buttons show a light sweep and three dots instead of a spinning circle. The Pay button says "Processing", then "Paid ✓".

## Upgrade 009: more UI (no database change, just redeploy)

New switches in Admin > Settings > Features (all on by default):
- Shop: drag-down sheets, swipe to remove from cart, photo zoom, time-of-day picture, floating live-order bar.
- Admin: search and jump bar (press `/` or Ctrl+K), pull to refresh orders, drag cards on the live board, undo after deleting orders (deletion waits 6 seconds).

## Upgrade 010: audit fixes (run `supabase/upgrade-010.sql`, then redeploy)

- Clear login errors: an expired or missing sign-in now says "session expired" (401), a server setup problem says 500/502, and only real non-owners see "Only the owner can manage staff" (403).
- The admin page refreshes its login token by itself before calling the server, and retries once.
- Email matching for staff and admin checks is now exact and case-insensitive (the `_` and `%` wildcard problem is gone).
- Saving staff: a failed password change on an existing login is reported, and odd server replies no longer crash it.
- Checkout refuses items whose category is hidden, and the shop hides them too.
- `upgrade-010.sql` adds explicit table permissions (newer Supabase projects need them) and reloads the API schema. Row level security still protects the data.

## Upgrade 011: speed and small fixes (run `supabase/upgrade-011.sql`, then redeploy)

- Refunds put stock back inside the database in one step (`restock_order`), so two things happening at once cannot lose a count. It still works the old way until you run the SQL.
- Razorpay's checkout window now uses the colour of the theme you picked.
- Faster shop: fonts no longer block the page, the PDF and Razorpay scripts load only when needed (Razorpay starts loading when the cart opens), and the last menu is shown instantly on repeat visits while fresh data loads.
- Faster admin: everything the first screen needs is fetched at the same time, and the QR and PDF scripts load only when used.
- Scripts and styles are cached for a minute and refreshed in the background (`public/_headers`).

## Upgrade 012: languages, and audit fixes (redeploy, no new SQL)

- A globe button (left of the light/dark button) lets guests read the shop and the order tracker in Telugu, Tamil, Hindi or English. The choice is remembered on their phone.
- What is translated: all buttons, labels, messages, the receipt on screen, greetings, tracking steps, and the default categories. What is NOT translated: things you type yourself (product names and descriptions, your tagline and announcement, banner text), the policy pages, the PDF receipt, and the Razorpay payment window. The admin page stays in English.
- To add or fix a translation, edit `public/i18n-words.js`. Each line is the English text followed by Telugu, Tamil, Hindi.
- Admin > Settings > Features > "Language button (shop)" switches it off (everyone then sees English).
- Audit: the checkout no longer sends internal error details to the browser, and its minimum-order message uses the rupee sign.

## Upgrade 013: items in Telugu, Tamil and Hindi, and a tidier admin

1. **Run `supabase/upgrade-013.sql`** in the Supabase SQL Editor (adds a translations column to products and categories). Then redeploy. Until you run it, everything still works, but typed translations can't be saved (the admin tells you).
2. **How item names get translated**
   - Common names (Cola, Idli, Toothpaste, Orange soda, Chips, sizes like 750 ml...) are translated automatically from a built-in list (`public/item-words.js`). A name is only translated when every word in it is known, so you never get half-translated names.
   - For anything else, open Admin > Products > Edit > **Translations** and type the name and description in each language. The button "Fill the names I know" fills the known ones for you. Your own words always win.
   - Categories have the same Translations box on the Categories tab.
   - Real automatic machine translation of any text needs a paid translation service, so it is not included. The list above covers common shop items and you add the rest once.
   - The order tracker shows item names in the guest's language when that guest opened the shop on the same phone.
   - Switch: Admin > Settings > Features > **Translate item names**.
3. **Admin spacing**: one spacing scale (4/8/12/16/24/32 px) is now used for cards, forms, toolbars, modals, settings sections and product cards. Fixed the missing gap under the header, the crowded "Shop" heading and Save button in Settings, and the uneven product cards.

### Upgrade 013b: automatic translation of new items, animated language picker
- When you save a product, any empty Telugu/Tamil/Hindi box is filled automatically from your English name and description. Known words use the built-in list; everything else uses the free MyMemory translation service (no key, about 5,000 characters a day, which is plenty for a shop). If it cannot be reached, the product still saves and you can type the words.
- Machine translation can be imperfect: check the words once in Products > Edit > Translations. What you type is never overwritten.
- New button **Translate all** on the Products tab translates every existing item that has no translation yet.
- The language button now opens an animated picker (spinning globe, sliding options, tick badge).
