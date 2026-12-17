<a href="https://addons.mozilla.org/en-US/firefox/addon/rebtroblox/"><img src="https://img.shields.io/amo/v/rebtroblox?label=Add%20to%20Firefox&logo=firefoxbrowser&logoColor=white&labelColor=FF7139&color=FF7139&style=for-the-badge" alt="Add to Firefox"></a>
<a href="https://chromewebstore.google.com/detail/rebtroblox-continuing-the/dplimibgmlomamaljcclnjgcolbijcad"><img src="https://img.shields.io/chrome-web-store/v/dplimibgmlomamaljcclnjgcolbijcad?label=Add%20to%20Chrome&logo=googlechrome&logoColor=white&labelColor=4285F4&color=4285F4&style=for-the-badge" alt="Add to Chrome"></a>
<a href="https://github.com/nrmu9/ReBTRoblox/releases/latest"><img src="https://img.shields.io/github/v/release/nrmu9/ReBTRoblox?label=Download&logo=github&logoColor=white&labelColor=57606A&color=57606A&style=for-the-badge" alt="Download the latest release"></a>

# ReBTRoblox

A browser extension that adds features to the Roblox website. You get 3D item
and outfit previews, a server list with regions and filters, Instant Join,
insights into your Robux, more on every profile, and a lot more.

ReBTRoblox started as a fork of [BTRoblox](https://github.com/AntiBoomz/BTRoblox)
and has since been almost entirely rewritten. BTRoblox is barely maintained now.
Most of its features have broken as Roblox changed the site, and its settings
don't even open anymore.

## Install

- **Firefox:** [addons.mozilla.org](https://addons.mozilla.org/en-US/firefox/addon/rebtroblox/)
- **Chrome and other Chromium browsers:** [Chrome Web Store](https://chromewebstore.google.com/detail/rebtroblox-continuing-the/dplimibgmlomamaljcclnjgcolbijcad)

To change settings, click the ReBTRoblox button in your browser's toolbar, or
open the gear menu in Roblox's top bar and click **BTR Settings**. You can turn
every feature on or off.

## Features

**Items and avatars**

- 3D previews on item pages and when you hover items. They show your avatar in
  R6 or R15. Dynamic heads show their mood, and eyebrows and eyelashes move with
  the face. Gear is held in hand, layered clothing moves with the body, and
  fire, sparkles and other effects show too
- Look through anyone's saved outfits in 3D, with full names under each
- Avatars and outfits Roblox won't show a picture of are drawn from what they
  wear, in pictures and in the profile's 3D view
- An explorer to look inside an item's model, and downloads that keep the item's
  name
- Item pages show which bundle an item is in, its last price when off-sale, when
  you got it and last wore it, and which friends own it
- Pages for moderated and hidden items instead of a redirect
- Sort inventories and favorites by date or name, and see when you got each
  item
- Search everything you own in the avatar editor, and filter by type, creator
  or limiteds
- Wear as many accessories as you like, move and resize them, and pick any body
  color

**Profiles and people**

- Instant Join: get into someone's server the moment they're in a game, often
  faster than a normal join
- See if someone follows you, your mutual friends, how you became friends, and
  whether they're age checked or ID verified
- Pin friends so they come first, and keep private notes on any profile
- Give people your own colored labels, and sort or filter friends lists by
  status, name, last seen or label
- The exact place someone is in, like a game's trading hub, and the game you
  play together most
- Hidden experiences on profiles and communities when the inventory is visible
- Each community role on a profile, with sorting and filters, and your mutual
  communities first
- Friend requests show when and where they came from, with filters and sorting
- Find out when someone unfriends you
- What's still public about a banned account, instead of an error page
- Last seen online and a timeline of when someone was on and what they played.
  People you watch are checked even while offline, and their friend, follower
  and profile changes are logged too
- Badges on profiles show when they were earned
- Download anyone's avatar as a picture

**Games and servers**

- A server list that shows each server's region, uptime, version and
  performance. It has filters, pages and a button to join the smallest server
- Pick a region next to Play and join a server there
- Play any game straight from its card, and choose which buttons cards show.
  Bookmark games into lists, and each list gets its own row on Home
- Exact visits and likes that update live, your playtime and recent servers
- Developer products in the Store tab, sale prices, subplaces, the place
  version, badge sorting, and pages for private and moderated games
- Badge pages show how many won it yesterday and how rare it is. Compare a
  game's badges with anyone's by username
- Copy or renew your private server links and switch Friends allowed from the
  server list
- A Continue row sorted by when you last played each game
- Roblox links in descriptions show the game, person, community or item they
  point to

**Robux**

- Everything you've spent and earned, broken down by month, creator and
  experience. Each game's page shows what you've spent in it
- Insights: charts of your balance, each month and each day. See where your
  Robux came from and went, a map of what you bought, your top games, creators
  and items, and which communities paid you. Drag across a chart to look at any
  period
- When pending Robux become available
- Robux prices in real money, using Roblox's rate or your own
- Your balance after a purchase, and pages that update after you buy instead of
  reloading
- A balance that stays up to date when you buy or spend Robux in another tab
- Send Robux from someone's profile, with Roblox Plus
- Fewer Roblox Plus ads

**Everything else**

- Quick search: friends, games and items as you type, and your recent searches.
  Press / anywhere to start
- A privacy menu in the top bar for who can see you online, join you, invite you
  and see your inventory
- Streamer Mode hides your Robux, email, phone, birthday and sign-in locations
- Hide games, items, creators and keywords from Home, Charts, search and the
  Marketplace
- An activity panel with searchable logs of the people, games and communities
  you watch
- Unfriend, leave communities or unblock people several at a time
- Chat search, fixes for missing messages, and mark all messages as read
- Reorder and hide rows on Home, and reorder, hide and rename what's in the top
  bar and sidebar. Choose which tab Inventory, Friends and Messages open on, and
  hide the unread counts
- Copy IDs from the right-click menu
- In Firefox, passkeys work in the Creator Hub's 2-step verification
- A payouts tab on community pages, and downloads of old versions of your places
  and assets
- Settings sync through your browser account, and backups to a file

## Privacy

ReBTRoblox doesn't collect any data. See [PRIVACY.md](PRIVACY.md).

## Reporting bugs

[Open an issue](https://github.com/nrmu9/ReBTRoblox/issues/new/choose) and fill
in the form. If you saw errors, go to **Experiments** in the settings and click
**Report on GitHub** under Recent Errors. It opens the form with your version
and browser already filled in.

## Building

You need [Node](https://nodejs.org). The version is in
[.node-version](.node-version).

```sh
npm ci
npm run build                     # Firefox build in dist/
npm run build -- --target=chrome  # Chrome build in dist/
npm run watch                     # rebuilds when files change
```

In Firefox, load `dist/` at `about:debugging`. In Chrome, turn on Developer mode
at `chrome://extensions` and load `dist/` as an unpacked extension.

Before you send a change, run `npm run lint`, `npm run typecheck` and
`npm run test:unit`.

Release builds are reproducible. Check out a release tag and run
`npm ci && npm run package`. You get the same files as the release, and you can
compare them with its `SHA256SUMS`.

Each release also has an `-unsigned.xpi`. It's the Firefox build without
Mozilla's signature, for Nightly and Developer Edition. Normal Firefox only
installs the signed version from the add-on site.

## Credits

[AntiBoomz](https://github.com/AntiBoomz) made BTRoblox, the extension this one
grew out of. Parts of the 3D engine and some of the styles still come from it,
and so do the [Roblox API notes](docs/roblox-apis.md).
