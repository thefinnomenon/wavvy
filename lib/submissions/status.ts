export type SubmissionProgressState = "processing" | "completed" | "failed";

export type SubmissionStatusResponse = {
  submissionId: string;
  title: string;
  state: SubmissionProgressState;
  message?: string;
  wavv?: {
    slug: string;
    title: string;
    url: string;
  };
};
