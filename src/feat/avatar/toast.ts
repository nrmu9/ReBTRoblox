import { toast, type Toast, type ToastAction } from "@/ui/toast"

/** @deprecated use Toast from @/ui/toast */
export type AvatarToast = Toast

/** @deprecated use toast from @/ui/toast */
export const avatarToast = (text: string, action?: ToastAction): AvatarToast =>
	toast({ text, ...(action && { action }), className: "btr-avatar-toast" })
