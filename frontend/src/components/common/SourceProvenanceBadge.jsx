import React from 'react'
import { Laptop, Globe, FileSpreadsheet, UserCheck, MessageSquare } from 'lucide-react'
import { classifyCandidateSource, SOURCE_TYPES } from '../../utils/sourceProvenance'

const TONE_MAP = {
  [SOURCE_TYPES.SCOUT]: {
    bg: 'var(--tone-lime-bg, rgba(196, 239, 79, 0.16))',
    color: 'var(--tone-lime-ink, var(--text-primary))',
    border: 'color-mix(in srgb, var(--accent, #c4ef4f) 38%, transparent)',
  },
  [SOURCE_TYPES.WEB_HARVESTER]: {
    bg: 'var(--tone-sky-bg, rgba(90, 166, 236, 0.14))',
    color: 'var(--tone-sky-ink, var(--text-primary))',
    border: 'color-mix(in srgb, var(--sky, #5aa6ec) 36%, transparent)',
  },
  [SOURCE_TYPES.BULK_UPLOAD]: {
    bg: 'var(--tone-sand-bg, rgba(227, 200, 143, 0.18))',
    color: 'var(--tone-sand-ink, var(--text-primary))',
    border: 'color-mix(in srgb, var(--sand, #e3c88f) 36%, transparent)',
  },
  [SOURCE_TYPES.TEAMS]: {
    bg: 'var(--tone-sky-bg, rgba(90, 166, 236, 0.14))',
    color: 'var(--tone-sky-ink, var(--text-primary))',
    border: 'color-mix(in srgb, var(--sky, #5aa6ec) 36%, transparent)',
  },
  [SOURCE_TYPES.MANUAL]: {
    bg: 'var(--pill-bg, rgba(128, 128, 128, 0.08))',
    color: 'var(--text-secondary)',
    border: 'var(--card-border)',
  },
}

/**
 * SourceProvenanceBadge — Theme-aware Sylva visual pill indicating candidate origin.
 */
export default function SourceProvenanceBadge({
  source,
  size = 'sm',
  showIcon = true,
  detailed = false,
  className = '',
  style = {},
}) {
  const info = classifyCandidateSource(source)
  const palette = TONE_MAP[info.type] || TONE_MAP[SOURCE_TYPES.MANUAL]

  const getIcon = () => {
    const iconPx = size === 'xs' ? 10 : size === 'lg' ? 14 : 12
    switch (info.type) {
      case SOURCE_TYPES.SCOUT:
        return <Laptop size={iconPx} />
      case SOURCE_TYPES.WEB_HARVESTER:
        return <Globe size={iconPx} />
      case SOURCE_TYPES.BULK_UPLOAD:
        return <FileSpreadsheet size={iconPx} />
      case SOURCE_TYPES.TEAMS:
        return <MessageSquare size={iconPx} />
      case SOURCE_TYPES.MANUAL:
      default:
        return <UserCheck size={iconPx} />
    }
  }

  const displayText = detailed ? info.label : info.shortLabel

  const baseStyle = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: size === 'xs' ? 4 : 5,
    padding: size === 'xs' ? '2px 7px' : size === 'lg' ? '4px 11px' : '3px 9px',
    borderRadius: 9999,
    fontSize: size === 'xs' ? 10 : size === 'lg' ? 12 : 11,
    fontWeight: 650,
    letterSpacing: '0.02em',
    whiteSpace: 'nowrap',
    lineHeight: 1.2,
    background: palette.bg,
    color: palette.color,
    border: `1px solid ${palette.border}`,
    transition: 'all 0.15s ease',
    ...style,
  }

  return (
    <span className={className} style={baseStyle} title={info.description}>
      {showIcon && getIcon()}
      <span>{displayText}</span>
    </span>
  )
}
