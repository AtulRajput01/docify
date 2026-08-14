import React, { useState, useEffect, useRef } from 'react';
import { 
  Folder, 
  FolderPlus, 
  FileText, 
  Upload, 
  Trash2, 
  Download, 
  MessageSquare, 
  Activity, 
  Shield, 
  User, 
  Database, 
  Cloud, 
  Clock, 
  Send,
  X,
  FileCode,
  FileImage,
  FileArchive,
  AlertCircle
} from 'lucide-react';

const API_BASE = 'http://localhost:5000/api';

function App() {
  const [users, setUsers] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [folders, setFolders] = useState([]);
  const [activeFolder, setActiveFolder] = useState(null);
  const [documents, setDocuments] = useState([]);
  
  // Drawer Detail State
  const [selectedDocument, setSelectedDocument] = useState(null);
  const [docComments, setDocComments] = useState([]);
  const [docLogs, setDocLogs] = useState([]);
  
  // Diagnostics
  const [health, setHealth] = useState({ mysql: 'checking', mongodb: 'checking', s3: 'checking' });
  
  // Forms & Loading states
  const [newFolderName, setNewFolderName] = useState('');
  const [newCommentText, setNewCommentText] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploadError, setUploadError] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [customDocName, setCustomDocName] = useState('');
  
  const fileInputRef = useRef(null);

  // 1. Initial Load & Setup
  useEffect(() => {
    async function loadInitialData() {
      try {
        setLoading(true);
        await Promise.all([
          fetchHealth(),
          loadUsers(),
          loadFolders()
        ]);
      } catch (err) {
        console.error('Error loading initial data', err);
      } finally {
        setLoading(false);
      }
    }
    loadInitialData();

    // Poll health status every 8 seconds
    const interval = setInterval(fetchHealth, 8000);
    return () => clearInterval(interval);
  }, []);

  // Fetch documents whenever the active folder changes
  useEffect(() => {
    if (activeFolder) {
      loadDocuments(activeFolder.id);
      setSelectedDocument(null); // Close drawer on folder switch
    } else {
      setDocuments([]);
    }
  }, [activeFolder]);

  // Fetch comments and logs periodically if a document is selected
  useEffect(() => {
    let interval;
    if (selectedDocument) {
      loadDocDetails(selectedDocument.id);
      interval = setInterval(() => loadDocDetails(selectedDocument.id), 5000);
    }
    return () => clearInterval(interval);
  }, [selectedDocument]);

  // Request Headers Helper
  const getAuthHeaders = () => {
    if (!currentUser) return {};
    return {
      'x-user-id': currentUser.id.toString(),
      'x-user-name': currentUser.username
    };
  };

  // API Call: Fetch Health diagnostics
  async function fetchHealth() {
    try {
      const res = await fetch(`${API_BASE}/health`);
      if (res.ok) {
        const data = await res.json();
        setHealth(data);
      } else {
        setHealth({ mysql: 'disconnected', mongodb: 'disconnected', s3: 'disconnected' });
      }
    } catch {
      setHealth({ mysql: 'disconnected', mongodb: 'disconnected', s3: 'disconnected' });
    }
  }

  // API Call: Load Users
  async function loadUsers() {
    try {
      const res = await fetch(`${API_BASE}/users`);
      if (res.ok) {
        const data = await res.json();
        setUsers(data);
        if (data.length > 0) {
          setCurrentUser(data[0]); // Default to first user
        }
      }
    } catch (err) {
      console.error('Failed to load users', err);
    }
  }

  // API Call: Load Folders
  async function loadFolders() {
    try {
      const res = await fetch(`${API_BASE}/folders`);
      if (res.ok) {
        const data = await res.json();
        setFolders(data);
        if (data.length > 0 && !activeFolder) {
          setActiveFolder(data[0]); // Default select first folder
        }
      }
    } catch (err) {
      console.error('Failed to load folders', err);
    }
  }

  // API Call: Load Documents
  async function loadDocuments(folderId) {
    try {
      const res = await fetch(`${API_BASE}/folders/${folderId}/documents`);
      if (res.ok) {
        const data = await res.json();
        setDocuments(data);
      }
    } catch (err) {
      console.error('Failed to load documents', err);
    }
  }

  // API Call: Load Doc Comments & Logs
  async function loadDocDetails(docId) {
    try {
      const [commentsRes, logsRes] = await Promise.all([
        fetch(`${API_BASE}/documents/${docId}/comments`),
        fetch(`${API_BASE}/documents/${docId}/logs`)
      ]);
      if (commentsRes.ok) {
        const comments = await commentsRes.json();
        setDocComments(comments);
      }
      if (logsRes.ok) {
        const logs = await logsRes.json();
        setDocLogs(logs);
      }
    } catch (err) {
      console.error('Failed to load doc details', err);
    }
  }

  // Form Submission: Create Folder
  async function handleCreateFolder(e) {
    e.preventDefault();
    if (!newFolderName.trim() || !currentUser) return;

    try {
      const res = await fetch(`${API_BASE}/folders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders()
        },
        body: JSON.stringify({ name: newFolderName.trim() })
      });

      if (res.ok) {
        const newFolder = await res.json();
        setFolders(prev => [newFolder, ...prev]);
        setActiveFolder(newFolder);
        setNewFolderName('');
      } else {
        const errData = await res.json();
        alert(errData.error || 'Failed to create folder');
      }
    } catch (err) {
      alert('Error creating folder: ' + err.message);
    }
  }

  // File Upload Handling
  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      // Prepopulate custom name with the file name (minus extension)
      const nameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
      setCustomDocName(nameWithoutExt);
    }
  };

  const handleFileUpload = async (e) => {
    if (e) e.preventDefault();
    if (!selectedFile || !activeFolder || !currentUser) return;

    setIsUploading(true);
    setUploadError('');
    const formData = new FormData();
    formData.append('file', selectedFile);
    formData.append('customName', customDocName.trim());

    try {
      const res = await fetch(`${API_BASE}/folders/${activeFolder.id}/documents`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: formData
      });

      if (res.ok) {
        const newDoc = await res.json();
        setDocuments(prev => [newDoc, ...prev]);
        // Reset states
        setSelectedFile(null);
        setCustomDocName('');
        if (fileInputRef.current) fileInputRef.current.value = '';
      } else {
        const errData = await res.json();
        setUploadError(errData.error || 'Failed to upload document');
      }
    } catch (err) {
      setUploadError('Error uploading: ' + err.message);
    } finally {
      setIsUploading(false);
    }
  };

  const handleCancelUpload = () => {
    setSelectedFile(null);
    setCustomDocName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // File Download Proxy Integration
  async function handleDownloadDocument(e, doc) {
    e.stopPropagation(); // Avoid selecting doc drawer
    if (!currentUser) return;

    try {
      const res = await fetch(`${API_BASE}/documents/${doc.id}/download`, {
        headers: getAuthHeaders()
      });

      if (res.ok) {
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = doc.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);

        // If drawer is active, refresh logs
        if (selectedDocument && selectedDocument.id === doc.id) {
          loadDocDetails(doc.id);
        }
      } else {
        alert('Failed to download document');
      }
    } catch (err) {
      alert('Error downloading: ' + err.message);
    }
  }

  // File Deletion Integration
  async function handleDeleteDocument(e, doc) {
    e.stopPropagation();
    if (!currentUser) return;
    if (!confirm(`Are you sure you want to permanently delete "${doc.name}"?`)) return;

    try {
      const res = await fetch(`${API_BASE}/documents/${doc.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });

      if (res.ok) {
        setDocuments(prev => prev.filter(d => d.id !== doc.id));
        if (selectedDocument && selectedDocument.id === doc.id) {
          setSelectedDocument(null);
        }
      } else {
        alert('Failed to delete document');
      }
    } catch (err) {
      alert('Error deleting: ' + err.message);
    }
  }

  // Post Comment integration (MongoDB)
  async function handlePostComment(e) {
    e.preventDefault();
    if (!newCommentText.trim() || !selectedDocument || !currentUser) return;

    try {
      const res = await fetch(`${API_BASE}/documents/${selectedDocument.id}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders()
        },
        body: JSON.stringify({ comment: newCommentText.trim() })
      });

      if (res.ok) {
        const newComment = await res.json();
        setDocComments(prev => [...prev, newComment]);
        setNewCommentText('');
        // Refresh log timeline in side drawer
        loadDocDetails(selectedDocument.id);
      }
    } catch (err) {
      console.error('Failed to post comment', err);
    }
  }

  // File Icons resolver
  const getFileIcon = (mimeType) => {
    if (!mimeType) return <FileText size={20} />;
    if (mimeType.startsWith('image/')) return <FileImage size={20} />;
    if (mimeType.includes('zip') || mimeType.includes('tar') || mimeType.includes('compressed')) return <FileArchive size={20} />;
    if (mimeType.includes('javascript') || mimeType.includes('json') || mimeType.includes('html') || mimeType.includes('css')) return <FileCode size={20} />;
    return <FileText size={20} />;
  };

  const getFileIconClass = (mimeType) => {
    if (!mimeType) return 'doc-icon-other';
    if (mimeType.startsWith('image/')) return 'doc-icon-image';
    if (mimeType.includes('pdf')) return 'doc-icon-pdf';
    if (mimeType.includes('zip') || mimeType.includes('tar')) return 'doc-icon-zip';
    return 'doc-icon-other';
  };

  const formatBytes = (bytes) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  // Full Screen Loader on startup
  if (loading) {
    return (
      <div className="fullscreen-loader">
        <div className="loader"></div>
        <p style={{ color: 'var(--text-secondary)' }}>Initializing Document Vault systems...</p>
      </div>
    );
  }

  return (
    <div className="app-container">
      {/* 1. Left Sidebar Workspace */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo">
            <Shield size={18} />
          </div>
          <span className="brand-name">DocVault.io</span>
        </div>

        {/* Mock User Session switcher */}
        <div className="user-selector">
          <label>Active Operator Profile</label>
          <select 
            className="user-select" 
            value={currentUser ? currentUser.id : ''} 
            onChange={(e) => {
              const u = users.find(usr => usr.id === parseInt(e.target.value));
              if (u) setCurrentUser(u);
            }}
          >
            {users.map(u => (
              <option key={u.id} value={u.id}>
                {u.username} ({u.email})
              </option>
            ))}
          </select>
        </div>

        {/* Folders List */}
        <div className="folder-header">
          <span>Vault Compartments</span>
          <Folder size={14} />
        </div>

        <div className="folder-list">
          {folders.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', padding: '1rem 0' }}>No compartments created.</p>
          ) : (
            folders.map(f => (
              <div 
                key={f.id} 
                className={`folder-item ${activeFolder && activeFolder.id === f.id ? 'active' : ''}`}
                onClick={() => setActiveFolder(f)}
              >
                <div className="folder-meta">
                  <Folder size={16} style={{ color: activeFolder && activeFolder.id === f.id ? 'var(--accent-violet)' : 'var(--text-muted)' }} />
                  <span>{f.name}</span>
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>ID: {f.id}</span>
              </div>
            ))
          )}
        </div>

        {/* Create Folder Form */}
        <form onSubmit={handleCreateFolder} className="folder-form">
          <input 
            type="text" 
            placeholder="New vault name..." 
            className="folder-input"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
          />
          <button type="submit" className="btn-icon" title="Create Compartment">
            <FolderPlus size={16} />
          </button>
        </form>

        {/* Infrastructure Connection Health Check Dashboard */}
        <div className="diagnostics">
          <div className="diag-title">Infratructure Diagnostics</div>
          <div className="diag-item">
            <span>MySQL Metadata</span>
            <div className={`diag-status ${health.mysql === 'connected' ? 'connected' : 'disconnected'}`} title={health.mysql}></div>
          </div>
          <div className="diag-item">
            <span>MongoDB Activity logs</span>
            <div className={`diag-status ${health.mongodb === 'connected' ? 'connected' : 'disconnected'}`} title={health.mongodb}></div>
          </div>
          <div className="diag-item">
            <span>S3/MinIO Object bucket</span>
            <div className={`diag-status ${health.s3 === 'connected' ? 'connected' : 'disconnected'}`} title={health.s3}></div>
          </div>
        </div>
      </aside>

      {/* 2. Workspace View grid */}
      <div className="main-content">
        <header className="main-header">
          <div className="header-info">
            <h1>
              {activeFolder ? `Vault Compartment: ${activeFolder.name}` : 'Vault Vault'}
            </h1>
            <p>
              {activeFolder 
                ? `Secured folder created by agent: ${activeFolder.creator_name || 'System'}` 
                : 'Please create a vault folder compartment to store files.'}
            </p>
          </div>
          {currentUser && (
            <div className="user-badge">
              <div className="user-dot"></div>
              <User size={14} style={{ color: 'var(--text-muted)' }} />
              <span>Operator: {currentUser.username}</span>
            </div>
          )}
        </header>

        <div className="workspace-grid">
          {/* Main workspace section */}
          <main className="workspace-main">
            {activeFolder ? (
              <>
                {/* Drag and Drop File Upload form */}
                <div className="upload-container glass-panel" style={{ cursor: selectedFile ? 'default' : 'pointer' }}>
                  {!selectedFile ? (
                    <>
                      <Upload size={32} className="upload-icon" />
                      <span className="upload-title">Drop vault files here or click to browse</span>
                      <span className="upload-subtitle">Physical binaries upload directly to MinIO AWS S3</span>
                      <input 
                        type="file" 
                        className="file-input" 
                        ref={fileInputRef}
                        onChange={handleFileChange}
                        disabled={isUploading}
                      />
                    </>
                  ) : (
                    <form onSubmit={handleFileUpload} style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '1rem', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--accent-cyan)', fontSize: '0.9rem' }}>
                        {getFileIcon(selectedFile.type || selectedFile.name)}
                        <span style={{ fontWeight: 600 }}>{selectedFile.name}</span>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>({formatBytes(selectedFile.size)})</span>
                      </div>
                      
                      <div style={{ display: 'flex', width: '100%', maxWidth: '400px', gap: '0.5rem', zIndex: 10 }}>
                        <input 
                          type="text" 
                          placeholder="Enter document title/label..." 
                          className="folder-input"
                          style={{ flex: 1 }}
                          value={customDocName}
                          onChange={(e) => setCustomDocName(e.target.value)}
                          required
                          disabled={isUploading}
                        />
                        <button type="submit" className="btn-icon" style={{ width: 'auto', padding: '0 1rem', height: '36px', borderRadius: '8px' }} disabled={isUploading}>
                          {isUploading ? 'Uploading...' : 'Secure File'}
                        </button>
                        <button 
                          type="button" 
                          className="btn-card-action" 
                          style={{ width: 'auto', padding: '0 1rem', height: '36px', borderRadius: '8px', border: '1px solid rgba(244,63,94,0.3)', color: 'var(--accent-rose)' }} 
                          onClick={handleCancelUpload}
                          disabled={isUploading}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                  {isUploading && (
                    <div style={{ marginTop: '0.5rem', display: 'flex', itemsAlign: 'center', gap: '0.5rem' }}>
                      <div className="loader" style={{ width: '16px', height: '16px' }}></div>
                      <span style={{ fontSize: '0.8rem', color: 'var(--accent-cyan)' }}>Uploading file to S3 bucket...</span>
                    </div>
                  )}
                  {uploadError && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--accent-rose)', fontSize: '0.8rem', marginTop: '0.5rem' }}>
                      <AlertCircle size={14} />
                      <span>{uploadError}</span>
                    </div>
                  )}
                </div>

                {/* Documents List */}
                <div>
                  <h2 className="section-title">
                    <FileText size={18} style={{ color: 'var(--accent-cyan)' }} />
                    Stored Vault Files
                  </h2>

                  {documents.length === 0 ? (
                    <div className="empty-state">
                      <FileText size={40} style={{ color: 'var(--text-muted)', strokeWidth: '1.25' }} />
                      <p>This compartment is currently empty.</p>
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Upload files above to secure them in the vault.</p>
                    </div>
                  ) : (
                    <div className="document-grid">
                      {documents.map(doc => (
                        <div 
                          key={doc.id} 
                          className={`glass-panel glass-card doc-card ${selectedDocument && selectedDocument.id === doc.id ? 'doc-card-active' : ''}`}
                          onClick={() => setSelectedDocument(doc)}
                        >
                          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                            <div className={`doc-icon-container ${getFileIconClass(doc.mime_type)}`}>
                              {getFileIcon(doc.mime_type)}
                            </div>
                            <span style={{ fontSize: '0.65rem', padding: '0.2rem 0.4rem', borderRadius: '4px', background: 'rgba(255,255,255,0.03)', color: 'var(--text-muted)' }}>
                              ID: {doc.id}
                            </span>
                          </div>

                          <span className="doc-name" title={doc.name}>{doc.name}</span>
                          
                          <div className="doc-meta">
                            <span>{formatBytes(doc.file_size)}</span>
                            <span>{new Date(doc.uploaded_at).toLocaleDateString()}</span>
                          </div>

                          <div className="doc-actions">
                            <button 
                              className="btn-card-action" 
                              onClick={(e) => handleDownloadDocument(e, doc)}
                              title="Proxy Download from S3 (Logs action)"
                            >
                              <Download size={12} />
                              Retrieve
                            </button>
                            <button 
                              className="btn-card-action delete" 
                              onClick={(e) => handleDeleteDocument(e, doc)}
                              title="Delete from S3 and databases"
                            >
                              <Trash2 size={12} />
                              Purge
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="empty-state" style={{ marginTop: '4rem' }}>
                <Folder size={48} style={{ color: 'var(--text-muted)' }} />
                <h3>No Compartment Selection</h3>
                <p style={{ fontSize: '0.85rem' }}>Create or select a compartment in the left sidebar to unlock vault uploads.</p>
              </div>
            )}
          </main>

          {/* 3. Right Sidebar - Drawer Details View (MySQL metadata + MongoDB logs & comments) */}
          <aside className="detail-drawer">
            {selectedDocument ? (
              <>
                <div className="drawer-header">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <span style={{ fontSize: '0.7rem', color: 'var(--accent-cyan)', fontWeight: '700', textTransform: 'uppercase' }}>File Details</span>
                    <button 
                      onClick={() => setSelectedDocument(null)} 
                      style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <h3 className="drawer-title" title={selectedDocument.name}>{selectedDocument.name}</h3>
                </div>

                {/* MySQL Metadata card */}
                <div className="drawer-section">
                  <h4 className="drawer-section-title">
                    <Database size={14} style={{ color: 'var(--accent-violet)' }} />
                    MySQL Metadata (Structured)
                  </h4>
                  <div className="glass-card drawer-meta-list" style={{ pointerEvents: 'none' }}>
                    <div className="drawer-meta-item">
                      <span className="drawer-meta-label">Unique Database ID</span>
                      <span className="drawer-meta-value">{selectedDocument.id}</span>
                    </div>
                    <div className="drawer-meta-item">
                      <span className="drawer-meta-label">S3 Physical Key</span>
                      <span className="drawer-meta-value" style={{ fontSize: '0.75rem', fontFamily: 'monospace', maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {selectedDocument.s3_key}
                      </span>
                    </div>
                    <div className="drawer-meta-item">
                      <span className="drawer-meta-label">Mime Type</span>
                      <span className="drawer-meta-value">{selectedDocument.mime_type || 'Unknown'}</span>
                    </div>
                    <div className="drawer-meta-item">
                      <span className="drawer-meta-label">Operator Uploader</span>
                      <span className="drawer-meta-value">{selectedDocument.uploader_name || 'System'}</span>
                    </div>
                    <div className="drawer-meta-item">
                      <span className="drawer-meta-label">Upload Timestamp</span>
                      <span className="drawer-meta-value">{new Date(selectedDocument.uploaded_at).toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                {/* MongoDB Audit Logs Timeline */}
                <div className="drawer-section">
                  <h4 className="drawer-section-title">
                    <Clock size={14} style={{ color: 'var(--accent-emerald)' }} />
                    MongoDB Audit Logs (Audit Trail)
                  </h4>
                  <div className="logs-timeline">
                    {docLogs.length === 0 ? (
                      <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>No audit trail recorded.</p>
                    ) : (
                      docLogs.map(log => (
                        <div key={log._id} className="log-item">
                          <div className="log-marker">
                            <Activity size={10} style={{ color: log.action === 'FILE_DOWNLOAD' ? 'var(--accent-cyan)' : 'var(--accent-emerald)' }} />
                          </div>
                          <div className="log-body">
                            <div className="log-header-info">
                              <span className="log-action-text">{log.action}</span>
                              <span className="log-time">{new Date(log.timestamp).toLocaleTimeString()}</span>
                            </div>
                            <span className="log-user">operator: {log.username}</span>
                            <span className="log-details">{log.details}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* MongoDB comments thread */}
                <div className="drawer-section">
                  <h4 className="drawer-section-title">
                    <MessageSquare size={14} style={{ color: 'var(--accent-cyan)' }} />
                    MongoDB Comments (Unstructured)
                  </h4>
                  <div className="comments-list">
                    {docComments.length === 0 ? (
                      <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', padding: '0.5rem 0' }}>No comments posted yet.</p>
                    ) : (
                      docComments.map(c => (
                        <div key={c._id} className="comment-card">
                          <div className="comment-author-row">
                            <span className="comment-author">{c.username}</span>
                            <span className="comment-time">{new Date(c.timestamp).toLocaleTimeString()}</span>
                          </div>
                          <p className="comment-text">{c.comment}</p>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handlePostComment} className="comment-form">
                    <input 
                      type="text" 
                      placeholder="Type a comment..." 
                      className="folder-input"
                      style={{ fontSize: '0.8rem' }}
                      value={newCommentText}
                      onChange={(e) => setNewCommentText(e.target.value)}
                    />
                    <button type="submit" className="btn-icon" style={{ borderRadius: '8px', width: '30px', height: '30px' }} title="Send Comment">
                      <Send size={14} />
                    </button>
                  </form>
                </div>
              </>
            ) : (
              <div className="drawer-empty">
                <Cloud size={40} style={{ color: 'var(--text-muted)', strokeWidth: '1.25' }} />
                <div>
                  <h4>Vault Inspector</h4>
                  <p style={{ fontSize: '0.8rem', marginTop: '0.25rem' }}>Select a secure file to inspect its database metadata and audit trails.</p>
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

export default App;
