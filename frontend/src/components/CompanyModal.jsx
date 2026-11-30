import React, { useState, useEffect } from 'react'
import { Building2, AlertCircle } from 'lucide-react'
import api, { getErrorMessage } from '../services/api'
import { SylvaDialog, SylvaButton } from './sylva'

export default function CompanyModal({ company, onClose, onSave }) {
  const [formData, setFormData] = useState({
    company_name: '',
    website: '',
    email_pattern: '',
    industry: '',
    location: '',
    notes: '',
    is_active: true,
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (company) {
      setFormData({
        company_name: company.company_name || '',
        website: company.website || '',
        email_pattern: company.email_pattern || '',
        industry: company.industry || '',
        location: company.location || '',
        notes: company.notes || '',
        is_active: company.is_active !== false,
      })
    }
  }, [company])

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target
    setFormData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!formData.company_name.trim()) {
      setError('Company name is required.')
      return
    }

    setSaving(true)
    setError('')
    try {
      if (company && company.company_id) {
        const { data } = await api.put(`/companies/${company.company_id}`, formData)
        onSave(data)
      } else {
        const { data } = await api.post('/companies/', formData)
        onSave(data)
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to save company.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SylvaDialog
      isOpen={true}
      onClose={onClose}
      maxWidth={520}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              width: 32,
              height: 32,
              borderRadius: 10,
              background: 'var(--tone-lime-bg)',
              color: 'var(--tone-lime-ink)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Building2 size={16} />
          </span>
          <span>{company ? 'Edit Company' : 'Add Company'}</span>
        </span>
      }
      subtitle={company ? `Updating details for ${company.company_name}` : 'Create a new company record'}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {error && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '10px 14px',
              background: 'var(--tone-coral-bg)',
              color: 'var(--tone-coral-ink)',
              borderRadius: 'var(--radius-sm)',
              fontSize: 13,
            }}
          >
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Company Name *
            </label>
            <input type="text" name="company_name" value={formData.company_name} onChange={handleChange} placeholder="e.g. Apex Staffing" required />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Website
            </label>
            <input type="text" name="website" value={formData.website} onChange={handleChange} placeholder="e.g. apex.com" />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Location / State
            </label>
            <input type="text" name="location" value={formData.location} onChange={handleChange} placeholder="e.g. Austin, TX" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Industry
            </label>
            <input type="text" name="industry" value={formData.industry} onChange={handleChange} placeholder="e.g. IT Staffing" />
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            Email Pattern (Optional)
          </label>
          <input type="text" name="email_pattern" value={formData.email_pattern} onChange={handleChange} placeholder="e.g. {f}{last}@apex.com" />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            Notes
          </label>
          <textarea
            name="notes"
            value={formData.notes}
            onChange={handleChange}
            placeholder="Add any relevant information about this company..."
            style={{ resize: 'vertical', minHeight: 68 }}
          />
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-primary)', cursor: 'pointer', userSelect: 'none' }}>
          <input type="checkbox" name="is_active" checked={formData.is_active} onChange={handleChange} style={{ cursor: 'pointer', width: 'auto' }} />
          <span>Active Company</span>
        </label>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
          <SylvaButton type="button" variant="glass" onClick={onClose}>
            Cancel
          </SylvaButton>
          <SylvaButton type="submit" variant="primary" loading={saving}>
            {saving ? 'Saving...' : 'Save Company'}
          </SylvaButton>
        </div>
      </form>
    </SylvaDialog>
  )
}
