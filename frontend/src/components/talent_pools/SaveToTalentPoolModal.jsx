import React, { useState, useEffect } from 'react'
import { FolderPlus, Users, Check, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import api from '../../services/api'
import { SylvaDialog, SylvaButton, SylvaBadge } from '../sylva'

export default function SaveToTalentPoolModal({ isOpen, onClose, recruiterIds = [], onSaved }) {
  const [pools, setPools] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedPoolId, setSelectedPoolId] = useState('')
  const [isCreatingNew, setIsCreatingNew] = useState(false)
  const [newPoolName, setNewPoolName] = useState('')
  const [newPoolTargetRole, setNewPoolTargetRole] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (isOpen) {
      loadPools()
    }
  }, [isOpen])

  const loadPools = async () => {
    setLoading(true)
    try {
      const res = await api.get('/talent-pools')
      setPools(res.data || [])
      if (res.data && res.data.length > 0) {
        setSelectedPoolId(res.data[0].id)
      } else {
        setIsCreatingNew(true)
      }
    } catch {
      toast.error('Failed to load talent pools')
    } finally {
      setLoading(false)
    }
  }

  const handleSave = async () => {
    if (recruiterIds.length === 0) {
      toast.error('No candidates selected')
      return
    }

    setSaving(true)
    try {
      let targetPoolId = selectedPoolId

      if (isCreatingNew) {
        if (!newPoolName.trim()) {
          toast.error('Please enter a name for the talent pool')
          setSaving(false)
          return
        }
        const createRes = await api.post('/talent-pools', {
          name: newPoolName.trim(),
          target_role: newPoolTargetRole.trim(),
          tags: ['Sourced'],
        })
        targetPoolId = createRes.data.id
      }

      const res = await api.post(`/talent-pools/${targetPoolId}/add-recruiters`, {
        recruiter_ids: recruiterIds,
      })

      toast.success(`Saved ${res.data.added_count} candidates to Talent Pool!`)
      if (onSaved) onSaved(targetPoolId)
      onClose()
    } catch (err) {
      toast.error('Failed to save to talent pool: ' + (err.response?.data?.detail || err.message))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SylvaDialog
      isOpen={isOpen}
      onClose={onClose}
      maxWidth={460}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: 'var(--accent)',
              color: 'var(--accent-ink)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <FolderPlus size={16} />
          </span>
          <span>Save to Talent Pool</span>
          <SylvaBadge tone="lime">{recruiterIds.length} Selected</SylvaBadge>
        </span>
      }
      subtitle="Organize candidates into custom lists for future outreach."
      footer={
        <>
          <SylvaButton type="button" variant="glass" onClick={onClose}>
            Cancel
          </SylvaButton>
          <SylvaButton
            type="button"
            variant="primary"
            onClick={handleSave}
            loading={saving}
            disabled={saving || (isCreatingNew && !newPoolName.trim()) || (!isCreatingNew && !selectedPoolId)}
            icon={Check}
          >
            Save Candidates
          </SylvaButton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {loading ? (
          <div style={{ padding: '28px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, color: 'var(--text-muted)' }}>
            <Loader2 size={22} className="animate-spin" style={{ color: 'var(--accent-ink)' }} />
            <span style={{ fontSize: 12.5 }}>Loading talent pools...</span>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>Target Talent Pool</span>
              <button
                type="button"
                onClick={() => setIsCreatingNew(!isCreatingNew)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--tone-sky-ink)',
                  cursor: 'pointer',
                }}
              >
                {isCreatingNew ? 'Choose Existing Pool' : '+ Create New Pool'}
              </button>
            </div>

            {!isCreatingNew ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 220, overflowY: 'auto', paddingRight: 2 }}>
                {pools.length > 0 ? (
                  pools.map((p) => {
                    const selected = selectedPoolId === p.id
                    return (
                      <div
                        key={p.id}
                        onClick={() => setSelectedPoolId(p.id)}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 'var(--radius-sm)',
                          border: selected ? '1px solid var(--accent)' : '1px solid var(--card-border)',
                          background: selected ? 'var(--tone-lime-bg)' : 'var(--bg-elevated)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          transition: 'all 140ms ease',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <Users size={15} style={{ color: selected ? 'var(--tone-lime-ink)' : 'var(--text-muted)', flexShrink: 0 }} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{p.name}</div>
                            {p.target_role && (
                              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{p.target_role}</div>
                            )}
                          </div>
                        </div>
                        <SylvaBadge tone={selected ? 'lime' : 'neutral'}>{p.total_members} candidates</SylvaBadge>
                      </div>
                    )
                  })
                ) : (
                  <div style={{ textAlign: 'center', padding: '16px 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
                    No talent pools yet. Create one below.
                  </div>
                )}
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  padding: 14,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--card-border)',
                  background: 'var(--bg-elevated)',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>Pool Name</label>
                  <input
                    type="text"
                    value={newPoolName}
                    onChange={(e) => setNewPoolName(e.target.value)}
                    placeholder="e.g. Q3 Healthcare Specialists"
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <label style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Target Role / Specialization (Optional)
                  </label>
                  <input
                    type="text"
                    value={newPoolTargetRole}
                    onChange={(e) => setNewPoolTargetRole(e.target.value)}
                    placeholder="e.g. Senior Informaticist"
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </SylvaDialog>
  )
}
