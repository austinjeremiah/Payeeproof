#!/usr/bin/env python3
"""Render a demo invoice PDF.

The clean and tampered copies must differ in EXACTLY ONE field — the payout
address — so the demo is honest: real invoice fraud is a one-field change.

  python make_invoice.py out.pdf NW-2026-0481 "5,000.00" USDC G... 2027-01-28
"""
import sys

import pymupdf

W, H = 595, 842  # A4 points


def render(path, number, amount, currency, beneficiary, due):
    doc = pymupdf.open()
    page = doc.new_page(width=W, height=H)
    x = 56
    y = 72

    def line(text, size=10, dy=16, bold=False):
        nonlocal y
        page.insert_text(
            (x, y), text, fontsize=size,
            fontname="hebo" if bold else "helv",
        )
        y += dy

    line("Northwind Components Ltd", 18, 26, bold=True)
    line("Unit 4, Fenchurch Industrial Estate, Manchester M12 4AB, United Kingdom")
    line("VAT / Tax ID: GB-1234567")
    y += 14

    line("INVOICE", 14, 22, bold=True)
    line(f"Invoice Number: {number}")
    line("Invoice Date: 2026-12-28")
    line(f"Due Date: {due}")
    y += 14

    line("Bill To:", 10, 16, bold=True)
    line("PayeeProof Demo Buyer Ltd")
    line("1 Finsbury Avenue, London EC2M 2PF")
    y += 18

    line("Description                                      Qty        Amount", 10, 18, bold=True)
    page.draw_line(pymupdf.Point(x, y - 6), pymupdf.Point(W - x, y - 6))
    line("Precision bearing assemblies, type NW-440          200     4,200.00")
    line("Hardened steel housings, type NW-118                40       650.00")
    line("Freight and handling                                 1       150.00")
    page.draw_line(pymupdf.Point(x, y + 2), pymupdf.Point(W - x, y + 2))
    y += 14
    line(f"Total Payable: {currency} {amount}", 12, 24, bold=True)

    y += 10
    line("Remittance Details", 10, 18, bold=True)
    line(f"Settlement Currency: {currency}")
    line("Network: Stellar")
    line("Payment Destination:", 10, 14)
    # The one field that differs between the clean and tampered copies.
    line(beneficiary, 9, 20)
    y += 8
    line("Please settle by the due date. Reference the invoice number with payment.", 8)
    line("Registered in England and Wales. Company No. 04418872.", 8)

    doc.save(path)
    doc.close()


if __name__ == "__main__":
    if len(sys.argv) != 7:
        print(__doc__)
        sys.exit(2)
    render(*sys.argv[1:])
    print(f"wrote {sys.argv[1]}")
