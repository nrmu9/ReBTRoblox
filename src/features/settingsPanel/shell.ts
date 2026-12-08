import { html } from "@/dom/html"

/** The panel's frame. pages.ts builds the pages into its body. */
export const settingsShell = () =>
	html` <div class="btr-settings-modal">
		<div
			class="btr-settings"
			role="dialog"
			aria-modal="true"
			aria-label="ReBTRoblox settings"
			tabindex="-1"
		>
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
