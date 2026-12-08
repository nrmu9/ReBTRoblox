import { html } from "@/dom/html"
import { findAll } from "@/dom/query"
import { loading } from "@/ui/spinner"
import type { UserId } from "@/api/ids"

// As Roblox's own profile sections head their carousels.
export const SECTION_HEADER = "btr-section-header flex items-center"
export const SECTION_TITLE = "content-emphasis text-heading-small padding-none inline-block"
export const SECTION_LINK = "items-center inline-flex"
export const EMPTY_NOTE = "btr-section-content-off text-body-medium content-muted"

/** Badge and community tiles, as Roblox's Communities carousel draws them. */
export const TILE_THUMB = "card-thumb-container radius-medium"
export const TILE_TITLE =
	"card-name content-emphasis text-title-medium padding-top-medium text-truncate-end text-no-wrap"
export const TILE_META = "content-default text-body-medium text-truncate-end text-no-wrap"

/** A stat of About: its name over its value. */
export const STAT_LABEL = "text-body-small content-muted"
export const STAT_VALUE = "text-title-medium content-emphasis text-truncate-end text-no-wrap"

/** ReBTRoblox's profile with its own sections and placeholders that Roblox's parts move into. */
export const layoutTemplate = (userId: UserId): HTMLElement => {
	const root = html` <div class="btr-profile-container">
		<div class="btr-profile-left">
			<div class="btr-profile-about">
				<div class="${SECTION_HEADER}">
					<h2 class="${SECTION_TITLE}">About</h2>
					<div class="btr-profile-social-links"></div>
				</div>
				<div class="btr-profile-about-content bg-surface-300 radius-medium">
					<div class="placeholder-avatar"></div>
					<div class="btr-profile-description text-body-medium content-default">
						<div class="btr-profile-description-content" data-btr-loading></div>
					</div>
					<div class="btr-name-history" tabindex="0" style="display:none">
						<span class="icon icon-regular-clock-spin-reverse-dashed" aria-hidden="true"></span>
						<span class="btr-name-history-label">Previous usernames</span>
						<span class="btr-name-history-tip" role="tooltip"></span>
					</div>
					<div class="btr-profile-stats" style="display:none">
						<div class="btr-profile-stat">
							<div class="${STAT_LABEL}">Join Date</div>
							<div class="${STAT_VALUE} btr-stats-joindate"></div>
						</div>
						<div class="btr-profile-stat">
							<div class="${STAT_LABEL}">Place Visits</div>
							<div class="${STAT_VALUE} btr-stats-placevisits"></div>
						</div>
						<div class="btr-profile-stat btr-stats-lastseen-stat" style="display:none">
							<button
								type="button"
								class="btr-lastseen-toggle"
								aria-haspopup="dialog"
								title="View activity"
							>
								<span class="${STAT_LABEL}">Last Seen Online</span>
								<span class="${STAT_VALUE} btr-stats-lastseen"></span>
							</button>
						</div>
					</div>
				</div>
			</div>
			<div class="btr-profile-playerbadges">
				<div class="${SECTION_HEADER}">
					<h2 class="${SECTION_TITLE}">Badges</h2>
				</div>
				<div>
					<div class="btr-card-list" data-btr-loading></div>
				</div>
			</div>
			<div class="btr-profile-groups">
				<!-- container-header: Rayward finds this title by it to put its bar beside. -->
				<div class="${SECTION_HEADER} container-header">
					<h2 class="${SECTION_TITLE}">Communities</h2>
				</div>
				<div>
					<div class="btr-card-list" data-btr-loading></div>
				</div>
			</div>
		</div>

		<div class="btr-profile-right">
			<div class="btr-profile-games">
				<div class="${SECTION_HEADER}">
					<h2 class="${SECTION_TITLE}">Experiences</h2>
				</div>
				<div class="btr-games-content" data-btr-loading></div>
			</div>
			<div class="placeholder-friends">
				<div class="${SECTION_HEADER}">
					<h2 class="${SECTION_TITLE}">Friends</h2>
				</div>
				<div data-btr-loading></div>
			</div>
			<div class="btr-profile-favorites">
				<div class="${SECTION_HEADER}">
					<a class="${SECTION_LINK}" href="/users/${userId}/favorites">
						<h2 class="${SECTION_TITLE}">Favorites</h2>
						<span class="icon-chevron-heavy-right"></span>
					</a>
				</div>
				<div>
					<ul class="hlist game-cards" data-btr-loading></ul>
				</div>
			</div>
		</div>

		<div class="btr-profile-bottom">
			<div class="placeholder-posts" style="display:none"></div>
			<div class="placeholder-store" style="display:none"></div>
			<div class="placeholder-collections" style="display:none"></div>
			<div class="btr-profile-inventory" style="display:none">
				<div class="${SECTION_HEADER}">
					<a class="${SECTION_LINK}" href="/users/${userId}/inventory">
						<h2 class="${SECTION_TITLE}">Inventory</h2>
						<span class="icon-chevron-heavy-right"></span>
					</a>
				</div>
				<div class="placeholder-inventory" style="display:none"></div>
			</div>
		</div>
	</div>`

	for (const slot of findAll(root, "[data-btr-loading]")) {
		slot.removeAttribute("data-btr-loading")
		slot.append(loading())
	}

	return root
}
