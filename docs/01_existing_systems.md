# Does this already exist?

**Yes, as separate products and partly as bundles.** Checked on 8 December 2026 with a web search. This was not an exhaustive market study.

| Product | What it covers | Source |
|---|---|---|
| iberry (India) | Hotel WiFi vouchers, PMS linked login that ends at checkout, QR intercom, IP telephony. Listed price starts at ₹30,000 plus yearly fee | https://iberrywifi.com/ |
| iberry QR intercom | Guest scans a QR code and calls reception from the browser, no app | https://iberrywifi.com/qr-intercom |
| YesSpot, XceedWiFi, others | Cloud hotspot management for hotels | https://yesspot.in/ , https://xceedwifi.com/ |
| PHPNuxBill, Mikhmon | Open source MikroTik voucher and billing tools | https://github.com/hotspotbilling/phpnuxbill , https://github.com/laksa19/mikhmonv3 |

## What this means
* Do not present the idea to Magvig as new. Present it as a focused, lower cost, self hosted system for a small lodge.
* I did not find an open source project that joins booking, WiFi token, Android intercom and automatic revocation in one. That does not prove none exists.

## Re engineering approach
Learn from the features of these products. Write our own design and code. Do not copy their code, screens or branding. If you ever reuse open source code, read its licence first.

## Our focus
1. One action at check in creates room access, WiFi token and app code.
2. Intercom works on the lodge network even with no internet.
3. Checkout is verified on the router, and failures are shown to staff.
4. Security is documented and tested.
