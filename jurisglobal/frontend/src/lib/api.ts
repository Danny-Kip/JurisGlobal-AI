const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function toMessage(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((d) =>
        d && typeof d.msg === "string"
          ? d.msg.replace(/^Value error, /, "")
          : "Invalid input",
      )
      .join(". ");
  }
  return "Something went wrong. Try again.";
}

interface Options {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  token?: string | null;
}

export async function api<T>(
  path: string,
  { method = "GET", body, token }: Options = {},
): Promise<T> {
  let res: Response;
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        ...(body !== undefined && !isFormData
          ? { "Content-Type": "application/json" }
          : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body:
        body === undefined
          ? undefined
          : isFormData
            ? body
            : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      0,
      "Cannot reach the server. Check that the backend is running.",
    );
  }

  if (!res.ok) {
    let detail: unknown = null;
    try {
      detail = (await res.json()).detail;
    } catch {
      // the error response was not JSON
    }
    throw new ApiError(res.status, toMessage(detail));
  }

  return (await res.json()) as T;
}