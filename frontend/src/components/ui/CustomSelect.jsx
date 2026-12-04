import { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export default function CustomSelect({
  value,
  onChange,
  options = [],
  placeholder = 'Select...',
  className = '',
  style = {},
  searchable = false,
  searchPlaceholder = 'Search...'
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  useEffect(() => {
    if (isOpen && (searchable || options.length > 8)) {
      const t = setTimeout(() => {
        if (searchInputRef.current) searchInputRef.current.focus();
      }, 50);
      return () => clearTimeout(t);
    }
    setSearchQuery('');
    return undefined;
  }, [isOpen, searchable, options.length]);

  const selectedOption = useMemo(() => {
    return (
      options.find((opt) => String(opt.value).toLowerCase() === String(value || '').toLowerCase()) ||
      (value ? { value, label: value } : options[0])
    );
  }, [options, value]);

  const filteredOptions = useMemo(() => {
    if (!searchQuery.trim()) return options;
    const q = searchQuery.toLowerCase().trim();
    return options.filter(
      (opt) =>
        (opt.label || '').toLowerCase().includes(q) ||
        (opt.value || '').toLowerCase().includes(q)
    );
  }, [options, searchQuery]);

  const showCustomOption = useMemo(() => {
    if (!searchQuery.trim()) return false;
    const q = searchQuery.toLowerCase().trim();
    return !options.some(
      (opt) => (opt.label || '').toLowerCase() === q || (opt.value || '').toLowerCase() === q
    );
  }, [options, searchQuery]);

  const isSearchActive = searchable || options.length > 8;

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`} style={style}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between outline-none"
        style={{
          height: '100%',
          minHeight: 40,
          padding: '0 12px',
          background: 'var(--glass-2)',
          border: '1px solid var(--line)',
          borderRadius: 'var(--r-input)',
          color: selectedOption && selectedOption.value !== '' ? 'var(--text)' : 'var(--muted)',
          fontSize: '13.5px',
          fontFamily: 'var(--font)',
          width: '100%',
          textAlign: 'left',
          cursor: 'pointer',
          transition: 'border-color 0.2s var(--ease), background 0.2s var(--ease)',
        }}
      >
        <span className="truncate pr-2 font-medium">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          size={15}
          style={{
            color: 'var(--faint)',
            flexShrink: 0,
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.2s var(--ease)',
          }}
        />
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
            className="absolute z-[100] mt-1"
            style={{
              left: 0,
              minWidth: '220px',
              maxWidth: '340px',
              width: 'max-content',
              background: 'var(--float)',
              border: '1px solid var(--line-2)',
              borderRadius: 'var(--r-popover)',
              boxShadow: 'var(--shadow-pop)',
              overflow: 'hidden',
              padding: '6px',
            }}
          >
            {isSearchActive && (
              <div style={{ padding: '4px 4px 8px 4px', borderBottom: '1px solid var(--line)', marginBottom: '4px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    background: 'var(--well)',
                    borderRadius: '10px',
                    padding: '6px 10px',
                    border: '1px solid var(--line)',
                  }}
                >
                  <Search size={14} style={{ color: 'var(--faint)', flexShrink: 0 }} />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      outline: 'none',
                      minHeight: 'unset',
                      padding: 0,
                      color: 'var(--text)',
                      fontSize: '13px',
                      width: '100%',
                      fontFamily: 'var(--font)',
                      boxShadow: 'none',
                    }}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      style={{ background: 'none', border: 'none', color: 'var(--faint)', cursor: 'pointer', padding: 0, display: 'flex' }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="max-h-64 overflow-y-auto">
              {showCustomOption && (
                <button
                  type="button"
                  onClick={() => {
                    onChange(searchQuery.trim());
                    setIsOpen(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center gap-2 mb-1"
                  style={{
                    fontSize: '12.5px',
                    color: 'var(--brand)',
                    background: 'var(--brand-bg)',
                    border: '1px dashed var(--brand-border)',
                    cursor: 'pointer',
                  }}
                >
                  <span>Filter by "{searchQuery.trim()}"</span>
                </button>
              )}

              {filteredOptions.length === 0 && !showCustomOption && (
                <div style={{ padding: '12px 14px', textAlign: 'center', color: 'var(--faint)', fontSize: '12.5px' }}>
                  No matches found
                </div>
              )}

              {filteredOptions.map((opt) => {
                const isActive = String(opt.value).toLowerCase() === String(value || '').toLowerCase();
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setIsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center justify-between gap-2"
                    style={{
                      fontSize: '13px',
                      color: isActive ? 'var(--brand)' : 'var(--text)',
                      background: isActive ? 'var(--brand-bg)' : 'transparent',
                      fontWeight: isActive ? 650 : 450,
                      cursor: 'pointer',
                      border: 'none',
                      outline: 'none',
                    }}
                    onMouseEnter={(e) => {
                      if (!isActive) e.currentTarget.style.background = 'var(--well)';
                    }}
                    onMouseLeave={(e) => {
                      if (!isActive) e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isActive && <Check size={14} style={{ color: 'var(--brand)', flexShrink: 0 }} />}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
