import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { FiPlus, FiEdit2, FiTrash2, FiCheckCircle, FiAlertCircle, FiImage } from 'react-icons/fi';
import AdminDashboard from '../components/AdminDashboard';
import { projectsAPI } from '../services/api';

// ---------------------------------------------------------------------------
// Image compression helper — converts any image to WebP before upload
// ---------------------------------------------------------------------------
const compressImageToWebP = (file, quality = 0.85, lossless = true) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (e) => {
      const img = new Image();
      img.src = e.target.result;
      img.onload = () => {
        const MAX = 1600;
        let { width, height } = img;
        if (width > MAX || height > MAX) {
          const r = Math.min(MAX / width, MAX / height);
          width  = Math.round(width  * r);
          height = Math.round(height * r);
        }
        const canvas = document.createElement('canvas');
        canvas.width  = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            const compressed = new File(
              [blob],
              file.name.replace(/\.[^/.]+$/, '.webp'),
              { type: 'image/webp', lastModified: Date.now() }
            );
            const pct = ((1 - compressed.size / file.size) * 100).toFixed(1);
            console.log(`🎨 Compressed ${file.name}: ${(file.size/1024).toFixed(1)}KB → ${(compressed.size/1024).toFixed(1)}KB (${pct}%)`);
            resolve(compressed);
          },
          'image/webp',
          lossless ? undefined : quality
        );
      };
      img.onerror = () => reject(new Error('Failed to load image for compression'));
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
  });

// ---------------------------------------------------------------------------
// Resolve image URL for display (Cloudinary / legacy /uploads/ / data:)
// ---------------------------------------------------------------------------
const resolveImageUrl = (url, fallback = '/images/placeholder.jpg') => {
  if (!url) return fallback;
  if (url.startsWith('http') || url.startsWith('data:')) return url;
  if (url.startsWith('/uploads/')) {
    const base = (process.env.REACT_APP_API_URL || 'http://localhost:5000/api').replace('/api', '');
    return `${base}${url}`;
  }
  return fallback;
};

// ---------------------------------------------------------------------------
// Empty form state
// ---------------------------------------------------------------------------
const EMPTY_FORM = {
  id: '', title: '', desc: '', fullDescription: '',
  challenge: '', solution: '', client: '',
  year: new Date().getFullYear(), tags: '', tools: '', images: [],
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
const AdminProjects = () => {
  const [projects,         setProjects]         = useState([]);
  const [loading,          setLoading]          = useState(true);
  const [showForm,         setShowForm]         = useState(false);
  const [editingProject,   setEditingProject]   = useState(null);
  const [formLoading,      setFormLoading]      = useState(false); // loading full project for edit
  const [message,          setMessage]          = useState(null);
  const [formData,         setFormData]         = useState(EMPTY_FORM);
  const [compressionSettings, setCompressionSettings] = useState({
    enabled: true, lossless: true, quality: 0.85,
  });

  useEffect(() => {
    fetchProjects();
    // fetchProjects is defined in component scope and stable — no need to list it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Fetch project list (uses list projection — no fullDescription etc.) ──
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
    setTimeout(() => setMessage(null), 4000);
  };

  // ── Handle edit — fetch full document first ──────────────────────────────
  // The list endpoint uses projection so fullDescription / challenge / solution
  // are not included. We must fetch the single project to get all fields.
  const handleEdit = async (project) => {
    setFormLoading(true);
    setShowForm(true);
    setEditingProject(project); // set early so form header shows "Edit Project"

    try {
      const res = await projectsAPI.getById(project.id);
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
        images:          [],   // new files only; existing images stay on Cloudinary
      });
    } catch (err) {
      console.error('Error loading project for edit:', err);
      showMsg('error', 'Failed to load project details. Please try again.');
      setShowForm(false);
      setEditingProject(null);
    } finally {
      setFormLoading(false);
    }
  };

  // ── Form helpers ─────────────────────────────────────────────────────────
  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleImageChange = async (e) => {
    const files = Array.from(e.target.files);
    if (!compressionSettings.enabled) {
      setFormData((prev) => ({ ...prev, images: [...prev.images, ...files] }));
      return;
    }
    try {
      const compressed = await Promise.all(
        files.map((f) => compressImageToWebP(f, compressionSettings.quality, compressionSettings.lossless))
      );
      setFormData((prev) => ({ ...prev, images: [...prev.images, ...compressed] }));
    } catch (err) {
      console.error('Compression error — using originals:', err);
      setFormData((prev) => ({ ...prev, images: [...prev.images, ...files] }));
    }
  };

  const removeImage = (i) =>
    setFormData((prev) => ({ ...prev, images: prev.images.filter((_, idx) => idx !== i) }));

  const resetForm = () => {
    setFormData(EMPTY_FORM);
    setEditingProject(null);
    setFormLoading(false);
  };

  // ── Submit ────────────────────────────────────────────────────────────────
  const handleSubmit = async (e) => {
    e.preventDefault();

    const fd = new FormData();
    Object.keys(formData).forEach((key) => {
      if (key !== 'images') fd.append(key, formData[key]);
    });
    formData.images.forEach((file) => {
      if (file instanceof File) fd.append('images', file);
    });

    try {
      if (editingProject) {
        await projectsAPI.update(editingProject.id, fd);
        showMsg('success', 'Project updated successfully!');
      } else {
        await projectsAPI.create(fd);
        showMsg('success', 'Project created successfully!');
      }
      setShowForm(false);
      resetForm();
      fetchProjects();
    } catch (err) {
      console.error('Submit error:', err);
      showMsg('error', err.response?.data?.message || 'Failed to save project');
    }
  };

  // ── Delete ────────────────────────────────────────────────────────────────
  const handleDelete = async (projectId) => {
    if (!window.confirm('Are you sure you want to delete this project?')) return;
    try {
      await projectsAPI.delete(projectId);
      showMsg('success', 'Project deleted successfully!');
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
        <motion.div
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          className="flex justify-between items-center"
        >
          <div>
            <h1 className="text-3xl font-bold text-[#22223B]">Projects</h1>
            <p className="text-gray-600">Manage your portfolio projects</p>
          </div>
          <button
            onClick={() => { resetForm(); setShowForm(!showForm); }}
            className="flex items-center gap-2 px-6 py-3 bg-[#0057FF] text-white rounded-lg hover:shadow-lg transition-all"
          >
            <FiPlus size={20} /> Add Project
          </button>
        </motion.div>

        {/* Message banner */}
        {message && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className={`p-4 rounded-lg flex items-center gap-3 ${
              message.type === 'success'
                ? 'bg-green-100/50 text-green-700 border border-green-300'
                : 'bg-red-100/50 text-red-700 border border-red-300'
            }`}
          >
            {message.type === 'success'
              ? <FiCheckCircle className="flex-shrink-0" />
              : <FiAlertCircle className="flex-shrink-0" />}
            <span>{message.text}</span>
          </motion.div>
        )}

        {/* Form */}
        {showForm && (
          <motion.div
            initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-lg shadow-lg p-8"
          >
            <h2 className="text-2xl font-bold mb-6 text-[#22223B]">
              {editingProject ? 'Edit Project' : 'Add New Project'}
            </h2>

            {/* Loading spinner while fetching full project data */}
            {formLoading ? (
              <div className="flex items-center justify-center py-16">
                <div className="animate-spin rounded-full h-10 w-10 border-4 border-[#0057FF] border-t-transparent" />
                <span className="ml-3 text-gray-600">Loading project data…</span>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="grid md:grid-cols-2 gap-6">
                  <input type="text" name="id" placeholder="Project ID (e.g., tech-startup)"
                    value={formData.id} onChange={handleChange}
                    disabled={!!editingProject}
                    className="px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF] disabled:bg-gray-100 disabled:text-gray-500"
                    required />
                  <input type="text" name="title" placeholder="Project Title"
                    value={formData.title} onChange={handleChange}
                    className="px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                    required />
                  <input type="text" name="client" placeholder="Client Name"
                    value={formData.client} onChange={handleChange}
                    className="px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                    required />
                  <input type="number" name="year" placeholder="Year"
                    value={formData.year} onChange={handleChange}
                    className="px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                    required />
                </div>

                <textarea name="desc" placeholder="Short Description"
                  value={formData.desc} onChange={handleChange}
                  className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                  rows="3" required />

                <textarea name="fullDescription" placeholder="Full Description"
                  value={formData.fullDescription} onChange={handleChange}
                  className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                  rows="4" required />

                <div className="grid md:grid-cols-2 gap-6">
                  <textarea name="challenge" placeholder="Challenge"
                    value={formData.challenge} onChange={handleChange}
                    className="px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                    rows="4" required />
                  <textarea name="solution" placeholder="Solution"
                    value={formData.solution} onChange={handleChange}
                    className="px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                    rows="4" required />
                </div>

                <div className="grid md:grid-cols-2 gap-6">
                  <input type="text" name="tags" placeholder="Tags (comma-separated)"
                    value={formData.tags} onChange={handleChange}
                    className="px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
                  <input type="text" name="tools" placeholder="Tools (comma-separated)"
                    value={formData.tools} onChange={handleChange}
                    className="px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
                </div>

                {/* Compression settings */}
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                  <div className="flex items-center gap-3 mb-3">
                    <input type="checkbox" id="compressionEnabled"
                      checked={compressionSettings.enabled}
                      onChange={(e) => setCompressionSettings((p) => ({ ...p, enabled: e.target.checked }))}
                      className="w-4 h-4 cursor-pointer" />
                    <label htmlFor="compressionEnabled" className="cursor-pointer font-semibold text-[#22223B]">
                      🎨 Compress images to WebP
                    </label>
                  </div>
                  {compressionSettings.enabled && (
                    <div className="ml-7 space-y-3 text-sm text-gray-700">
                      <div className="flex items-center gap-3">
                        <input type="checkbox" id="losslessMode"
                          checked={compressionSettings.lossless}
                          onChange={(e) => setCompressionSettings((p) => ({
                            ...p, lossless: e.target.checked,
                            quality: e.target.checked ? 1 : 0.85,
                          }))}
                          className="w-4 h-4 cursor-pointer" />
                        <label htmlFor="losslessMode" className="cursor-pointer">
                          Lossless (best quality, ~30% smaller)
                        </label>
                      </div>
                      {!compressionSettings.lossless && (
                        <div className="ml-7">
                          <label className="block mb-1">Quality: {(compressionSettings.quality * 100).toFixed(0)}%</label>
                          <input type="range" min="50" max="95" step="5"
                            value={compressionSettings.quality * 100}
                            onChange={(e) => setCompressionSettings((p) => ({ ...p, quality: parseInt(e.target.value) / 100 }))}
                            className="w-full" />
                        </div>
                      )}
                      <p className="text-xs text-blue-700">💡 Images are compressed in-browser before upload. Max 1600px.</p>
                    </div>
                  )}
                </div>

                {/* Image upload */}
                <div className="border-2 border-dashed border-gray-300 rounded-lg p-6 text-center">
                  <FiImage className="mx-auto mb-2 text-gray-400" size={32} />
                  <input type="file" multiple accept="image/*"
                    onChange={handleImageChange} className="hidden" id="images" />
                  <label htmlFor="images" className="cursor-pointer text-[#0057FF] font-semibold hover:underline">
                    Click to upload images
                  </label>
                  <p className="text-sm text-gray-500 mt-1">
                    {editingProject
                      ? 'Upload new images to replace existing ones (leave empty to keep current images)'
                      : compressionSettings.enabled ? 'WebP compressed — up to 10 MB each' : 'Original files — up to 10 MB each'}
                  </p>

                  {formData.images.length > 0 && (
                    <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-4">
                      {formData.images.map((file, i) => (
                        <div key={i} className="relative group">
                          <img src={URL.createObjectURL(file)} alt="Preview"
                            className="w-full h-24 object-cover rounded-lg" />
                          <button type="button" onClick={() => removeImage(i)}
                            className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center rounded-lg transition-opacity">
                            <FiTrash2 className="text-white" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex gap-4 justify-end">
                  <button type="button"
                    onClick={() => { setShowForm(false); resetForm(); }}
                    className="px-6 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 transition-colors">
                    Cancel
                  </button>
                  <button type="submit"
                    className="px-6 py-2 bg-[#0057FF] text-white rounded-lg hover:shadow-lg transition-all">
                    {editingProject ? 'Update Project' : 'Create Project'}
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        )}

        {/* Projects list */}
        {loading ? (
          <div className="flex justify-center items-center h-64">
            <div className="animate-spin rounded-full h-12 w-12 border-4 border-[#0057FF] border-t-transparent" />
          </div>
        ) : projects.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
            className="grid gap-4"
          >
            {projects.map((project) => (
              <div key={project._id}
                className="bg-white rounded-lg shadow p-4 flex items-center justify-between hover:shadow-lg transition-shadow">
                <div className="flex items-center gap-4 flex-1">
                  {project.image && (
                    <img
                      src={resolveImageUrl(project.image)}
                      alt={project.title}
                      className="w-16 h-16 object-cover rounded-lg flex-shrink-0"
                      onError={(e) => { e.target.src = '/images/placeholder.jpg'; }}
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <h3 className="font-bold text-[#22223B] truncate">{project.title}</h3>
                    <p className="text-sm text-gray-600">{project.client} • {project.year}</p>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {(project.tags || []).slice(0, 3).map((tag, i) => (
                        <span key={i} className="text-xs bg-[#0057FF]/20 text-[#0057FF] px-2 py-0.5 rounded">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 ml-4">
                  <button onClick={() => handleEdit(project)}
                    className="p-2 text-[#0057FF] hover:bg-blue-50 rounded-lg transition-colors"
                    title="Edit project">
                    <FiEdit2 />
                  </button>
                  <button onClick={() => handleDelete(project.id)}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                    title="Delete project">
                    <FiTrash2 />
                  </button>
                </div>
              </div>
            ))}
          </motion.div>
        ) : (
          <div className="text-center py-12 bg-white rounded-lg">
            <FiImage className="mx-auto mb-4 text-gray-400" size={48} />
            <p className="text-gray-600 font-semibold mb-4">No projects yet</p>
            <button
              onClick={() => { resetForm(); setShowForm(true); }}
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
