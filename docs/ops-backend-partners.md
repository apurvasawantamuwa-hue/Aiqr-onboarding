# Partner sites: what the onboarding website needs to do (for the frontend developer)

Partners sell AIQR under their own brand and price, using our onboarding website. A partner link looks like:

`https://apurvasawantamuwa-hue.github.io/Aiqr-onboarding/?p=sanjana`

Phase 1 has no online payment yet. Payment and the automatic split to the partner come in phase 2.

## 1. Read the partner code

- Read `p` from the address when the page opens and keep it for the whole journey, including reloads (for example in `sessionStorage`).
- No `p` means our own site, which works exactly as today.

## 2. Load the partner's brand and prices

```
POST {SUPABASE_URL}/rest/v1/rpc/public_partner
apikey: <anon key>            (the same key the site already uses)
Content-Type: application/json

{"p_code": "sanjana"}
```

Reply when the site is live:

```json
{"live": true, "code": "sanjana", "brand_name": "Sanjana QR", "logo_path": "9001/logo-1734600000000.png",
 "prices": {"basic": 6000, "startup": 12000}, "trial": true}
```

Reply for an unknown code, a partner switched off, a partner whose bank account isn't verified yet, or one with nothing on sale:

```json
{"live": false}
```

## 3. What to show

- **Not live:** show a short "Coming soon" page. Don't show Amuwa's prices and don't take signups.
- **Brand:** show `brand_name` wherever the page names the seller. Show the logo from `{SUPABASE_URL}/storage/v1/object/public/aiqr-partner-logos/<logo_path>` (skip it when `logo_path` is null).
- **Prices:** show only the packages in `prices`, at the partner's price. A package missing from `prices` is not on sale on this link.
- **Free trial:** hide the free trial (and the Rs 199 stand) when `trial` is false.

## 4. Signups

- Send the code with every signup as `src: "partner-<code>"`, for example `"partner-sanjana"`. The back end stores it on the order as `partner:sanjana`.
- The signup can be refused with a 409 reply carrying one of these errors:

| error | meaning | what to show |
|---|---|---|
| `partner_not_live` | the partner's site was switched off in the meantime | the "Coming soon" page |
| `trial_off` | this partner does not offer the free trial | "Free trial isn't available here. Pick a package." |
| `package_not_sold` | this package isn't on sale on this link | reload the prices and ask them to pick again |
| `addons_not_sold` | add-ons were sent on a partner link (partners sell packages only) | hide the add-ons on partner sites |

All other replies are unchanged (`trial_used`, `uploadToken`, and so on).
