/* ---------------------------------------------------------------------------
   The cDot desktop app's downloads, offered on /app.

   Each production run of cma's Desktop macOS, Windows and Linux release
   workflows uploads its installer to the cdot-downloads R2 bucket under the
   fixed name below, and the bucket is served at downloads.cdot.world. The
   installers' own file names carry the version, so the fixed names are what
   keep these links the same from one release to the next. Rename one here and
   in cma's .github/actions/desktop-download together.
--------------------------------------------------------------------------- */

/* The phone app, for an iPhone or iPad that opens /app. No country in the link:
   the App Store resolves it to the person's own. Google Play has no listing to
   link to yet. */
export const APP_STORE_URL = "https://apps.apple.com/app/id6780592764";

const BASE = "https://downloads.cdot.world/desktop/";

export const downloads = [
  {
    os: "mac",
    name: "macOS",
    label: "Mac",
    /* The release is arm64 only, and a browser on an Intel Mac reports itself
       exactly as one on Apple silicon, so the page says which Macs it is for. */
    detail: "Macs with Apple silicon (M1 or later)",
    file: "cDot-mac-arm64.dmg",
    /* Notarised, so macOS opens it without asking. */
    hint: "",
  },
  {
    os: "windows",
    name: "Windows",
    label: "Windows",
    detail: "64-bit Windows (x64)",
    file: "cDot-windows-x64.exe",
    /* The installer is not signed yet, so SmartScreen stops it once. */
    hint: "If Windows says it protected your PC, choose More info, then Run anyway.",
  },
  {
    os: "linux",
    name: "Linux",
    label: "Linux",
    detail: "64-bit Linux (x64)",
    file: "cDot-linux-x64.AppImage",
    hint: "Allow the downloaded file to run as a program, then open it.",
  },
].map((d) => ({ ...d, url: BASE + d.file }));
