import { API_BASE_URL, ApiClientError } from "@/lib/api/decisions";
import type {
  ApiErrorDetail,
  BriefFieldKey,
  MissingFieldItem,
} from "@/types/decision";
import type {
  EvidenceItem,
  EvidenceMatrixQueryParams,
  EvidenceMatrixResponse,
  EvidenceReviewPatchPayload,
} from "@/types/evidence";

function parseEvidenceErrorPayload(
  status: number,
  rawBody: string,
): ApiErrorDetail {
  if (!rawBody) {
    return {
      message: `Evidence API request failed with status ${status}.`,
    };
  }

  try {
    const parsed = JSON.parse(rawBody) as {
      detail?: unknown;
      message?: string;
      code?: string;
      missing_fields?: MissingFieldItem[] | BriefFieldKey[];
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
          : typeof obj.blocked_reason === "string"
            ? obj.blocked_reason
            : typeof parsed.message === "string"
              ? parsed.message
              : `Evidence API request failed with status ${status}.`;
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
    message: `Evidence API request failed with status ${status}.`,
  };
}

async function evidenceRequest<T>(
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
      parseEvidenceErrorPayload(response.status, rawBody),
    );
  }

  if (!rawBody) {
    return undefined as T;
  }

  return JSON.parse(rawBody) as T;
}

export async function getEvidenceMatrix(
  decisionId: string,
  params: EvidenceMatrixQueryParams = {},
): Promise<EvidenceMatrixResponse> {
  const search = new URLSearchParams();
  if (params.hypothesis_id) {
    search.set("hypothesis_id", params.hypothesis_id);
  }
  if (params.source_type) {
    search.set("source_type", params.source_type);
  }
  if (params.review_status) {
    search.set("review_status", params.review_status);
  }
  if (params.branch) {
    search.set("branch", params.branch);
  }
  if (params.run_id) {
    search.set("run_id", params.run_id);
  }

  const queryString = search.toString();
  const suffix = queryString ? `?${queryString}` : "";

  return evidenceRequest<EvidenceMatrixResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/evidence${suffix}`,
    {
      method: "GET",
    },
  );
}

export async function syncEvidenceMatrix(
  decisionId: string,
  runId?: string,
): Promise<EvidenceMatrixResponse> {
  return evidenceRequest<EvidenceMatrixResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/evidence/sync`,
    {
      method: "POST",
      body: JSON.stringify(runId ? { run_id: runId } : {}),
    },
  );
}

export async function verifyEvidenceMatrix(
  decisionId: string,
  runId?: string,
): Promise<EvidenceMatrixResponse> {
  return evidenceRequest<EvidenceMatrixResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/evidence/verify`,
    {
      method: "POST",
      body: JSON.stringify(runId ? { run_id: runId } : {}),
    },
  );
}

export async function reviewEvidenceItem(
  evidenceId: string,
  payload: EvidenceReviewPatchPayload,
): Promise<EvidenceItem> {
  return evidenceRequest<EvidenceItem>(
    `/api/evidence/${encodeURIComponent(evidenceId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}
