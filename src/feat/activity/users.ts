import { getUsers } from "@/rbx/requests"
// Banned users included, so a log can show who someone was even after they are gone.

export type UserName = { name: string; displayName: string }

export const userNames = async (userIds: number[]): Promise<Map<number, UserName>> =>
	new Map(
		(await getUsers(userIds)).map((user) => [
			user.id,
			{ name: user.name, displayName: user.displayName },
		]),
	)
