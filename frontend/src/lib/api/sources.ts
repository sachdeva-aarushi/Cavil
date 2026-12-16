import { API_BASE_URL, ApiClientError } from "@/lib/api/decisions";
import type { ApiErrorDetail, BriefFieldKey, MissingFieldItem } from "@/types/decision";
import type {
  CsvDatasetType,
  CsvPreviewResponse,
  IngestCsvParams,
  IngestUrlPayload,
  SourceDetailResponse,
  SourceListResponse,
  SyntheticDemoPayload,
} from "@/types/source";

function parseSourceErrorPayload(
  status: number,
  rawBody: string,
): ApiErrorDetail {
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
              : `Request failed with status ${status}.`;
      const code =
        typeof obj.code === "string"
          ? obj.code
          : typeof parsed.code === "string"
            ? parsed.code
            : undefined;
      return { code, message, detail };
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

async function sourceRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  const headers = new Headers(init.headers);
  const isFormData =
    typeof FormData !== "undefined" && init.body instanceof FormData;

  if (init.body !== undefined && !isFormData && !headers.has("Content-Type")) {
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

  if (response.status === 204) {
    return undefined as T;
  }

  const rawBody = await response.text();

  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      parseSourceErrorPayload(response.status, rawBody),
    );
  }

  if (!rawBody) {
    return undefined as T;
  }

  return JSON.parse(rawBody) as T;
}

export async function previewCsvSource(
  decisionId: string,
  file: File,
  datasetType?: CsvDatasetType,
): Promise<CsvPreviewResponse> {
  const formData = new FormData();
  formData.append("file", file);
  if (datasetType) {
    formData.append("dataset_type", datasetType);
  }

  return sourceRequest<CsvPreviewResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/sources/csv/preview`,
    {
      method: "POST",
      body: formData,
    },
  );
}

export async function ingestCsvSource(
  decisionId: string,
  params: IngestCsvParams,
): Promise<SourceDetailResponse> {
  const formData = new FormData();
  formData.append("file", params.file);
  formData.append("dataset_type", params.dataset_type);

  if (params.column_mapping) {
    formData.append("column_mapping", JSON.stringify(params.column_mapping));
  }
  if (params.dataset_name && params.dataset_name.trim()) {
    formData.append("dataset_name", params.dataset_name.trim());
  }
  if (params.is_synthetic !== undefined) {
    formData.append("is_synthetic", String(params.is_synthetic));
  }

  return sourceRequest<SourceDetailResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/sources/csv`,
    {
      method: "POST",
      body: formData,
    },
  );
}

export async function loadSyntheticDemoSources(
  decisionId: string,
  payload: SyntheticDemoPayload = {},
): Promise<SourceListResponse> {
  return sourceRequest<SourceListResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/sources/synthetic-demo`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function ingestUrlSource(
  decisionId: string,
  payload: IngestUrlPayload,
): Promise<SourceDetailResponse> {
  return sourceRequest<SourceDetailResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/sources/url`,
    {
      method: "POST",
      body: JSON.stringify({
        url: payload.url.trim(),
        source_type: payload.source_type,
        ...(payload.name && payload.name.trim()
          ? { name: payload.name.trim() }
          : {}),
      }),
    },
  );
}

export async function listDecisionSources(
  decisionId: string,
): Promise<SourceListResponse> {
  return sourceRequest<SourceListResponse>(
    `/api/decisions/${encodeURIComponent(decisionId)}/sources`,
    { method: "GET" },
  );
}

export async function getSourceDetail(
  sourceId: string,
  options: { rows_limit?: number; rows_offset?: number } = {},
): Promise<SourceDetailResponse> {
  const rowsLimit = options.rows_limit ?? 100;
  const rowsOffset = options.rows_offset ?? 0;
  const query = new URLSearchParams({
    rows_limit: String(rowsLimit),
    rows_offset: String(rowsOffset),
  });

  return sourceRequest<SourceDetailResponse>(
    `/api/sources/${encodeURIComponent(sourceId)}?${query.toString()}`,
    { method: "GET" },
  );
}

export async function retrySource(
  sourceId: string,
): Promise<SourceDetailResponse> {
  return sourceRequest<SourceDetailResponse>(
    `/api/sources/${encodeURIComponent(sourceId)}/retry`,
    { method: "POST" },
  );
}

export async function deleteSource(sourceId: string): Promise<void> {
  return sourceRequest<void>(
    `/api/sources/${encodeURIComponent(sourceId)}`,
    { method: "DELETE" },
  );
}
