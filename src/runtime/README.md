# Feature runtime

A feature says when it applies and what it does; the runtime starts it, stops it, and keeps one
failure from stopping the rest. It replaced the hand wiring of the old `src/pages/*.ts` (`if (SETTINGS.get(...))`
plus an `AbortController`, an `onPageLoad` and an `onPageReset` per feature).

## Writing one

Define it next to its code and add it to a list (each list's order is the start order):

- site-wide features (`"www"`, `"create"`) to `SITE_FEATURES` in `src/features/index.ts`, which is in
  `main.js`, the script every tab runs;
- a page's features to that page's list in its group, `src/features/pages/<group>.ts` (the list is named
  after the page, and typed so it only takes that page's features). `src/features/pageGroups.ts` says which
  group each page is in. A new page or group goes there too.

```ts
import { defineFeature } from "@/runtime/define"

export const instantJoinFeature = defineFeature({
	id: "instantJoin", // unique; shown in the error log as "[instantJoin] ..."
	settings: "profile.instantJoin", // one path or a list; every one must be on
	pages: "profile", // page ids from src/runtime/pages.json, or "www" / "create" for site-wide
	async run({ params, signal }) {
		const userId = Number(params[0]) // the page's route captures
		const own = await loggedInUserPromise

		if (isId(userId) && own !== userId && !signal.aborted) {
			initInstantJoin(userId, signal)
		}
	},
})
```

`run(ctx)` may be sync or async. `ctx` has:

- `signal`: aborted when the page resets (Roblox swaps `#content`, which includes going to another
  profile or game), or when an enabling setting turns off. Pass it to everything you start, or use
  the helpers below, which already do.
- `watch(selector, fn, { once, root })`, `waitFor(selector, { root, timeout })` (null on abort or
  timeout) and `observe(target, options, fn)`: `src/dom/watch`, stopped with the signal. The element
  type follows the selector's tag (`"img.x"` gives an `HTMLImageElement`), or name it: `watch<HTMLElement>(...)`.
- `on(target, type, fn, options)`: `addEventListener`, removed with the signal.
- `onSettingChange(path, fn)`: for secondary settings the feature reads itself.
- `settings.get(path)`, `settings.isOn(path)`.
- `log.error(...)` (goes to the error log with the feature id) and `log.warn(...)`.
- `id`, `pageName`, `params` (always `[]` for site-wide features).

Errors thrown by `run`, a rejected `run` promise, and errors inside `watch`/`observe`/`on`/`onSettingChange`
handlers are caught and logged as `[id] message`. A rejection caused by the feature's own abort
(`AbortError`, or `waitFor`'s "aborted") is not an error.

## Lifecycle

- Page features start on every page load of a listed page, once the page's code is in (see below:
  a moment after old style `pageInit` and `onPageLoad` functions), and are aborted on the next reset.
- Site-wide features (`"www"` or `"create"`) start once per document and run until their setting
  turns off.
- Settings are live: turning an enabling setting off aborts the feature; turning it on starts it
  if its page is open. A feature that cannot undo itself sets `live: false`, so a change waits for
  the next page load.
- "On" means not `false` and not `"none"`, the same rule the page world's gates use.

## Where the code runs

`dev/build.js` builds each page group as `js/pages/<group>.js`, which the manifest adds at
`document_start` to that group's pages, next to their stylesheets; `main.js` holds only the
site-wide code. A page script registers its code rather than running it, and `main.js` runs it once,
the first time one of its pages opens (`src/runtime/pageScripts.ts`). A page reached without a
reload, which the manifest didn't add the script to, imports the same file. Page code that more than
one script uses goes into `main.js`, so there is only ever one copy of it (`--report` marks it).

Scripts run in the top frame only, except on `FRAME_PAGES` (the inventory, which the profile embeds).
`main.js` and `inject.js` have size budgets: a release build fails past them, a dev build warns.
`node dev/build.js --report` lists what each script holds.

## Page world

`page: { name: "fixChatMessages" }` calls that `src/pageWorld` function (it must take no
arguments) before `run`, each time the feature starts; the page world installs it only the first
time. A feature can have just `page` and no `run`.

`eager: true` means the page world installs the hook at `document_start`, before the content script
and its feature lists exist, from `EAGER_HOOKS` in `src/pageWorld/eagerHooks.ts`. That list is
the only place an eager hook's settings are written: the feature takes them from there and can't
declare its own, so the two can't disagree. A dev build still checks (`eagerHookProblems`).

## Still old style

`pageInit`, `onPageLoad` and `onPageReset` keep working and run alongside this. Move a feature over
when you touch it: delete its wiring in the page file and add it to a list.
