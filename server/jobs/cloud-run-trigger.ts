import { GoogleAuth, type JWTInput } from "google-auth-library";

import { serverEnv } from "@/lib/env/server";

const CLOUD_PLATFORM_SCOPE = "https://www.googleapis.com/auth/cloud-platform";

export type CloudRunTriggerResult =
  | {
      triggered: false;
      reason: "not_configured";
    }
  | {
      triggered: true;
      operationName?: string;
      response: unknown;
    };

export async function triggerSubmissionCloudRunJob(input: {
  submissionId: string;
}): Promise<CloudRunTriggerResult> {
  if (!isCloudRunProcessingConfigured()) {
    return {
      triggered: false,
      reason: "not_configured",
    };
  }

  const projectId = serverEnv.CLOUD_RUN_PROCESSING_PROJECT_ID;
  const region = serverEnv.CLOUD_RUN_PROCESSING_REGION;
  const serviceUrl = serverEnv.CLOUD_RUN_PROCESSING_SERVICE_URL;
  const queueName = serverEnv.CLOUD_RUN_PROCESSING_QUEUE_NAME;
  const invokerServiceAccount =
    serverEnv.CLOUD_RUN_PROCESSING_INVOKER_SERVICE_ACCOUNT;
  const jobName = serverEnv.CLOUD_RUN_PROCESSING_JOB_NAME;

  if (
    !projectId ||
    !region ||
    (!serviceUrl && !jobName) ||
    (serviceUrl && (!queueName || !invokerServiceAccount))
  ) {
    return {
      triggered: false,
      reason: "not_configured",
    };
  }

  const accessToken = await getAccessToken();
  const target = serviceUrl
    ? `https://cloudtasks.googleapis.com/v2/projects/${encodeURIComponent(
        projectId,
      )}/locations/${encodeURIComponent(region)}/queues/${encodeURIComponent(
        queueName!,
      )}/tasks`
    : `https://run.googleapis.com/v2/projects/${encodeURIComponent(
        projectId,
      )}/locations/${encodeURIComponent(region)}/jobs/${encodeURIComponent(
        jobName!,
      )}:run`;
  const response = await fetch(target, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(
      serviceUrl
        ? buildCloudTasksCreateRequest({
            ...input,
            serviceUrl,
            invokerServiceAccount: invokerServiceAccount!,
          })
        : buildCloudRunJobRunRequest(input),
    ),
  });
  const result = await readJsonResponse(response);

  if (!response.ok) {
    throw new Error(
      `Cloud Run job trigger failed: HTTP ${response.status} ${response.statusText}. ${errorMessage(
        result,
      )}`,
    );
  }

  return {
    triggered: true,
    operationName: operationName(result),
    response: result,
  };
}

export function buildCloudTasksCreateRequest(input: {
  submissionId: string;
  serviceUrl: string;
  invokerServiceAccount: string;
}) {
  return {
    task: {
      httpRequest: {
        httpMethod: "POST",
        url: `${input.serviceUrl.replace(/\/$/, "")}/process`,
        headers: { "Content-Type": "application/json" },
        body: Buffer.from(
          JSON.stringify({ submissionId: input.submissionId }),
        ).toString("base64"),
        oidcToken: {
          serviceAccountEmail: input.invokerServiceAccount,
          audience: input.serviceUrl,
        },
      },
      dispatchDeadline: serverEnv.CLOUD_RUN_PROCESSING_TASK_TIMEOUT ?? "900s",
    },
  };
}

export function buildCloudRunJobRunRequest(
  target: { submissionId: string } | string,
) {
  const input = typeof target === "string" ? { submissionId: target } : target;
  const args = [
    "node",
    "dist/worker.cjs",
    `--submission-id=${input.submissionId}`,
  ];
  const env = [
    {
      name: "WAVVY_SUBMISSION_ID",
      value: input.submissionId,
    },
  ];

  return {
    overrides: {
      containerOverrides: [
        {
          args,
          env,
        },
      ],
      taskCount: 1,
      ...(serverEnv.CLOUD_RUN_PROCESSING_TASK_TIMEOUT
        ? { timeout: serverEnv.CLOUD_RUN_PROCESSING_TASK_TIMEOUT }
        : {}),
    },
  };
}

function isCloudRunProcessingConfigured() {
  const isEnabled =
    process.env.NODE_ENV === "production" ||
    serverEnv.CLOUD_RUN_PROCESSING_ENABLED === "1" ||
    serverEnv.CLOUD_RUN_PROCESSING_ENABLED === "true";

  if (!isEnabled) {
    return false;
  }

  return Boolean(
    serverEnv.CLOUD_RUN_PROCESSING_PROJECT_ID &&
    serverEnv.CLOUD_RUN_PROCESSING_REGION &&
    (serverEnv.CLOUD_RUN_PROCESSING_SERVICE_URL
      ? serverEnv.CLOUD_RUN_PROCESSING_QUEUE_NAME &&
        serverEnv.CLOUD_RUN_PROCESSING_INVOKER_SERVICE_ACCOUNT
      : serverEnv.CLOUD_RUN_PROCESSING_JOB_NAME),
  );
}

async function getAccessToken() {
  const auth = new GoogleAuth({
    scopes: [CLOUD_PLATFORM_SCOPE],
    credentials: parseServiceAccountCredentials(),
  });
  const accessToken = await auth.getAccessToken();

  if (!accessToken) {
    throw new Error("Google Cloud auth did not return an access token.");
  }

  return accessToken;
}

function parseServiceAccountCredentials(): JWTInput | undefined {
  if (!serverEnv.GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON) {
    return undefined;
  }

  const parsed = JSON.parse(serverEnv.GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON) as
    JWTInput | undefined;

  if (parsed?.private_key) {
    parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
  }

  return parsed;
}

async function readJsonResponse(response: Response) {
  const text = await response.text();

  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {
      message: text,
    };
  }
}

function errorMessage(result: unknown) {
  if (!result || typeof result !== "object") {
    return "";
  }

  if ("error" in result) {
    const error = result.error;

    if (error && typeof error === "object" && "message" in error) {
      return String(error.message);
    }
  }

  if ("message" in result) {
    return String(result.message);
  }

  return "";
}

function operationName(result: unknown) {
  if (!result || typeof result !== "object" || !("name" in result)) {
    return undefined;
  }

  const name = result.name;

  return typeof name === "string" ? name : undefined;
}
