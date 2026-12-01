import React from 'react'
import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import ArchiveStatusPanel from './ArchiveStatusPanel'

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}))

describe('ArchiveStatusPanel', () => {
  it('renders accepted and rejected manifests with provenance and site visibility', () => {
    const initialData = {
      configured: true,
      bucket: 'talentops-archive',
      current_usage_bytes: 2048,
      max_bucket_bytes: 943718400,
      items: [
        {
          id: 1,
          source_filename: 'recruiters_q4.xlsx',
          source_path_or_label: 'Desktop/recruiters_q4.xlsx',
          sheet_name: 'Recruiters',
          sha256_hash: 'abcdef1234567890',
          imported_by: 'admin@talentops.ai',
          ingestion_status: 'visible_in_site',
          total_rows: 42,
          total_columns: 6,
          is_visible_in_site: true,
          staged_record_count: 42,
          storage_object_path: 'archives/abcdef/Recruiters.jsonl.gz',
          retrieval_count: 2,
          rejection_reason: null,
        },
        {
          id: 2,
          source_filename: 'too_wide.xlsx',
          source_path_or_label: 'Desktop/too_wide.xlsx',
          sheet_name: 'RawDump',
          sha256_hash: '9999998888887777',
          imported_by: 'admin@talentops.ai',
          ingestion_status: 'rejected',
          total_rows: 100,
          total_columns: 14,
          is_visible_in_site: false,
          staged_record_count: 0,
          storage_object_path: null,
          retrieval_count: 0,
          rejection_reason: "Sheet 'RawDump' has 14 populated columns (maximum allowed is 10).",
        },
      ],
    }

    render(<ArchiveStatusPanel initialData={initialData} />)

    expect(screen.getByText('TalentOps Archive Import Status')).toBeTruthy()
    expect(screen.getByText('recruiters_q4.xlsx')).toBeTruthy()
    expect(screen.getByText('too_wide.xlsx')).toBeTruthy()
    expect(screen.getByText('Visible (42)')).toBeTruthy()
    expect(screen.getByText('Not in live site')).toBeTruthy()
    expect(screen.getByText("Sheet 'RawDump' has 14 populated columns (maximum allowed is 10).")).toBeTruthy()
    expect(screen.getByText('Signed URL (2)')).toBeTruthy()
  })
})
