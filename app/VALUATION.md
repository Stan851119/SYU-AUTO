# MMC AUTO: vehicle valuation

The public form lives at `/?view=valuation` (also accessible via **AI оценка на автомобил** in the navigation). Real active listing details use the same service to compare the advertised price against the same kind of vehicles, excluding that listing. A standalone visitor can optionally compare their own asking price. The service is free, no login is needed, and no contact details or VIN are collected. Monetary values are not produced by a generative model.

## Source and methodology

* Only the existing anonymous Supabase client configuration is required: `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. No new migrations, private keys or authentication requirements.
* Source is the **MMC AUTO** moderated, active first-party listing table, not a nationwide feed. We read only valuation attributes, dates, and internal IDs used for screening/deduplication; internal IDs never appear in the response. The query checks case-insensitive exact make/model, exact fuel/transmission, year ±2 and mileage ±40,000 km. It checks listings created in the last 180 days and updated in the last 90 days. The query is bounded to 200 rows and timed out after five seconds. Age and listing status are screened again in the estimator.
* At least six distinct listings from at least three sellers are required. Listing ID and seller/year/mileage fingerprints prevent obvious duplication; only the newest three qualifying rows from each seller count. Versions may change as production evidence improves.
* Estimate = median; range = interval from the 25th to 75th percentiles; suggested **asking** price = 35th percentile. All are calculated from the observed sample, without synthetic pricing, assumed age depreciation, or cosmetic discounts. Prices are EUR and rounded only to the nearest euro. For declared dents/damage, do not provide a number; even for other conditions, the condition itself is not priced.
* Asking prices are not verified transaction prices. The catalogue may be too small to value many models. Similar model-year names don't guarantee identical trim, engine, equipment, history or condition. No estimate or price comparison appears when data is insufficient/unavailable or the vehicle is a demo/draft/pending listing.

## Optional Bulgarian AutoMarket Atlas fallback (off by default)

Set server-only `AUTOMARKET_ATLAS_ENABLED=true` and an explicitly authorized `AUTOMARKET_ATLAS_API_KEY` only after verifying vendor terms, data coverage, staging receipts and abuse controls. Do not expose the key as `NEXT_PUBLIC_*`. Standalone estimates may use this fallback only if MMC AUTO lacks evidence or is unavailable; listing-detail comparisons never use it. [Vendor developer docs](https://automarketatlas.com/developers) and [coverage methodology](https://automarketatlas.com/methodology).

The fallback checks free exact coverage before using the authenticated API with a zero-dollar charge cap. It never uses guest trial, paid credits or demo data. Only recent Bulgarian EUR standard valuations for the exact make/model/year and supplied mileage, fuel and transmission are eligible; responses without confirmation are discarded. Atlas estimates are observed listing asking prices, and the recommendation is the source median. Bulgarian coverage is limited and not guaranteed. No account is created, no money is spent by the integration, and the free reward may be exhausted, in which case fallback stops. It sends vehicle specifications only, not account details, contact data, VIN, listing ID or the user's asking price. Add traffic limits before enabling on a public endpoint.

## Extension point for paid reports

`MarketDataProvider` separates acquisition from calculation. The response includes schema and methodology versions, source, price basis, timestamp, currency and sample size. Use those fields as immutable evidence metadata in a future report service. A licensed provider and normalization/validation of its dataset would be separate work; contract and display rights for Bulgaria must be verified before sending any data or receiving/commercializing estimates. The initial release has no checkout, paid report endpoint, stored report, or enabled third-party feed by default. Keep future authenticated report/checkout endpoints and payment verification separate from the public endpoint. Consider hosting-layer rate limiting before significant public traffic.

## Development

From `app/`: `npm ci`, `npm run typecheck`, `node --experimental-strip-types --test tests/*.test.mjs`, `npm run build`. To verify with a populated staging database, use the anonymous guest form for a model with and without adequate evidence; verify that the detail comparison excludes the current listing. Never put fixture prices into the live catalogue.
