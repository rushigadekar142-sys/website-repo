# Anoopam Stock

Inventory dashboard for Anoopam Ayurvedic Pharmacy.

## Stack
- React + Vite, hosted on Vercel
- Wix Headless Members for sign-in
- Wix CMS collections for inventory data
- GitHub source: `anoopam-stock/` directory

## Wix collections
`Products`, `Categories`, `Suppliers`, `StockBatches`, `StockMovements`.

## Run
```bash
npm install
npm run dev
```

Set the Vercel environment variable `VITE_WIX_CLIENT_ID` to the public Wix OAuth app ID. No Supabase credentials or SDK are used.

The dashboard derives on-hand quantity from the movement ledger. Expired batches are excluded from usable stock, and stock-out consumes eligible batches in FEFO (earliest expiry first) order.
