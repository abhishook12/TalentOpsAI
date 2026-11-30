import React, { useState } from 'react'
import { toast } from 'react-hot-toast'
import { X, Sparkles } from 'lucide-react'
import api from '../../services/api'
import { SylvaButton, SylvaBadge } from '../sylva'

/**
 * Natural Language Semantic Filter Builder
 */
export default function NaturalLanguageFilter({ onApplyFilters }) {
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [activeChips, setActiveChips] = useState([])

  const handleParse = async (e) => {
    if (e) e.preventDefault()
    if (!input.trim()) return

    try {
      setLoading(true)
      const res = await api.post('/ai/search-filter', { query: input })
      const data = res.data

      const chips = []
      if (data.company) chips.push({ key: 'company', label: `Company: ${data.company}`, value: data.company })
      if (data.state) chips.push({ key: 'state', label: `State: ${data.state}`, value: data.state })
      if (data.title) chips.push({ key: 'title', label: `Role: ${data.title}`, value: data.title })
      if (data.has_phone) chips.push({ key: 'has_phone', label: 'Has Phone', value: true })
      if (data.missing_email) chips.push({ key: 'missing_email', label: 'Missing Email', value: true })

      setActiveChips(chips)
      if (onApplyFilters) {
        onApplyFilters(data)
      }
      toast.success(`Parsed ${chips.length} filter tags!`)
    } catch (err) {
      console.error('Filter parse error:', err)
      toast.error('Failed to parse query.')
    } finally {
      setLoading(false)
    }
  }

  const handleRemoveChip = (key) => {
    const updated = activeChips.filter((c) => c.key !== key)
    setActiveChips(updated)
    const newFilters = {}
    updated.forEach((c) => {
      newFilters[c.key] = c.value
    })
    if (onApplyFilters) {
      onApplyFilters(newFilters)
    }
  }

  return (
    <div
      className="sylva-card"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: '12px 16px',
      }}
    >
      <form onSubmit={handleParse} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 260px' }}>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Conversational filter... (e.g. 'Engineers in Texas with phone numbers')"
          />
        </div>
        <SylvaButton
          type="submit"
          variant="primary"
          size="sm"
          disabled={loading || !input.trim()}
          loading={loading}
          icon={Sparkles}
        >
          {loading ? 'Parsing...' : 'Apply Filter'}
        </SylvaButton>
      </form>

      {activeChips.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>Active Filters:</span>
          {activeChips.map((chip) => (
            <SylvaBadge key={chip.key} tone="lime">
              <span>{chip.label}</span>
              <button
                type="button"
                onClick={() => handleRemoveChip(chip.key)}
                aria-label={`Remove ${chip.label}`}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'inherit',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                <X size={11} />
              </button>
            </SylvaBadge>
          ))}
          <button
            type="button"
            onClick={() => {
              setActiveChips([])
              if (onApplyFilters) onApplyFilters({})
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-secondary)',
              fontSize: 11.5,
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            Clear all
          </button>
        </div>
      )}
    </div>
  )
}
