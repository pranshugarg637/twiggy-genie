export class ApiError extends Error {
  constructor(readonly code: string, message: string, readonly status: number) {
    super(message);
  }
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: options.method ?? "GET",
    headers: options.body === undefined ? {} : { "Content-Type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  }).catch(() => {
    throw new ApiError("OFFLINE", "Cannot reach Twiggy. Check your connection and try again.", 0);
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(data?.error?.code ?? "UNKNOWN", data?.error?.message ?? "The Twiggy server is not answering. Look at the terminal for the reason, then try again.", response.status);
  return data as T;
}

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");
export const allergenName = (name: string) => name.replace("_", " ");
export const dietName = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Eats everything" } as const;
