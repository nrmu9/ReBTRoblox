import { defineSettingsText } from "@/platform/settings/text"
import { transactionSettings, gameSpendingSettings } from "@/features/spending/settings"

export const transactionSettingsText = defineSettingsText(transactionSettings, {
	totalSpent: {
		label: "Total Spent",
		desc: "Adds a button to the Transactions page showing all the Robux and money you've spent, from your transaction history",
		panel: { page: "transactions", order: 10 },
	},
	spendingBreakdown: {
		label: "Spending Breakdown",
		desc: "Shows the Robux you've spent over time and on each creator and experience on the Transactions page. Click a month or year to see only that time. Click View purchases to see what you bought",
		panel: { page: "transactions", order: 20 },
	},
	insights: {
		label: "Robux Insights",
		desc: "Adds an Insights tab beside Spending on the Transactions page. It charts your Robux balance over time, what you spent and got each month, your top experiences and items, and when you buy",
		panel: { page: "transactions", order: 25 },
	},
	totalEarned: {
		label: "Total Earned",
		desc: "Adds a button to the Transactions page that shows all the Robux you've earned from sales, payouts and rewards. It also shows Robux others sent you. It's worked out from your transaction history",
		panel: { page: "transactions", order: 30 },
	},
	revenueBreakdown: {
		label: "Revenue Breakdown",
		desc: "Adds a Revenue tab beside Spending on the Transactions page, with your earnings over time and your sales by item, experience and buyer",
		panel: { page: "transactions", order: 40 },
	},
	pendingSoon: {
		label: "Pending Robux Soon",
		desc: "Shows how many pending Robux become available in the next 24 hours. It appears under Pending Robux on the Transactions page and on your communities' revenue pages. It's worked out from how long Roblox held past sales",
		panel: { page: "transactions", order: 50 },
	},
})

export const gameSpendingSettingsText = defineSettingsText(gameSpendingSettings, {
	totalSpent: {
		label: "Total Spent on Games",
		desc: "Shows how many Robux you've spent in a game. Your transactions are read in the background and kept on this device. The first total can take a few minutes after installing",
		panel: { page: "gamedetails", order: 40 },
	},
})
