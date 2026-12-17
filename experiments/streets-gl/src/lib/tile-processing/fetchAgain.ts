// Asks again after a network hiccup or a server error. An answer such as "not found" is final
export default async function fetchAgain(url: string, options?: RequestInit, tries: number = 3): Promise<Response> {
	for (let i = 1; ; i++) {
		try {
			const response = await fetch(url, options);

			if ((response.status < 500 && response.status !== 429) || i >= tries) {
				return response;
			}
		} catch (error) {
			if (i >= tries) {
				throw error;
			}
		}

		await new Promise(resolve => setTimeout(resolve, 700 * 2 ** i * (0.7 + Math.random() * 0.6)));
	}
}
