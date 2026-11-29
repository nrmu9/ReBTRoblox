import { pageInit } from "@/core/page"
import { initBulkUnblock } from "@/feat/bulkUnblock"
import { SETTINGS } from "@/feat/settings"

pageInit.account = () => {
	if (SETTINGS.get("general.bulkUnblock")) {
		initBulkUnblock()
	}
}
