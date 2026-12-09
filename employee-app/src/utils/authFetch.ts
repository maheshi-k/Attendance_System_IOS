import { getAuthToken } from "./authStorage";

export const SESSION_EXPIRED_EVENT = "attendance:session-expired";

export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const token = getAuthToken();

  const headers = new Headers(init.headers);

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(input, {
    ...init,
    headers,
  });

  if (response.status === 401 && token) {
    const data = await response
      .clone()
      .json()
      .catch(() => null);

    if (data?.message === "Your session has expired. Please log in again.") {
      // Notify AuthContext that the session expired.
      // Do not clear storage here: AuthContext owns logout.
      window.dispatchEvent(
        new CustomEvent(SESSION_EXPIRED_EVENT, {
          detail: { token },
        }),
      );

      throw new Error("Your session has expired. Please log in again.");
    }
  }

  return response;
}
