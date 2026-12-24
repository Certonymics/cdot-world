# cdot.world

Built with [Astro](https://astro.build). Ships **zero client-side framework
code**: the only JavaScript on the page is one small inline script for the two
forms (contact and C-Layer node signup) and the C-Layer network map.

**This site is the network and the foundation** - the concept, the mission, and
the open-source work behind cDot. The product, the cDot app, lives at
[cdot.app](https://cdot.app). They are one product seen from two sides and share a
mark, a palette and a typeface pair; **light versus dark is the whole difference**
(see "Dark only" below).

## Running it

```bash
npm install
npm run dev      # http://localhost:4321
```

| Command | Does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Static build into `dist/`, then writes the security headers (see "Security headers") |
| `npm run preview` | Serve the built `dist/` |
| `npm run brand:check` | Verify the brand tokens against `brand/palette.json` and the sibling repos |
| `npm run check:sync` | After a build: verify the page, meta tags, JSON-LD and `llms.txt` still agree (see "One source of truth") |
| `npm run check:seo` | After a build: verify robots.txt, the sitemap, head tags, JSON-LD, company details and `llms.txt` (see "SEO and the relationships between our sites") |
| `npm run check:live` | Ask the live web: is the deployed site current, do our links resolve, does certonymity.com still describe us the same way |
| `npm run og` | Regenerate the social-share image from the current tagline (needs Chrome; run when the tagline changes) |
| `npm run deploy` | Build, then publish `dist/` to production with wrangler. **See the warning under "Deploying".** |

`dist/` is plain static HTML/CSS/JS — deployable to any static host.

## Deploying

**This site requires a build step.** `dist/` is gitignored, and there is no
`index.html` at the repo root, so a host configured to serve the repository root
verbatim will 404. Whatever the host, it needs:

| Setting | Value |
|---|---|
| Build command | `npm run build` — **not** `astro build` on its own: the headers step is part of the script |
| Output directory | `dist` |
| Node version | **22.23.4 or later** — pinned in `.nvmrc` |

The site is fronted by Cloudflare and served from the apex, `cdot.world`;
`www.cdot.world` 301-redirects to it. `astro.config.mjs` sets `site` to the apex
to match, because `site` is what generates the `canonical` and `og:url` tags — if
they name a hostname that redirects, crawlers are told the canonical URL is one
the server itself disavows. **Keep `site` in step with whichever hostname actually
serves the page.**

Astro 7.5 requires Node >= 22.23.4, which is newer than some hosts default to, so
`.nvmrc` pins it. Cloudflare Pages reads that file; keeping the version in the
repo rather than a dashboard field means the requirement travels with the code.

Production is the Cloudflare Pages project **`cdot-world`** (Workers & Pages ->
filter by Pages, not Workers - Pages projects do not appear under Workers). It
builds the `main` branch and also gives every other branch its own preview URL,
which is the cheap way to check a change before merging.

**`npm run deploy` is a second, direct route to production.** It builds the
working tree and uploads it with `wrangler pages deploy --branch=main
--commit-dirty=true`, so it publishes whatever is on your machine - another
branch, uncommitted edits, unpushed commits - with no checks and no review. It
does not run `brand:check`. Use it knowingly, from a clean checkout of `main`.

Predecessor note: this repo previously held a hand-written `index.html` at the
root with no build step. If a deploy starts 404ing after a change, check the
host's build configuration before the code.

## Structure

```
src/
  layouts/Layout.astro        <head>, JSON-LD, header + footer shell
  data/network.mjs            THE CHAINS' FACTS - specs, status, descriptions (see below)
  data/company.mjs            THE COMPANY'S FACTS and how the sites relate (see below)
  data/blog.mjs               the Blog's on/off switch and Sanity project (see "The Blog")
  data/downloads.mjs          the desktop app's three download links (see "The desktop download page")
  blog/                       the Blog's two page templates - NOT in pages/: added as routes only while it is on
  lib/sanity.js               reads articles from Sanity at build time
  lib/portable-text.js        renders an article body (Sanity Portable Text) to HTML
  lib/lastmod.mjs             date of the last content commit (dateModified + sitemap)
  pages/
    index.astro               the page body + one inline script (both forms)
    llms.txt.ts               generates /llms.txt (chains, company, related sites: all from data/)
    sitemap.xml.ts            generates /sitemap.xml from the pages that exist
    404.astro                 not-found page; noindex, no canonical
    privacy.astro             the Privacy Notice: c.Email's privacy policy, naming cDot; the app's KYC consent links here
    cdot-data-deletion.astro  how to delete cDot data: section 11 of the privacy policy; certonymity.com/cemail-data-deletion redirects here
    open.astro                where the app's own links land without the app (see "The app's own links")
    app.astro                 /app, the desktop app's download page; noindex (see "The desktop download page")
  components/
    Header.astro              logo lockup + tagline + nav + mobile menu script
    Footer.astro              logo, contact email, c.Email link, copyright
    LogoSymbol.astro          inline <symbol id="cdot-logo"> sprite
  styles/
    tokens.css                BRAND TOKENS — see below
    global.css                everything else
public/
  assets/                     logos, favicon, earth-texture.jpg, map.js
  .well-known/                app link files for the chat invite link (see below)
  _headers                    Cloudflare response headers (CSP placeholder inside)
  robots.txt
functions/
  i/[handle].ts               Pages Function behind the chat invite link /i/<handle>
  g/[token].ts                Pages Function behind the group link /g/<token>
brand/palette.json            canonical brand definition
scripts/
  check-brand.mjs             `npm run brand:check`
  build-headers.mjs           writes the Content-Security-Policy after the build
  check-sync.mjs              `npm run check:sync`: do the messaging surfaces agree?
  check-seo.mjs               `npm run check:seo`: robots, sitemap, head, JSON-LD, company facts
  check-live.mjs              `npm run check:live`: the deployed site and our links
  make-og.mjs                 `npm run og`: renders public/assets/og.png from the tagline
  contact-form.gs             source of the contact-form Apps Script (not built)
studio/                       the Sanity Studio (where articles are written); deployed separately
brand/og.source.json          which tagline og.png was made from (checked by check:seo)
.github/workflows/ci.yml      automatic checks on every PR
.github/workflows/live-check.yml  weekly check of the live site and our links
```

To add a page, drop a `.astro` file in `src/pages/` and wrap it in `Layout`.
Header and footer come along automatically.

## The chat invite link

`https://cdot.world/i/<handle>` is the link the cDot app sends when a user
invites a friend (`<handle>` is a cdot.chat localpart, or a percent-encoded
full Matrix id for another homeserver). Three pieces make it work:

- `functions/i/[handle].ts` is a Cloudflare Pages Function. Android gets a 302
  to Google Play with the handle in the install referrer, which the app reads
  at first launch to open the chat. Everything else, iPhone included, is
  served the static invite page.
- `src/pages/invite.astro` is that page. It reads the handle off the path with
  one inline script and shows it; the Play button carries the same referrer.
  iOS has no install referrer, so it gets a **deferred invite through the
  clipboard**: tapping "Get it on the App Store" copies the full invite link
  (`https://<host>/i/<handle>`) to the clipboard inside the tap, then goes to
  the App Store; the app reads the clipboard once after onboarding. The
  listing URL is `APP_STORE_URL` in that page's inline script, empty until the
  app is in the App Store, and the button stays hidden while it is. Nothing is
  copied for Google Play.
- `public/.well-known/` holds the `apple-app-site-association` and
  `assetlinks.json` that let a phone with the app installed open `/i/*` in the
  app directly. `public/_headers` serves both as `application/json`.

The page is `noindex` and left out of the sitemap: without a handle in the
path it says nothing worth indexing. Its inline script is hashed into the
Content-Security-Policy by the build like every other.

`wrangler pages deploy dist` picks up `functions/` from the repo root, so the
existing `npm run deploy` is enough.

Dev builds of the app claim `dev.cdot.world` instead. That host is a second
custom domain on the same Pages project, serving the production deployment,
because the `.well-known` files already list the dev app next to the prod one.
A Redirect Rule on the `cdot.world` zone (Rules -> Redirect Rules, set in the
dashboard, not in this repo) sends every other path on it to
`https://dev.certonym.org/` with a 302:

```
(http.host eq "dev.cdot.world" and not starts_with(http.request.uri.path, "/.well-known/") and http.request.uri.path ne "/id" and not starts_with(http.request.uri.path, "/id/"))
```

The rule must keep `/.well-known/` out: Apple and Android refuse an app link
file that arrives through a redirect, and dev links stop opening the app. A
tapped `/i/*` or `/g/*` link opens a dev build without loading the page, so
the redirect only reaches a phone without one.

It must keep `/id` out too: that is the dev KYC page (see "The KYC pages"), and
a redirect rule runs before the Worker that serves it.

To try it locally, build and run `npx wrangler pages dev dist`, then request
`/i/quiet-falcon` with an Android user agent (302 to Google Play) and with an
iPhone or desktop one (the page).

## The group link

`https://cdot.world/g/<token>` is the link a group admin shares from the app
(`<token>` is 32 lowercase hex characters, or a percent-encoded full room
alias `#g-<token>:<server>` for a group on another homeserver). Whoever opens
it in the app asks to join, and an admin of the group decides. A reset in the
app makes a new link, and the old one stops working.

- `functions/g/[token].ts` answers 404 to anything that is not a token or such
  an alias. Every browser, Android included, gets the static
  `src/pages/group.astro` page: a redirect straight to Google Play would skip
  its "open this link again" step.
- The page names no group: the site cannot read one, and the link alone must
  not reveal it. It tells the reader to install cDot and open the link again.
- The token is a secret of the group, so nothing carries it on: no install
  referrer and no clipboard copy, because the app does not pick a group link
  up after install yet. Add them here once it does.
- `/g/*` is claimed in `apple-app-site-association` next to `/i/*`;
  `assetlinks.json` already covers the whole domain. The page is `noindex` and
  left out of the sitemap, like the invite page.

## The app's own links

`https://cdot.world/open` is the page the cDot app's message (`?msg=1&id=`),
chat (`?chat=1&room=`), pairing (`#pair=`) and payment (`#pay=`) links move to
from `https://c.email/`. A phone with the app opens them there:
`apple-app-site-association` claims `/open` for iOS, and `assetlinks.json`
covers the whole domain for Android. Everyone else gets `src/pages/open.astro`.

- They have a page of their own because Android matches a link by its path
  alone: claiming `/` would open the app on every visit to the home page.
- A message link gets an "Open in cDot" button, on the app's `cdot://` scheme
  or cDot Desktop's. The other links have no such address, so the page asks the
  reader to install the app and open the link again.
- A pairing or payment link carries its content in the fragment, which never
  reaches the server. Keep it that way: no script here may send it on.

## The KYC pages

`https://cdot.world/id/*` is not in this repository. A Cloudflare Worker built
from the `certonym.org` repository serves it (`worker/id.js` there), on routes
that take `/id` from this Pages project. What it needs from here is the
`appclips` section of `public/.well-known/apple-app-site-association`: without
it iOS does not open the KYC App Clip on this domain, and App Store Connect
refuses a build that claims it.

## The desktop download page

`https://cdot.world/app` is where the cDot app's "Use cDot on your computer"
screen sends people to install the desktop app; the phone copies or shares the
link, and the person opens it on their computer.

- `src/pages/app.astro` offers the download for the computer that opened it.
  One inline script reads the browser's user agent (and its client hints,
  where it has them), unhides the `[data-for]` blocks for that computer and
  marks its card in "All downloads". A phone or tablet is told to open the
  page on a computer and gets a Copy link button; an iPhone or iPad also gets
  the App Store button for the phone app, because the browser extension's QR
  code leads here. Chrome OS, anything
  unrecognised and a browser without JavaScript see the three downloads alike.
- The links are in `src/data/downloads.mjs`: fixed names under
  `https://downloads.cdot.world/desktop/`, the `cdot-downloads` R2 bucket's
  public domain. Each production run of cma's Desktop macOS, Windows and Linux
  release workflows overwrites its installer there, so the page needs no
  change for a new release. A name changes here and in cma's
  `.github/actions/desktop-download` together.
- The Mac build is for Apple silicon only, and a browser on an Intel Mac
  cannot be told apart, so the page says which Macs it is for. The Windows
  installer is not signed yet, so the page explains SmartScreen's warning;
  drop that hint once it is.
- The page is `noindex` and left out of the sitemap while the desktop app is
  not public. To launch it, drop `noindex`, take `app` out of `EXCLUDED` in
  `sitemap.xml.ts` and list it in `llms.txt`'s Pages; `npm run check:seo`
  then checks its head tags.

## Brand tokens

`brand/palette.json` is the canonical brand definition. `src/styles/tokens.css`
derives from it. Brand blue is **`#566AFD`** — the same value as the logo SVG
fill and as `primary-500` in the `tailwind.config.js` of `Cdot site (main)`,
`c.email-website`, and cma's `desktop/ui`.

Those four definitions are still **copies, not a shared package**, so they can
drift. To catch that:

```bash
npm run brand:check
```

It verifies every consumer against `brand/palette.json` and flags near-miss
hexes — a colour close enough to the brand blue to be a typo rather than a
deliberate palette step. Exits non-zero on drift, so it can gate CI or a
pre-commit hook. Sibling repos that aren't checked out are skipped, not failed.

The real fix is one shared package all four repos import; that needs a decision
on where it lives.

Fonts are **Geist** for body, **Host Grotesk** for display headings (H1/H2), and
**Geist Mono** for figures — all self-hosted via `@fontsource` (no third-party
font CDN). This is the same pair cdot.app uses, on purpose, and it is what
`brand/palette.json` names. (The palette used to say Inter and Darker Grotesque,
which no site ever loaded.)

### Dark only

There is **no light theme, no toggle, and no `prefers-color-scheme` branch**. That
is a brand decision, not a gap: cdot.app is the light surface and this is the dark
one. `npm run brand:check` fails if a `:root[data-theme="light"]` block or a
`prefers-color-scheme` query comes back, and it checks that the hardcoded
`theme-color` meta tag still matches `--bg-0`. Colours are still stored as RGB
channel triplets (`--accent-rgb` and friends) so a second theme would be cheap if
one ever returned - but add it deliberately, with a parity check.

Form-field borders use `--field-border`, not `--line`: `--line` is a decorative
hairline at 1.3:1, and the edge of an input needs 3:1 (WCAG 1.4.11).

## The C-Layer map

`index.astro` holds the markup and `public/assets/map.js` the script: a vanilla
port of the c.Email `NetworkMapCore` component
(`c.email-website/src/components/NetworkMapCore.jsx`) — same projection, same
sampling, same interactions, restyled dark and written without React/Tailwind,
which this site does not use. **Keep the two in step when either changes.**

The continents are sampled at runtime from `public/assets/earth-texture.jpg`
and the dot field is re-drawn for the current view, so the dots stay a constant
screen size instead of scaling and blurring. That is why the land `<canvas>`
sits *outside* `#maplayer`: only the node markers are CSS-transformed.

The texture is downscaled to 2048x1024 (492 KB) from c.Email's 4096x2048
(1.4 MB). The dot grid samples ~230 columns, so 2048 is still oversampled at
maximum zoom; going below ~1024 would start to look blocky when zoomed in.

`getImageData` on the texture requires it to be same-origin — keep it served
from `/assets/`, not a CDN. The read is wrapped so a future CDN move warns to
the console instead of leaving a silently blank map.

The texture fetch is deferred by an `IntersectionObserver` on `#mapvp`
(`rootMargin: 200px`), because it is ~480 KB and would otherwise compete for
bandwidth with the CSS and fonts the hero needs. Observing fires immediately if
the map is already in view, so `/#c-layer` deep links still work. The RGBA
buffer is reduced to a 1-byte-per-pixel land mask and dropped — retaining the
full `ImageData` would hold 8 MB for the life of the page, and the ocean test
moves out of the repaint loop as a side effect.

The map script lives at `public/assets/map.js` and loads with `defer`. It is a
self-contained IIFE that reads DOM ids directly, so it stays out of Astro's
module graph either way; serving it from `public/` rather than inlining keeps the
page's prose dominant in the markup, which matters for naive text extractors.
`defer` guarantees the elements it queries have parsed.

**Wheel zoom requires ctrl/cmd, and touch pans on two fingers only.** Without
that the map swallows every scroll crossing it and the page cannot be scrolled
past - on mobile, with `touch-action:none`, a reader could get stuck on it
entirely. `.mapvp` uses `touch-action:pan-y` so vertical page scroll always
survives. Don't "fix" the map by making it zoom on a bare wheel event.

The map is keyboard operable: `#mapvp` is focusable, arrows pan, `+`/`-` zoom,
`0` resets. Focusing a node while zoomed in re-centres it, since a focus ring
drawn outside the viewport is invisible.

### How many nodes the map shows

The registry returns one row per heartbeat, not per node (about 130 rows per node a
day), so the map asks for the 200 newest rows and collapses them to one entry per node;
`limit` is honoured up to at least 5000, so this is a window, not a count. Then:

- **Cap: 100 nodes placed** (`CAP` in `map.js`). It was 30. It exists so a registry
  that grew without limit cannot cause hundreds of lookups per visit; the count line
  says "N of M" whenever fewer than all M are shown. The 200-row window is the second
  ceiling: it covers every node only while the network is under roughly 150 nodes, so
  raise `limit` with `CAP`.
- **Browser cache.** Each node's location is kept in `localStorage`
  (`cdot-map-geo-v1`) for 7 days. A repeat visit places the whole map with no
  lookups. Entries for nodes the registry no longer lists, and expired entries, are
  dropped on every load. If storage is blocked or full the map looks everything up
  each time. It holds public node locations only - nothing about the visitor.
- **Rate-limit guard.** On a 429 from the location service the map waits 1.5 s and
  retries once; if it is still refused it stops asking and keeps what it has.
- **Count line.** "N of M nodes shown" until every node is placed, then "M nodes
  online". M is every node the registry lists, so a failed lookup is never silently
  counted as a smaller network.

## Forms

There are two, both handled by one inline script at the bottom of `index.astro`
that shares a `postJson()` helper. Both POST JSON to a Google Apps Script web app,
send no `Content-Type` header (Apps Script does not answer the preflight request
that header would trigger), time out after 15 seconds, and only report success if
the server explicitly said `ok: true`. Both forms carry `method="post"`, so if the
script ever failed to attach, an email address would be sent in the body rather
than appended to the URL.

### Contact form

The form POSTs to a Google Apps Script web app whose source is versioned at
`scripts/contact-form.gs`; that file's header comment carries the full setup and
redeploy procedure. It is a **separate deployment from c.Email's** identical-looking
form, with its own script and spreadsheet, so editing one cannot break the other.

**The address copied on every enquiry is not in this repo.** The repository is
public, so `CC_ADDRESS` is an Apps Script *script property* (Project Settings ->
Script properties), read at run time. Unset, no copy is sent - and the owner's
Inbox quietly stops receiving enquiries, because Gmail does not deliver a
sender's own group mail to their Inbox. `testEmail()` warns when it is missing.
Set it before deploying a new version of the script.

The `/exec` URL in `index.astro` is public by design - the script only appends
rows and has no `doGet`, so holding the URL grants no read access.

Two things that bite: any edit to the `.gs` needs *Deploy > Manage deployments >
new version* or the live endpoint keeps running the old code; and the mail scope
must be granted by running `testEmail` in the editor once, which a web request
cannot trigger itself. Skip it and enquiries save to the sheet while nobody is
notified.

### C-Layer node signup

A second Apps Script deployment, shared with cdot.app and c.email-website, so a
signup from any of the three lands in one sheet. Its source is not in this repo.
The signup handler began as a verbatim port from cdot.app and has since diverged
(it resets the button label on success, and uses `postJson()`); cdot.app still has
the old inline version. Port the changes there when it is next touched.

## Security headers

`public/_headers` sets the response headers on Cloudflare Pages: HSTS (use HTTPS
for a year), `X-Frame-Options: DENY` (no framing by other sites), a
`Permissions-Policy` switching off features the site never uses, a
`Content-Security-Policy`, and a one-year `immutable` cache on `/_astro/*` (those
filenames carry a content hash, so they can never go stale). The file's header
comment explains each one. **They only apply on Cloudflare** - `npm run dev` and
`npm run preview` do not read it.

**The Content-Security-Policy is generated, not written.** The page has inline
scripts (the mobile menu, the forms), and a strict policy can only allow those by
SHA-256 hash. `scripts/build-headers.mjs` runs after `astro build`, hashes each
inline script in the built HTML, and replaces the `__CSP__` placeholder in
`dist/_headers`. Edit an inline script and rebuild, and the policy follows; paste a
policy in by hand and the first edit silently blocks that script.

The same script **fails the build** if the page contains anything the policy
would block: an inline `style="..."` attribute, a `<style>` block, an inline
`onclick=`-style handler, or a `<script src>` from another origin. Use a class, a
CSS rule, or `addEventListener` instead. That is deliberate: a form that breaks
silently in production is much worse than a failed build.

**If the page's JavaScript starts talking to a new outside origin, add it to
`CONNECT_ORIGINS` in `build-headers.mjs`** or the browser will refuse the request.
Today that is `script.google.com` (the forms), `script.googleusercontent.com`
(where Google *redirects* the response - a redirect is checked at every hop, so
leaving it out would break every submission), and `map.c-layer.certonym.org`.

To check the headers on a deployed URL (a branch preview works):

```bash
curl -sI https://<preview-or-production-url>/ | grep -iE 'strict-transport|content-security|x-frame|permissions'
curl -sI https://<preview-or-production-url>/_astro/<any-hashed-file> | grep -i cache-control
```

## Automatic checks

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main` and
`astro-port`: `npm ci`, `npm run brand:check`, `npm run build`, a check that the
policy was actually written, `check:sync` (messaging) and `check:seo` (everything
around it), and an informational `npm audit` that reports but
never fails the job. It does not deploy. It is also what lets a Dependabot update
PR show a pass or fail before anyone merges it.

`.github/workflows/live-check.yml` runs weekly (and on demand) and asks the live
web instead: see "SEO and the relationships between our sites". Its failures mean
something out there broke - a dead link, a deploy that never went out - not that a
pull request is wrong.

## The Blog

**Wired, but switched off.** While `BLOG_LIVE_DEFAULT` in `src/data/blog.mjs` is
`false` the site has no blog page, no `/blog/` URL, no sitemap or `llms.txt` entry,
the build makes no request to Sanity, and the footer shows "Blog" as a "Coming
soon" label. The two templates live in `src/blog/` (not `src/pages/`) and
`astro.config.mjs` adds them as routes only when the switch is on, so nothing about
them reaches the build otherwise. `check:seo` enforces both states (rule 9).

**How it works** (the same design as cdot-app). Articles are written in a Sanity
Studio (`studio/`) and read from the Sanity API **at build time**: pages are plain
static HTML, no visitor's browser ever contacts Sanity, and no CORS origin is needed
for cdot.world. The dataset is public-read, so there is no token and no secret in the
repo. Images are downloaded at build time and re-served from `/_astro/`. Publishing
in Sanity does not change this repo, so a **webhook** triggers a rebuild (below). A
build that cannot reach Sanity, or gets zero articles, **fails on purpose** rather than
deploy an empty Blog and silently drop its URLs from the sitemap
(`ALLOW_EMPTY_CMS=1` overrides).

What switches on with it: `/blog/` and `/blog/<slug>/` (with `Article` + breadcrumb
JSON-LD, og:type article, a 1200x630 social image made from the cover), entries for
each in `sitemap.xml` (dated by last edit in Sanity) and `llms.txt`, and the footer
entry becomes a link.

**Going live checklist**
1. **Studio.** In `studio/`: put the project id in `sanity.config.js` and
   `sanity.cli.js`, `npm install`, `npm run dev` to try it, `npm run deploy` to
   publish it at `https://<studioHost>.sanity.studio`.
2. **Project id.** Put the same id in `SANITY_PROJECT_ID` in `src/data/blog.mjs`.
   (`check:seo` fails if the three differ.) The dataset must be public (the default).
3. **Content.** Publish at least one article. Drafts are never read; only
   **published** documents appear.
4. **Preview first (optional).** In Cloudflare Pages > Settings > Variables, add
   `BLOG_LIVE=1` to the **Preview** environment only. Preview deployments (any
   branch) then show the Blog while production does not.
5. **Webhook.** Cloudflare Pages > Settings > Builds > **Deploy hooks**: create one for
   the production branch and copy its URL. In Sanity (manage > API > Webhooks) add a
   webhook to that URL: trigger on create, update and delete, filter
   `_type == "article"`, method POST, no secret needed. Now publishing rebuilds the site
   (about a minute).
6. **Switch on.** Set `BLOG_LIVE_DEFAULT` to `true`, run `npm run build` and
   `npm run check:seo`, then merge to `main`.

**The article schema is the contract.** The site reads the fields in
`studio/schemaTypes/article.js` and renders only the body blocks defined there
(normal, h2, h3, bold, italic, links, lists, callout, image). A new field or block
needs a matching change in `src/lib/sanity.js` / `src/lib/portable-text.js`.

**Blog copy to confirm.** The listing's headline/subtitle ("News, updates and guides
from the team building the cDot network.") and meta description are placeholders in
`src/blog/index.astro`.

## Crawler policy

`public/robots.txt` allows every crawler, **including the ones that gather model
training data**. This is a public project site whose purpose is to be found and
built on, so nothing is withheld. It used to split retrieval from training
(allowing `OAI-SearchBot`, `Claude-SearchBot` and similar, but disallowing
`GPTBot`, `ClaudeBot`, `CCBot`, `Google-Extended`, `Applebot-Extended`,
`Meta-ExternalAgent` and `Bytespider`); that opt-out was removed on purpose.
`check:seo` fails if any named AI crawler is blocked again, so a re-added line is a
conscious change rather than an accident. Remember robots.txt is a request, not
enforcement, in either direction.

The file points at `/sitemap.xml`. A robots.txt only governs the host that serves
it, so it cannot be "linked" to the other sites': certonymity.com, c.email and
cdot.app each publish their own, and all of them now state the same allow-all
policy.

## External dependencies

The site is self-hosted apart from one first-party API call:

| Reference | What it is | Fetched at runtime? |
|---|---|---|
| `map.c-layer.certonym.org` | Live C-Layer node data for the network map (own infrastructure) | Yes — degrades to static copy on failure |
| `cdot.world` | Own canonical / `og:url` | No |
| `www.w3.org`, `schema.org` | XML namespace + JSON-LD `@context` identifiers | No — never requested |
| `script.google.com` | Contact-form and node-signup endpoints (two separate Apps Script deployments) | Yes — on submit only |
| `<project>.api.sanity.io` | Blog articles (Sanity) | **Build time only, and only once the Blog is on** - never from a visitor's browser |
| `cdn.sanity.io` | Blog article images | **Build time only, and only once the Blog is on** - downloaded and re-served from `/_astro/` |
| `cdot.app`, `c.email`, `certonymity.com` | Outbound links to the sibling product sites and the company site | No — links only |

No font CDN, no analytics, no tag manager, no third-party scripts or
stylesheets. Fonts are self-hosted via `@fontsource`, all three variable (one
file per subset for the whole weight axis): Geist for body, Host Grotesk for
display headings, and Geist Mono for figures and technical values.

## Known gaps

- **`og.png` is generated, not designed.** `npm run og` renders it from the logo
  and the current tagline in headless Chrome. It is deliberately plain - logo,
  tagline, strapline on the brand gradient. A designed replacement is welcome;
  keep it 1200x630 and the tags will pick it up (and set `tagline` in
  `brand/og.source.json` so `check:seo` knows what it says).
- **`sameAs` is minimal.** The Organization lists only its LinkedIn page. Add X /
  GitHub / community channels when they exist and are confirmed - a wrong `sameAs`
  can merge your entity with someone else's, which is worse than none. No sibling
  site belongs in it (see below); `check:seo` fails if one is added.
- **Map, mobile:** the node markers are 10x10px touch targets (WCAG 2.2 wants 24),
  all individually focusable; the 2048x1024 texture is decoded to ~8 MB on the
  device to produce a land/ocean mask that could ship pre-baked at a fraction of
  the size.
- **Map, backend:** a first visit makes one list call, then one geolocation lookup
  per node in sequence (about 40 today), because the registry returns no
  coordinates. See "How many nodes the map shows" - the browser cache
  and rate-limit guard mean repeat visits cost nothing and a refusing service is
  not hammered, but the first visit still pays. The real fix is server-side (return
  coordinates, or an aggregate endpoint).

## Structured data

`Layout.astro` emits a JSON-LD `@graph`: the `Organization` (Certonymity Ltd, with
its Companies House number, `sameAs` and a `contactPoint`), a `WebSite`, a `SoftwareApplication` for cDot, one
`SoftwareApplication` per chain linked to the parent by `isPartOf` / `hasPart`,
and a `WebPage` (omitted on the 404). Each chain carries its specifications as
`PropertyValue` entries with a numeric `value` and a `unitText`, so throughput and
finality figures are machine-comparable instead of buried in a prose
`description`, plus a `Status` (Live / Launching soon) so an answer engine does not
quote a chain's figures as if it were live.

The `WebPage` `dateModified` is the date of the last git commit touching `src/` or
`public/`, not the build time: a build stamp would claim the page changed on every
deploy. It falls back to the build time only where git is unavailable.

## One source of truth

The same messaging used to be written out by hand in several places and drifted
every time it moved: the tagline in `llms.txt`, a stale JSON-LD description, a
launch status that still read as live. It is now two layers.

**Facts are generated, from `src/data/network.mjs`.** Each chain's description,
launch status and specifications are written there once. The cards on the page,
the JSON-LD `SoftwareApplication` nodes (including each chain's `Status`), the
cDot node's "launching soon" clause, and the chain section of `/llms.txt` are all
built from it. To change a throughput figure or launch a chain, edit that one file
and rebuild. The page and the structured data come out identical to the
hand-written versions they replaced - that was checked byte for byte when it was
introduced.

**Prose is hand-written and checked.** The hero, the Mission copy, the tagline and
the use-case pills cannot be generated - they are copy. After a build,
`npm run check:sync` reads `dist/` and fails if they disagree: the tagline against
the title and og tags; the hero's first sentence against the meta description, the
JSON-LD and `llms.txt`; the H1 and every Mission sentence against `llms.txt` (and
the reverse, so a sentence deleted from the page cannot linger there); the pills
against the "Use cases" line; and the chains' status and specs across all of them.
It names what disagrees and which file to change. It runs in CI. It can say the
copy is *consistent*, never that it is *good*.

When it fails after you edit the page, the usual fix is to bring the same wording
into `src/pages/llms.txt.ts`. A sentence that belongs only in `llms.txt` (like the
"built by the team behind c.Email" line) goes in `LLMS_ONLY` in the script, with a
reason.

## SEO and the relationships between our sites

Four sites, one company:

| Site | What it is | In the graph as |
|---|---|---|
| certonymity.com | The company, Certonymity Ltd | the `Organization` (`@id` `https://certonymity.com/#organization`) |
| **cdot.world** (this) | The cDot **network**: concept, mission, foundation, SDKs, the C-Layer | `WebSite` + `SoftwareApplication` `#cdot` and one node per chain |
| cdot.app | The cDot **app**, the product built on the network. *Not live yet.* | `relatedLink` from our `WebPage`; its own graph says `isBasedOn` our `#cdot` |
| c.email | The company's first product, built on the cDot framework | named in `llms.txt` |
| docs.cdot.world | Documentation for node-runners and developers on the network | named in `llms.txt` (with its own `llms.txt` linked); the footer's Docs link |

They are different things, so none is `sameAs` another (`sameAs` means "is the
same entity" and a wrong one can merge entities that are not one). What ties them
together is **one Organization node with the same `@id` on every site** (the
company's own, as certonymity.com publishes it), `publisher`/`provider` pointing at
it, `relatedLink` between sites, and the relationships spelled out in prose in
`/llms.txt` ("How the cDot sites and Certonymity relate").

**`src/data/company.mjs` is the one place** the company's legal name, number,
registered office, email, LinkedIn, tagline and the sibling sites (with whether each
is live) are written. The footer, contact box, JSON-LD, `llms.txt` and the checks all
read it. To launch the app site, set `sites.app.live = true` there: `llms.txt` drops
"not yet released" and `check:live` starts treating `cdot.app` as a real link.

What updates itself: the sitemap (from the pages that exist, with `<lastmod>` from
the last content commit), the WebPage `dateModified`, the footer's copyright year,
`llms.txt`'s company and related-site sections, and the JSON-LD organisation. What is
checked rather than generated (`npm run check:seo`, in CI): robots.txt policy and
sitemap pointer; every indexable page in the sitemap and nothing noindex; title,
description, canonical, og/twitter tags and the 1200x630 image on every page; one
`<h1>`, no skipped heading levels, no duplicate ids, every `#anchor` resolving,
`rel=noopener` on new-tab links; JSON-LD ids unique with no dangling references;
the company facts everywhere they appear; and that the social image was made from
the current tagline (otherwise: `npm run og`).

**Email addresses are wrapped in `<!--email_off-->`.** Cloudflare's email
obfuscation otherwise rewrites a plain address to "[email protected]" for any
client without JavaScript, which includes most crawlers and AI agents, so the page
would have advertised no contact address to them. `check:seo` fails on any address
outside the wrapper.

**FAQ.** The questions and answers live in `src/data/faq.mjs`. The accordion, the
`FAQPage` structured data and the FAQ section of `/llms.txt` are all built from it,
and `check:seo` fails if the three differ or an answer is empty. Answers are small
HTML strings; `%EMAIL%` stands for the company address (shielded from Cloudflare's
obfuscation on the page, plain in the markup).

**Things outside this repo.** `certonymity.com` currently lists
`sameAs: https://cdot.world/#certonymity`, a node this site no longer defines (the
Organization is now the shared company `@id`), and describes the cDot *app* as being
at cdot.world; `check:live` reports both as warnings each week until they are
updated there. cdot.app's schema uses its own organisation `@id`
(`https://cdot.app/#certonymity`) and should adopt `ORG_ID` too.
