"use strict"

// One test per page: it loads, ReBTRoblox's main parts are there, and nothing logged an error.

// Site-wide parts every signed-in page gets.
const NAV = ["#btr-navbar-friends", "#btr-fastsearch-container", "#btr-blogfeed"]

module.exports = [
	{
		name: "home",
		async run(t) {
			await t.open("/home")
			await t.expectLoaded(NAV)
			await t.screenshot("page")
		},
	},
	{
		name: "profile",
		async run(t) {
			await t.open("/users/156/profile")
			await t.expectLoaded([
				".btr-profile-container",
				".btr-profile-left",
				".btr-profile-right",
				".btr-profile-about",
				".btr-profile-description",
				".btr-stats-joindate",
				".btr-stats-placevisits",
				".btr-name-history",
				".btr-profile-games",
				".btr-profile-groups",
				".btr-profile-favorites",
				".btr-profile-playerbadges",
				"#btr-injected-inventory",
				...t.needsOwnRequests(".btr-wrapper-Friends"),
				...t.needsOwnRequests(".btr-currently-wearing"),
			])
			await t.screenshot("page")
		},
	},
	{
		name: "transactions",
		async run(t) {
			await t.open("/transactions")
			await t.expectLoaded([
				".btr-spending",
				".btr-spending-tabs",
				".btr-spending-chart",
				".btr-spending-table",
				".btr-total-spent",
				".btr-total-earned",
			])
			await t.screenshot("page")
		},
	},
	{
		name: "catalog-item",
		async run(t) {
			await t.open("/catalog/607702162")
			await t.expectLoaded([
				".btr-preview-container-itempage",
				".btr-preview-btn",
				".btr-download-button",
				".btr-explorer-button",
				".btr-thumb-btn-container",
				...t.needsOwnRequests(".btr-item-fact"),
			])
			await t.screenshot("page")
		},
	},
	{
		name: "avatar",
		async run(t) {
			await t.open("/my/avatar")
			await t.expectLoaded([
				".btr-inventory-search",
				".btr-inventory-bar",
				".btr-color-selector",
				".btr-adjust-button",
				".btr-redraw-avatar",
			])
			await t.screenshot("page")
		},
	},
	{
		name: "community",
		async run(t) {
			await t.open("/communities/650266")
			await t.expectLoaded([
				".btr-groups-bar",
				".btr-group-created",
				".btr-groups-bulk",
				".btr-more-pill",
			])
			await t.screenshot("page")
		},
	},
	{
		name: "friends",
		async run(t) {
			await t.open("/users/friends")
			await t.expectLoaded([...NAV, ".btr-bulk-bar", ".btr-bulk-toggle"])
			await t.screenshot("page")
		},
	},
]
