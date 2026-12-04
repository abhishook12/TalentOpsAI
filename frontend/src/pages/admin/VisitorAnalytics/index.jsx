import React, { useState } from 'react'
import { Activity, LayoutDashboard, Globe, Monitor } from 'lucide-react'
import OverviewTab from './OverviewTab'
import LiveVisitorsTab from './LiveVisitorsTab'
import GeographyTab from './GeographyTab'
import DevicesTab from './DevicesTab'
import { SylvaPageHeader, SylvaTabs } from '../../../components/sylva'

export default function VisitorAnalytics() {
  const [activeTab, setActiveTab] = useState('overview')

  const tabs = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'live', label: 'Realtime', icon: Activity },
    { id: 'geography', label: 'Geography', icon: Globe },
    { id: 'devices', label: 'Browsers & Devices', icon: Monitor },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <SylvaPageHeader
        eyebrow="Administration • Telemetry"
        title="Visitor Analytics"
        highlight="Analytics"
        subtitle="Monitor real-time user intelligence, engagement, and session health."
      />

      <div style={{ overflowX: 'auto' }}>
        <SylvaTabs items={tabs} value={activeTab} onChange={setActiveTab} ariaLabel="Visitor analytics sections" />
      </div>

      <div style={{ minHeight: 400 }}>
        {activeTab === 'overview' && <OverviewTab />}
        {activeTab === 'live' && <LiveVisitorsTab />}
        {activeTab === 'geography' && <GeographyTab />}
        {activeTab === 'devices' && <DevicesTab />}
      </div>
    </div>
  )
}
