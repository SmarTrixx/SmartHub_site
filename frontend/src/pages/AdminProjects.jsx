import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  FiPlus, FiEdit2, FiTrash2, FiCheckCircle, FiAlertCircle,
  FiImage, FiUploadCloud, FiZap, FiX,
} from 'react-icons/fi';
import AdminDashboard from '../components/AdminDashboard';
import { projectsAPI } from '../services/api';
import { uploadFileToCloudinary, uploadFilesToCloudinary } from '../utils/cloudinaryUpload';

// ---------------------------------------------------------------------------
// Compress an image in-browser: lossy WebP 85%, max 1200px
// ---------------------------------------------------------------------------
const compressImage = (file, maxPx = 1200, quality = 0.85) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (e) => {
      const img = new Image();
      img.src = e.target.result;
      img.onload = () => {
        let { width, height } = img;
        if (width > maxPx || height > maxPx) {
          const r = Math.min(maxPx / width, maxPx / height);
          width  = Math.round(width  * r);
          height = Math.round(height * r);
        }
        const canvas = document.createElement('canvas');
        canvas.width  = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) return reject(new Error('toBlob failed'));
            const out = new File(
              [blob],
              file.name.replace(/\.[^/.]+$/, '.webp'),
              { type: 'image/webp', lastModified: Date.now() }
            );
            resolve(out);
          },
          'image/webp',
          quality
        );
      };
      img.onerror = () => reject(new Error('Image load failed'));
    };
    reader.onerror = () => reject(new Error('File read failed'));
  });

const resolveImageUrl = (url, fallback = '/images/placeholder.jpg') => {
  if (!url) return fallback;
  if (url.startsWith('http') || url.startsWith('data:')) return url;
  if (url.startsWith('/uploads/')) {
    const base = (process.env.REACT_APP_API_URL || 'http://localhost:5000/api').replace('/api', '');
    return `${base}${url}`;
  }
  return fallback;
};

const EMPTY_FORM = {
  id: '', title: '', desc: '', fullDescription: '',
  challenge: '', solution: '', client: '',
  year: new Date().getFullYear(), tags: '', tools: '', link: '',
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
const AdminProjects = () => {
  const [projects,       setProjects]       = useState([]);
  const [loading,        setLoading]        = useState(true);
  const [showForm,       setShowForm]       = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [formLoading,    setFormLoading]    = useState(false);
  const [submitting,     setSubmitting]     = useState(false);
  const [analyzing,      setAnalyzing]      = useState(false); // AI in progress
  const [aiError,        setAiError]        = useState(null);
  const [message,        setMessage]        = useState(null);
  const [formData,       setFormData]       = useState(EMPTY_FORM);
  const [imageFiles,     setImageFiles]     = useState([]);
  const [uploadProgress, setUploadProgress] = useState(null);

  const formRef = useRef(null);

  useEffect(() => {
    fetchProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchProjects = async () => {
    try {
      const res = await projectsAPI.getAll({ limit: 100 });
      setProjects(res.data.projects || []);
    } catch (err) {
      console.error('Error fetching projects:', err);
      showMsg('error', 'Failed to load projects');
    } finally {
      setLoading(false);
    }
  };

  const showMsg = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 5000);
  };

  const scrollToForm = () => {
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };

  // ── Edit ─────────────────────────────────────────────────────────────────
  // Uses /admin/:id endpoint — no status filter, so drafts are editable too.
  const handleEdit = async (project) => {
    setFormLoading(true);
    setShowForm(true);
    setEditingProject(project);
    setImageFiles([]);
    setAiError(null);
    scrollToForm();

    try {
      const res = await projectsAPI.getByIdAdmin(project.id);
      const p   = res.data;
      setFormData({
        id:              p.id,
        title:           p.title           || '',
        desc:            p.desc            || '',
        fullDescription: p.fullDescription || '',
        challenge:       p.challenge       || '',
        solution:        p.solution        || '',
        client:          p.client          || '',
        year:            p.year            || new Date().getFullYear(),
        tags:            Array.isArray(p.tags)  ? p.tags.join(', ')  : '',
        tools:           Array.isArray(p.tools) ? p.tools.join(', ') : '',
        link:            p.link || '',
      });
    } catch (err) {
      showMsg('error', 'Failed to load project details. Please try again.');
      setShowForm(false);
      setEditingProject(null);
    } finally {
      setFormLoading(false);
    }
  };

  const handleChange = (e) =>
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  // ── Image selection + compression ────────────────────────────────────────
  const handleImageChange = async (e) => {
    const files = Array.from(e.target.files);
    setAiError(null);
    try {
      const compressed = await Promise.all(files.map(f => compressImage(f)));
      setImageFiles((prev) => [...prev, ...compressed]);
    } catch {
      setImageFiles((prev) => [...prev, ...files]);
    }
    e.target.value = '';
  };

  const removeImage = (i) =>
    setImageFiles((prev) => prev.filter((_, idx) => idx !== i));

  const resetForm = () => {
    setFormData(EMPTY_FORM);
    setEditingProject(null);
    setImageFiles([]);
    setUploadProgress(null);
    setFormLoading(false);
    setAiError(null);
  };

  // ── AI Autofill ───────────────────────────────────────────────────────────
  // 1. Compress + upload the first selected image to Cloudinary (temp location)
  // 2. Send the resulting URL to our /analyze-image endpoint
  // 3. Populate all text fields with the AI suggestions
  const handleAiAnalyze = async () => {
    if (imageFiles.length === 0) {
      setAiError('Select at least one image first, then click Analyze.');
      return;
    }
    setAnalyzing(true);
    setAiError(null);

    try {
      // Get a Cloudinary signature for the temp analysis folder
      const sigRes    = await projectsAPI.getSignature('smarthub/ai-analysis');
      const result    = await uploadFileToCloudinary(imageFiles[0], sigRes.data);
      const imageUrl  = result.url;

      // Ask the backend / GPT-4o to describe the project
      const aiRes     = await projectsAPI.analyzeImage(imageUrl);
      const s         = aiRes.data;

      setFormData((prev) => ({
        ...prev,
        title:           s.title           || prev.title,
        desc:            s.desc            || prev.desc,
        fullDescription: s.fullDescription || prev.fullDescription,
        challenge:       s.challenge       || prev.challenge,
        solution:        s.solution        || prev.solution,
        tags:            s.tags            || prev.tags,
        tools:           s.tools           || prev.tools,
      }));
      const provider = s.provider === 'gemini' ? 'Gemini' : 'GPT-4o';
      setAiError(null);
      showMsg('success', `✨ Fields filled by ${provider} — review and edit before saving.`);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'AI analysis failed';
      setAiError(msg);
    } finally {
      setAnalyzing(false);
    }
  };

  // ── Submit ────────────────────────────────────────────────────────────────
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setUploadProgress(null);

    try {
      let uploadedImages = null;

      if (imageFiles.length > 0) {
        const sigRes = await projectsAPI.getSignature('smarthub/projects');
        setUploadProgress({ current: 0, total: imageFiles.length, pct: 0 });
        uploadedImages = await uploadFilesToCloudinary(
          imageFiles,
          sigRes.data,
          (fileIdx, pct) => setUploadProgress({ current: fileIdx + 1, total: imageFiles.length, pct })
        );
        setUploadProgress(null);
      }

      const payload = {
        ...formData,
        ...(uploadedImages && {
          imageUrls:      JSON.stringify(uploadedImages.map(u => u.url)),
          imagePublicIds: JSON.stringify(uploadedImages.map(u => u.publicId)),
        }),
      };

      if (editingProject) {
        await projectsAPI.update(editingProject.id, payload);
        showMsg('success', 'Project updated successfully!');
      } else {
        if (!uploadedImages) {
          showMsg('error', 'At least one image is required.');
          setSubmitting(false);
          return;
        }
        await projectsAPI.create(payload);
        showMsg('success', 'Project created successfully!');
      }

      setShowForm(false);
      resetForm();
      fetchProjects();
    } catch (err) {
      showMsg('error', err.response?.data?.message || err.message || 'Failed to save project');
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  // ── Delete ────────────────────────────────────────────────────────────────
  const handleDelete = async (projectId) => {
    if (!window.confirm('Delete this project? This cannot be undone.')) return;
    try {
      await projectsAPI.delete(projectId);
      showMsg('success', 'Project deleted.');
      fetchProjects();
    } catch {
      showMsg('error', 'Failed to delete project');
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <AdminDashboard>
      <div className="space-y-6">

        {/* Header */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          className="flex justify-between items-center">
          <div>
            <h1 className="text-3xl font-bold text-[#22223B]">Projects</h1>
            <p className="text-gray-600">Manage your portfolio projects</p>
          </div>
          <button
            onClick={() => { resetForm(); setShowForm(!showForm); scrollToForm(); }}
            className="flex items-center gap-2 px-6 py-3 bg-[#0057FF] text-white rounded-lg hover:shadow-lg transition-all">
            <FiPlus size={20} /> Add Project
          </button>
        </motion.div>

        {/* Message */}
        {message && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className={`p-4 rounded-lg flex items-center gap-3 ${
              message.type === 'success'
                ? 'bg-green-100/50 text-green-700 border border-green-300'
                : 'bg-red-100/50 text-red-700 border border-red-300'
            }`}>
            {message.type === 'success'
              ? <FiCheckCircle className="flex-shrink-0" />
              : <FiAlertCircle className="flex-shrink-0" />}
            <span>{message.text}</span>
          </motion.div>
        )}

        {/* ── Form ── */}
        {showForm && (
          <motion.div ref={formRef}
            initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-xl shadow-lg p-8">

            <div className="flex items-start justify-between mb-2">
              <h2 className="text-2xl font-bold text-[#22223B]">
                {editingProject ? 'Edit Project' : 'Add New Project'}
              </h2>
              <button onClick={() => { setShowForm(false); resetForm(); }}
                className="p-1 text-gray-400 hover:text-gray-600 transition-colors">
                <FiX size={22} />
              </button>
            </div>
            <p className="text-sm text-gray-500 mb-6 flex items-center gap-1">
              <FiUploadCloud size={14} /> Images upload directly to Cloudinary — no size limits
            </p>

            {formLoading ? (
              <div className="flex items-center justify-center py-16">
                <div className="animate-spin rounded-full h-10 w-10 border-4 border-[#0057FF] border-t-transparent" />
                <span className="ml-3 text-gray-600">Loading project data…</span>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6">

                {/* ── Image upload FIRST so AI can run before filling text ── */}
                <div className="border-2 border-dashed border-gray-300 rounded-xl p-6">
                  <div className="text-center mb-4">
                    <FiImage className="mx-auto mb-2 text-gray-400" size={32} />
                    <input type="file" multiple accept="image/*"
                      onChange={handleImageChange} className="hidden" id="images" />
                    <label htmlFor="images"
                      className="cursor-pointer text-[#0057FF] font-semibold hover:underline">
                      Select images
                    </label>
                    <p className="text-sm text-gray-500 mt-1">
                      {editingProject
                        ? 'Select new images to replace all existing ones (leave empty to keep current)'
                        : 'Compressed to WebP 85% — any number, any size'}
                    </p>
                  </div>

                  {imageFiles.length > 0 && (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                      {imageFiles.map((file, i) => (
                        <div key={i} className="relative group">
                          <img src={URL.createObjectURL(file)} alt={`Preview ${i + 1}`}
                            className="w-full h-24 object-cover rounded-lg" />
                          <div className="absolute top-1 right-1 text-xs bg-black/60 text-white px-1 rounded">
                            {(file.size / 1024).toFixed(0)}KB
                          </div>
                          <button type="button" onClick={() => removeImage(i)}
                            className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center rounded-lg transition-opacity">
                            <FiTrash2 className="text-white" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* AI Analyze button — only shown when images are staged */}
                  {imageFiles.length > 0 && (
                    <div className="mt-3">
                      <button type="button" onClick={handleAiAnalyze} disabled={analyzing}
                        className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-semibold hover:shadow-lg transition-all disabled:opacity-60">
                        {analyzing ? (
                          <>
                            <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent" />
                            Analyzing with AI…
                          </>
                        ) : (
                          <>
                            <FiZap size={18} />
                            ✨ Analyze with AI — autofill all fields
                          </>
                        )}
                      </button>
                      <p className="text-xs text-center text-gray-500 mt-2">
                        GPT-4o will scan your first image and suggest titles, descriptions, tags and tools.
                        You can edit anything after.
                      </p>
                    </div>
                  )}

                  {/* AI error message */}
                  {aiError && (
                    <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800 flex items-start gap-2">
                      <FiAlertCircle className="flex-shrink-0 mt-0.5" size={16} />
                      <span>{aiError}</span>
                    </div>
                  )}
                </div>

                {/* ── Text fields ── */}
                <div className="grid md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Project ID *</label>
                    <input type="text" name="id" placeholder="e.g. gift-checker-website"
                      value={formData.id} onChange={handleChange}
                      disabled={!!editingProject}
                      className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF] disabled:bg-gray-100 disabled:text-gray-400"
                      required />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Title *</label>
                    <input type="text" name="title" placeholder="Project Title"
                      value={formData.title} onChange={handleChange}
                      className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                      required />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Client *</label>
                    <input type="text" name="client" placeholder="Client Name"
                      value={formData.client} onChange={handleChange}
                      className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                      required />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Year *</label>
                    <input type="number" name="year"
                      value={formData.year} onChange={handleChange}
                      className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                      required />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Short Description *</label>
                  <textarea name="desc" placeholder="One-sentence summary shown on project cards"
                    value={formData.desc} onChange={handleChange}
                    className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                    rows="2" required />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Full Description *</label>
                  <textarea name="fullDescription" placeholder="Full project overview shown on the detail page"
                    value={formData.fullDescription} onChange={handleChange}
                    className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                    rows="4" required />
                </div>

                <div className="grid md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Challenge *</label>
                    <textarea name="challenge" placeholder="What problem did this project solve?"
                      value={formData.challenge} onChange={handleChange}
                      className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                      rows="4" required />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Solution *</label>
                    <textarea name="solution" placeholder="What approach or solution was used?"
                      value={formData.solution} onChange={handleChange}
                      className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                      rows="4" required />
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Tags</label>
                    <input type="text" name="tags" placeholder="Branding, Logo, Web Design"
                      value={formData.tags} onChange={handleChange}
                      className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Tools</label>
                    <input type="text" name="tools" placeholder="Figma, React, Photoshop"
                      value={formData.tools} onChange={handleChange}
                      className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Live URL (optional)</label>
                  <input type="url" name="link" placeholder="https://example.com"
                    value={formData.link} onChange={handleChange}
                    className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
                </div>

                {/* Upload progress */}
                {uploadProgress && (
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                    <div className="flex justify-between text-sm text-blue-700 mb-2">
                      <span>Uploading {uploadProgress.current} of {uploadProgress.total} images…</span>
                      <span>{uploadProgress.pct}%</span>
                    </div>
                    <div className="w-full bg-blue-200 rounded-full h-2">
                      <div className="bg-[#0057FF] h-2 rounded-full transition-all duration-300"
                        style={{ width: `${uploadProgress.pct}%` }} />
                    </div>
                  </div>
                )}

                <div className="flex gap-4 justify-end pt-2 border-t">
                  <button type="button" onClick={() => { setShowForm(false); resetForm(); }}
                    disabled={submitting}
                    className="px-6 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors disabled:opacity-50">
                    Cancel
                  </button>
                  <button type="submit" disabled={submitting}
                    className="px-6 py-2 bg-[#0057FF] text-white rounded-lg hover:shadow-lg transition-all disabled:opacity-60 flex items-center gap-2">
                    {submitting && <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent" />}
                    {submitting
                      ? (uploadProgress ? 'Uploading…' : 'Saving…')
                      : editingProject ? 'Update Project' : 'Create Project'}
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        )}

        {/* ── Projects list ── */}
        {loading ? (
          <div className="flex justify-center items-center h-64">
            <div className="animate-spin rounded-full h-12 w-12 border-4 border-[#0057FF] border-t-transparent" />
          </div>
        ) : projects.length > 0 ? (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="grid gap-4">
            {projects.map((project) => (
              <div key={project._id}
                className="bg-white rounded-xl shadow p-4 flex items-center justify-between hover:shadow-md transition-shadow">
                <div className="flex items-center gap-4 flex-1 min-w-0">
                  {project.image && (
                    <img src={resolveImageUrl(project.image)} alt={project.title}
                      className="w-16 h-16 object-cover rounded-lg flex-shrink-0"
                      onError={(e) => { e.target.src = '/images/placeholder.jpg'; }} />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-[#22223B] truncate">{project.title}</h3>
                      {project.status && project.status !== 'published' && (
                        <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full flex-shrink-0">
                          {project.status}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-500">{project.client} · {project.year}</p>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {(project.tags || []).slice(0, 3).map((tag, i) => (
                        <span key={i} className="text-xs bg-[#0057FF]/10 text-[#0057FF] px-2 py-0.5 rounded">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex gap-1 ml-4 flex-shrink-0">
                  <button onClick={() => handleEdit(project)}
                    className="p-2 text-[#0057FF] hover:bg-blue-50 rounded-lg transition-colors" title="Edit">
                    <FiEdit2 size={16} />
                  </button>
                  <button onClick={() => handleDelete(project.id)}
                    className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors" title="Delete">
                    <FiTrash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </motion.div>
        ) : (
          <div className="text-center py-16 bg-white rounded-xl">
            <FiImage className="mx-auto mb-4 text-gray-300" size={52} />
            <p className="text-gray-500 font-medium mb-4">No projects yet</p>
            <button onClick={() => { resetForm(); setShowForm(true); scrollToForm(); }}
              className="px-6 py-2 bg-[#0057FF] text-white rounded-lg hover:shadow-lg transition-all">
              Create Your First Project
            </button>
          </div>
        )}
      </div>
    </AdminDashboard>
  );
};

export default AdminProjects;
