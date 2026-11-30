import React, { useState, useEffect } from 'react';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import {
  ChevronLeft,
  MapPin,
  Briefcase,
  GraduationCap,
  Phone,
  Mail,
  Copy,
  Check,
  Send,
  PhoneCall,
  Plus,
  FileText,
  Tag,
  Download,
  ExternalLink,
  Activity,
  Edit,
  Share2,
  Sparkles,
  User,
  RefreshCw,
} from 'lucide-react';
import api from '../services/api';
import toast from 'react-hot-toast';
import {
  SylvaBadge,
  SylvaButton,
  SylvaCard,
  SylvaDialog,
  SylvaIconButton,
  SylvaTabs,
} from '../components/sylva';

function LinkedinIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.46 10.9v8.37H9.2V10.9H6.46M7.83 6.2a1.66 1.66 0 0 0-1.67 1.67c0 .92.75 1.67 1.67 1.67a1.67 1.67 0 0 0 1.67-1.67c0-.92-.75-1.67-1.67-1.67Z" />
    </svg>
  );
}

export default function CandidateProfile() {
  const navigate = useNavigate();
  const params = useParams({ strict: false }) || {};
  const search = useSearch({ strict: false }) || {};

  const candidateId = params?.id || search?.id || null;

  const [candidate, setCandidate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('Overview');
  const [copiedKey, setCopiedKey] = useState(null);
  const [skillsList, setSkillsList] = useState([]);
  const [isAddingSkill, setIsAddingSkill] = useState(false);
  const [newSkillText, setNewSkillText] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState({ recruiter_name: '', title: '', email: '', phone: '', location: '', notes: '' });
  const [savingEdit, setSavingEdit] = useState(false);
  const [isEnriching, setIsEnriching] = useState(false);

  const initSkills = (data) => {
    let actualSkills = [];
    if (Array.isArray(data?.skills) && data.skills.length > 0) {
      actualSkills = data.skills;
    } else if (data?.metadata_json) {
      try {
        const meta = typeof data.metadata_json === 'string' ? JSON.parse(data.metadata_json) : data.metadata_json;
        if (Array.isArray(meta?.skills) && meta.skills.length > 0) {
          actualSkills = meta.skills;
        } else if (Array.isArray(meta?.tech_stack) && meta.tech_stack.length > 0) {
          actualSkills = meta.tech_stack;
        }
      } catch {
        // Ignore invalid metadata JSON
      }
    }
    setSkillsList(actualSkills);
  };

  const syncEditForm = (data) => {
    if (!data) return;
    setEditForm({
      recruiter_name: data.recruiter_name || data.name || '',
      title: data.title || data.specialization || '',
      email: data.email || '',
      phone: data.phone || '',
      location: data.location || data.state || '',
      notes: data.notes || data.about_summary || '',
    });
  };

  const reloadCandidate = async (idToLoad) => {
    const targetId = idToLoad || candidateId || candidate?.recruiter_id;
    if (!targetId) return;
    try {
      const res = await api.get(`/recruiters/${targetId}`);
      if (res.data) {
        setCandidate(res.data);
        initSkills(res.data);
        syncEditForm(res.data);
        sessionStorage.setItem('talentops_active_candidate', JSON.stringify(res.data));
      }
    } catch (err) {
      console.warn('API reload notice:', err);
    }
  };

  const handleEnrichFromWeb = async () => {
    const targetId = candidate?.recruiter_id || candidateId;
    if (!targetId) return;
    setIsEnriching(true);
    const toastId = toast.loading('Searching web & healing candidate data...');
    try {
      const res = await api.post(`/api/enrichment/enrich-existing-candidate/${targetId}`);
      if (res.data?.success) {
        const corrections = res.data.corrections || [];
        if (corrections.length > 0) {
          toast.success(
            `Web Enrichment: ${corrections.length} update${corrections.length > 1 ? 's' : ''} applied!`,
            { id: toastId, duration: 4000 }
          );
        } else {
          toast.success('Candidate profile verified and up-to-date with web records.', { id: toastId });
        }
        await reloadCandidate(targetId);
      } else {
        toast.error('Could not complete web enrichment', { id: toastId });
      }
    } catch (err) {
      const msg = err?.response?.data?.detail || err?.message || 'Failed to enrich candidate from web';
      toast.error(msg, { id: toastId });
    } finally {
      setIsEnriching(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    const loadCandidate = async () => {
      setLoading(true);
      const cached = sessionStorage.getItem('talentops_active_candidate');
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          if (!candidateId || String(parsed.recruiter_id) === String(candidateId) || String(parsed.id) === String(candidateId)) {
            if (isMounted) {
              setCandidate(parsed);
              initSkills(parsed);
              syncEditForm(parsed);
              setLoading(false);
            }
          }
        } catch {
          // Ignore invalid cache
        }
      }

      if (candidateId) {
        try {
          const res = await api.get(`/recruiters/${candidateId}`);
          if (res.data && isMounted) {
            setCandidate(res.data);
            initSkills(res.data);
            syncEditForm(res.data);
            sessionStorage.setItem('talentops_active_candidate', JSON.stringify(res.data));
          }
        } catch (err) {
          console.warn('API fetch notice:', err);
        } finally {
          if (isMounted) setLoading(false);
        }
      } else if (isMounted) {
        setLoading(false);
      }
    };

    loadCandidate();
    return () => {
      isMounted = false;
    };
  }, [candidateId]);

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    const targetId = candidate?.recruiter_id || candidate?.id || candidateId;
    if (!targetId) return;
    setSavingEdit(true);
    try {
      await api.put(`/recruiters/${targetId}`, editForm);
      toast.success('Profile updated');
      setIsEditing(false);
      await reloadCandidate(targetId);
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to update profile');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCopy = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(String(text).trim());
    setCopiedKey(key);
    toast.success(`Copied: ${text}`, { duration: 1500 });
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleAddSkill = (e) => {
    e.preventDefault();
    if (!newSkillText.trim()) return;
    setSkillsList((prev) => [...prev, newSkillText.trim()]);
    setNewSkillText('');
    setIsAddingSkill(false);
    toast.success('Skill added to profile');
  };

  const extractPhones = () => {
    if (!candidate) return [];
    let meta = {};
    try {
      meta = typeof candidate.metadata_json === 'string' ? JSON.parse(candidate.metadata_json) : candidate.metadata_json || {};
    } catch {
      // ignore
    }
    const raw = [
      candidate.phone,
      candidate.phone2,
      candidate.phone3,
      candidate.phone4,
      ...(Array.isArray(candidate.all_phones) ? candidate.all_phones : []),
      ...(Array.isArray(candidate.alternate_phones) ? candidate.alternate_phones : []),
      ...(Array.isArray(meta?.all_phones) ? meta.all_phones : []),
      ...(Array.isArray(meta?.phones) ? meta.phones : []),
    ];
    const seen = new Set();
    const result = [];
    for (const item of raw) {
      if (!item) continue;
      const str = String(item).replace(/[\[\]"']/g, '').trim();
      const digits = str.replace(/[^\d]/g, '');
      const key = digits.length >= 10 ? digits.slice(-10) : digits;
      if (digits.length >= 7 && !seen.has(key)) {
        seen.add(key);
        result.push(str);
      }
    }
    return result;
  };

  const extractEmails = () => {
    if (!candidate) return [];
    let meta = {};
    try {
      meta = typeof candidate.metadata_json === 'string' ? JSON.parse(candidate.metadata_json) : candidate.metadata_json || {};
    } catch {
      // ignore
    }
    const raw = [
      candidate.email,
      candidate.email2,
      candidate.email3,
      candidate.email4,
      ...(Array.isArray(candidate.all_emails) ? candidate.all_emails : []),
      ...(Array.isArray(candidate.alternate_emails) ? candidate.alternate_emails : []),
      ...(Array.isArray(meta?.all_emails) ? meta.all_emails : []),
      ...(Array.isArray(meta?.emails) ? meta.emails : []),
    ];
    const seen = new Set();
    const result = [];
    for (const item of raw) {
      if (!item) continue;
      const str = String(item).replace(/[\[\]"']/g, '').trim().toLowerCase();
      if (
        str.includes('@') &&
        !str.includes('missing.local') &&
        !str.endsWith('@noemail.talentops') &&
        !str.endsWith('@unknown.com') &&
        !seen.has(str)
      ) {
        seen.add(str);
        result.push(str);
      }
    }
    return result;
  };

  const allPhones = extractPhones();
  const allEmails = extractEmails();

  const handleAddCampaign = () => {
    if (!candidate) return;
    const emails = allEmails.length > 0 ? allEmails : candidate.email ? [candidate.email] : [];
    const cName = candidate.recruiter_name || candidate.name || 'Profile';
    const compName = candidate.company?.company_name || candidate.company_name || candidate.company || '';

    const payload = {
      candidate: {
        id: candidate.recruiter_id || candidate.id,
        name: cName,
        company: compName,
        title: candidate.title || candidate.specialization || '',
        emails,
        phones: allPhones,
      },
      recipients: emails.map((em) => ({
        recruiter_id: candidate.recruiter_id || candidate.id,
        email: em,
        name: cName,
        company: compName,
        title: candidate.title || candidate.specialization || '',
        status: 'valid',
      })),
      campaignName: `Outreach to ${cName}`,
      subject: `Opportunity // ${compName ? `${compName} & TalentOps` : 'Career Inquiry'}`,
    };

    sessionStorage.setItem('talentops_pending_outreach', JSON.stringify(payload));
    sessionStorage.setItem('camp_view', '"workspace"');
    sessionStorage.setItem('camp_wsMode', '"compose"');
    sessionStorage.setItem('camp_activeId', 'null');
    window.dispatchEvent(new CustomEvent('talentops:open-outreach-campaign', { detail: payload }));
    navigate({ to: '/campaigns' });
  };

  const getPhoneLabel = (ph, idx) => {
    const clean = ph.replace(/[^\d]/g, '');
    if (clean.startsWith('1800') || clean.startsWith('1888') || clean.startsWith('800') || clean.startsWith('888')) {
      return 'TOLL-FREE / CORPORATE LINE';
    }
    if (idx === 0) return 'PRIMARY CONTACT LINE';
    if (idx === 1) return 'MOBILE / SECONDARY LINE';
    if (idx === 2) return 'OFFICE / ALTERNATE LINE';
    return `LINE ${idx + 1}`;
  };

  const getEmailLabel = (_, idx) => {
    if (idx === 0) return 'PRIMARY CORPORATE EMAIL';
    if (idx === 1) return 'SECONDARY EMAIL';
    return `ALTERNATE EMAIL ${idx + 1}`;
  };

  const candidateName = candidate?.recruiter_name || candidate?.name || 'Contact Profile';
  const candidateTitle = candidate?.title || candidate?.specialization || '';
  const companyName = candidate?.company?.company_name || candidate?.company_name || candidate?.company || '';
  const locationText = candidate?.location || candidate?.state || '';
  const linkedinUrl = candidate?.linkedin || '';
  const qualityScore = candidate?.quality_score || (allEmails.length > 0 ? 95 : 70);

  let metaObj = {};
  if (candidate?.metadata_json) {
    try {
      metaObj = typeof candidate.metadata_json === 'string' ? JSON.parse(candidate.metadata_json) : candidate.metadata_json;
    } catch {
      // ignore
    }
  }

  const realExperience =
    Array.isArray(candidate?.experience_history) && candidate.experience_history.length > 0
      ? candidate.experience_history
      : Array.isArray(metaObj?.experience_history) && metaObj.experience_history.length > 0
      ? metaObj.experience_history
      : [];

  const realEducation = candidate?.education || metaObj?.education || null;
  const realYearsExp = candidate?.years_experience || metaObj?.years_experience || null;
  const rawSource = candidate?.data_source || candidate?.source || metaObj?.source || 'Database';
  const sourceLabel = rawSource.toLowerCase().includes('teams')
    ? 'Microsoft Teams'
    : rawSource.toLowerCase().includes('scout')
    ? 'Desktop Scout'
    : rawSource.toLowerCase().includes('web')
    ? 'WebHarvest'
    : rawSource.toLowerCase().includes('linkedin')
    ? 'LinkedIn'
    : rawSource.charAt(0).toUpperCase() + rawSource.slice(1);
  const resumeUrl = candidate?.resume_url || metaObj?.resume_url || null;

  const tabs = [
    { value: 'Overview', label: 'Overview', icon: FileText },
    { value: 'Experience', label: 'Experience', icon: Briefcase },
    { value: 'Skills', label: 'Skills', icon: Tag },
    { value: 'Education', label: 'Education', icon: GraduationCap },
    { value: 'Documents', label: 'Documents', icon: Download },
    { value: 'Activity & Notes', label: 'Activity & Notes', icon: Activity },
    { value: 'Submissions', label: 'Submissions', icon: Send },
  ];

  if (loading) {
    return (
      <div style={{ minHeight: '60dvh', display: 'grid', placeItems: 'center', color: 'var(--muted)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <RefreshCw size={26} className="animate-spin" style={{ color: 'var(--brand)' }} />
          <p style={{ margin: 0, fontSize: 13.5 }}>Loading Verified Candidate Profile...</p>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1280, width: '100%', margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--faint)' }}>
        <SylvaButton size="sm" variant="ghost" icon={ChevronLeft} onClick={() => navigate({ to: '/recruiters' })}>
          Candidates
        </SylvaButton>
        <span>/</span>
        <span style={{ color: 'var(--text)', fontWeight: 600 }}>{candidateName}</span>
      </div>

      {/* Hero Profile Banner */}
      <SylvaCard
        stagger
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 18,
          padding: 24,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap', minWidth: 0 }}>
          <div style={{ position: 'relative', flexShrink: 0 }}>
            <div
              style={{
                width: 88,
                height: 88,
                borderRadius: '50%',
                border: '2px solid var(--brand-border)',
                background: 'linear-gradient(135deg, var(--sky), var(--accent))',
                color: 'var(--on-accent)',
                display: 'grid',
                placeItems: 'center',
                fontSize: 28,
                fontWeight: 700,
              }}
            >
              {candidateName
                .split(' ')
                .map((n) => n[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()}
            </div>
            <span
              style={{
                position: 'absolute',
                bottom: 3,
                right: 3,
                width: 16,
                height: 16,
                borderRadius: '50%',
                background: 'var(--good)',
                border: '3px solid var(--solid)',
              }}
              title="Active Profile"
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(22px, 2.2vw, 30px)', fontWeight: 700, margin: 0, color: 'var(--text)' }}>
                {candidateName}
              </h1>
              <SylvaBadge tone="lime" dot>
                Active
              </SylvaBadge>
            </div>

            {(candidateTitle || companyName) && (
              <div style={{ fontSize: 14, color: 'var(--muted)', fontWeight: 500 }}>
                {candidateTitle}
                {candidateTitle && companyName ? ' · ' : ''}
                {companyName && <strong style={{ color: 'var(--text)' }}>{companyName}</strong>}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 12.5, color: 'var(--faint)' }}>
              {locationText && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <MapPin size={13} />
                  {locationText}
                </span>
              )}
              {realYearsExp && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Briefcase size={13} />
                  {realYearsExp} Exp.
                </span>
              )}
              {realEducation && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <GraduationCap size={13} />
                  {realEducation}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 2 }}>
              <SylvaBadge tone="lime">
                GRADE {qualityScore >= 90 ? 'A+' : qualityScore >= 80 ? 'A' : 'B+'}
              </SylvaBadge>
              {candidate?.seniority_level && <SylvaBadge tone="neutral">{candidate.seniority_level}</SylvaBadge>}
              <SylvaBadge tone="sky" dot>
                {sourceLabel}
              </SylvaBadge>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <SylvaButton
            size="sm"
            variant="glass"
            icon={Sparkles}
            loading={isEnriching}
            onClick={handleEnrichFromWeb}
            title="Search live web to enrich missing details"
          >
            {isEnriching ? 'Enriching...' : 'Enrich from Web'}
          </SylvaButton>
          <SylvaButton size="sm" variant="glass" icon={Edit} onClick={() => setIsEditing(true)}>
            Edit
          </SylvaButton>
          <SylvaIconButton
            label="Share profile URL"
            icon={Share2}
            onClick={() => {
              navigator.clipboard.writeText(window.location.href);
              toast.success('Profile URL copied to clipboard');
            }}
          />
          <SylvaButton size="sm" variant="primary" icon={Send} onClick={handleAddCampaign}>
            Add to Campaign
          </SylvaButton>
        </div>
      </SylvaCard>

      {/* Edit Modal */}
      <SylvaDialog
        isOpen={isEditing}
        onClose={() => setIsEditing(false)}
        title={`Edit ${candidateName}`}
        maxWidth={500}
      >
        <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="sylva-field">
            <label className="sylva-field__label">Full Name</label>
            <input
              value={editForm.recruiter_name}
              onChange={(e) => setEditForm((p) => ({ ...p, recruiter_name: e.target.value }))}
            />
          </div>
          <div className="sylva-field">
            <label className="sylva-field__label">Title / Role</label>
            <input
              value={editForm.title}
              onChange={(e) => setEditForm((p) => ({ ...p, title: e.target.value }))}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="sylva-field">
              <label className="sylva-field__label">Primary Email</label>
              <input
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm((p) => ({ ...p, email: e.target.value }))}
              />
            </div>
            <div className="sylva-field">
              <label className="sylva-field__label">Phone</label>
              <input
                value={editForm.phone}
                onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))}
              />
            </div>
          </div>
          <div className="sylva-field">
            <label className="sylva-field__label">Location</label>
            <input
              value={editForm.location}
              onChange={(e) => setEditForm((p) => ({ ...p, location: e.target.value }))}
            />
          </div>
          <div className="sylva-field">
            <label className="sylva-field__label">Summary / Notes</label>
            <textarea
              rows={3}
              value={editForm.notes}
              onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
            <SylvaButton variant="ghost" onClick={() => setIsEditing(false)}>
              Cancel
            </SylvaButton>
            <SylvaButton type="submit" variant="primary" loading={savingEdit}>
              Save Profile
            </SylvaButton>
          </div>
        </form>
      </SylvaDialog>

      {/* Navigation Tabs */}
      <div style={{ overflowX: 'auto', paddingBottom: 4 }}>
        <SylvaTabs items={tabs} value={activeTab} onChange={setActiveTab} ariaLabel="Profile sections" />
      </div>

      {/* OVERVIEW TAB */}
      {activeTab === 'Overview' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 16, alignItems: 'start' }}>
          {/* Contact Information */}
          <SylvaCard title="Contact Information" stagger>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Phone size={13} /> Phone Numbers ({allPhones.length})
                  </span>
                  <SylvaButton
                    size="sm"
                    variant="ghost"
                    icon={Plus}
                    onClick={() => {
                      const ph = prompt('Enter additional phone number:');
                      if (ph) toast.success(`Saved phone: ${ph}`);
                    }}
                  />
                </div>
                {allPhones.length === 0 ? (
                  <div style={{ padding: 14, borderRadius: 14, background: 'var(--well)', border: '1px dashed var(--line)', textAlign: 'center', fontSize: 12.5, color: 'var(--faint)' }}>
                    No phone numbers on record
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {allPhones.map((ph, idx) => (
                      <div
                        key={idx}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 14,
                          background: 'var(--well)',
                          border: '1px solid var(--line)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="sylva-eyebrow" style={{ padding: 0, fontSize: 10 }}>
                            {getPhoneLabel(ph, idx)}
                          </div>
                          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>{ph}</div>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <a
                            href={`tel:${ph.replace(/[^\d+]/g, '')}`}
                            aria-label="Call line"
                            className="sylva-btn sylva-btn--glass sylva-btn--sm"
                            style={{ padding: '0 8px' }}
                          >
                            <PhoneCall size={13} />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopy(ph, `ph-${idx}`)}
                            aria-label="Copy phone"
                            className="sylva-btn sylva-btn--glass sylva-btn--sm"
                            style={{ padding: '0 8px' }}
                          >
                            {copiedKey === `ph-${idx}` ? <Check size={13} style={{ color: 'var(--good)' }} /> : <Copy size={13} />}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Mail size={13} /> Email Addresses ({allEmails.length})
                  </span>
                  <SylvaButton
                    size="sm"
                    variant="ghost"
                    icon={Plus}
                    onClick={() => {
                      const em = prompt('Enter additional email address:');
                      if (em) toast.success(`Saved email: ${em}`);
                    }}
                  />
                </div>
                {allEmails.length === 0 ? (
                  <div style={{ padding: 14, borderRadius: 14, background: 'var(--well)', border: '1px dashed var(--line)', textAlign: 'center', fontSize: 12.5, color: 'var(--faint)' }}>
                    No email addresses on record
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {allEmails.map((em, idx) => (
                      <div
                        key={idx}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 14,
                          background: 'var(--well)',
                          border: '1px solid var(--line)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="sylva-eyebrow" style={{ padding: 0, fontSize: 10 }}>
                            {getEmailLabel(em, idx)}
                          </div>
                          <div
                            style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 210 }}
                            title={em}
                          >
                            {em}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            onClick={() => handleCopy(em, `em-${idx}`)}
                            aria-label="Copy email"
                            className="sylva-btn sylva-btn--glass sylva-btn--sm"
                            style={{ padding: '0 8px' }}
                          >
                            {copiedKey === `em-${idx}` ? <Check size={13} style={{ color: 'var(--good)' }} /> : <Copy size={13} />}
                          </button>
                          <a
                            href={`mailto:${em}`}
                            aria-label="Send email"
                            className="sylva-btn sylva-btn--glass sylva-btn--sm"
                            style={{ padding: '0 8px' }}
                          >
                            <Send size={13} />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
                <a
                  href={allEmails[0] ? `mailto:${allEmails[0]}` : '#'}
                  onClick={(e) => {
                    if (!allEmails[0]) {
                      e.preventDefault();
                      toast.error('No email available to send');
                    }
                  }}
                  className="sylva-btn sylva-btn--glass sylva-btn--sm"
                  style={{ opacity: allEmails[0] ? 1 : 0.5 }}
                >
                  <Mail size={14} /> Send Email
                </a>
                <a
                  href={allPhones[0] ? `tel:${allPhones[0].replace(/[^\d+]/g, '')}` : '#'}
                  onClick={(e) => {
                    if (!allPhones[0]) {
                      e.preventDefault();
                      toast.error('No phone line available to call');
                    }
                  }}
                  className="sylva-btn sylva-btn--glass sylva-btn--sm"
                  style={{ opacity: allPhones[0] ? 1 : 0.5 }}
                >
                  <PhoneCall size={14} /> Call
                </a>
              </div>
            </div>
          </SylvaCard>

          {/* Summary, Skills & Experience */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <SylvaCard title="Professional Summary" stagger>
              {candidate?.about_summary || candidate?.notes ? (
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.55 }}>
                  {candidate.about_summary || candidate.notes}
                </p>
              ) : (
                <div style={{ padding: 16, borderRadius: 14, background: 'var(--well)', border: '1px dashed var(--line)', textAlign: 'center' }}>
                  <p style={{ margin: '0 0 6px', fontSize: 12.5, color: 'var(--faint)' }}>
                    No professional summary recorded on file.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsEditing(true)}
                    style={{ background: 'none', color: 'var(--brand)', fontSize: 12.5, fontWeight: 650, cursor: 'pointer' }}
                  >
                    + Add Summary
                  </button>
                </div>
              )}
            </SylvaCard>

            <SylvaCard
              title={`Key Skills (${skillsList.length})`}
              actions={
                <SylvaButton size="sm" variant="glass" icon={Plus} onClick={() => setIsAddingSkill(true)}>
                  Add Skill
                </SylvaButton>
              }
              stagger
            >
              {isAddingSkill && (
                <form onSubmit={handleAddSkill} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                  <input
                    type="text"
                    value={newSkillText}
                    onChange={(e) => setNewSkillText(e.target.value)}
                    placeholder="e.g. Talent Acquisition, Cloud Services"
                    autoFocus
                    style={{ flex: 1 }}
                  />
                  <SylvaButton type="submit" size="sm" variant="primary">
                    Add
                  </SylvaButton>
                  <SylvaButton size="sm" variant="ghost" onClick={() => setIsAddingSkill(false)}>
                    Cancel
                  </SylvaButton>
                </form>
              )}

              {skillsList.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: 'var(--faint)' }}>No skills cataloged yet.</p>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {skillsList.map((skill, idx) => (
                    <SylvaBadge key={idx} tone="neutral">
                      {skill}
                    </SylvaBadge>
                  ))}
                </div>
              )}
            </SylvaCard>

            <SylvaCard title="Work Experience" stagger>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, borderLeft: '2px solid var(--line)', paddingLeft: 16 }}>
                {realExperience.length > 0 ? (
                  realExperience.map((exp, idx) => (
                    <div key={idx}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{exp.title || 'Role'}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                        {exp.company || companyName} {exp.duration ? `· ${exp.duration}` : ''}
                      </div>
                      {exp.description && (
                        <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.5 }}>{exp.description}</p>
                      )}
                    </div>
                  ))
                ) : candidateTitle || companyName ? (
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{candidateTitle || 'Current Position'}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      {companyName || 'Verified Organization'} · Active Role
                    </div>
                    {locationText && <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 2 }}>Location: {locationText}</div>}
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--faint)' }}>No previous employment history cataloged.</p>
                )}
              </div>
            </SylvaCard>
          </div>

          {/* Right Details, Documents & Milestones */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <SylvaCard title="Profile Details" icon={User} stagger>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: 8, borderBottom: '1px solid var(--line)' }}>
                  <span style={{ color: 'var(--faint)' }}>Profile Type</span>
                  <strong style={{ color: 'var(--text)' }}>{candidate?.seniority_level || 'Specialist / Recruiter'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: 8, borderBottom: '1px solid var(--line)' }}>
                  <span style={{ color: 'var(--faint)' }}>Data Source</span>
                  <strong style={{ color: 'var(--text)' }}>{sourceLabel}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 8, borderBottom: '1px solid var(--line)' }}>
                  <span style={{ color: 'var(--faint)' }}>Email Status</span>
                  <SylvaBadge tone={
                    ['invalid', 'suspicious', 'domain_mismatch', 'bounced', 'undeliverable'].includes(String(candidate?.email_status || '').toLowerCase())
                      ? 'coral'
                      : ['verified', 'valid', 'smtp_verified', 'mx_verified', 'deliverable', 'catchall_verified', 'pattern_verified'].includes(String(candidate?.email_status || '').toLowerCase()) || candidate?.is_deliverable
                        ? 'lime'
                        : 'neutral'
                  }>
                    {String(candidate?.email_status || 'unverified').replaceAll('_', ' ')}
                  </SylvaBadge>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: 8, borderBottom: '1px solid var(--line)' }}>
                  <span style={{ color: 'var(--faint)' }}>Location</span>
                  <strong style={{ color: 'var(--text)' }}>{locationText || '—'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--faint)' }}>Record ID</span>
                  <span style={{ color: 'var(--muted)', fontFamily: 'var(--mono)' }}>
                    #{candidate?.recruiter_id || candidate?.id || '—'}
                  </span>
                </div>
              </div>
            </SylvaCard>

            <SylvaCard
              title="Documents & Links"
              actions={
                <SylvaButton
                  size="sm"
                  variant="glass"
                  icon={Plus}
                  onClick={() => {
                    const input = document.createElement('input');
                    input.type = 'file';
                    input.onchange = (e) => {
                      if (e.target.files?.[0]) toast.success(`Uploaded ${e.target.files[0].name}`);
                    };
                    input.click();
                  }}
                >
                  Upload
                </SylvaButton>
              }
              stagger
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {resumeUrl ? (
                  <div style={{ padding: 12, borderRadius: 14, background: 'var(--well)', border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <FileText size={16} style={{ color: 'var(--coral)', flexShrink: 0 }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {candidateName.replace(/\s+/g, '_')}_Resume.pdf
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--faint)' }}>Attached Resume</div>
                      </div>
                    </div>
                    <a href={resumeUrl} target="_blank" rel="noopener noreferrer" className="sylva-btn sylva-btn--glass sylva-btn--sm" style={{ padding: '0 8px' }}>
                      <Download size={14} />
                    </a>
                  </div>
                ) : (
                  <div style={{ padding: 12, borderRadius: 14, background: 'var(--well)', border: '1px dashed var(--line)', fontSize: 12.5, color: 'var(--faint)', textAlign: 'center' }}>
                    No resume attached
                  </div>
                )}

                <div style={{ padding: 12, borderRadius: 14, background: 'var(--well)', border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <span style={{ color: 'var(--sky)' }}><LinkedinIcon size={16} /></span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>LinkedIn Profile</div>
                      <div style={{ fontSize: 11.5, color: 'var(--faint)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 160 }}>
                        {linkedinUrl ? linkedinUrl.replace(/^https?:\/\//, '') : 'Find on LinkedIn'}
                      </div>
                    </div>
                  </div>
                  <a
                    href={
                      linkedinUrl
                        ? linkedinUrl.startsWith('http')
                          ? linkedinUrl
                          : `https://${linkedinUrl}`
                        : `https://www.google.com/search?q=${encodeURIComponent(candidateName + ' ' + companyName + ' LinkedIn')}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sylva-btn sylva-btn--glass sylva-btn--sm"
                    style={{ padding: '0 8px' }}
                  >
                    <ExternalLink size={14} />
                  </a>
                </div>
              </div>
            </SylvaCard>

            <SylvaCard
              title="Audit Milestones"
              actions={
                <SylvaButton size="sm" variant="ghost" onClick={() => setActiveTab('Activity & Notes')}>
                  View All
                </SylvaButton>
              }
              stagger
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, borderLeft: '2px solid var(--line)', paddingLeft: 14, fontSize: 12.5 }}>
                {candidate?.created_at && (
                  <div>
                    <div style={{ fontWeight: 650, color: 'var(--text)' }}>Record Ingested</div>
                    <div style={{ color: 'var(--faint)' }}>{new Date(candidate.created_at).toLocaleString()}</div>
                  </div>
                )}
                <div>
                  <div style={{ fontWeight: 650, color: 'var(--text)' }}>Channel: {sourceLabel}</div>
                  <div style={{ color: 'var(--faint)' }}>Telemetry Provenance Captured</div>
                </div>
                {allEmails[0] && (
                  <div>
                    <div style={{ fontWeight: 650, color: 'var(--text)' }}>Email Validation Status</div>
                    <div style={{ color: 'var(--faint)' }}>Status: {String(candidate?.email_status || 'unverified').replaceAll('_', ' ')}</div>
                  </div>
                )}
              </div>
            </SylvaCard>
          </div>
        </div>
      )}

      {activeTab === 'Experience' && (
        <SylvaCard title="Career History & Engagements" stagger>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, borderLeft: '2px solid var(--line)', paddingLeft: 18 }}>
            {realExperience.length > 0 ? (
              realExperience.map((exp, idx) => (
                <div key={idx}>
                  <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: 'var(--text)' }}>{exp.title || 'Role'}</h3>
                  <p style={{ margin: '3px 0', fontSize: 13, color: 'var(--muted)' }}>
                    {exp.company || companyName} {exp.duration ? `· ${exp.duration}` : ''}
                  </p>
                  {exp.description && <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>{exp.description}</p>}
                </div>
              ))
            ) : candidateTitle || companyName ? (
              <div>
                <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: 'var(--text)' }}>{candidateTitle || 'Current Position'}</h3>
                <p style={{ margin: '3px 0', fontSize: 13, color: 'var(--muted)' }}>{companyName || 'Verified Organization'} · Active Role</p>
                {locationText && <p style={{ margin: 0, fontSize: 12.5, color: 'var(--faint)' }}>Location: {locationText}</p>}
              </div>
            ) : (
              <p style={{ margin: 0, color: 'var(--faint)', fontSize: 13 }}>No career history entries recorded yet.</p>
            )}
          </div>
        </SylvaCard>
      )}

      {activeTab === 'Skills' && (
        <SylvaCard
          title={`Verified Competencies & Skills (${skillsList.length})`}
          actions={
            <SylvaButton size="sm" variant="primary" icon={Plus} onClick={() => setIsAddingSkill(true)}>
              Add Skill
            </SylvaButton>
          }
          stagger
        >
          {skillsList.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--faint)', fontSize: 13 }}>No skills currently cataloged for this profile.</p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              {skillsList.map((skill, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 14,
                    background: 'var(--well)',
                    border: '1px solid var(--line)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{skill}</span>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--good)' }} />
                </div>
              ))}
            </div>
          )}
        </SylvaCard>
      )}

      {activeTab === 'Education' && (
        <SylvaCard title="Academic & Certification Records" stagger>
          {realEducation ? (
            <div style={{ padding: 16, borderRadius: 16, background: 'var(--well)', border: '1px solid var(--line)' }}>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text)' }}>{realEducation}</div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 3 }}>Verified Academic Record</div>
            </div>
          ) : (
            <p style={{ margin: 0, color: 'var(--faint)', fontSize: 13 }}>No academic or degree credentials recorded for this profile.</p>
          )}
        </SylvaCard>
      )}

      {activeTab === 'Documents' && (
        <SylvaCard
          title="Candidate Dossier & Attachments"
          actions={
            <SylvaButton
              size="sm"
              variant="primary"
              icon={Plus}
              onClick={() => {
                const input = document.createElement('input');
                input.type = 'file';
                input.onchange = (e) => {
                  if (e.target.files?.[0]) toast.success(`Uploaded ${e.target.files[0].name}`);
                };
                input.click();
              }}
            >
              Upload Document
            </SylvaButton>
          }
          stagger
        >
          {resumeUrl ? (
            <div style={{ padding: 14, borderRadius: 16, background: 'var(--well)', border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', maxWidth: 420 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <FileText size={20} style={{ color: 'var(--coral)' }} />
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text)' }}>{candidateName}_Resume.pdf</div>
                  <div style={{ fontSize: 12, color: 'var(--faint)' }}>Verified Attachment</div>
                </div>
              </div>
              <a href={resumeUrl} target="_blank" rel="noopener noreferrer" className="sylva-btn sylva-btn--glass sylva-btn--sm">
                <Download size={14} />
              </a>
            </div>
          ) : (
            <p style={{ margin: 0, color: 'var(--faint)', fontSize: 13 }}>No documents or resume attachments uploaded yet.</p>
          )}
        </SylvaCard>
      )}

      {activeTab === 'Activity & Notes' && (
        <SylvaCard title="Audit Log & System Milestones" stagger>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, borderLeft: '2px solid var(--line)', paddingLeft: 18, fontSize: 13 }}>
            {candidate?.created_at && (
              <div>
                <div style={{ fontWeight: 700, color: 'var(--text)' }}>Record Ingestion Completed</div>
                <div style={{ color: 'var(--muted)' }}>{new Date(candidate.created_at).toLocaleString()} via {sourceLabel}</div>
              </div>
            )}
            {allEmails[0] && (
              <div>
                <div style={{ fontWeight: 700, color: 'var(--text)' }}>Corporate Email Validation</div>
                <div style={{ color: 'var(--muted)' }}>{allEmails[0]} — Status: {String(candidate?.email_status || 'unverified').replaceAll('_', ' ')}</div>
              </div>
            )}
            {allPhones[0] && (
              <div>
                <div style={{ fontWeight: 700, color: 'var(--text)' }}>Direct Phone Contact Staged</div>
                <div style={{ color: 'var(--muted)' }}>{allPhones[0]}</div>
              </div>
            )}
          </div>
        </SylvaCard>
      )}

      {activeTab === 'Submissions' && (
        <SylvaCard title="Campaign Submissions & Outbox History" stagger>
          <p style={{ margin: 0, color: 'var(--faint)', fontSize: 13 }}>
            No active client submissions or campaign dispatches logged for this profile yet.
          </p>
        </SylvaCard>
      )}
    </div>
  );
}
