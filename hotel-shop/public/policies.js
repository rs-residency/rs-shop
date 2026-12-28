// Policy text for the footer pop-ups and the pages /contact, /terms, /privacy, /refund.
// Contact details come from Admin > Settings. Review the wording with your own advisor before going live.
(function () {
  const esc = window.esc;
  const UPDATED = "28 December 2026";

  window.POLICY_LIST = [
    { key: "contact", title: "Contact Us", path: "/contact" },
    { key: "terms", title: "Terms & Conditions", path: "/terms" },
    { key: "privacy", title: "Privacy Policy", path: "/privacy" },
    { key: "refund", title: "Refund & Cancellation Policy", path: "/refund" },
  ];

  function contactRows(s) {
    const rows = [];
    if (s.phone) rows.push(`<div class="crow"><span>Phone</span><a href="tel:${esc(s.phone.replace(/[^\d+]/g, ""))}">${esc(s.phone)}</a></div>`);
    if (s.email) rows.push(`<div class="crow"><span>Email</span><a href="mailto:${esc(s.email)}">${esc(s.email)}</a></div>`);
    if (s.address) rows.push(`<div class="crow"><span>Address</span><address>${esc(s.address).replace(/\n/g, "<br>")}</address></div>`);
    if (s.support_hours) rows.push(`<div class="crow"><span>Support hours</span><b>${esc(s.support_hours)}</b></div>`);
    return `<div class="cbox">${rows.join("") || "<p>Contact details will be added soon.</p>"}</div>`;
  }

  window.buildPolicy = function (key, s) {
    const H = esc(s.hotel_name), shop = esc(s.store_name);
    const stamp = `<p class="muted small">Last updated: ${UPDATED}</p>`;
    const reach = `<p>You can reach us on ${s.phone ? `<b>${esc(s.phone)}</b>` : "the hotel phone"}${s.email ? ` or at <b>${esc(s.email)}</b>` : ""}.</p>`;

    if (key === "contact") return { title: "Contact Us", html: `
      <p>Need help with an in-room order, a payment or a refund? ${H} guest support is happy to help.</p>
      ${contactRows(s)}
      <h3>Hotel address</h3>
      <p>${s.address ? esc(s.address).replace(/\n/g, "<br>") : "To be added."}</p>
      <h3>What to include when you write to us</h3>
      <p>Your room number, the order number shown after payment, and a short description of the issue. We aim to reply within one business day. For anything urgent during your stay, please call us.</p>` };

    if (key === "terms") return { title: "Terms & Conditions", html: `${stamp}
      <h3>1. About this service</h3>
      <p>${shop} is the in-room ordering service of ${H}. It lets in-house guests order items such as cold drinks and personal care products online and have them brought to their room. By placing an order you agree to these terms.</p>
      <h3>2. Who can order</h3>
      <p>The service is for guests staying at ${H}. Orders are delivered only to the room number or hotel location entered at checkout.</p>
      <h3>3. Ordering with the room QR code</h3>
      <p>Each room has a QR code that fills in the room number automatically. Please check the room number shown before you pay. Giving your name and mobile number is optional, but it helps our team reach you if there is a question about your order.</p>
      <h3>4. Prices and availability</h3>
      <p>Prices are in Indian Rupees (INR) and are shown on the product and in your cart. The total shown at payment is the final amount you pay. Items are subject to availability. If an item sells out before your order is confirmed, we will tell you and refund it as described in the Refund & Cancellation Policy.</p>
      <h3>5. Payment</h3>
      <p>Payments are processed by Razorpay using UPI, cards, net banking or wallets. ${H} does not see or store your card, UPI or bank details. An order is confirmed only after the payment is successful.</p>
      <h3>6. Delivery</h3>
      <p>Orders are brought to your room by hotel staff as soon as reasonably possible. Delivery times can vary with demand and staff availability, so no exact delivery time is guaranteed. Please be available at your room, or let the front desk know where to leave your order.</p>
      <h3>7. Your responsibilities</h3>
      <p>Please enter the correct room number and use the service only for genuine orders. We may cancel and refund an order that looks mistaken, fraudulent or placed for a room that is not occupied.</p>
      <h3>8. Product information</h3>
      <p>We try to show accurate photos, sizes and descriptions. Packaging and labels may change from the photo shown. Please read the label on the product before use.</p>
      <h3>9. Limitation of liability</h3>
      <p>To the extent allowed by law, ${H} is not liable for indirect or consequential loss arising from the use of this service. Nothing in these terms limits your rights under applicable consumer protection laws in India.</p>
      <h3>10. Changes to these terms</h3>
      <p>We may update these terms from time to time. The version on this page, with its "last updated" date, applies to orders placed after that date.</p>
      <h3>11. Governing law</h3>
      <p>These terms are governed by the laws of India. Any dispute will be subject to the courts at the location of the hotel.</p>
      <h3>12. Contact</h3>${reach}` };

    if (key === "privacy") return { title: "Privacy Policy", html: `${stamp}
      <p>This policy explains what ${H} collects when you use ${shop}, and how it is used.</p>
      <h3>Information we collect</h3>
      <p><b>Room number</b> (from the room QR code or typed by you), <b>name</b> and <b>mobile number</b> if you choose to give them, the items you order, and any note you add. Payment details are entered on Razorpay's secure screen; we receive only the payment status and payment ID.</p>
      <h3>How we use it</h3>
      <p>To prepare and deliver your order, confirm payment, contact you about the order, handle refunds and support requests, and keep basic sales and stock records.</p>
      <h3>Who we share it with</h3>
      <p>Only with service providers needed to run the service: Razorpay (payments), our hosting and database providers, and the messaging service that alerts hotel staff about new orders. We do not sell your information, and we do not use it for advertising.</p>
      <h3>On your device</h3>
      <p>Your browser stores your cart and, for convenience, the room, name and mobile number you entered, so you do not have to type them again. You can clear this from your browser settings.</p>
      <h3>How long we keep it</h3>
      <p>Order records are kept for as long as needed for accounting, refunds and legal requirements, and then deleted or anonymised.</p>
      <h3>Security</h3>
      <p>Data is sent over encrypted connections and stored with access limited to authorised hotel staff. No online system is completely risk free, but we take reasonable steps to protect your information.</p>
      <h3>Your choices</h3>
      <p>You can ask us to see, correct or delete the personal information linked to your orders, subject to records we must keep by law.</p>
      <h3>Contact</h3>${reach}` };

    if (key === "refund") return { title: "Refund & Cancellation Policy", html: `${stamp}
      <h3>Cancelling an order</h3>
      <p>You can cancel an order before our team starts preparing it by calling ${s.phone ? `<b>${esc(s.phone)}</b>` : "the hotel"} as soon as possible. Once an order is being prepared or is out for delivery to your room, it cannot be cancelled.</p>
      <h3>When you get a refund</h3>
      <p>You will receive a full refund if:</p>
      <ul>
        <li>an item you paid for is unavailable and we cannot deliver it;</li>
        <li>the order is cancelled by us or by you before preparation starts;</li>
        <li>you receive the wrong, damaged, leaking or expired item;</li>
        <li>you are charged more than once for the same order.</li>
      </ul>
      <h3>When we cannot refund</h3>
      <p>Opened or used personal care items (such as toothpaste and toothbrushes) and opened drinks cannot be returned, unless they are faulty or not as described.</p>
      <h3>How to ask for a refund</h3>
      <p>Tell the staff member who delivers your order, or contact us within 24 hours of delivery with your room number and order number. For a wrong or damaged item, we may replace it instead if you prefer.</p>
      <h3>How refunds are paid</h3>
      <p>Approved refunds go back to the original payment method (UPI, card, net banking or wallet) through Razorpay. They usually reach your account within 5 to 7 business days after approval. The exact time depends on your bank.</p>
      <h3>Contact</h3>${reach}` };

    return { title: "", html: "" };
  };
})();
