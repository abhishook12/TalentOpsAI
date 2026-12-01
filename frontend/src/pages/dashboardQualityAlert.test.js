import { expect, it } from 'vitest';
import { dashboardQualityAlert } from './dashboardQualityAlert';

it.each([
  [{ data_source: 'unavailable' }, 'Data-quality metrics are unavailable; source health could not be verified.'],
  [{ data_source: 'postgres', source_healthy: false, needs_review_count: 0 }, 'Data-quality metrics are using PostgreSQL fallback because the analytics mirror is unavailable.'],
  [{ data_source: 'parquet', source_healthy: true, is_stale: true, needs_review_count: 0 }, 'Data-quality metrics are stale and refresh is in progress.'],
  [{ data_source: 'parquet', source_healthy: true, needs_review_count: 0 }, null],
  [{ data_source: 'parquet', source_healthy: true, needs_review_count: 9 }, null],
])('selects the Dashboard system alert for %j', (data, expected) => {
  expect(dashboardQualityAlert(data)).toBe(expected);
});
