import { loadCSS } from "@/runtime/page"

const STYLES_TIMEOUT = 1000

export const panelStyles = (): Promise<void> => loadCSS("css/settingsmodal.css", STYLES_TIMEOUT)
