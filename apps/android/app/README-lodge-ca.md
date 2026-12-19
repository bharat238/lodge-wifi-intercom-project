# Lodge CA trust anchor

The guest app is HTTPS-only and only trusts the Android system CAs plus the lodge's own
internal CA. The lodge CA is shipped as an Android raw resource:

    app/src/main/res/raw/lodge_ca.pem

`res/raw/lodge_ca.pem` in this repository is a clearly named **placeholder** (the file must exist
because `res/xml/network_security_config.xml` references `@raw/lodge_ca`). Replace it before you
ship a build.

## How to install the real CA

1. On the lodge server, export the Caddy internal root certificate. With the default Caddy data
   directory this is:

       /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt

2. Copy that file over the placeholder:

       cp root.crt apps/android/app/src/main/res/raw/lodge_ca.pem

3. Confirm it is a PEM certificate (it must start with `-----BEGIN CERTIFICATE-----` and must NOT
   contain a `-----BEGIN PRIVATE KEY-----` block).

4. Rebuild the app: the new CA is baked into the APK on the next `assembleRelease`.

## Rules

- **Never commit a private key.** Only the public certificate (`root.crt`) belongs here.
- **Never add a trust-all `X509TrustManager`.** `network_security_config.xml` uses
  `cleartextTrafficPermitted="false"` and trusts `system` plus `@raw/lodge_ca` only.
- The placeholder file is intentionally not a valid certificate; TLS will fail until you replace
  it. That is the safe default.
- Debug builds can override the network security config with
  `src/debug/res/xml/network_security_config.xml` if a local dev certificate differs.
