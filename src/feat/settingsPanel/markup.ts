import { html } from "@/core/html"

// Row paths are relative to the page path; `require` names a setting, `!` inverting it.
export const settingsMarkup = () =>
	html` <div class="btr-settings-modal">
		<div class="btr-settings" role="dialog" aria-modal="true" aria-label="ReBTRoblox settings">
			<aside class="btr-settings-sidebar">
				<div class="btr-settings-brand">
					<span class="btr-settings-brand-title">ReBTRoblox</span>
					<button type="button" class="btr-settings-brand-version" title="What's new">
						v${chrome.runtime.getManifest().version}
					</button>
					<a
						class="btr-settings-brand-link"
						href="https://www.roblox.com/users/864843843/profile"
						target="_blank"
						rel="noopener"
						title="Made by pwu_p"
						aria-label="Made by pwu_p, on Roblox"
					>
						<span class="icon icon-filled-tilt" aria-hidden="true"></span>
					</a>
				</div>
				<label class="btr-settings-search">
					<span class="icon icon-regular-magnifying-glass" aria-hidden="true"></span>
					<input
						type="search"
						placeholder="Search settings"
						spellcheck="false"
						autocomplete="off"
					/>
					<button
						type="button"
						class="btr-settings-search-clear"
						aria-label="Clear search"
						title="Clear search"
						hidden
					>
						<span class="icon icon-regular-x" aria-hidden="true"></span>
					</button>
				</label>
				<nav class="btr-settings-tabs" role="tablist" aria-orientation="vertical"></nav>
			</aside>

			<div class="btr-settings-main">
				<header class="btr-settings-header">
					<h2 class="btr-settings-title"></h2>
					<button
						type="button"
						class="btr-settings-icon-button btr-settings-toggle"
						aria-label="Close"
						title="Close"
					>
						<span class="icon icon-regular-x" aria-hidden="true"></span>
					</button>
				</header>

				<div class="btr-settings-body">
					<page name="general" label="General" icon="gear" path="general">
						<toggle
							label="Hide Sponsored Experiences"
							path="hideSponsored"
							desc="Hides sponsored games"
						></toggle>
						<toggle
							label="Hide Disliked Games"
							path="home.hideDisliked"
							desc="Hides games you disliked from Home, Charts and search. It picks up your dislikes as you vote on games"
						></toggle>
						<toggle
							label="Quick Search"
							path="fastSearch"
							desc="Shows matching friends and users as you type in search"
						></toggle>
						<toggle
							label="Search Experiences"
							path="fastSearchGames"
							require="fastSearch"
							desc="Also shows the top experiences for what you type"
						></toggle>
						<toggle
							label="Search Marketplace"
							path="fastSearchItems"
							require="fastSearch"
							desc="Also shows the top Marketplace items for what you type"
						></toggle>
						<toggle
							label="Recent Searches"
							path="fastSearchHistory"
							require="fastSearch"
							desc="Lists your last searches when you click the empty search box"
						></toggle>
						<toggle
							label="Voice Chat Status"
							path="voiceChatStatus"
							desc="Shows your voice chat status in the top bar"
						></toggle>
						<toggle
							label="Copy ID Menu Items"
							path="enableContextMenus"
							desc="Adds a Copy ID option when you right click games, items and users"
						></toggle>
						<toggle
							label="Higher Robux Precision"
							path="higherRobuxPrecision"
							desc="Shows your full balance instead of shortening it to 1.2K"
						></toggle>
						<toggle
							label="Show Robux While Loading"
							path="cacheRobuxAmount"
							desc="Shows your last balance while the current one loads"
						></toggle>
						<toggle
							label="12-Hour Clock"
							path="twelveHourClock"
							desc="Shows times like 5:30 PM instead of 17:30"
						></toggle>
						<toggle
							label="Quick Unfriend, Unfollow and Leave"
							path="quickRemove"
							desc="Lets you unfriend, unfollow or leave straight from your friends, following and communities lists. It asks first"
						></toggle>
						<toggle
							label="Unblock Several at Once"
							path="bulkUnblock"
							desc="Adds Select to your blocked users in Roblox's settings, to unblock several people in one go. It lists them and asks first"
						></toggle>
						<toggle
							label="Rich Roblox Links"
							path="richLinks"
							desc="Shows Roblox links in descriptions as the game, person, community or item they point to, with its icon"
						></toggle>
						<toggle
							label="Show What's New"
							path="whatsNew"
							desc="Shows what changed after an update. Click the version number at the top to see it again"
						></toggle>
						<toggle
							label="Rate Limit Notice"
							path="rateLimitNotice"
							desc="Shows a small notice in the corner while Roblox is rate limiting ReBTRoblox"
						></toggle>
						<toggle
							label="Send Robux"
							path="sendRobux"
							desc="With Roblox Plus, sends Robux right here on the website: pick Send Robux in the ... menu on someone's profile, or use the Send button on the Buy Robux page. It shows your limits and asks you to confirm the amount and person first"
						></toggle>
						<toggle
							label="Keep the Open In App Button"
							path="sendRobuxOpenInApp"
							require="sendRobux"
							desc="Keeps Roblox's own profile menu entry that sends Robux in the Roblox app"
						></toggle>
						<toggle
							label="Privacy Menu"
							path="privacyToggles"
							desc="Adds a shield to the top bar to change who can see you online, join you, invite you to private servers and see your inventory. It only changes a setting when you pick a new value"
						></toggle>

						<heading>Chat</heading>
						<toggle
							label="Show Chat"
							path="!hideChat"
							desc="Shows the chat in the corner of the page"
						></toggle>
						<toggle
							label="Minimize Chat"
							path="smallChatButton"
							require="!hideChat"
							desc="Shrinks the chat into a small button"
						></toggle>
						<toggle
							label="Fix Missing Messages"
							path="fixChatMessages"
							require="!hideChat"
							desc="Fixes chats that are missing messages or only show the newest one. Also stops chat from breaking when you have a lot of Roblox tabs open"
						></toggle>
						<toggle
							label="Search Messages"
							path="chatSearch"
							require="!hideChat"
							desc="Adds a search button to chats that searches the whole conversation"
						></toggle>

						<heading>Robux to Cash</heading>
						<div
							class="btr-setting-row btr-setting-row-block"
							data-search="robux cash currency conversion rate price money"
						>
							<div class="btr-setting-text">
								<span class="btr-setting-label">Conversion Rate</span>
								<span class="btr-setting-desc">Shows Robux prices in real money</span>
							</div>
							<button type="button" class="btr-setting-reset" path="general.robuxToUSDRate">
								Reset
							</button>
							<div class="btr-setting-selects">
								<span class="btr-select"
									><select id="btr-robuxToCash-currency" aria-label="Currency"></select
								></span>
								<span class="btr-select"
									><select id="btr-robuxToCash-rate" aria-label="Rate"></select
								></span>
							</div>
							<label class="btr-robuxToCash-custom" hidden>
								<input
									id="btr-robuxToCash-custom"
									class="btr-exp-input"
									type="text"
									inputmode="decimal"
									spellcheck="false"
									autocomplete="off"
								/>
								<span class="btr-robuxToCash-custom-unit"></span>
							</label>
						</div>

						<heading>Game Tiles</heading>
						<toggle
							label="Quick Play"
							path="quickPlay"
							desc="Hover a game anywhere on the site to play it right away. Paid games show their price instead"
						></toggle>
						<toggle
							label="Private Servers in Quick Play"
							path="quickPlayServers"
							require="quickPlay"
							desc="Adds a menu next to Play with the private servers you can join"
						></toggle>
						<toggle
							label="Bookmarks"
							path="bookmarks"
							desc="Bookmark games from their page or a game's hover buttons. They show in a Bookmarks row on Home, which you can move under Home rows"
						></toggle>
					</page>

					<page
						name="navigation"
						label="Navigation"
						icon="three-bars-horizontal"
						path="navigation"
						toggle
						master="Customize navigation"
					>
						<toggle
							label="Keep Sidebar Open"
							path="noHamburger"
							require="false"
							desc="Keeps the sidebar open on wide screens"
						></toggle>
						<toggle
							label="Activity in Account Menu"
							path="activityMenu"
							desc="Adds an Activity button to the gear menu that opens the activity panel"
						></toggle>
						<toggle
							label="Fewer Roblox Plus Ads"
							path="lessPlus"
							require="true"
							desc="Hides the Subscribe to Roblox Plus card in the sidebar and the Plus offers on the Robux page and private servers. Nothing changes if you have Plus"
						></toggle>
						<p class="btr-exp-note">
							These are the top bar and sidebar of the current page. Drag an item by its handle
							to move it, or click the eye to hide it. New items that Roblox adds later stay
							next to the item before them.
						</p>
						<div class="btr-settings-nav-editor"></div>
					</page>

					<page name="home" label="Home" icon="house" path="home">
						<toggle
							label="Show More Friends"
							path="friendsSecondRow"
							desc="Shows a second row of friends"
						></toggle>
						<toggle
							label="Show Friend Usernames"
							path="friendsShowUsername"
							desc="Shows usernames under display names"
						></toggle>
						<toggle
							label="Link Friend Presence"
							path="friendPresenceLinks"
							desc="Lets you click the game a friend is playing"
						></toggle>
						<toggle
							label="Hide Friend Activity"
							path="hideFriendActivity"
							desc="Hides which friends are playing a game"
						></toggle>
						<toggle
							label="Move Favorites to Top"
							path="favoritesAtTop"
							desc="Moves your Favorites row up on Home, right after Continue"
						></toggle>
						<toggle
							label="Show Player Counts"
							path="showRecommendationPlayerCount"
							desc="Shows how many people are playing each game"
						></toggle>
						<toggle
							label="Instant Game Hover"
							path="instantGameHoverAction"
							desc="Shows game details as soon as you hover a game"
						></toggle>
						<toggle
							label="Accurate Continue"
							path="accurateContinue"
							desc="Sorts the Continue row by when you last played each game"
						></toggle>
						<toggle
							label="Auto Refresh Continue"
							path="accurateContinueRefresh"
							require="accurateContinue"
							desc="Sorts the Continue row again when you come back to Home after playing"
						></toggle>
						<heading>Sections</heading>
						<div class="btr-settings-home-sections"></div>
						<heading>Rows</heading>
						<div class="btr-settings-home-rows"></div>
					</page>

					<page
						name="profile"
						label="Profile"
						icon="person"
						path="profile"
						toggle
						master="Profile layout"
						desc="Uses the ReBTRoblox profile layout"
					>
						<toggle
							label="Classic Layout"
							path="classicLayout"
							desc="Puts the avatar back inside About instead of the big banner at the top"
						></toggle>
						<toggle
							label="Classic Header"
							path="classicHeader"
							require="classicLayout"
							desc="Brings back the old profile header. Extra buttons go in the ... menu"
						></toggle>
						<toggle
							label="Embed Inventory"
							path="embedInventoryEnabled"
							desc="Shows the inventory on the profile"
						></toggle>
						<toggle
							label="Mark Mutual Communities"
							path="mutualCommunities"
							desc="Puts the communities you share first and marks them"
						></toggle>
						<toggle
							label="Exact Follower Counts"
							path="exactCounts"
							desc="Shows exact friend, follower and following counts"
						></toggle>
						<toggle
							label="Instant Join"
							path="instantJoin"
							require="true"
							desc="Adds a button to profiles that waits for someone to be in a game, then puts you in their server. They need joins open to everyone, or you need to be friends"
						></toggle>
						<toggle
							label="Join Through Deeplinks"
							path="instantJoinDeeplink"
							require="instantJoin"
							desc="Opens Roblox with a link straight to their server. Off, it joins through Roblox's own launcher instead"
						></toggle>
						<toggle
							label="Follows You"
							path="followsYou"
							require="true"
							desc="Shows Follows you beside the username of someone who follows you"
						></toggle>
						<toggle
							label="Mutual Friends"
							path="mutualFriends"
							require="true"
							desc="Shows how many friends you share with someone after their follower counts. Click it to see them in a Mutuals tab on their friends page"
						></toggle>
						<toggle
							label="Friended From"
							path="friendedFrom"
							require="true"
							desc="Shows where you became friends with someone, such as in an experience or from search, in their About and on your friends page"
						></toggle>
						<toggle
							label="Age Check"
							path="ageCheckBadge"
							require="true"
							desc="Shows in About whether someone completed Roblox's age check"
						></toggle>
						<toggle
							label="ID Verification"
							path="idVerifiedBadge"
							require="true"
							desc="Shows in About whether someone verified their identity with an ID, when Roblox has a record of it"
						></toggle>
						<toggle
							label="Full Friends Warning"
							path="fullFriends"
							desc="Turns the friend count red when someone hits Roblox's limit of 1,000 friends"
						></toggle>
						<toggle
							label="Hidden Experiences"
							path="hiddenGames"
							require="true"
							desc="Shows the experiences someone made that aren't public, when their inventory is visible"
						></toggle>
						<toggle
							label="Friend Request Details"
							path="friendRequestDetails"
							require="true"
							desc="Shows when each friend request was sent and where from, such as search or an experience"
						></toggle>
						<toggle
							label="Friend Request Filters"
							path="friendRequestFilters"
							require="true"
							desc="Lets you sort and filter your friend requests by where they came from, mutual friends, account age and verified badge"
						></toggle>
						<toggle
							label="Pinned Friends"
							path="pinnedFriends"
							require="true"
							desc="Lets you pin friends so they come first on Home, your profile and your friends list. Pin from the ... menu on their profile or the pin on their tile"
						></toggle>
						<toggle
							label="Private Notes"
							path="profileNotes"
							require="true"
							desc="Lets you keep a note on someone's profile from its ... menu. Only you see it, and it stays in this browser"
						></toggle>
						<toggle
							label="View Banned Profiles"
							path="bannedProfiles"
							require="true"
							desc="Shows what's still public about a banned account, where Roblox shows an error"
						></toggle>
						<toggle
							label="Group Currently Wearing"
							path="wearingGroups"
							require="true"
							desc="Sorts the items someone is wearing under Accessories, Clothing, Body, Animations and Emotes"
						></toggle>
						<toggle
							label="Download Avatar"
							path="avatarDownload"
							require="true"
							desc="Adds Download avatar to the ... menu on profiles, which saves their full body picture as a PNG with a clear background"
						></toggle>
						<toggle
							label="View Outfits"
							path="outfitsViewer"
							require="true"
							desc="Adds View outfits to the ... menu on profiles, which shows someone's saved outfits and what is in each"
						></toggle>
						<toggle
							label="Exact Subplace"
							path="currentSubplace"
							require="true"
							desc="When someone is in a game's other place, like a trading hub, shows its name after the game's on their profile, your friends list, quick search and activity"
						></toggle>
						<toggle
							label="Played Together"
							path="playedTogether"
							require="true"
							desc="Shows the game you and a friend play together most under their name, linking to it"
						></toggle>
						<toggle
							label="Sort and Filter Communities"
							path="communityTools"
							require="true"
							desc="Adds sorting by rank, members or name and a filter box to the communities on a profile, and shows each role"
						></toggle>
						<toggle
							label="Unfriend Several at Once"
							path="bulkUnfriend"
							require="true"
							desc="Adds Select to your friends list to pick several friends, or all offline ones or ones you share no friends with, and unfriend them in one go. It lists them and asks first"
						></toggle>
					</page>

					<page name="activity" label="Activity" icon="clock" path="profile">
						<toggle
							label="Last Seen Online"
							path="lastSeen"
							require="true"
							desc="Shows when someone was last online and what they were doing. It's based on what ReBTRoblox has seen on this device"
						></toggle>
						<toggle
							label="Track Friends in the Background"
							path="liveTracking"
							require="lastSeen"
							desc="Keeps recording your friends' activity while your browser is open, even without a Roblox tab"
						></toggle>
						<toggle
							label="Friend Log"
							path="friendLog"
							require="liveTracking"
							desc="Records friends you add and lose, friend requests, and who follows and unfollows you"
						></toggle>
						<toggle
							label="Unfriend Alerts"
							path="unfriendAlert"
							require="friendLog"
							desc="Tells you on Roblox when someone unfriends you, and who it was"
						></toggle>
						<div class="btr-setting-row" data-search="friend log unfriend removed added history">
							<div class="btr-setting-text">
								<span class="btr-setting-label">View Friend Log</span>
								<span class="btr-setting-desc"
									>Everyone added to or removed from your friends</span
								>
							</div>
							<button type="button" class="btr-settings-button btr-activity-friendlog">
								View
							</button>
						</div>

						<div
							class="btr-setting-row"
							data-search="activity panel watched tracked timeline recent"
						>
							<div class="btr-setting-text">
								<span class="btr-setting-label">Activity Panel</span>
								<span class="btr-setting-desc"
									>Everyone and everything you keep an eye on, and what they did</span
								>
							</div>
							<button type="button" class="btr-settings-button btr-activity-open-panel">
								Open
							</button>
						</div>

						<heading>Checking</heading>
						<p class="btr-exp-intro">
							How often ReBTRoblox checks on the people, games and communities below. Faster
							notices changes sooner but asks Roblox more often. Each one can also have its own
							speed.
						</p>
						<div
							class="btr-setting-card btr-activity-speed"
							data-search="checking speed frequency often interval rate limit"
						></div>

						<heading>Watched People</heading>
						<p class="btr-exp-intro">
							ReBTRoblox checks on these people in the background. It records where they are,
							friends they add or remove, and changes to their profile. To watch someone, pick
							Watch activity in the ... menu on their profile.
						</p>
						<div class="btr-setting-card btr-activity-watched"></div>

						<heading>Tracked Games and Communities</heading>
						<p class="btr-exp-intro">
							ReBTRoblox checks these in the background. For games it records players, visits
							and updates. For communities it records members, shouts and new games. To track
							one, pick Track activity in the ... menu on its page.
						</p>
						<div class="btr-setting-card btr-activity-tracked"></div>

						<heading>Stored Activity</heading>
						<choice
							label="Storage Limit"
							path="activityLimit"
							require="true"
							desc="Recording stops when it reaches this size. Nothing is deleted automatically"
						>
							<option value="100">100 MB</option>
							<option value="250">250 MB</option>
							<option value="500">500 MB</option>
							<option value="1000">1 GB</option>
							<option value="2000">2 GB</option>
							<option value="0">No limit</option>
						</choice>
						<div
							class="btr-setting-row btr-activity-usage-row"
							data-search="storage size usage space"
						>
							<div class="btr-setting-text">
								<span class="btr-setting-label">Space Used</span>
								<span class="btr-setting-desc btr-activity-usage-text">Checking…</span>
								<span class="btr-activity-meter" aria-hidden="true"><span></span></span>
								<span class="btr-activity-warning" hidden></span>
							</div>
						</div>
						<div class="btr-setting-row" data-search="clear old entries delete">
							<div class="btr-setting-text">
								<span class="btr-setting-label">Clear Old Entries</span>
								<span class="btr-setting-desc">Deletes activity last seen before then</span>
							</div>
							<div class="btr-activity-clear-controls">
								<span class="btr-select"
									><select class="btr-activity-age" aria-label="Clear entries older than">
										<option value="7">Older than a week</option>
										<option value="30" selected>Older than a month</option>
										<option value="90">Older than 3 months</option>
										<option value="180">Older than 6 months</option>
										<option value="365">Older than a year</option>
									</select></span
								>
								<button type="button" class="btr-settings-button btr-activity-clear-old">
									Clear
								</button>
							</div>
						</div>
						<div class="btr-setting-row" data-search="export download backup json">
							<div class="btr-setting-text">
								<span class="btr-setting-label">Export</span>
								<span class="btr-setting-desc btr-activity-export-text"
									>Downloads everything recorded, and who you watch and track, as a JSON
									file. It holds what you recorded about other people, so keep it to
									yourself</span
								>
							</div>
							<button type="button" class="btr-settings-button btr-activity-export">
								Export
							</button>
						</div>
						<div class="btr-setting-row" data-search="import restore backup json">
							<div class="btr-setting-text">
								<span class="btr-setting-label">Import</span>
								<span class="btr-setting-desc btr-activity-import-text"
									>Adds activity from an export, keeping what is already here</span
								>
							</div>
							<div class="btr-activity-clear-controls">
								<button
									type="button"
									class="btr-settings-button btr-activity-import-cancel"
									hidden
								>
									Cancel
								</button>
								<button type="button" class="btr-settings-button btr-activity-import">
									Import
								</button>
							</div>
							<input
								type="file"
								class="btr-activity-import-file"
								accept=".json,application/json"
								hidden
							/>
						</div>
						<div class="btr-setting-row" data-search="clear all activity delete everything">
							<div class="btr-setting-text">
								<span class="btr-setting-label">Clear All Activity</span>
								<span class="btr-setting-desc"
									>Deletes everything recorded. Settings are kept</span
								>
							</div>
							<button
								type="button"
								class="btr-settings-button btr-settings-button-alert btr-activity-clear-all"
							>
								Clear all
							</button>
						</div>
					</page>

					<page
						name="gamedetails"
						label="Game Pages"
						icon="controller"
						path="gamedetails"
						toggle
						master="Game page features"
					>
						<toggle
							label="Exact Visit and Like Counts"
							path="exactCounts"
							desc="Shows exact visits, likes and favorites"
						></toggle>
						<toggle
							label="Live Stats"
							path="liveStats"
							desc="Keeps players, visits, favorites and likes up to date while the page is open"
						></toggle>
						<toggle
							label="Your Playtime and Servers"
							path="yourPlaytime"
							require="profile.lastSeen"
							desc="Shows how long you've played a game and which servers you were in recently"
						></toggle>
						<toggle
							label="Total Spent on Experience"
							path="totalSpent"
							desc="Shows how many Robux you've spent in a game. Your transactions are read in the background and kept on this device, so it can take a few minutes after installing"
						></toggle>
						<toggle
							label="Experience Version"
							path="placeVersion"
							desc="Shows the version a place is on with the game's stats. Useful for developers"
						></toggle>
						<toggle
							label="View Developer Products"
							path="devProducts"
							desc="Shows all of a game's developer products in its Store tab"
						></toggle>
						<toggle
							label="Subplaces"
							path="subplaces"
							desc="Adds a tab that lists the other places in a game, with a link to each"
						></toggle>
						<toggle
							label="Sorting"
							path="subplacesSort"
							require="subplaces"
							desc="Lets you sort the Subplaces tab by name, date or last update"
						></toggle>
						<toggle
							label="Paged Server List"
							path="addServerPager"
							desc="Splits the server list into pages"
						></toggle>
						<choice
							label="Server Info"
							path="showServerRegion"
							desc="Shows each server's ping or location"
						>
							<option value="none">Off</option>
							<option value="ping">Ping</option>
							<option value="region">Region</option>
							<option value="both">Ping and region</option>
							<option value="combined">Country only</option>
						</choice>
						<toggle
							label="Server Tools"
							path="serverTools"
							desc="Adds a button to join the smallest server. With Server Info set to Region, you can also filter by region"
						></toggle>
						<toggle
							label="Server List Modifications"
							path="serverList"
							desc="Adds more to the server list, also to Servers My Friends Are In and private servers. Regions are under Server Info"
						></toggle>
						<toggle
							label="Private Server Grid"
							path="privateServerGrid"
							require="serverList"
							desc="Shows private servers as a grid of cards"
						></toggle>
						<toggle
							label="Pin Private Servers"
							path="pinPrivateServers"
							require="serverList"
							desc="Adds a button to keep a private server at the top of the list"
						></toggle>
						<toggle
							label="Server Uptime"
							path="serverUptime"
							require="serverList"
							desc="Shows how long each server has been running"
						></toggle>
						<toggle
							label="Server Version"
							path="serverVersion"
							require="serverList"
							desc="Shows which version of the game each server runs, and marks the latest and oldest"
						></toggle>
						<toggle
							label="Show the Entire Server ID"
							path="fullServerId"
							require="serverList"
							desc="Shows the whole ID rather than part of it. Your friends' servers stay hidden until you point at them"
						></toggle>
						<toggle
							label="Full Server Indicators"
							path="fullServerIndicators"
							require="serverList"
							desc="Marks servers that are full, and their Join button"
						></toggle>
						<toggle
							label="Server Performance"
							path="serverPerformance"
							require="serverList"
							desc="Shows how smoothly each server runs, from its frame rate"
						></toggle>
						<toggle
							label="Misc Indicators"
							path="miscIndicators"
							require="serverList"
							desc="Marks servers you can't join, such as private ones or a game you have to buy"
						></toggle>
						<toggle
							label="Datacenter ID and Server IP"
							path="serverAddress"
							require="serverList"
							desc="Shows the datacenter and IP address of each server"
						></toggle>
						<toggle
							label="What Am I Joining"
							path="whatAmIJoining"
							require="true"
							desc="Shows the server's ID, region, version and uptime, and if it's a private server, in Roblox's dialog when you join a game"
						></toggle>
						<toggle
							label="Always Get Server Info"
							path="joiningAlwaysLookUp"
							require="whatAmIJoining"
							desc="Asks Roblox about the server when it isn't known yet. For a plain Play, Roblox can rarely pick another server"
						></toggle>
						<toggle
							label="Close by Clicking the Background"
							path="joiningCloseOnBackground"
							require="whatAmIJoining"
							desc="Clicking outside the dialog closes it"
						></toggle>
						<choice
							label="Preview Videos"
							path="previewVideos"
							desc="How trailers on game pages behave"
						>
							<option value="paused">Don't autoplay</option>
							<option value="autoplay">Autoplay</option>
							<option value="hidden">Hide</option>
						</choice>
						<toggle
							label="Highlight Owned Badges"
							path="showBadgeOwned"
							desc="Marks badges you already have"
						></toggle>
						<toggle
							label="Compact Badge Stats"
							path="compactBadgeStats"
							desc="Shows badge stats in less space"
						></toggle>
						<toggle
							label="Badge Sorting"
							path="badgeSort"
							desc="Sorts a game's badges by rarity, date, how many won them, or the ones you own first, and shows them as a list or a grid"
						></toggle>
						<toggle
							label="View Private and Moderated Games"
							path="privateGames"
							require="true"
							desc="Shows the page of a game Roblox won't show you, as it would look, with its passes and badges"
						></toggle>
						<toggle
							label="Robust Private Game Detection"
							path="privateGamesRobust"
							require="privateGames"
							desc="Also finds them when Roblox sends a game link to its error page, by noting which game each tab was opening"
						></toggle>
						<toggle
							label="Play in a Region"
							path="regionPlay"
							desc="Adds a button next to Play that finds a server with room in the region you choose and joins it"
						></toggle>
						<toggle
							label="Uptime and Version Filters"
							path="serverFilters"
							require="serverList"
							desc="Filters and sorts the server list by uptime and game version. Needs Server Uptime or Server Version"
						></toggle>
						<toggle
							label="Store Sales and Filters"
							path="storeSales"
							desc="Shows discounts with the old price crossed out, Roblox Shop offers, and filters for passes and products on sale, off sale, or in the in-experience shop"
						></toggle>
						<toggle
							label="Exact Created and Updated Dates"
							path="exactDates"
							desc="Shows the date and time a game was made and last updated, with more when you point at them"
						></toggle>
						<toggle
							label="Past Events and RSVPs"
							path="gameEvents"
							desc="Adds a game's past events and shows how many are going to each event"
						></toggle>
						<toggle
							label="Private Server Tools"
							path="privateServerTools"
							desc="Adds a menu to your own private servers to copy the link, make a new link, or allow friends"
						></toggle>
						<toggle
							label="Allow Friends on New Private Servers"
							path="autoFriendsAllowed"
							desc="Turns on Friends Allowed for private servers you make from a game page"
						></toggle>
						<toggle
							label="Hide Private Servers"
							path="hidePrivateServers"
							desc="Adds a button to hide other people's private servers you don't use"
						></toggle>
					</page>

					<page name="transactions" label="Transactions" icon="robux" path="transactions">
						<toggle
							label="Total Spent"
							path="totalSpent"
							require="true"
							desc="Adds a button to the transactions page showing all the Robux and money you've spent, from your transaction history"
						></toggle>
						<toggle
							label="Spending Breakdown"
							path="spendingBreakdown"
							require="true"
							desc="Shows the Robux you've spent over time, and on each creator and experience, on the transactions page. Click a month or year to see only that time, or View purchases to see what you bought"
						></toggle>
						<toggle
							label="Total Earned"
							path="totalEarned"
							require="true"
							desc="Adds a button to the transactions page showing all the Robux you've earned from sales, payouts and rewards, and been sent, from your transaction history"
						></toggle>
						<toggle
							label="Revenue Breakdown"
							path="revenueBreakdown"
							require="true"
							desc="Adds a Revenue tab beside Spending on the transactions page, with your earnings over time and your sales by item, experience and buyer"
						></toggle>
						<toggle
							label="Pending Robux Soon"
							path="pendingSoon"
							require="true"
							desc="Under Pending Robux on the transactions page and your communities' revenue page, shows how many become available in the next 24 hours, worked out from how long Roblox held past sales"
						></toggle>
					</page>

					<page
						name="itemdetails"
						label="Item Pages"
						icon="tag"
						path="itemdetails"
						toggle
						master="Item page features"
					>
						<toggle
							label="Show Sales"
							path="showSales"
							desc="Shows how many times an item has sold"
						></toggle>
						<toggle
							label="Show Created and Updated"
							path="showCreatedAndUpdated"
							desc="Shows when an item was created and last updated"
						></toggle>
						<toggle
							label="Exact Favorite Count"
							path="exactCounts"
							desc="Shows the exact number of favorites"
						></toggle>
						<toggle
							label="View Passes of Private Games"
							path="privateGamePasses"
							require="true"
							desc="Shows the page of a pass whose game is private or moderated, where Roblox shows an error"
						></toggle>
						<toggle
							label="Explorer Button"
							path="explorerButton"
							desc="Adds a button to look inside models and packages"
						></toggle>
						<toggle
							label="Download Button"
							path="downloadButton"
							desc="Adds a button to download the item"
						></toggle>
						<toggle
							label="Content Button"
							path="contentButton"
							desc="Adds a button to open an item's template or texture"
						></toggle>
						<toggle
							label="Part of Bundle"
							path="partOfBundle"
							desc="Shows which bundles an item comes in"
						></toggle>
						<toggle
							label="Previous Price"
							path="previousPrice"
							desc="Shows what an off-sale item last cost"
						></toggle>
						<toggle
							label="Owned Since"
							path="ownedSince"
							desc="Shows when you got an item you own"
						></toggle>
						<toggle
							label="Last Equipped"
							path="lastEquipped"
							desc="Shows when you last wore an item you own"
						></toggle>
						<toggle
							label="Friends Who Own It"
							path="friendsOwn"
							desc="Shows which of your friends own an item. Click to see them all"
						></toggle>
						<toggle
							label="View Hidden Items"
							path="hiddenItems"
							require="true"
							desc="Shows the page of a moderated or hidden item or bundle, where Roblox sends you back to the Marketplace"
						></toggle>

						<heading>Previewer</heading>
						<toggle
							label="Item Previewer"
							path="itemPreviewer"
							desc="Shows the item on your avatar in 3D"
						></toggle>
						<choice
							label="Open Automatically"
							path="itemPreviewerMode"
							require="itemPreviewer"
							desc="When the previewer opens automatically"
						>
							<option value="never">Never</option>
							<option value="animations">For animations</option>
							<option value="always">Always</option>
						</choice>
						<toggle
							label="Hover Previewer"
							path="general.hoverPreview"
							mode="general.hoverPreviewMode"
							require="true"
							desc="Previews items when you hover them"
						></toggle>
						<toggle
							label="Layered Clothing"
							path="general.previewLayeredClothing"
							require="true"
							desc="Fits layered clothing to your avatar in previews"
						></toggle>
					</page>

					<page
						name="avatar"
						label="Avatar"
						icon="person-standing"
						path="avatar"
						toggle
						master="Avatar editor features"
					>
						<toggle
							label="Remove Accessory Limits"
							path="removeAccessoryLimits"
							desc="Lets you wear more accessories at once"
						></toggle>
						<toggle
							label="Remove Layered Clothing Limits"
							path="removeLayeredLimits"
							require="removeAccessoryLimits"
							desc="Lets you wear more layered clothing at once"
						></toggle>
						<toggle
							label="Full Range Body Colors"
							path="fullRangeBodyColors"
							desc="Lets you pick any body color"
						></toggle>
						<toggle
							label="Adjust Accessories"
							path="adjustAccessories"
							desc="Adds an Adjust button to move, rotate and resize your accessories"
						></toggle>
						<toggle
							label="Skip R6 Switch Warning"
							path="ignoreR6Warning"
							desc="Switches to R6 without asking first"
						></toggle>
						<toggle
							label="Search and Filters"
							path="inventorySearch"
							desc="Adds a search bar to the avatar editor that finds your items across every category, with filters for type, creator, limiteds, UGC and off sale items, and sorting"
						></toggle>
						<toggle
							label="Sticky Avatar Preview"
							path="stickyPreview"
							desc="Keeps your avatar in view while you scroll through your items"
						></toggle>
						<toggle
							label="Quick Outfits"
							path="quickOutfits"
							require="true"
							desc="Adds a button beside Play on game pages to change into one of your saved outfits before you join. You can undo it right after"
						></toggle>
					</page>

					<page
						name="inventory"
						label="Inventory"
						icon="backpack"
						path="inventory"
						toggle
						master="Inventory features"
					>
						<toggle
							label="Inventory Tools"
							path="inventoryTools"
							desc="Adds Select to your own inventory, to remove several badges, decals, models or clothes at once"
						></toggle>
					</page>

					<page
						name="catalog"
						label="Marketplace"
						icon="shopping-basket"
						path="catalog"
						toggle
						master="Marketplace features"
					>
						<toggle
							label="Show Owned Items"
							path="showOwnedAssets"
							desc="Marks items you already own"
						></toggle>
						<toggle
							label="Robux After Purchase"
							path="robuxAfterPurchase"
							require="true"
							desc="Shows what your balance will be after buying, in Roblox's purchase dialog for items, bundles and game passes"
						></toggle>
						<toggle
							label="Buy Without Reloading"
							path="buyWithoutReload"
							require="true"
							desc="After buying a game pass, item or bundle, closing Roblox's success dialog updates the page and your Robux in place instead of reloading it"
						></toggle>
					</page>

					<page
						name="messages"
						label="Messages"
						icon="envelope"
						path="messages"
						toggle
						master="Inbox features"
					>
						<toggle
							label="Mark All as Read"
							path="markAllAsRead"
							desc="Adds a button to mark all messages as read"
						></toggle>
						<toggle
							label="Jump to Page"
							path="pageJump"
							desc="Lets you type a page number to jump to it"
						></toggle>
					</page>

					<page
						name="groups"
						label="Communities"
						icon="three-people"
						path="groups"
						toggle
						master="Community page features"
					>
						<toggle
							label="Modify Layout"
							path="modifyLayout"
							desc="Rearranges the community page and adds a payouts tab"
						></toggle>
						<toggle
							label="Exact Member Counts"
							path="exactCounts"
							desc="Shows exact member counts on community pages"
						></toggle>
						<toggle
							label="Hidden Experiences"
							path="hiddenGames"
							desc="Shows a community's experiences that aren't public"
						></toggle>
						<toggle
							label="Created Date and Visits"
							path="communityStats"
							require="true"
							desc="Shows when a community was made and the total visits of its public experiences"
						></toggle>
						<toggle
							label="Pending Requests"
							path="pendingTab"
							require="true"
							desc="Adds Joined and Pending to your communities list, to see the communities you asked to join"
						></toggle>
						<toggle
							label="Leave Several at Once"
							path="bulkLeave"
							require="true"
							desc="Adds Select to your communities list to leave several in one go. Ones you own can't be picked. It lists them and asks first"
						></toggle>
					</page>

					<page
						name="create"
						label="Create"
						icon="pencil-square"
						path="create"
						toggle
						master="Creator Hub features"
					>
						<toggle
							label="Downloadable Version History"
							path="downloadVersion"
							desc="Lets you download older versions of your places and assets"
						></toggle>
						<toggle
							label="Modify Asset Options"
							path="assetOptions"
							desc="Adds extra links to your creations' menus"
						></toggle>
					</page>

					<page name="advanced" label="Experiments" icon="flag">
						<heading>Recent Errors</heading>
						<div class="btr-setting-card btr-error-log">
							<div
								class="btr-setting-row"
								data-search="errors bug report copy log github issue"
							>
								<div class="btr-setting-text">
									<span class="btr-setting-label btr-error-log-summary">No errors</span>
									<span class="btr-setting-desc"
										>Recent errors, saved on this device. Report on GitHub copies them and
										opens a bug report to paste them into</span
									>
								</div>
								<div class="btr-activity-clear-controls">
									<button type="button" class="btr-settings-button btr-error-log-clear">
										Clear
									</button>
									<button type="button" class="btr-settings-button btr-error-log-copy">
										Copy report
									</button>
									<button type="button" class="btr-settings-button btr-error-log-report">
										Report on GitHub
									</button>
								</div>
							</div>
							<ol class="btr-error-log-list"></ol>
						</div>
						<heading>Unlisted Settings</heading>
						<div id="btr-settings-wip" class="btr-setting-card"></div>
						<heading>Roblox Experiments</heading>
						<div class="btr-exp-toolbar">
							<label class="btr-settings-search btr-exp-filter">
								<span class="icon icon-regular-magnifying-glass" aria-hidden="true"></span>
								<input
									type="search"
									placeholder="Filter experiments"
									spellcheck="false"
									autocomplete="off"
								/>
							</label>
							<button
								type="button"
								id="btr-exp-edited"
								class="btr-settings-button"
								aria-pressed="false"
							>
								Edited only
							</button>
							<button type="button" id="btr-exp-reset" class="btr-settings-button">
								Reset all
							</button>
						</div>
						<p class="btr-exp-intro">
							Some of these are only used by Roblox's apps, not the website. Those are greyed
							out because changing them does nothing here. Most changes apply after you reload.
						</p>
						<p class="btr-exp-note"></p>
						<div id="btr-settings-experiments"></div>
					</page>

					<page name="backup" label="Backup" icon="shield-check" path="general">
						<toggle
							label="Sync Settings"
							path="syncSettings"
							desc="Syncs your settings to other browsers signed in to the same Firefox or Chrome account. They also come back after a reinstall. Recorded activity isn't synced"
						></toggle>
						<heading>Backups</heading>
						<div class="btr-setting-card">
							<div
								class="btr-setting-row"
								data-search="backup export everything settings activity json"
							>
								<div class="btr-setting-text">
									<span class="btr-setting-label">Back Up Everything</span>
									<span class="btr-setting-desc btr-backup-export-text"
										>Downloads your settings and all recorded activity as one file. It
										holds what you recorded about other people, so keep it to
										yourself</span
									>
								</div>
								<button type="button" class="btr-settings-button btr-backup-export">
									Back up
								</button>
							</div>
							<div
								class="btr-setting-row"
								data-search="restore import backup settings activity json"
							>
								<div class="btr-setting-text">
									<span class="btr-setting-label">Restore</span>
									<span class="btr-setting-desc btr-backup-import-text"
										>Brings back settings and activity from a backup. Activity already
										here is kept</span
									>
								</div>
								<div class="btr-activity-clear-controls">
									<button
										type="button"
										class="btr-settings-button btr-backup-import-cancel"
										hidden
									>
										Cancel
									</button>
									<button type="button" class="btr-settings-button btr-backup-import">
										Restore
									</button>
								</div>
								<input
									type="file"
									class="btr-backup-import-file"
									accept=".json,application/json"
									hidden
								/>
							</div>
						</div>
						<heading>Reset</heading>
						<div class="btr-setting-card">
							<div class="btr-setting-row" data-search="reset default all">
								<div class="btr-setting-text">
									<span class="btr-setting-label">Reset All Settings</span>
									<span class="btr-setting-desc"
										>Puts every setting back to its default</span
									>
								</div>
								<button
									type="button"
									id="btr-reset-settings"
									class="btr-settings-button btr-settings-button-alert"
								>
									Reset
								</button>
							</div>
						</div>
					</page>

					<div class="btr-settings-empty" hidden>No settings match your search.</div>
				</div>

				<div class="btr-settings-reload" hidden>
					<span>Some changes apply after a reload.</span>
					<button type="button" class="btr-settings-button btr-settings-button-emphasis">
						Reload
					</button>
				</div>
			</div>
		</div>
	</div>`
