import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { fetchBin, restoreFromBin, permanentlyDeleteFromBin, fetchBinModules, restoreSingleModuleFromBin } from '../../services/api';

// Icons
const SearchIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>;
const TimesIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>;
const StarIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>;
const CopyIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>;
const DownloadIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>;
const TrashIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>;
const CheckIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>;
const EditIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>;
const FolderIcon = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-1.22-1.8A2 2 0 0 0 7.53 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>;

export default function CollectionManagementModal({
  onClose,
  bundles,
  updateBundle,
  deleteBundle,
  duplicateBundle,
  setDefaultBundle,
  exportBundle,
  modules,
  getModulesForBundle
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOption, setSortOption] = useState('Recently Updated');
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [showBin, setShowBin] = useState(false);
  const [binEntries, setBinEntries] = useState([]);
  const [binLoading, setBinLoading] = useState(false);
  const [expandedBinIds, setExpandedBinIds] = useState(new Set());
  const [binModuleCache, setBinModuleCache] = useState({});

  const loadBin = useCallback(async () => {
    setBinLoading(true);
    try {
      const res = await fetchBin();
      setBinEntries(res.data || []);
    } catch (_) {
      setBinEntries([]);
    } finally {
      setBinLoading(false);
    }
  }, []);

  const handleRestoreBin = async (binId, name) => {
    try {
      await restoreFromBin(binId);
      setBinEntries(prev => prev.filter(e => e.binId !== binId));
      setBinModuleCache(prev => { const next = { ...prev }; delete next[binId]; return next; });
      setExpandedBinIds(prev => { const next = new Set(prev); next.delete(binId); return next; });
      // Signal ModuleManager to refresh so restored modules appear in "Add New Module"
      window.dispatchEvent(new CustomEvent("bundles_changed", { detail: { action: "bundle_restored", name } }));
      alert(`Restored "${name}" successfully! It will now appear under "Add New Module".`);
    } catch (err) {
      alert('Restore failed: ' + err.message);
    }
  };

  const handlePurgeBin = async (binId, name) => {
    if (!window.confirm(`Permanently delete "${name}"? This cannot be undone.`)) return;
    try {
      await permanentlyDeleteFromBin(binId, false);
      setBinEntries(prev => prev.filter(e => e.binId !== binId));
      setBinModuleCache(prev => { const next = { ...prev }; delete next[binId]; return next; });
      setExpandedBinIds(prev => { const next = new Set(prev); next.delete(binId); return next; });
    } catch (err) {
      alert('Delete failed: ' + err.message);
    }
  };

  const toggleBinExpansion = async (binId) => {
    const next = new Set(expandedBinIds);
    if (next.has(binId)) { next.delete(binId); setExpandedBinIds(next); return; }
    next.add(binId);
    setExpandedBinIds(next);
    if (!binModuleCache[binId]) {
      setBinModuleCache(prev => ({ ...prev, [binId]: { loading: true, data: [] } }));
      try {
        const res = await fetchBinModules(binId);
        setBinModuleCache(prev => ({ ...prev, [binId]: { loading: false, data: res.data || [] } }));
      } catch (err) {
        setBinModuleCache(prev => ({ ...prev, [binId]: { loading: false, data: [] } }));
      }
    }
  };

  const handleRestoreSingleModule = async (binId, moduleId, moduleName) => {
    try {
      const res = await restoreSingleModuleFromBin(binId, moduleId);
      setBinModuleCache(prev => ({
        ...prev,
        [binId]: { ...prev[binId], data: (prev[binId]?.data || []).filter(m => m.moduleId !== moduleId) },
      }));
      if (res.binEntryStatus === 'RESTORED') {
        setBinEntries(prev => prev.filter(e => e.binId !== binId));
        setBinModuleCache(prev => { const next = { ...prev }; delete next[binId]; return next; });
        setExpandedBinIds(prev => { const next = new Set(prev); next.delete(binId); return next; });
      } else {
        setBinEntries(prev => prev.map(e =>
          e.binId === binId ? { ...e, moduleCount: Math.max(0, (e.moduleCount || 1) - 1) } : e
        ));
      }
      // Signal ModuleManager to refresh — restored module appears in "Add New Module"
      window.dispatchEvent(new CustomEvent("bundles_changed", { detail: { action: "module_restored", moduleId } }));
    } catch (err) {
      alert('Restore failed: ' + (err.response?.data?.error || err.message));
    }
  };


  // Prevent background scrolling
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = 'auto'; };
  }, []);

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedIds(new Set(bundles.map(b => b.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const handleSelect = (id, checked) => {
    const newSet = new Set(selectedIds);
    if (checked) newSet.add(id);
    else newSet.delete(id);
    setSelectedIds(newSet);
  };

  const handleBulkDelete = async () => {
    if (window.confirm(`Are you sure you want to delete ${selectedIds.size} collections?`)) {
      const ids = Array.from(selectedIds);
      setSelectedIds(new Set());
      for (const id of ids) {
        await deleteBundle(id);
      }
    }
  };

  const handleBulkDuplicate = () => {
    selectedIds.forEach(id => duplicateBundle(id));
    setSelectedIds(new Set());
  };

  const handleBulkExport = () => {
    selectedIds.forEach(id => exportBundle(id));
    setSelectedIds(new Set());
  };

  const startEditing = (b) => {
    setEditingId(b.id);
    setEditName(b.name);
  };

  const saveEdit = (b) => {
    if (!editName.trim()) {
      alert("Collection name cannot be empty.");
      return;
    }
    if (bundles.some(x => x.id !== b.id && x.name.toLowerCase() === editName.trim().toLowerCase())) {
      alert("A collection with this name already exists.");
      return;
    }
    updateBundle(b.id, editName.trim());
    setEditingId(null);
  };

  const filteredBundles = useMemo(() => {
    let result = [...bundles];
    
    // Search
    if (searchTerm) {
      const lower = searchTerm.toLowerCase();
      result = result.filter(b => b.name.toLowerCase().includes(lower));
    }

    // Sort
    result.sort((a, b) => {
      if (sortOption === 'A-Z') return a.name.localeCompare(b.name);
      if (sortOption === 'Z-A') return b.name.localeCompare(a.name);
      if (sortOption === 'Newest') return (b.createdAt || 0) - (a.createdAt || 0);
      if (sortOption === 'Oldest') return (a.createdAt || 0) - (b.createdAt || 0);
      if (sortOption === 'Recently Updated') return (b.updatedAt || 0) - (a.updatedAt || 0);
      if (sortOption === 'Most Modules') {
        const c1 = getModulesForBundle(a.id, modules).length;
        const c2 = getModulesForBundle(b.id, modules).length;
        return c2 - c1;
      }
      return 0;
    });

    return result;
  }, [bundles, searchTerm, sortOption, modules, getModulesForBundle]);

  return (
    <div className="cmm-overlay" onClick={onClose}>
      <div className="cmm-modal" onClick={e => e.stopPropagation()}>
        <div className="cmm-header">
          <div className="cmm-header-top">
            <h2 className="cmm-title">
              <span className="cmm-title-icon"><FolderIcon /></span>
              Collection Management
            </h2>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                onClick={() => { setShowBin(false); }}
                style={{
                  padding: '5px 12px', borderRadius: '6px', fontSize: '0.8rem',
                  border: 'none', cursor: 'pointer', fontWeight: 600,
                  background: !showBin ? 'rgba(99,102,241,0.2)' : 'transparent',
                  color: !showBin ? '#a78bfa' : '#94a3b8',
                }}
              >
                Active
              </button>
              <button
                onClick={() => { setShowBin(true); loadBin(); }}
                style={{
                  padding: '5px 12px', borderRadius: '6px', fontSize: '0.8rem',
                  border: 'none', cursor: 'pointer', fontWeight: 600,
                  background: showBin ? 'rgba(239,68,68,0.15)' : 'transparent',
                  color: showBin ? '#ef4444' : '#94a3b8',
                }}
              >
                🗑️ Recycle Bin
              </button>
              <button className="cmm-close-btn" onClick={onClose}><TimesIcon /></button>
            </div>

          </div>
          
          <div className="cmm-toolbar">
            <div className="cmm-search-wrapper">
              <SearchIcon className="cmm-search-icon" />
              <input 
                type="text" 
                className="cmm-search-input" 
                placeholder="Search collections..." 
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
            </div>
            <select 
              className="cmm-sort-select" 
              value={sortOption}
              onChange={e => setSortOption(e.target.value)}
            >
              <option value="Recently Updated">Recently Updated</option>
              <option value="Newest">Newest First</option>
              <option value="Oldest">Oldest First</option>
              <option value="A-Z">Name (A-Z)</option>
              <option value="Z-A">Name (Z-A)</option>
              <option value="Most Modules">Most Modules</option>
            </select>
          </div>
        </div>

        {selectedIds.size > 0 && (
          <div className="cmm-bulk-actions">
            <label className="cmm-select-all-label" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: '#f8fafc', fontSize: '0.85rem', fontWeight: 600, marginRight: '12px' }}>
              <input 
                type="checkbox" 
                className="cmm-checkbox" 
                checked={filteredBundles.length > 0 && selectedIds.size === filteredBundles.length} 
                onChange={handleSelectAll} 
              />
              Select All
            </label>
            <span className="cmm-bulk-text">{selectedIds.size} collections selected</span>
            <button className="cmm-bulk-btn" onClick={handleBulkExport}><DownloadIcon /> Export</button>
            <button className="cmm-bulk-btn" onClick={handleBulkDuplicate}><CopyIcon /> Duplicate</button>
            <button className="cmm-bulk-btn delete" onClick={handleBulkDelete}><TrashIcon /> Delete</button>
          </div>
        )}

        {showBin ? (
          <div className="cmm-body">
            {binLoading && <p style={{ color: '#94a3b8', padding: '2rem', textAlign: 'center' }}>Loading...</p>}
            {!binLoading && binEntries.length === 0 && (
              <div className="cmm-empty-state">
                <div className="cmm-empty-icon">✅</div>
                <h3>Recycle Bin is empty</h3>
                <p>Deleted collections will appear here</p>
              </div>
            )}
            {!binLoading && binEntries.map(entry => {
              const moduleCount = entry.moduleCount || entry.moduleIds?.length || 0;
              const isExpanded  = expandedBinIds.has(entry.binId);
              const cached      = binModuleCache[entry.binId];
              return (
                <div key={entry.binId} style={{
                  borderRadius: '8px', marginBottom: '0.6rem',
                  border: '1px solid rgba(239,68,68,0.2)', background: 'rgba(239,68,68,0.04)',
                  overflow: 'hidden',
                }}>
                  {/* Top row */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.9rem 1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {moduleCount > 0 && (
                        <button
                          onClick={() => toggleBinExpansion(entry.binId)}
                          style={{
                            background: 'none', border: 'none', cursor: 'pointer',
                            color: '#94a3b8', fontSize: '0.85rem', padding: '0 2px', lineHeight: 1,
                            transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                            transition: 'transform 0.2s',
                          }}
                        >▶</button>
                      )}
                      <div>
                        <strong style={{ color: '#f8fafc', fontSize: '0.9rem' }}>
                          {entry.icon || '📁'} {entry.name}
                        </strong>
                        <div style={{ color: '#94a3b8', fontSize: '0.78rem', marginTop: '2px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                          <span>{moduleCount} form{moduleCount !== 1 ? 's' : ''} • Deleted {new Date(entry.deletedAt).toLocaleDateString()}</span>
                          {entry.expiresAt && (() => {
                            const daysLeft = Math.ceil((new Date(entry.expiresAt) - Date.now()) / (1000 * 60 * 60 * 24));
                            const isUrgent  = daysLeft <= 3;
                            const isExpired = daysLeft <= 0;
                            return (
                              <span style={{ color: isExpired ? '#ef4444' : isUrgent ? '#f59e0b' : '#64748b', fontWeight: isUrgent ? 700 : 400 }}>
                                {isExpired ? '⚠️ Eligible for auto-purge' : `⏳ Auto-purge in ${daysLeft}d`}
                              </span>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        onClick={() => handleRestoreBin(entry.binId, entry.name)}
                        title="Restore all forms"
                        style={{
                          padding: '5px 10px', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 600,
                          border: '1px solid rgba(16,185,129,0.3)', background: 'rgba(16,185,129,0.1)',
                          color: '#10b981', cursor: 'pointer',
                        }}
                      >
                        ↶ Restore All
                      </button>
                      <button
                        onClick={() => handlePurgeBin(entry.binId, entry.name)}
                        style={{
                          padding: '5px 10px', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 600,
                          border: '1px solid rgba(239,68,68,0.3)', background: 'rgba(239,68,68,0.1)',
                          color: '#ef4444', cursor: 'pointer',
                        }}
                      >
                        Delete Forever
                      </button>
                    </div>
                  </div>

                  {/* Expanded form list */}
                  {isExpanded && (
                    <div style={{
                      borderTop: '1px solid rgba(239,68,68,0.15)',
                      background: 'rgba(0,0,0,0.15)',
                      padding: '0.4rem 1rem 0.6rem 2.2rem',
                    }}>
                      {cached?.loading && (
                        <div style={{ color: '#94a3b8', fontSize: '0.8rem', padding: '0.4rem 0' }}>Loading forms…</div>
                      )}
                      {!cached?.loading && cached?.data?.length === 0 && (
                        <div style={{ color: '#94a3b8', fontSize: '0.8rem', padding: '0.4rem 0', fontStyle: 'italic' }}>No forms found.</div>
                      )}
                      {!cached?.loading && cached?.data?.map(mod => (
                        <div key={mod.moduleId} style={{
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          padding: '0.4rem 0.6rem', borderRadius: '5px', marginBottom: '0.25rem',
                          background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)',
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                            <span>{mod.icon || '📋'}</span>
                            <div>
                              <div style={{ color: '#f8fafc', fontSize: '0.85rem', fontWeight: 600 }}>{mod.name}</div>
                              <div style={{ color: '#94a3b8', fontSize: '0.72rem' }}>{mod.fields} fields</div>
                            </div>
                          </div>
                          <button
                            onClick={() => handleRestoreSingleModule(entry.binId, mod.moduleId, mod.name)}
                            style={{
                              padding: '3px 9px', borderRadius: '5px', fontSize: '0.74rem', fontWeight: 600,
                              border: '1px solid rgba(16,185,129,0.3)', background: 'rgba(16,185,129,0.12)',
                              color: '#10b981', cursor: 'pointer', whiteSpace: 'nowrap',
                            }}
                          >
                            ↶ Restore Form
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="cmm-body">
          {filteredBundles.length === 0 ? (
            <div className="cmm-empty-state">
              <div className="cmm-empty-icon"><FolderIcon /></div>
              <h3>No collections found</h3>
              <p>Try adjusting your search criteria</p>
            </div>
          ) : (
            filteredBundles.map(b => {
              const bModules = getModulesForBundle(b.id, modules);
              const isSelected = selectedIds.has(b.id);
              const isEditing = editingId === b.id;

              return (
                <div key={b.id} className={`cmm-card ${isSelected ? 'is-selected' : ''}`}>
                  <div className="cmm-checkbox-wrapper">
                    <input 
                      type="checkbox" 
                      className="cmm-checkbox"
                      checked={isSelected}
                      onChange={(e) => handleSelect(b.id, e.target.checked)}
                    />
                  </div>
                  
                  <div className="cmm-card-content">
                    <div className="cmm-card-header">
                      <div className="cmm-card-title-area">
                        <div className="cmm-card-icon" style={{color: b.accentColor || '#6366f1'}}>
                          {b.icon || '🗂️'}
                        </div>
                        {isEditing ? (
                          <div style={{display: 'flex', gap: '8px', alignItems: 'center'}}>
                            <input 
                              autoFocus
                              className="cmm-card-title-input" 
                              value={editName}
                              onChange={e => setEditName(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') saveEdit(b);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                            />
                            <button className="cmm-action-btn" style={{color: '#10b981'}} onClick={() => saveEdit(b)}><CheckIcon /></button>
                            <button className="cmm-action-btn" onClick={() => setEditingId(null)}><TimesIcon /></button>
                          </div>
                        ) : (
                          <h3 className="cmm-card-title" onClick={() => startEditing(b)} title="Click to edit">
                            {b.name} <EditIcon style={{fontSize: '0.8em', opacity: 0.5, marginLeft: '4px'}} />
                          </h3>
                        )}
                      </div>
                      
                      {b.isDefault && (
                        <div className="cmm-default-badge">
                          <StarIcon style={{marginRight: '4px', verticalAlign: 'text-top'}}/> Default
                        </div>
                      )}
                    </div>
                    
                    <div className="cmm-card-meta">
                      <span className="cmm-meta-item">
                        <span className="cmm-meta-icon">Modules:</span> {bModules.length}
                      </span>
                      <span className="cmm-meta-item">
                        <span className="cmm-meta-icon">Created:</span> {b.createdAt ? new Date(b.createdAt).toLocaleDateString() : 'N/A'}
                      </span>
                      <span className="cmm-meta-item">
                        <span className="cmm-meta-icon">Updated:</span> {b.updatedAt ? new Date(b.updatedAt).toLocaleDateString() : 'N/A'}
                      </span>
                    </div>

                    <div className="cmm-card-actions">
                      {!b.isDefault && (
                        <button className="cmm-action-btn star" title="Set as Default" onClick={() => setDefaultBundle(b.id)}>
                          <StarIcon />
                        </button>
                      )}
                      <button className="cmm-action-btn duplicate" title="Duplicate Collection" onClick={() => duplicateBundle(b.id)}>
                        <CopyIcon />
                      </button>
                      <button className="cmm-action-btn export" title="Export Collection" onClick={() => exportBundle(b.id)}>
                        <DownloadIcon />
                      </button>
                      {!b.isDefault && (
                        <button className="cmm-action-btn delete" title="Delete Collection" onClick={async (e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (window.confirm(`Delete collection "${b.name}"?`)) {
                            await deleteBundle(b.id);
                          }
                        }}>
                          <TrashIcon />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })
          )}
          </div>
        )}
      </div>
    </div>
  );
}
