// Receipt: on-screen card, PDF download (jsPDF) and print. Used by the shop and by the admin page.
(function () {
  const esc = window.esc, C = window.APP_CONFIG;
  const rs = n => C.CURRENCY + Number(n).toLocaleString("en-IN");
  const pdfRs = n => "Rs " + Number(n).toLocaleString("en-IN");
  const fmt = iso => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const itemsOf = r => r.items || r.order_items || [];
  const TITLE = { cancelled: "Cancelled order", pending: "Unpaid order, no payment received" };
  const named = r => r.customer_name && r.customer_name !== "Guest";

  window.receiptHTML = function (r, s) {
    const rows = itemsOf(r).map(i => `<div class="r-item"><span>${i.qty} × ${esc(i.name)}</span><span>${rs(i.price * i.qty)}</span></div>`).join("");
    return `<div class="receipt">
      <div class="r-head"><b>${esc(s.hotel_name)}</b><span>${esc(s.store_name)}</span>
        ${s.address ? `<small>${esc(s.address).replace(/\n/g, ", ")}</small>` : ""}
        ${s.phone ? `<small>${esc(s.phone)}</small>` : ""}${s.gstin ? `<small>GSTIN: ${esc(s.gstin)}</small>` : ""}</div>
      <div class="r-title">${TITLE[r.status] || "Payment receipt"}</div>
      <div class="r-meta"><span>Order</span><b>#${r.order_no}</b>
        <span>Date</span><b>${fmt(r.paid_at || r.created_at)}</b>
        <span>Room</span><b>${esc(r.room)}</b>
        ${named(r) ? `<span>Name</span><b>${esc(r.customer_name)}</b>` : ""}</div>
      <div class="r-items">${rows}</div>
      ${r.discount ? `<div class="r-item"><span>Offer ${esc(r.coupon || "")}</span><span>− ${rs(r.discount)}</span></div>` : ""}
      <div class="r-total"><span>${r.status === "pending" ? "Total (not paid)" : "Total paid"}</span><b>${rs(r.total)}</b></div>
      <div class="r-foot">Paid online via Razorpay${r.razorpay_payment_id ? `<br>Payment ID: ${esc(r.razorpay_payment_id)}` : ""}<br>Thank you for ordering with ${esc(s.hotel_name)}.</div>
    </div>`;
  };

  // ---------- PDF (80 mm wide, height fits the content) ----------
  const clean = x => String(x ?? "").replace(/[^\x20-\x7E]/g, c => (c === "\u00d7" ? "x" : "?"));
  function draw(doc, r, s) {
    const W = 80, m = 6, inner = W - 2 * m;
    let y = 10;
    const center = (t, size, bold) => {
      doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size);
      doc.splitTextToSize(clean(t), inner).forEach(l => { doc.text(l, W / 2, y, { align: "center" }); y += size * 0.5; });
    };
    const row = (l, rt, bold, size = 9) => {
      doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size);
      const lines = doc.splitTextToSize(clean(l), inner - 24);
      lines.forEach((ln, i) => { doc.text(ln, m, y); if (i === 0 && rt != null) doc.text(clean(rt), W - m, y, { align: "right" }); y += 4.4; });
    };
    const rule = () => { doc.setDrawColor(190); doc.setLineDashPattern([0.8, 0.8], 0); doc.line(m, y, W - m, y); doc.setLineDashPattern([], 0); y += 5; };

    center(s.hotel_name, 14, true); y += 1;
    center(s.store_name, 9, false);
    if (s.address) center(String(s.address).replace(/\n/g, ", "), 7.5, false);
    if (s.phone) center(s.phone, 7.5, false);
    if (s.gstin) center("GSTIN: " + s.gstin, 7.5, false);
    y += 2; rule();
    center(r.status === "cancelled" ? "CANCELLED ORDER" : "PAYMENT RECEIPT", 10, true); y += 3;
    row("Order", "#" + r.order_no, true);
    row("Date", fmt(r.paid_at || r.created_at));
    row("Room", r.room, true);
    if (named(r)) row("Name", r.customer_name);
    y += 1; rule();
    itemsOf(r).forEach(i => row(`${i.qty} x ${i.name}`, pdfRs(i.price * i.qty)));
    y += 1; rule();
    if (r.discount) row("Offer " + (r.coupon || ""), "- " + pdfRs(r.discount), false);
    row("Total paid", pdfRs(r.total), true, 11);
    y += 2;
    doc.setTextColor(90);
    center("Paid online via Razorpay", 7.5, false);
    if (r.razorpay_payment_id) center("Payment ID: " + r.razorpay_payment_id, 7, false);
    center("Thank you for ordering with " + s.hotel_name + ".", 7.5, false);
    doc.setTextColor(0);
    return y;
  }

  window.downloadReceiptPdf = function (r, s) {
    if (!window.jspdf) {
      if (window.loadScript) { window.loadScript(window.LIBS.jspdf).then(() => window.downloadReceiptPdf(r, s)).catch(() => window.printReceipt(r, s)); return true; }
      window.printReceipt(r, s); return false;
    }
    const { jsPDF } = window.jspdf;
    const h = draw(new jsPDF({ unit: "mm", format: [80, 600] }), r, s);
    const doc = new jsPDF({ unit: "mm", format: [80, Math.ceil(h + 8)] });
    draw(doc, r, s);
    doc.save(`receipt-${r.order_no}.pdf`);
    return true;
  };

  // ---------- print (receipt, or a delivery slip for staff) ----------
  function printHTML(html) {
    const box = document.createElement("div");
    box.className = "receipt-print"; box.innerHTML = html;
    document.body.appendChild(box); document.body.classList.add("print-receipt");
    const done = () => { document.body.classList.remove("print-receipt"); box.remove(); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    setTimeout(() => window.print(), 50);
  }
  window.printReceipt = (r, s) => printHTML(window.receiptHTML(r, s));
  window.printSlip = function (r, s) {
    const rows = itemsOf(r).map(i => `<div class="r-item"><span><b>${i.qty}</b> × ${esc(i.name)}</span></div>`).join("");
    printHTML(`<div class="receipt slip"><div class="slip-room">ROOM ${esc(r.room)}</div>
      <div class="r-meta"><span>Order</span><b>#${r.order_no}</b><span>Time</span><b>${fmt(r.paid_at || r.created_at)}</b>
      ${named(r) ? `<span>Guest</span><b>${esc(r.customer_name)}</b>` : ""}${r.phone ? `<span>Phone</span><b>${esc(r.phone)}</b>` : ""}</div>
      <div class="r-items">${rows}</div>${r.note ? `<div class="r-foot">Note: ${esc(r.note)}</div>` : ""}
      <div class="r-foot">Paid: ${rs(r.total)}</div></div>`);
  };
})();
