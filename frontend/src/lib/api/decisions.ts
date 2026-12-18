import type {
  ApiErrorDetail,
  BriefFieldKey,
  ChatConverseResponse,
  ConfirmDecisionPayload,
  ConverseWithDecisionPayload,
  ConverseWithoutDecisionPayload,
  CreateDecisionPayload,
  DecisionDetailResponse,
  DecisionListResponse,
  DecisionType,
  DeleteDecisionResponse,
  InvestigationListResponse,
  InvestigationResponse,
  MissingFieldItem,
  RestartDecisionPayload,
  SendMessagePayload,
  UpdateDecisionPayload,
} from "@/types/decision";

const RAW_API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";

export const API_BASE_URL = RAW_API_BASE_URL.replace(/\/+$/, "");

export class ApiClientError extends Error {
  status: number;
  code?: string;
  missingFields?: MissingFieldItem[] | BriefFieldKey[];
  detail?: unknown;

  constructor(status: number, parsed: ApiErrorDetail) {
    super(parsed.message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = parsed.code;
    this.missingFields = parsed.missing_fields;
    this.detail = parsed.detail;
  }
}

function parseErrorPayload(status: number, rawBody: string): ApiErrorDetail {
  if (!rawBody) {
    return {
      message: `Request failed with status ${status}.`,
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
      return {
        message: detail,
        detail,
      };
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
              : `Request failed with status ${status}.`;
      const code =
        typeof obj.code === "string"
          ? obj.code
          : typeof parsed.code === "string"
            ? parsed.code
            : undefined;
      const missingFields = Array.isArray(obj.missing_fields)
        ? (obj.missing_fields as MissingFieldItem[] | BriefFieldKey[])
        : Array.isArray(parsed.missing_fields)
          ? parsed.missing_fields
          : undefined;

      return {
        code,
        message,
        missing_fields: missingFields,
        detail,
      };
    }
  } catch {
    return {
      message: rawBody.slice(0, 300),
    };
  }

  return {
    message: `Request failed with status ${status}.`,
  };
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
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
      parseErrorPayload(response.status, rawBody),
    );
  }

  if (!rawBody) {
    return undefined as T;
  }

  return JSON.parse(rawBody) as T;
}

export async function listDecisions(): Promise<DecisionListResponse> {
  return request<DecisionListResponse>("/api/decisions", {
    method: "GET",
  });
}

export async function createDecision(
  payload: CreateDecisionPayload,
): Promise<DecisionDetailResponse> {
  return request<DecisionDetailResponse>("/api/decisions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getDecision(
  decisionId: string,
): Promise<DecisionDetailResponse> {
  return request<DecisionDetailResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}`,
    { method: "GET" },
  );
}

export async function sendDecisionMessage(
  decisionId: string,
  payload: SendMessagePayload,
): Promise<DecisionDetailResponse> {
  return request<DecisionDetailResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function updateDecision(
  decisionId: string,
  payload: UpdateDecisionPayload,
): Promise<DecisionDetailResponse> {
  return request<DecisionDetailResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function confirmDecision(
  decisionId: string,
  payload: ConfirmDecisionPayload = {},
): Promise<DecisionDetailResponse> {
  return request<DecisionDetailResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/confirm`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function restartDecision(
  decisionId: string,
  payload: RestartDecisionPayload = { mode: "reset_current" },
): Promise<DecisionDetailResponse> {
  return request<DecisionDetailResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/restart`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteDecision(
  decisionId: string,
): Promise<DeleteDecisionResponse> {
  return request<DeleteDecisionResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}`,
    {
      method: "DELETE",
    },
  );
}

export async function triggerInvestigationGate(
  decisionId: string,
): Promise<InvestigationResponse> {
  return request<InvestigationResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/investigations`,
    {
      method: "POST",
    },
  );
}

export async function listDecisionInvestigations(
  decisionId: string,
): Promise<InvestigationListResponse> {
  return request<InvestigationListResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/investigations`,
    {
      method: "GET",
    },
  );
}

export async function getInvestigation(
  investigationId: string,
): Promise<InvestigationResponse> {
  return request<InvestigationResponse>(
    `/api/investigations/${encodeURIComponent(investigationId)}`,
    {
      method: "GET",
    },
  );
}

export async function converseWithoutDecision(
  content: string,
  decisionType: DecisionType = "feature_rollout",
): Promise<ChatConverseResponse> {
  const payload: ConverseWithoutDecisionPayload = {
    content,
    decision_type: decisionType,
  };
  return request<ChatConverseResponse>("/api/chat/converse", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function converseWithDecision(
  decisionId: string,
  content: string,
  targetField?: BriefFieldKey | null,
): Promise<ChatConverseResponse> {
  const payload: ConverseWithDecisionPayload = {
    content,
    target_field: targetField ?? null,
  };
  return request<ChatConverseResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/converse`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}
