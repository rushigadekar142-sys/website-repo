# Anoopam Stock

Inventory dashboard for Anoopam Ayurvedic Pharmacy.

## Stack
- React + Vite, hosted on Vercel
- Wix Headless Members for sign-in
- Google Sheets as the primary inventory data store
- Google Apps Script as the Sheets API
- Vercel serverless function as the private API proxy
- GitHub source: `anoopam-stock/` directory

## Inventory collections stored as spreadsheet tabs
`Products`, `Categories`, `Suppliers`, `StockBatches`, `StockMovements`, `StockImportAudit`.

Each tab stores the original inventory record as JSON in a `record_json` cell, with `_id` and `updated_at` columns. This preserves the current app's field names and imported audit data.

## Google Sheets API setup
1. Create/open the Google Spreadsheet that will hold the inventory.
2. Open **Extensions → Apps Script**.
3. Copy the complete source from [google-apps-script/Code.gs](google-apps-script/Code.gs) into the Apps Script editor.
4. In Apps Script **Project Settings → Script Properties**, add:
   - `API_SECRET`: the same secret as Vercel's `INVENTORY_API_SECRET`.
   - `SPREADSHEET_ID`: the ID between `/d/` and `/edit` in the spreadsheet URL.
5. Run `initializeDatabase` once and approve the Google permissions.
6. Deploy → New deployment → Web app; execute as **Me**. Copy the deployed URL ending in `/exec`.
7. In Vercel project `anoopam-stock`, add `GOOGLE_APPS_SCRIPT_URL` with that `/exec` URL for Production, Preview and Development, then redeploy.

## Vercel environment variables
- `VITE_WIX_CLIENT_ID`: public Wix Headless OAuth client ID used for member sign-in.
- `INVENTORY_API_SECRET`: private shared secret used only by the Vercel API proxy and Apps Script.
- `GOOGLE_APPS_SCRIPT_URL`: deployed Apps Script Web App URL.

## Run locally
```bash
npm install
npm run dev
```

The Vite app uses `/api/inventory` for collection reads and writes. Stock balances are derived from batch and movement records; expired batches are excluded from usable stock and stock-out follows FEFO (earliest expiry first).

## Security note
The shared API secret is never included in browser code. Before production use with multiple staff, enforce member authorization at the Vercel API boundary as well; a client-side login screen alone is not sufficient to protect a publicly reachable API endpoint.
