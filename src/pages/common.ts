// Site-wide features live in src/feat (FEATURES, src/feat/features.ts); these are the old homes of
// shared helpers, kept so older imports still work.

/** @deprecated use @/core/page */
export { onPageLoad, onPageReset, pageLoad } from "@/core/page"
/** @deprecated use @/core/user */
export { loggedInUser, loggedInUserPromise, setLoggedInUser } from "@/core/user"
/** @deprecated use @/core/util */
export { formatNumber, formatUrlName } from "@/core/util"
/** @deprecated use @/core/elements */
export { keepText, onMouseEnter, redirectEvents } from "@/core/elements"
/** @deprecated use @/core/download */
export { startDownload } from "@/core/download"
/** @deprecated use @/core/angularTemplates */
export { modifyAngularTemplate } from "@/core/angularTemplates"
/** @deprecated use @/ui/legacyPager */
export { createPager, type Pager } from "@/ui/legacyPager"
/** @deprecated use @/rbx/assetTypes */
export {
	AccessoryAssetTypeIds,
	AnimationPreviewAssetTypeIds,
	getAssetFileType,
	WearableAssetTypeIds,
} from "@/rbx/assetTypes"
/** @deprecated use @/feat/assetTools/previewer */
export { initPreview, loadPreviewer } from "@/feat/assetTools/previewer"
/** @deprecated use @/feat/assetTools/explorer */
export { initExplorer } from "@/feat/assetTools/explorer"
/** @deprecated use @/feat/assetTools/downloadButton */
export { initDownloadButton } from "@/feat/assetTools/downloadButton"
/** @deprecated use @/feat/assetTools/contentButton */
export { initContentButton } from "@/feat/assetTools/contentButton"
/** @deprecated use @/feat/robloxExperiments */
export { robloxExperiments } from "@/feat/robloxExperiments"
