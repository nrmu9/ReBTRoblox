/** Files rather than Roblox's api (CDN assets, feeds, extension files, page html): read only, no client. */
export const fetchFile = (
	input: string | URL,
	init?: Omit<RequestInit, "method" | "body">,
): Promise<Response> => fetch(input, init)
