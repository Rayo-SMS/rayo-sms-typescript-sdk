import { RayoSmsClient, type RayoSmsClientOptions } from "../src/index.ts";

export const API_KEY = "00000000-0000-0000-0000-000000000000";
export const BASE_URL = "https://api.example.invalid";
export const MOBILE_NUMBER = "306900000001";
export const OTHER_MOBILE_NUMBER = "306900000002";

/** A fetch that records every request and answers with `respond`. */
export function fakeFetch(respond: (request: Request) => Response | Promise<Response>): {
  fetch: typeof fetch;
  requests: Request[];
} {
  const requests: Request[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    return respond(request);
  };
  return { fetch, requests };
}

/** A JSON response with the given status. */
export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** A client that talks to `fetch` instead of the network. */
export function clientWith(
  fetch: typeof globalThis.fetch,
  options: Partial<RayoSmsClientOptions> = {},
): RayoSmsClient {
  return new RayoSmsClient({ apiKey: API_KEY, baseUrl: BASE_URL, fetch, ...options });
}
