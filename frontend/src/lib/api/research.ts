import { API_BASE_URL, ApiClientError } from "@/lib/api/decisions";
import type { ApiErrorDetail } from "@/types/decision";
import type {
  ResearchRunListResponse,
  ResearchRunRequest,
  ResearchRunResponse,
} from "@/types/research";

function parseResearchErrorPayload(status: number, rawBody: string): ApiErrorDetail {
  if (!rawBody) {
    return {
      message: `Research API request failed with status ${status}.`,
    };
  }

  try {
    const parsed = JSON.parse(rawBody) as {
      detail?: unknown;
      message?: string;
      code?: string;
    };
    const detail = parsed.detail ?? parsed;

    if (typeof detail === "string") {
      return { message: detail, detail };
    }

    if (Array.isArray(detail)) {
      const joined = detail
        .map((item) => {
          if (item && typeof item === "object" && "msg" in item) {
            return String((item as { msg: unknown }).msg);
          }
          return JSON.stringify(item);
        })
        .join("; ");
      return {
        message: joined || `Validation error (${status}).`,
        detail,
      };
    }

    if (detail && typeof detail === "object") {
      const obj = detail as Record<string, unknown>;
      const message =
        typeof obj.message === "string"
          ? obj.message
          : typeof parsed.message === "string"
            ? parsed.message
            : `Research API request failed with status ${status}.`;
      const code =
        typeof obj.code === "string"
          ? obj.code
          : typeof parsed.code === "string"
            ? parsed.code
            : undefined;
      return { code, message, detail };
    }
  } catch {
    return { message: rawBody.slice(0, 300) };
  }

  return {
    message: `Research API request failed with status ${status}.`,
  };
}

async function researchRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers,
      cache: "no-store",
    });
  } catch (err) {
    const reason =
      err instanceof Error && err.message ? ` (${err.message})` : "";
    throw new ApiClientError(0, {
      code: "NETWORK_ERROR",
      message: `Unable to reach CAVIL API at ${API_BASE_URL}${reason}.`,
    });
  }

  const rawBody = await response.text();

  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      parseResearchErrorPayload(response.status, rawBody),
    );
  }

  if (!rawBody) {
    return undefined as T;
  }

  return JSON.parse(rawBody) as T;
}

export async function startResearchRun(
  investigationId: string,
  payload: ResearchRunRequest = {},
): Promise<ResearchRunResponse> {
  return researchRequest<ResearchRunResponse>(
    `/api/investigations/${encodeURIComponent(investigationId)}/research`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function listInvestigationResearchRuns(
  investigationId: string,
): Promise<ResearchRunListResponse> {
  return researchRequest<ResearchRunListResponse>(
    `/api/investigations/${encodeURIComponent(investigationId)}/research`,
    {
      method: "GET",
    },
  );
}

export async function getResearchRun(
  runId: string,
): Promise<ResearchRunResponse> {
  return researchRequest<ResearchRunResponse>(
    `/api/investigations/research-runs/${encodeURIComponent(runId)}`,
    {
      method: "GET",
    },
  );
}
