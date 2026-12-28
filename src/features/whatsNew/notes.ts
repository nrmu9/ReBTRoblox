import type { Release } from "@/features/whatsNew/whatsNewMajor"

// Newest first. A release with nothing worth telling has no notes and shows no card.

export const NOTES: Release[] = [
	{ version: "5.4.8", notes: [] },
	{ version: "5.4.7", notes: [] },
	{ version: "5.4.5", notes: [] },
	{
		version: "5.4.1",
		notes: [
			{
				title: "Faster 3D previews",
				text: "3D avatars on item pages load much faster. Most are ready by the time the page opens.",
				page: "itemdetails",
			},
			{
				title: "Faster outfits",
				text: "The outfits list opens right away. Outfits load much faster when you click them.",
				page: "profile",
			},
			{
				title: "Activity",
				text: "The activity window opens faster. Exports and imports now have a progress bar and don't freeze the page. Clear All Activity now has a 10 second countdown so you can't delete everything by accident.",
				page: "activity",
			},
			{
				title: "Fixes",
				text: "Live stats work like they did in 5.3.0 again. Some items that didn't show in 3D now do. Outfit pictures that didn't load now get another try. Eyebrows and eyelashes don't count toward the accessory limit anymore. Clearing a lot of old activity no longer stops halfway in Chrome. The Bookmark button isn't cut off anymore. Rayward's badges stay on friend requests.",
			},
		],
	},
	{
		version: "5.4.0",
		notes: [
			{
				title: "Roblox's new chat window",
				text: "You can now search messages and minimize the chat in Roblox's new chat window. Turn on Classic Chat Windows if you want the old separate windows back.",
				page: "general",
			},
			{
				title: "Friend requests",
				text: "Requests are now sorted by the exact time they were sent. They are split into pages. You can use the first page while the rest still loads.",
				page: "profile",
			},
			{
				title: "Servers",
				text: "Servers now show their ping and region by default. Filters keep searching until the page is full. You can see how far the search is and stop it.",
				page: "gamedetails",
			},
			{
				title: "Rename menu items",
				text: "You can give items in the top bar and sidebar your own names. Click the pencil next to an item in the settings. Clear the name to undo it.",
				page: "navigation",
			},
			{
				title: "Game card buttons",
				text: "Pick which buttons show when you hover over a game. You can also change their order.",
				page: "general",
			},
			{
				title: "Robux stays up to date",
				text: "Your balance updates when you come back to a tab. You don't have to reload the page before buying something.",
				page: "general",
			},
			{
				title: "ID verification",
				text: "People with Roblox's Verified Badge now show as ID verified. Roblox only gives that badge to people who verified their ID.",
				page: "profile",
			},
			{
				title: "Fixes",
				text: "You can download old versions of your places from the Creator Hub again. The extra links in the Creator Hub menus are back. The error log no longer fills up with connection problems. The settings window no longer looks broken on game pages.",
			},
		],
	},
	{
		version: "5.3.0",
		notes: [
			{
				title: "Hidden profile details",
				text: "Roblox now lets people hide their bio, past usernames and friend list. ReBTRoblox saves them for people you watch and your friends, and shows the saved copy once they're hidden. Past usernames are saved when a friend renames. Watched people's Changes note when they hide their friend list. Choose whose to keep in Activity. The Privacy menu in the top bar now has these three settings for your own profile.",
				page: "activity",
			},
			{
				title: "Fixes",
				text: "Watched people's bios are no longer logged as cleared after Roblox moved them. Those entries go away at the next check. Backups now include saved details. The People tab updates right after you stop watching someone. Open chats no longer fall behind the chat list when Roblox misses a new message.",
			},
		],
	},
	{
		version: "5.2.0",
		notes: [
			{
				title: "Streamer Mode",
				text: "Hides your Robux, email, phone, birthday, account location and sign-in locations behind a placeholder bar.",
				page: "general",
			},
			{
				title: "Friend labels",
				text: "Give people your own colored labels. Sort or filter friends lists by status, name, last seen or label.",
				page: "profile",
			},
			{
				title: "Hiding",
				text: "Hide games, items, creators and keywords from Home, Charts, search and the Marketplace.",
				page: "general",
			},
			{
				title: "Bookmarks",
				text: "Keep several named bookmark lists, each with its own row on Home.",
				page: "home",
			},
			{
				title: "Inventory and badges",
				text: "Sort inventories and favorites by date or name, and see when you got each item. Profiles show when each badge was earned. Badge pages show how many won it yesterday and how rare it is. Compare a game's badges with anyone by username.",
				page: "inventory",
			},
			{
				title: "Blocked pictures",
				text: "Avatars and outfits Roblox won't show are drawn from what they wear, in pictures and in the profile's 3D view, marked Rebuilt. Pictures Roblox gave up on keep loading.",
			},
			{
				title: "Activity",
				text: "Watched people are logged at every check, offline too. Each check shows on that day's bar, and long offline spells fold into one row.",
				page: "activity",
			},
			{
				title: "Navigation",
				text: "Press / anywhere to search. Choose which tab Inventory, Friends and Messages open on, and hide the unread counts. Profile tabs show the username next to the display name.",
				page: "navigation",
			},
			{
				title: "Item previews",
				text: "Lighting and colors match Roblox's own.",
				page: "itemdetails",
			},
			{
				title: "Fixes",
				text: "Features show up after moving between Roblox's newer pages without a reload, such as into the avatar editor, and on the Creator Hub's newest pages. Robux to cash uses your language's number format. The game page's ... menu stays inside the window. Roblox's header keeps its look when another extension breaks it. In Firefox, two tabs no longer run the same scan at once.",
			},
		],
	},
	{
		version: "5.1.2",
		notes: [
			{
				title: "Activity",
				text: "When a friends list is hidden, changes in the friend count are still logged, and a hidden list no longer looks like everyone left. Closing settings opened from Activity takes you back to the same tab.",
			},
			{
				title: "Links",
				text: "Links to people, groups, games and items you've seen before show their name and icon at once, and pick up a rename later on.",
			},
			{
				title: "Fixes",
				text: "New friend requests no longer show as sent hours ago.",
			},
		],
	},
	{
		version: "5.1.0",
		notes: [
			{
				title: "Explorer",
				text: "It looks like Studio now, icons included. Right-click a row to copy its path or open its whole branch. Ctrl+F jumps to the filter, which understands Studio's is: and classname: too. Scripts have a copy button.",
				page: "itemdetails",
			},
			{
				title: "Item previews",
				text: "The viewer's buttons and menus match Roblox's colors. Animations work by keyboard and touch, and emotes sit in Roblox's own menu.",
				page: "itemdetails",
			},
			{
				title: "Profiles and outfits",
				text: "Hover a join date for the exact time. Outfits load a page at a time. With a private inventory or no saved outfits, you see the avatar worn now.",
				page: "profile",
			},
			{
				title: "Faster",
				text: "Activity lists show up at once. Profile experiences and outfit pictures load sooner.",
			},
			{
				title: "Fixes",
				text: "Buying from the shopping cart shows the item owned without a reload. Quick search finds exact usernames, with or without an @. The transactions scan stays under Roblox's limit. Works alongside RoSeal.",
			},
		],
	},
	{
		version: "5.0.0",
		headline: "The biggest update yet. Here's what's new.",
		notes: [
			{
				section: "people",
				title: "Instant Join",
				text: "Join someone's server the moment they're in a game, often faster than a normal join. Wait for any game, or pick one, like the one they're playing now. It's the Instant Join button with a lightning bolt on their profile.",
				page: "profile",
				spotlight: "instantJoin",
			},
			{
				section: "people",
				title: "More about people",
				text: "Profiles show if someone follows you, mutual friends with a Mutuals tab, how you became friends, and whether they're age checked or ID verified.",
				page: "profile",
			},
			{
				section: "people",
				title: "Hidden experiences",
				text: "See the games someone or a community made that aren't public, when their inventory is visible.",
				page: "profile",
			},
			{
				section: "people",
				title: "Friend requests",
				text: "Every request shows when it was sent and where from. Filter and sort them by mutual friends, account age, origin or verified badge.",
				page: "profile",
				spotlight: "requests",
			},
			{
				section: "people",
				title: "Pinned friends and notes",
				text: "Pin friends so they always come first, and keep private notes on any profile. Both are in the ... menu on a profile, and notes stay on your device.",
				page: "profile",
			},
			{
				section: "people",
				title: "Unfriend alerts",
				text: "Find out when you lose a friend, and who it was.",
				page: "activity",
			},
			{
				section: "people",
				title: "What they're playing",
				text: "See the exact place someone is in, like a game's trading hub, and the game you play together most.",
				page: "profile",
			},
			{
				section: "people",
				title: "Avatars and outfits",
				text: "Currently Wearing is grouped by kind. Download anyone's avatar as a picture and look through their saved outfits from the ... menu.",
				page: "profile",
			},
			{
				section: "people",
				title: "Communities",
				text: "Profiles show each community role and can sort and filter them. Community pages show when they were made and their total visits, and your list has a Pending tab.",
				page: "groups",
			},
			{
				section: "people",
				title: "Banned profiles",
				text: "See what's still public about a banned account instead of an error page.",
				page: "profile",
			},
			{
				section: "people",
				title: "Clean up in bulk",
				text: "Unfriend, leave communities or unblock people several at a time. Nothing happens until you confirm the list.",
				page: "profile",
				spotlight: "bulk",
			},
			{
				section: "games",
				title: "Play in a region",
				text: "Pick a region next to Play, and ReBTRoblox finds a server there with room.",
				page: "gamedetails",
			},
			{
				section: "games",
				title: "Better server list",
				text: "Every server shows its region, uptime, version and performance. Filter by uptime or version, pin your private servers, and see what you're joining before the game opens.",
				page: "gamedetails",
				spotlight: "servers",
			},
			{
				section: "games",
				title: "Quick Play and bookmarks",
				text: "Hover any game to play it right away or join one of your private servers. Bookmark games and find them in their own row on Home.",
				page: "general",
			},
			{
				section: "games",
				title: "Game pages",
				text: "Developer products in the Store tab, a Subplaces tab, the place version, badge sorting, and pages for private and moderated games.",
				page: "gamedetails",
			},
			{
				section: "games",
				title: "Store sales and events",
				text: "Sale prices in the Store tab with For sale and Discounted filters, exact created and updated times, and past events with how many went.",
				page: "gamedetails",
			},
			{
				section: "games",
				title: "A truer Continue row",
				text: "The Continue row on Home lists games by when you last played them, and sorts itself again when you come back from a game.",
				page: "home",
			},
			{
				section: "games",
				title: "Your private servers",
				text: "Copy or make a new link and switch Friends allowed right from the server list, or hide other people's servers.",
				page: "gamedetails",
			},
			{
				section: "site",
				title: "Rich links",
				text: "Roblox links in descriptions show the game, person, community or item they point to, with its icon.",
				page: "general",
			},
			{
				section: "site",
				title: "Fewer Plus ads",
				text: "Hides the Roblox Plus offers in the sidebar, on the Robux page and on private servers. Nothing changes if you have Plus.",
				page: "general",
			},
			{
				section: "site",
				title: "Passkeys in the Creator Hub",
				text: "In Firefox, a passkey saved in Bitwarden or another password manager now passes the Creator Hub's 2-step verification. You confirm it in a small roblox.com window.",
				page: "create",
			},
			{
				section: "search",
				title: "Quick search",
				text: "Friends, games and items show up as you type in the search bar, and your recent searches are one click away.",
				page: "general",
			},
			{
				section: "robux",
				title: "No more reloading",
				text: "Buying a pass or an item updates the page in place: your Robux go down and it shows as owned, without the page reloading.",
				page: "itemdetails",
			},
			{
				section: "robux",
				title: "Balance after purchase",
				text: "Buy dialogs show how many Robux you'll have left.",
				page: "catalog",
			},
			{
				section: "robux",
				title: "Total spent",
				text: "See everything you've spent, in Robux and money, with a breakdown by month, creator and experience on the Transactions page, and what you've spent in each game on its page.",
				page: "transactions",
			},
			{
				section: "robux",
				title: "Send Robux",
				text: "Roblox Plus members can send Robux right from someone's profile.",
				page: "general",
			},
			{
				section: "robux",
				title: "Total earned",
				text: "See what you've earned from sales and payouts, with a Revenue breakdown, and when pending Robux become available.",
				page: "transactions",
			},
			{
				section: "robux",
				title: "Insights",
				text: "A new tab on the Transactions page charts your balance, what you spend every month and every day, and where your Robux came from and went. It also shows which experiences you were into when, a zoomable map of what you bought, your top games, creators and items, and when you buy most.",
				page: "transactions",
				spotlight: "insights",
			},
			{
				section: "items",
				title: "Item details",
				text: "Item pages show which bundle an item is part of, its last price when off sale, when you got it and last wore it, and which friends own it.",
				page: "itemdetails",
			},
			{
				section: "items",
				title: "Hidden items",
				text: "Moderated and hidden items open on their own page instead of sending you back to the Marketplace.",
				page: "itemdetails",
			},
			{
				section: "items",
				title: "Avatar editor search",
				text: "Search everything you own, and filter by type, creator or limiteds. Your avatar stays in view while you scroll.",
				page: "avatar",
			},
			{
				section: "items",
				title: "Outfits in 3D",
				text: "Open anyone's saved outfit to turn and zoom it in 3D. Outfits whose picture Roblox removed get one rebuilt to look like Roblox's own, and full names show under each.",
				page: "profile",
			},
			{
				section: "items",
				title: "Better previews",
				text: "Dynamic heads show their mood and move their face in emotes, eyebrows and eyelashes included. Gear is held in hand with its decals and materials, layered clothing like kimonos and cloaks moves with the avatar, and glowing textures, fire and sparkles show properly. Previews also retry by themselves when Roblox is slow instead of staying blank.",
				page: "itemdetails",
			},
			{
				section: "activity",
				title: "Checking speed",
				text: "Choose how often people, games and communities are checked, for everyone or each one on its own, with a clear warning when it's a lot.",
				page: "activity",
			},
			{
				section: "activity",
				title: "A bigger panel",
				text: "The Activity panel is bigger, groups bursts like 150 new followers into one line, and every log can be searched.",
				page: "activity",
			},
			{
				section: "privacy",
				title: "Privacy menu",
				text: "A shield in the top bar changes who can see you online, join you, invite you and see your inventory, in one click.",
				page: "general",
			},
			{
				section: "privacy",
				title: "Kept to yourself",
				text: "The people you watch, your pinned friends and your notes are kept away from Roblox's pages.",
			},
		],
	},
	{
		version: "4.7.4",
		notes: [
			{
				title: "New avatar editor",
				text: "Roblox is moving some accounts to a new avatar editor. Adjust, Advanced, full range body colors and Skip R6 Warning all work there now.",
			},
			{
				title: "Smoother in Firefox",
				text: "Opening and closing the settings and Activity no longer stutters.",
			},
			{
				title: "Activity",
				text: "Closing someone you opened from the panel takes you back to the panel.",
			},
			{
				title: "Communities",
				text: "Events stay in their usual place, and there's a new More button next to the member count. Exact member counts show right away, without the rounded number flashing first.",
				page: "groups",
			},
			{
				title: "Fixes",
				text: "Private inventories show a short note on profiles. Game page dates work in every language. Moved and resized accessories sit right in previews.",
			},
		],
	},
	{
		version: "4.7.3",
		notes: [
			{
				title: "Activity links",
				text: "Names in Activity now link to their profile, game or community.",
			},
			{
				title: "Fixes",
				text: "Newer accessories and layered clothing show up in item previews again. The explorer links their meshes and textures too. Big numbers fit in the Activity filters now.",
			},
		],
	},
	{
		version: "4.7.0",
		notes: [
			{
				title: "Reorder Home",
				text: "Put Home's rows in whatever order you want.",
				page: "home",
			},
			{
				title: "Adjust accessories",
				text: "Accessory adjusting is back. Click Adjust under your avatar in the editor.",
			},
			{
				title: "Robux to cash",
				text: "Updated for Roblox's new Robux prices, and you can set your own rate now.",
				page: "general",
			},
			{
				title: "Full friends lists",
				text: "Friend counts turn red at 1,000, Roblox's limit.",
			},
			{
				title: "Fixes",
				text: "The messages page, Keep Sidebar Open and inventory removing all work properly again, plus a few smaller fixes.",
			},
		],
	},
	{
		version: "4.6.4",
		notes: [
			{
				title: "Old profile header",
				text: "Want the old header back too? Turn on Classic Header in the Profile settings.",
				page: "profile",
			},
			{
				title: "Previous usernames",
				text: "Old usernames are back on profiles. Hover the clock under someone's description to see them.",
			},
			{
				title: "Chat",
				text: "Having a bunch of Roblox tabs open shouldn't break chat anymore.",
			},
			{
				title: "Fixes",
				text: "Friend request and message counts show up in the top bar again.",
			},
		],
	},
	{
		version: "4.6.0",
		notes: [
			{
				title: "Old profile layout",
				text: "The avatar is back inside About like on the old profile, instead of the big banner across the top. It's on by default. If you like the banner better, turn off Classic Layout in the Profile settings.",
				page: "profile",
			},
			{
				title: "Fixes",
				text: "Games someone added to their profile, like ones from a community, were missing. They show first now, followed by the rest of that person's public games. Some games came up as a blank row, which is fixed too. If Roblox can't load someone's 3D avatar, you get their normal picture instead of an empty box. Roblox Plus no longer shows up twice in the navigation settings on accounts without Plus. The WebSocket errors in Chrome's console are gone, and so is the Brave warning.",
			},
		],
	},
	{
		version: "4.5.0",
		notes: [
			{
				title: "Activity panel",
				text: "There's a new panel with everything ReBTRoblox has recorded in one place: what changed lately, the people you watch, the games and communities you track, and a You tab with your own friends, followers, requests and playtime. Anything in it can be checked right away with Check now. Open it from the menu at the top right, or add a sidebar link under Navigation, and start watching someone from the ... menu on their profile.",
			},
			{
				title: "Charts",
				text: "Activity charts can be zoomed by dragging across them, switched to a per-day view, and saved as a CSV. They also mark game updates and community shouts. Tracked games now keep favorites and likes too, and a person's stats show how long they're online each day and when they're usually on.",
			},
			{
				title: "Live game pages",
				text: "The player count, visits and likes on a game page update while you're looking at it. The page also shows how long you've played the game and which servers you were in recently.",
			},
			{
				title: "Chat search",
				text: "Chats have a search button. It goes through the whole conversation, and clicking a result scrolls back to that message.",
			},
			{
				title: "Your own layout",
				text: "Drag top bar and sidebar items to reorder them, and hide the ones you don't use, Roblox's featured game included. Home can hide its banner and the friends row. It's all under Navigation and Home in the settings.",
			},
			{
				title: "Unfriend and unfollow from your lists",
				text: "Every entry in your friends, following and communities lists has a ... button to unfriend, unfollow or leave without opening the page. It asks before doing anything.",
			},
			{
				title: "Avatar previews",
				text: "Item previews show particles, fire, sparkles and lights, and they load faster.",
			},
			{
				title: "Settings sync",
				text: "Your settings sync through your Firefox or Chrome account, so they carry over to your other computers and come back after a reinstall. There's also a backup that saves your settings and recorded activity to a file.",
				page: "backup",
			},
			{
				title: "Fixes",
				text: "Chats that only showed the latest message, or got stuck sending, load properly. The friend log says who ended a friend request or friendship. Server sorts like Best latency work with the paged server list, weekday names are fixed, and profiles of people who blocked you load and tell you so. When Roblox rate limits ReBTRoblox, it waits the limit out instead of retrying right away. Item previews and community pages work properly on Chrome.",
			},
		],
	},
]
