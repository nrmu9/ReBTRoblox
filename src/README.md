# src

Everything is imported as `@/<folder>/...`.

- `entries/`: the bundles' entry points only: `background`, `content`, `main` (the content script's
  features) and `inject` (the page world).
- `platform/`: extension plumbing the worlds share: `env`, typed `messages` and `messaging`,
  `extensionStorage` (typed keys), `localStorage` (our synchronous values, kept in extension storage,
  with their readers in `localValues` and the page world's share served by `pageValues`),
  `siteLocalStorage` (the little that stays in roblox.com's own localStorage), `netRules`, `rateLimit`,
  `everyMinute`, `sharedData`, `errorLog`, `pageInput` (checks what the page world sends) and
  `settings/` (the settings store, its declarations, migrations and sync).
- `dom/`: DOM helpers: `query`, typed `events`, the `watch/` engine, `html`, `elements`, `hydration`,
  `leave`, Angular templates, and our own events (`btrEvents`).
- `runtime/`: the feature runtime (`define`, `featureRuntime`, `install`, eager hooks, page scripts),
  page routing and lifecycle (`pages.json`, `page`), and who is signed in (`user`). See
  `runtime/README.md`.
- `api/`: requests to Roblox: the client, named `endpoints/` (one file per service, each with a
  checking `parse`), `pages` for cursor lists, `cache/`, `background` for the calls only the
  background can make, the write guard, and `helpers`, `batches`, `robloxResponses`.
- `ui/`: the UI kit, copied from Roblox Foundation: buttons, text inputs, dropdowns, dialogs, menus, toasts,
  pagers, and `motion` for their exits.
- `engine/`: the 3D and asset engine: `Avatar/`, `Parser/`, `Preview`, `Scene`, `Explorer`,
  `AssetCache`, `Constants`, loaded on demand through `loadFeature`.
- `pageWorld/`: code that runs in the page's own world, built into `inject.js`: React and Angular
  hooks, and each area's function table, merged in `functions.ts`.
- `features/`: every feature, one folder per area, each with its `settings.ts` (defaults) and
  `settingsText.ts` (what the settings panel shows). `index.ts` lists the site-wide features,
  `pageGroups.ts` and `pages/` each page's, `settings.ts` every area's settings and
  `settingsText.ts` their panel text, which only the panel loads.
- `util/`: small helpers: dates, `clock`, `delay`, `deferred`, and `index.ts` (formatting, hashing).
- `dev/`: dev builds only: the bridge, startup marks (`perf`) and lookup counters (`health`).

Stylesheets stay in the top level `css/`, one per page as `runtime/pages.json` lists them, because the
manifest adds them by page, not by feature area.
