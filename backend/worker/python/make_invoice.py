#!/usr/bin/env python3
"""Render a demo invoice PDF.

The clean and tampered copies must differ in EXACTLY ONE field — the payout
address — so the demo is honest: real invoice fraud is a one-field change.

  python make_invoice.py out.pdf NW-2026-0481 "5,000.00" USDC G... 2027-01-28
  python make_invoice.py out.pdf OD-2026-0012 "4,600.00" EURC G... 2027-01-28 "Orbital Dynamics GmbH"

The layout matters for the demo: the payout address sits in its own boxed
"Remittance" block, so an audience can see at a glance which field differs
between the two copies without reading the whole page.
"""
import sys

import pymupdf

W, H = 595, 842  # A4
MARGIN = 54
RIGHT = W - MARGIN

INK = (0.09, 0.11, 0.15)
MUTED = (0.42, 0.46, 0.53)
RULE = (0.84, 0.86, 0.90)
ACCENT = (0.05, 0.36, 0.72)
PANEL = (0.96, 0.97, 0.99)

# The suppliers this can bill as. A supplier is matched by the name printed
# on the page, so an invoice for one of them has to actually say so.
SUPPLIERS = {
    "Northwind Components Ltd": {
        "address": ["Unit 4, Fenchurch Industrial Estate",
                    "Manchester M12 4AB, United Kingdom"],
        "tax_id": "GB-1234567",
        "footer": "Registered in England and Wales · Company No. 04418872",
    },
    "Orbital Dynamics GmbH": {
        "address": ["Werkstrasse 12", "80339 Munchen, Germany"],
        "tax_id": "DE-9988776",
        "footer": "Eingetragen in Munchen · HRB 221884",
    },
}
DEFAULT_SUPPLIER = "Northwind Components Ltd"

LINES = [
    ("Precision bearing assemblies, type NW-440", "200", "21.00", "4,200.00"),
    ("Hardened steel housings, type NW-118", "40", "16.25", "650.00"),
    ("Freight and handling", "1", "150.00", "150.00"),
]


def render(path, number, amount, currency, beneficiary, due, supplier=DEFAULT_SUPPLIER):
    profile = SUPPLIERS.get(supplier)
    if profile is None:
        raise SystemExit(
            f"unknown supplier {supplier!r}. Known: {', '.join(SUPPLIERS)}"
        )
    doc = pymupdf.open()
    page = doc.new_page(width=W, height=H)

    def text(x, y, s, size=9.5, bold=False, color=INK, align=None):
        """align='right' right-aligns at x; otherwise x is the left edge."""
        font = "hebo" if bold else "helv"
        if align == "right":
            x -= pymupdf.get_text_length(s, fontname=font, fontsize=size)
        page.insert_text((x, y), s, fontsize=size, fontname=font, color=color)

    def rule(y, x0=MARGIN, x1=RIGHT, color=RULE, width=0.7):
        page.draw_line(pymupdf.Point(x0, y), pymupdf.Point(x1, y), color=color, width=width)

    # ── header band ──────────────────────────────────────────────────────
    page.draw_rect(pymupdf.Rect(0, 0, W, 6), color=None, fill=ACCENT)

    y = 86
    text(MARGIN, y, supplier, 17, bold=True)
    text(RIGHT, y, "INVOICE", 17, bold=True, color=ACCENT, align="right")
    y += 17
    for ln in profile["address"]:
        text(MARGIN, y, ln, 8.5, color=MUTED)
        y += 11
    text(MARGIN, y, f"VAT / Tax ID: {profile['tax_id']}", 8.5, color=MUTED)

    # ── meta block, right ────────────────────────────────────────────────
    my = 112
    for label, value in (
        ("Invoice number", number),
        ("Invoice date", "2026-12-28"),
        ("Due date", due),
    ):
        text(RIGHT - 108, my, label, 8.5, color=MUTED)
        text(RIGHT, my, value, 9.5, bold=(label == "Invoice number"), align="right")
        my += 14

    y = 176
    rule(y)

    # ── bill to ──────────────────────────────────────────────────────────
    y += 20
    text(MARGIN, y, "BILL TO", 8, bold=True, color=MUTED)
    y += 14
    text(MARGIN, y, "PayeeProof Demo Buyer Ltd", 10, bold=True)
    y += 12
    text(MARGIN, y, "1 Finsbury Avenue, London EC2M 2PF", 8.5, color=MUTED)

    # ── line items ───────────────────────────────────────────────────────
    y += 34
    col_qty, col_unit, col_amt = RIGHT - 210, RIGHT - 120, RIGHT
    text(MARGIN, y, "DESCRIPTION", 8, bold=True, color=MUTED)
    text(col_qty, y, "QTY", 8, bold=True, color=MUTED, align="right")
    text(col_unit, y, "UNIT", 8, bold=True, color=MUTED, align="right")
    text(col_amt, y, "AMOUNT", 8, bold=True, color=MUTED, align="right")
    y += 7
    rule(y)

    for desc, qty, unit, amt in LINES:
        y += 19
        text(MARGIN, y, desc, 9.5)
        text(col_qty, y, qty, 9.5, align="right")
        text(col_unit, y, unit, 9.5, align="right")
        text(col_amt, y, amt, 9.5, align="right")

    y += 13
    rule(y)

    # ── total ────────────────────────────────────────────────────────────
    y += 24
    page.draw_rect(
        pymupdf.Rect(RIGHT - 250, y - 17, RIGHT, y + 11), color=None, fill=PANEL
    )
    text(RIGHT - 238, y, "TOTAL PAYABLE", 9, bold=True, color=MUTED)
    text(RIGHT - 12, y, f"{currency} {amount}", 13, bold=True, color=ACCENT, align="right")

    # ── remittance panel: the field the demo is about ────────────────────
    y += 52
    panel_top = y - 18
    panel_bottom = y + 74
    page.draw_rect(
        pymupdf.Rect(MARGIN, panel_top, RIGHT, panel_bottom),
        color=RULE, fill=(0.995, 0.995, 1.0), width=0.8,
    )
    page.draw_line(
        pymupdf.Point(MARGIN, panel_top), pymupdf.Point(MARGIN, panel_bottom),
        color=ACCENT, width=2.5,
    )

    text(MARGIN + 14, y, "REMITTANCE DETAILS", 8, bold=True, color=MUTED)
    y += 16
    text(MARGIN + 14, y, "Settlement currency", 8.5, color=MUTED)
    text(MARGIN + 150, y, currency, 9.5)
    y += 14
    text(MARGIN + 14, y, "Network", 8.5, color=MUTED)
    text(MARGIN + 150, y, "Stellar", 9.5)
    y += 14
    text(MARGIN + 14, y, "Payment destination", 8.5, color=MUTED)
    y += 15
    # The one field that differs between the clean and tampered copies.
    text(MARGIN + 14, y, beneficiary, 9, bold=True)

    # ── footer ───────────────────────────────────────────────────────────
    y = H - 74
    rule(y)
    y += 16
    text(MARGIN, y, "Please settle by the due date and quote the invoice number with payment.",
         8, color=MUTED)
    y += 11
    text(MARGIN, y, f"{supplier} · {profile['footer']}",
         7.5, color=MUTED)

    doc.save(path)
    doc.close()


if __name__ == "__main__":
    if len(sys.argv) not in (7, 8):
        print(__doc__)
        sys.exit(2)
    render(*sys.argv[1:])
    print(f"wrote {sys.argv[1]}")
