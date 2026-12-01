import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import DataQualityStatus from './DataQualityStatus';

describe('source status shared by Dashboard and Analytics', () => {
  for (const [source, healthy, stale, expected] of [
    ['parquet', true, false, 'Current'],
    ['postgres', false, false, 'Degraded'],
    ['parquet', true, true, 'Stale'],
    ['unavailable', false, false, 'Unavailable'],
  ]) {
    it(`renders ${expected}`, () => {
      const html = renderToStaticMarkup(<DataQualityStatus data={{ data_source: source, source_healthy: healthy, is_stale: stale }} />);
      expect(html).toContain(expected);
      expect(html).toContain(source);
    });
  }
});
