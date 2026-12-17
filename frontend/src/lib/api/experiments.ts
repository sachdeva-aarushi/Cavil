import { API_BASE_URL, ApiClientError } from "@/lib/api/decisions";
import type { ApiErrorDetail } from "@/types/decision";
import type {
  DecisionRecordExportResponse,
  ExperimentApprovalRequest,
  ExperimentCreateRequest,
  ExperimentListResponse,
  ExperimentPatchRequest,
  ExperimentResponse,
} from "@/types/experiment";

function parseExperimentError(status: number, rawBody: string): ApiErrorDetail {
  if (!rawBody) {
    return { message: `Experiment API request failed with status ${status}.` };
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
        .map((item) =>
          item && typeof item === "object" && "msg" in item
            ? String((item as { msg: unknown }).msg)
            : JSON.stringify(item),
        )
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
            : `Experiment API request failed with status ${status}.`;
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
  return { message: `Experiment API request failed with status ${status}.` };
}

async function experimentRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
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
      parseExperimentError(response.status, rawBody),
    );
  }
  if (!rawBody) return undefined as T;
  return JSON.parse(rawBody) as T;
}

export async function listExperiments(
  decisionId: string,
): Promise<ExperimentListResponse> {
  return experimentRequest(
    `/api/decisions/${encodeURIComponent(decisionId)}/experiments`,
  );
}

export async function compileExperiment(
  decisionId: string,
  payload: ExperimentCreateRequest = {},
): Promise<ExperimentResponse> {
  return experimentRequest(
    `/api/decisions/${encodeURIComponent(decisionId)}/experiments`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function getExperiment(
  decisionId: string,
  experimentId: string,
): Promise<ExperimentResponse> {
  return experimentRequest(
    `/api/decisions/${encodeURIComponent(decisionId)}/experiments/${encodeURIComponent(experimentId)}`,
  );
}

export async function patchExperiment(
  decisionId: string,
  experimentId: string,
  payload: ExperimentPatchRequest,
): Promise<ExperimentResponse> {
  return experimentRequest(
    `/api/decisions/${encodeURIComponent(decisionId)}/experiments/${encodeURIComponent(experimentId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function approveExperiment(
  decisionId: string,
  experimentId: string,
  payload: ExperimentApprovalRequest,
): Promise<ExperimentResponse> {
  return experimentRequest(
    `/api/decisions/${encodeURIComponent(decisionId)}/experiments/${encodeURIComponent(experimentId)}/approve`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function exportDecisionRecord(
  decisionId: string,
  experimentId: string,
): Promise<DecisionRecordExportResponse> {
  const query = new URLSearchParams({ experiment_id: experimentId });
  return experimentRequest(
    `/api/decisions/${encodeURIComponent(decisionId)}/export?${query.toString()}`,
  );
}
