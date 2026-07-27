export type AnalyticsEventName =
  | "search_submitted"
  | "search_result_count"
  | "wave_preview_started"
  | "wave_preview_completed"
  | "audio_share_clicked"
  | "video_share_clicked"
  | "audio_download"
  | "video_download"
  | "copy_link"
  | "upload_started"
  | "submission_completed"
  | "failed_search"
  | "account_created";

export interface AnalyticsAdapter {
  track(
    name: AnalyticsEventName,
    metadata?: Record<string, unknown>,
  ): Promise<void>;
}

export const noopAnalytics: AnalyticsAdapter = {
  async track() {
    // Playback and sharing must never block on analytics.
  },
};
