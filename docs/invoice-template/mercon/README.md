# MERCON tax invoice letterhead

Cut from MERCON's own tax invoice (no. 164, Jingdong, June 2026) for the printed invoice layout.
Upload them in the operator app: **Settings → Invoice layout** (Admin):

| File | Slot |
|---|---|
| `letterhead-top.png` | Top of the page |
| `letterhead-bottom.png` | Bottom of the page |
| `stamp.png` | Company stamp |

They come from a 200 dpi scan; a clean export from the designer's files (PNG, ~1600 px wide, white
background) will print sharper — replace them the same way. `sample-tax-invoice.png` is the PDF
the API makes with them (`GET /api/invoices/:id/pdf`).
