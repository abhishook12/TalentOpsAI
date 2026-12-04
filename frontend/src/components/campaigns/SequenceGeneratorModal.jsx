import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, Sparkles, X, Check, Copy, ArrowRight, Clock, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';

export default function SequenceGeneratorModal({ isOpen, onClose, onApplyTouch }) {
  const [targetRole, setTargetRole] = useState('Senior Full-Stack Engineer');
  const [companyName, setCompanyName] = useState('TalentOps');
  const [industry, setIndustry] = useState('Enterprise SaaS');
  const [seniority, setSeniority] = useState('Senior');
  const [valueProps, setValueProps] = useState('impactful greenfield architecture, competitive equity, remote-first culture');
  const [tone, setTone] = useState('Professional');
  const [loading, setLoading] = useState(false);
  const [sequence, setSequence] = useState(null);
  const [selectedTouch, setSelectedTouch] = useState(0);

  const handleGenerate = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.post('/campaigns/generate-sequence', {
        target_role: targetRole,
        company_name: companyName,
        industry,
        seniority,
        value_props: valueProps,
        tone
      });
      if (res.data && res.data.touches) {
        setSequence(res.data);
        setSelectedTouch(0);
        toast.success('3-Touch Outreach Sequence Synthesized!');
      }
    } catch (err) {
      toast.error('Failed to generate sequence: ' + (err.response?.data?.detail || err.message));
    } finally {
      setLoading(false);
    }
  }, [targetRole, companyName, industry, seniority, valueProps, tone]);

  useEffect(() => {
    if (isOpen && !sequence) {
      handleGenerate();
    }
  }, [isOpen, sequence, handleGenerate]);

  if (!isOpen) return null;

  const copyToClipboard = (text, label) => {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied to clipboard!`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md" style={{ background: 'var(--scrim)' }}>
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-[var(--float)] border border-[var(--card-border)] w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" style={{ boxShadow: 'var(--shadow-pop)' }}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[var(--card-border)] flex items-center justify-between bg-[var(--card-bg)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--brand-bg)] border border-[var(--brand-border)] text-[var(--brand)] flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
                Multi-Touch Sequence Generator
                <span className="sylva-badge sylva-badge--lime uppercase tracking-wider" style={{ fontSize: 10 }}>
                  3-Touch Cadence
                </span>
              </h2>
              <p className="text-xs text-[var(--text-muted)]">Synthesizes high-converting, personalized cold recruiting email sequences.</p>
            </div>
          </div>
          <button onClick={onClose} className="sylva-circle-btn" aria-label="Close modal">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-6 flex-1">
          {/* Controls Column */}
          <div className="md:col-span-5 space-y-4">
            <div>
              <label className="text-xs font-semibold text-[var(--text-secondary)] mb-1 block">Target Candidate Role</label>
              <input
                type="text"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g. Lead React Architect, VP of Sales"
                className="w-full bg-[var(--well)] border border-[var(--card-border)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-secondary)] mb-1 block">Hiring Company</label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Acme Corp"
                  className="w-full bg-[var(--well)] border border-[var(--card-border)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand)]"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-secondary)] mb-1 block">Seniority</label>
                <select
                  value={seniority}
                  onChange={(e) => setSeniority(e.target.value)}
                  className="w-full bg-[var(--well)] border border-[var(--card-border)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand)]"
                >
                  <option value="Senior">Senior</option>
                  <option value="Lead / Staff">Lead / Staff</option>
                  <option value="Director / VP">Director / VP</option>
                  <option value="Executive / C-Suite">Executive / C-Suite</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-secondary)] mb-1 block">Industry</label>
                <input
                  type="text"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="e.g. HealthTech, AI SaaS"
                  className="w-full bg-[var(--well)] border border-[var(--card-border)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand)]"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--text-secondary)] mb-1 block">Outreach Tone</label>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="w-full bg-[var(--well)] border border-[var(--card-border)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand)]"
                >
                  <option value="Professional">Professional</option>
                  <option value="Casual">Casual & Direct</option>
                  <option value="Executive">Executive / Brief</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-[var(--text-secondary)] mb-1 block">Key Value Propositions</label>
              <textarea
                rows={2}
                value={valueProps}
                onChange={(e) => setValueProps(e.target.value)}
                placeholder="What makes this opportunity compelling?"
                className="w-full bg-[var(--well)] border border-[var(--card-border)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand)] resize-none"
              />
            </div>

            <button
              onClick={handleGenerate}
              disabled={loading}
              className="sylva-btn sylva-btn--primary w-full"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Synthesizing Cadence...
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4" />
                  Generate 3-Touch Sequence
                </>
              )}
            </button>
          </div>

          {/* Sequence Preview Column */}
          <div className="md:col-span-7 bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-4 flex flex-col">
            {sequence ? (
              <div className="flex flex-col h-full">
                {/* Step Selector Tabs */}
                <div className="flex items-center gap-2 border-b border-[var(--card-border)] pb-3 mb-3">
                  {sequence.touches.map((touch, idx) => (
                    <button
                      key={idx}
                      onClick={() => setSelectedTouch(idx)}
                      className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 transition ${
                        selectedTouch === idx
                          ? 'bg-[var(--brand-bg)] border-[var(--brand-border)] text-[var(--brand)] font-semibold shadow-sm'
                          : 'bg-[var(--well)] border-[var(--card-border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      Day {touch.day_delay}: {touch.touch_type}
                    </button>
                  ))}
                </div>

                {/* Active Touch Display */}
                {sequence.touches[selectedTouch] && (
                  <div className="flex-1 flex flex-col justify-between space-y-3">
                    <div>
                      <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-1">Subject Line</div>
                      <div className="bg-[var(--well)] border border-[var(--card-border)] rounded-xl p-2.5 text-xs text-[var(--text-primary)] font-medium flex items-center justify-between">
                        <span>{sequence.touches[selectedTouch].subject}</span>
                        <button
                          onClick={() => copyToClipboard(sequence.touches[selectedTouch].subject, 'Subject')}
                          className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded transition"
                          title="Copy Subject"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex-1">
                      <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-1">Email Body</div>
                      <div className="bg-[var(--well)] border border-[var(--card-border)] rounded-xl p-3 text-xs text-[var(--text-primary)] whitespace-pre-line font-mono max-h-[190px] overflow-y-auto leading-relaxed">
                        {sequence.touches[selectedTouch].body}
                      </div>
                    </div>

                    {/* Action Bar */}
                    <div className="flex items-center justify-between pt-2 border-t border-[var(--card-border)]">
                      <button
                        onClick={() => copyToClipboard(sequence.touches[selectedTouch].body, 'Email body')}
                        className="sylva-btn sylva-btn--glass sylva-btn--sm"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy Touch {selectedTouch + 1}
                      </button>
                      {onApplyTouch && (
                        <button
                          onClick={() => {
                            onApplyTouch(sequence.touches[selectedTouch]);
                            onClose();
                            toast.success(`Touch ${selectedTouch + 1} applied to campaign composer!`);
                          }}
                          className="sylva-btn sylva-btn--primary sylva-btn--sm"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Apply to Composer
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-[var(--text-muted)]">
                <Sparkles className="w-10 h-10 text-[var(--text-muted)] mb-3" />
                <div className="text-sm font-semibold text-[var(--text-primary)]">No Sequence Synthesized Yet</div>
                <p className="text-xs text-[var(--text-muted)] max-w-xs mt-1">
                  Configure your target role and value props on the left, then click Generate to create a 3-touch outreach sequence.
                </p>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
