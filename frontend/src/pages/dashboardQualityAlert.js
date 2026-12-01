export function dashboardQualityAlert(data) {
  if (!data || data.data_source === 'unavailable' || data.needs_review_count == null) return 'Data-quality metrics are unavailable; source health could not be verified.';
  if (data.is_stale) return 'Data-quality metrics are stale and refresh is in progress.';
  if (!data.source_healthy) return 'Data-quality metrics are using PostgreSQL fallback because the analytics mirror is unavailable.';
  return null;
}
