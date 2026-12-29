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
