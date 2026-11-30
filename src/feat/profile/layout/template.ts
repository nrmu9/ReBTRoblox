import { html } from "@/core/html"

/** ReBTRoblox's profile: its own sections, and placeholders that Roblox's parts are moved into. */
export const layoutTemplate = (userId: number): HTMLElement =>
	html` <div class="btr-profile-container">
		<div class="btr-profile-left">
			<div class="btr-profile-about">
				<div class="container-header">
					<h2>About</h2>
					<div class="btr-profile-social-links"></div>
				</div>
				<div class="section-content">
					<div class="placeholder-avatar"></div>
					<div class="btr-profile-description">
						<div class="btr-profile-description-content">
							<span class="spinner spinner-default"></span>
						</div>
					</div>
					<div class="btr-name-history" tabindex="0" style="display:none">
						<span class="icon icon-regular-clock-spin-reverse-dashed" aria-hidden="true"></span>
						<span class="btr-name-history-label">Previous usernames</span>
						<span class="btr-name-history-tip" role="tooltip"></span>
					</div>
					<div class="btr-profile-stats" style="display:none">
						<div class="btr-profile-stat">
							<div class="text-label">Join Date</div>
							<div class="text-lead text-overflow btr-stats-joindate"></div>
						</div>
						<div class="btr-profile-stat">
							<div class="text-label">Place Visits</div>
							<div class="text-lead text-overflow btr-stats-placevisits"></div>
						</div>
						<div class="btr-profile-stat btr-stats-lastseen-stat" style="display:none">
							<button
								type="button"
								class="btr-lastseen-toggle"
								aria-haspopup="dialog"
								title="View activity"
							>
								<span class="text-label">Last Seen Online</span>
								<span class="text-lead text-overflow btr-stats-lastseen"></span>
							</button>
						</div>
					</div>
				</div>
			</div>
			<div class="btr-profile-playerbadges">
				<div class="container-header">
					<h2>Badges</h2>
				</div>
				<div>
					<div class="btr-card-list">
						<span class="spinner spinner-default"></span>
					</div>
				</div>
			</div>
			<div class="btr-profile-groups">
				<div class="container-header">
					<h2>Communities</h2>
				</div>
				<div>
					<div class="btr-card-list">
						<span class="spinner spinner-default"></span>
					</div>
				</div>
			</div>
		</div>

		<div class="btr-profile-right">
			<div class="btr-profile-games">
				<div class="container-header">
					<h2>Experiences</h2>
				</div>
				<div class="btr-games-content">
					<span class="spinner spinner-default"></span>
				</div>
			</div>
			<div class="placeholder-friends">
				<div class="container-header">
					<h2>Friends</h2>
				</div>
				<div class="spinner spinner-default"></div>
			</div>
			<div class="btr-profile-favorites">
				<div class="container-header">
					<a href="/users/${userId}/favorites">
						<h2>Favorites</h2>
						<span class="icon-chevron-heavy-right"></span>
					</a>
				</div>
				<div>
					<ul class="hlist game-cards">
						<span class="spinner spinner-default"></span>
					</ul>
				</div>
			</div>
		</div>

		<div class="btr-profile-bottom">
			<div class="placeholder-posts" style="display:none"></div>
			<div class="placeholder-store" style="display:none"></div>
			<div class="placeholder-collections" style="display:none"></div>
			<div class="btr-profile-inventory" style="display:none">
				<div class="container-header">
					<a href="/users/${userId}/inventory">
						<h2>Inventory</h2>
						<span class="icon-chevron-heavy-right"></span>
					</a>
				</div>
				<div class="placeholder-inventory" style="display:none"></div>
			</div>
		</div>
	</div>`
