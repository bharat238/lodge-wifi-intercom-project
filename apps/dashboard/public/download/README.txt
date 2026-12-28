Place the built guest Android APK here as:

  public/download/lodgelink.apk

Before running `firebase deploy --only hosting`, Vite copies everything inside
`public/` into `dist/`. The Hosting rewrite rules in `firebase.json` serve
`/download/**` directly so guests can download the APK from:

  https://<YOUR_PROJECT_ID>.web.app/download/lodgelink.apk
