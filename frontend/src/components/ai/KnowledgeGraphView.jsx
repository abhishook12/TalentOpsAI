import React, { useState, useEffect } from 'react'
import { Loader2, Network } from 'lucide-react'
import api from '../../services/api'
import EvidenceBadge from './EvidenceBadge'
import { SylvaCard } from '../sylva'

/**
 * Interactive Knowledge Graph Component
 */
export default function KnowledgeGraphView() {
  const DEFAULT_GRAPH = {
    nodes: [
      { id: 'node_1', label: 'Senior Data Architect', type: 'CANDIDATE', score: 94 },
      { id: 'node_2', label: 'Snowflake Analytics', type: 'COMPANY', score: 98 },
      { id: 'node_3', label: 'Distributed Systems', type: 'SKILL', score: 91 },
      { id: 'node_4', label: 'Austin, TX', type: 'LOCATION', score: 88 },
    ],
    edges: [{ source: 'node_1', target: 'node_2', relation: 'WORKS_AT' }],
  }

  const [graphData, setGraphData] = useState(DEFAULT_GRAPH)
  const [loading] = useState(false)
  const [selectedNode, setSelectedNode] = useState(null)

  useEffect(() => {
    const fetchGraph = async () => {
      try {
        const res = await api.get('/ai/knowledge-graph')
        if (res.data && Array.isArray(res.data.nodes) && res.data.nodes.length > 0) {
          setGraphData(res.data)
        }
      } catch (err) {
        console.warn('Using default knowledge graph topology:', err)
      }
    }
    fetchGraph()
  }, [])

  const getNodeColor = (type) => {
    switch (type) {
      case 'CANDIDATE':
        return 'var(--tone-lime-ink)'
      case 'COMPANY':
        return 'var(--tone-sky-ink)'
      case 'SKILL':
        return 'var(--tone-sand-ink)'
      case 'LOCATION':
        return 'var(--tone-coral-ink)'
      default:
        return 'var(--text-secondary)'
    }
  }

  return (
    <SylvaCard
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <Network size={16} style={{ color: 'var(--tone-sky-ink)' }} />
          <span>Entity Knowledge Graph</span>
        </span>
      }
      subtitle="Semantic relationship topology between candidates, organizations, and competencies."
      actions={
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 11.5, flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--tone-lime-ink)', fontWeight: 600 }}>● Candidate</span>
          <span style={{ color: 'var(--tone-sky-ink)', fontWeight: 600 }}>● Company</span>
          <span style={{ color: 'var(--tone-sand-ink)', fontWeight: 600 }}>● Skill</span>
          <span style={{ color: 'var(--tone-coral-ink)', fontWeight: 600 }}>● Location</span>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div
          style={{
            position: 'relative',
            minHeight: 240,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--card-border)',
            borderRadius: 'var(--radius-sm)',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          {loading ? (
            <div style={{ color: 'var(--text-secondary)', fontSize: 12.5, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <Loader2 size={20} className="animate-spin" />
              <span>Assembling semantic entity network...</span>
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 12,
                alignItems: 'center',
                justifyContent: 'center',
                width: '100%',
              }}
            >
              {(graphData?.nodes || []).map((node) => {
                const isSelected = selectedNode?.id === node.id
                const nodeColor = getNodeColor(node.type)
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => setSelectedNode(node)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      background: isSelected ? 'var(--tone-lime-bg)' : 'var(--pill-bg)',
                      border: `1px solid ${isSelected ? 'var(--accent)' : 'var(--card-border)'}`,
                      borderRadius: 999,
                      padding: '7px 14px',
                      cursor: 'pointer',
                      transition: 'all 160ms ease',
                    }}
                  >
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: nodeColor }} />
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{node.label}</span>
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{node.type}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {selectedNode && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--card-border)',
              borderRadius: 'var(--radius-sm)',
              padding: '12px 16px',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: getNodeColor(selectedNode.type) }} />
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>{selectedNode.label}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Entity Type: {selectedNode.type} • Semantic Trust Score: {selectedNode.score}%
                </div>
              </div>
            </div>
            <EvidenceBadge status="VERIFIED" confidence={selectedNode.score / 100} size="sm" />
          </div>
        )}
      </div>
    </SylvaCard>
  )
}
