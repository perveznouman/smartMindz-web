export interface Invoice {
  fullName: string;
  classYear: string;
  /** Fee per event, in rupees. */
  amount: number;
  items: { code: number | null; event: string }[];
  date: string;
}

export const INVOICE_NOTE =
  "Please keep this invoice safe. You will need your registration code(s) for future reference.";

export const INVOICE_STATUS = "Payment screenshot received — pending verification";

/**
 * Render the invoice to a PNG and download it. Drawn on a canvas so it needs no
 * PDF dependency and saves straight to a phone's gallery or downloads.
 */
export async function downloadInvoice(invoice: Invoice) {
  const width = 900;
  const rowHeight = 44;
  const height = 396 + invoice.items.length * rowHeight;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // The bundled logo is same-origin, so it never taints the canvas (which would
  // block the PNG export). A load failure just leaves the invoice without it.
  const logo = new Image();
  logo.src = "/logo.jpeg";
  await logo.decode().catch(() => {});

  const text = (value: string, x: number, y: number, size = 22, bold = false, align: CanvasTextAlign = "left") => {
    ctx.font = `${bold ? "bold " : ""}${size}px sans-serif`;
    ctx.textAlign = align;
    ctx.fillText(value, x, y);
  };
  const line = (y: number) => ctx.fillRect(40, y, width - 80, 1);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#111111";
  const logoSize = 64;
  if (logo.naturalWidth) {
    const scale = logoSize / Math.max(logo.naturalWidth, logo.naturalHeight);
    ctx.drawImage(logo, 40, 24, logo.naturalWidth * scale, logo.naturalHeight * scale);
  }
  text("SmartMindz — Invoice", logo.naturalWidth ? 40 + logoSize + 20 : 40, 70, 36, true);
  text(`Name: ${invoice.fullName}`, 40, 120);
  text(`Class / Year: ${invoice.classYear}`, 40, 154);
  text(`Date: ${invoice.date}`, width - 40, 120, 22, false, "right");

  let y = 210;
  text("Reg. code", 40, y, 20, true);
  text("Event", 220, y, 20, true);
  text("Amount", width - 40, y, 20, true, "right");
  line(y + 14);
  for (const item of invoice.items) {
    y += rowHeight;
    text(item.code == null ? "—" : String(item.code), 40, y);
    text(item.event, 220, y);
    text(`₹${invoice.amount}`, width - 40, y, 22, false, "right");
  }
  line(y + 18);
  y += 56;
  text("Total", 220, y, 24, true);
  text(`₹${invoice.amount * invoice.items.length}`, width - 40, y, 24, true, "right");
  text(INVOICE_STATUS, 40, y + 56, 18);
  text(INVOICE_NOTE, 40, y + 92, 20, true);

  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = `SmartMindz-invoice-${invoice.items[0]?.code ?? "registration"}.png`;
  link.click();
}
