import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { FiCheckCircle, FiAlertCircle, FiUploadCloud } from 'react-icons/fi';
import AdminDashboard from '../components/AdminDashboard';
import { profileAPI } from '../services/api';
import { uploadFileToCloudinary } from '../utils/cloudinaryUpload';

// ---------------------------------------------------------------------------
// Compress an image in-browser (lossy WebP, quality 0.85, max 1200px)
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
            resolve(new File([blob], file.name.replace(/\.[^/.]+$/, '.webp'), {
              type: 'image/webp', lastModified: Date.now(),
            }));
          },
          'image/webp', quality
        );
      };
      img.onerror = () => reject(new Error('Image load failed'));
    };
    reader.onerror = () => reject(new Error('File read failed'));
  });

const resolveAvatarUrl = (url) => {
  if (!url) return null;
  if (url.startsWith('http') || url.startsWith('data:')) return url;
  if (url.startsWith('/uploads/')) {
    const base = (process.env.REACT_APP_API_URL || 'http://localhost:5000/api').replace('/api', '');
    return `${base}${url}`;
  }
  return null;
};

const DEFAULT_FORM = {
  name: '', title: '', bio: '', email: '', phone: '',
  location: '', website: '', mission: '',
  workAvailability: 'Available', availableTime: '',
  socialLinks: { twitter: '', github: '', linkedin: '', instagram: '', facebook: '', tiktok: '' },
  stats: { projectsCompleted: 0, yearsExperience: 0, clientsSatisfied: 0 },
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
const AdminProfile = () => {
  const [profile,              setProfile]              = useState(null);
  const [loading,              setLoading]              = useState(true);
  const [submitting,           setSubmitting]           = useState(false);
  const [message,              setMessage]              = useState(null);
  const [formData,             setFormData]             = useState(DEFAULT_FORM);

  // Avatar
  const [avatarFile,    setAvatarFile]    = useState(null);  // File to upload
  const [avatarPreview, setAvatarPreview] = useState(null);  // Object URL

  // Team
  const [teamMembers,         setTeamMembers]         = useState([]);
  const [teamAvatarFiles,     setTeamAvatarFiles]     = useState({});  // {idx: File}
  const [teamAvatarPreviews,  setTeamAvatarPreviews]  = useState({});  // {idx: objectURL}
  const [newMember, setNewMember] = useState({ name: '', role: '', bio: '', avatar: '' });
  const [tempAvatarFile,     setTempAvatarFile]     = useState(null);
  const [tempAvatarPreview,  setTempAvatarPreview]  = useState(null);

  useEffect(() => { fetchProfile(); }, []); // eslint-disable-line

  const fetchProfile = async () => {
    try {
      const res = await profileAPI.get();
      const p   = res.data;
      setProfile(p);
      setFormData({
        name:             p.name             || '',
        title:            p.title            || '',
        bio:              p.bio              || '',
        email:            p.email            || '',
        phone:            p.phone            || '',
        location:         p.location         || '',
        website:          p.website          || '',
        mission:          p.mission          || '',
        workAvailability: p.workAvailability || 'Available',
        availableTime:    p.availableTime    || '',
        socialLinks: { twitter:'', github:'', linkedin:'', instagram:'', facebook:'', tiktok:'', ...(p.socialLinks || {}) },
        stats:       { projectsCompleted:0, yearsExperience:0, clientsSatisfied:0, ...(p.stats || {}) },
      });
      setTeamMembers(p.team || []);
    } catch (err) {
      console.error('Error fetching profile:', err);
      showMsg('error', 'Failed to load profile');
    } finally {
      setLoading(false);
    }
  };

  const showMsg = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 5000);
  };

  const handleChange     = (e) => setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  const handleSocial     = (e) => setFormData(prev => ({ ...prev, socialLinks: { ...prev.socialLinks, [e.target.name]: e.target.value } }));
  const handleStats      = (e) => setFormData(prev => ({ ...prev, stats: { ...prev.stats, [e.target.name]: parseInt(e.target.value) || 0 } }));
  const handleNewMember  = (e) => setNewMember(prev => ({ ...prev, [e.target.name]: e.target.value }));

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, 400, 0.85);
      setAvatarFile(compressed);
      setAvatarPreview(URL.createObjectURL(compressed));
    } catch {
      setAvatarFile(file);
      setAvatarPreview(URL.createObjectURL(file));
    }
  };

  const handleTempAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, 300, 0.85);
      setTempAvatarFile(compressed);
      setTempAvatarPreview(URL.createObjectURL(compressed));
    } catch {
      setTempAvatarFile(file);
      setTempAvatarPreview(URL.createObjectURL(file));
    }
  };

  const handleTeamAvatarChange = async (idx, e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, 300, 0.85);
      setTeamAvatarFiles(prev => ({ ...prev, [idx]: compressed }));
      setTeamAvatarPreviews(prev => ({ ...prev, [idx]: URL.createObjectURL(compressed) }));
    } catch {
      setTeamAvatarFiles(prev => ({ ...prev, [idx]: file }));
      setTeamAvatarPreviews(prev => ({ ...prev, [idx]: URL.createObjectURL(file) }));
    }
  };

  const addTeamMember = () => {
    if (!newMember.name || !newMember.role) return;
    const idx = teamMembers.length;
    const member = { ...newMember };
    if (tempAvatarFile) {
      setTeamAvatarFiles(prev => ({ ...prev, [idx]: tempAvatarFile }));
      setTeamAvatarPreviews(prev => ({ ...prev, [idx]: tempAvatarPreview }));
      member.avatar = '';
    }
    setTeamMembers(prev => [...prev, member]);
    setNewMember({ name: '', role: '', bio: '', avatar: '' });
    setTempAvatarFile(null);
    setTempAvatarPreview(null);
  };

  const removeTeamMember = (idx) => {
    setTeamMembers(prev => prev.filter((_, i) => i !== idx));
    setTeamAvatarFiles(prev => { const n = { ...prev }; delete n[idx]; return n; });
    setTeamAvatarPreviews(prev => { const n = { ...prev }; delete n[idx]; return n; });
  };

  // ── Submit ────────────────────────────────────────────────────────────────
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);

    try {
      // ── Upload avatar directly to Cloudinary if a new file was chosen ──
      let avatarUrl      = undefined;
      let avatarPublicId = undefined;
      if (avatarFile) {
        const sigRes  = await profileAPI.getSignature('smarthub/avatars');
        const result  = await uploadFileToCloudinary(avatarFile, sigRes.data);
        avatarUrl      = result.url;
        avatarPublicId = result.publicId;
        console.log('✅ Avatar uploaded:', avatarUrl);
      }

      // ── Upload team avatars directly to Cloudinary ──
      const teamSigRes = await profileAPI.getSignature('smarthub/team').catch(() => null);
      const updatedTeam = await Promise.all(
        teamMembers.map(async (member, idx) => {
          const file = teamAvatarFiles[idx];
          if (file && teamSigRes) {
            const result = await uploadFileToCloudinary(file, teamSigRes.data);
            return { ...member, avatarUrl: result.url, avatarPublicId: result.publicId };
          }
          return member;
        })
      );

      // ── Build JSON payload — no files, just URLs ──
      const payload = {
        ...formData,
        socialLinks: JSON.stringify(formData.socialLinks),
        stats:       JSON.stringify(formData.stats),
        team:        JSON.stringify(updatedTeam),
        ...(avatarUrl      && { avatarUrl }),
        ...(avatarPublicId && { avatarPublicId }),
      };

      // Send as multipart so the backend can still handle any server-side
      // file uploads if needed, but all our images are already on Cloudinary
      const fd = new FormData();
      Object.entries(payload).forEach(([k, v]) => fd.append(k, v));

      await profileAPI.update(fd);

      showMsg('success', 'Profile updated successfully!');
      setAvatarFile(null);
      setAvatarPreview(null);
      setTeamAvatarFiles({});
      setTeamAvatarPreviews({});
      fetchProfile();
    } catch (err) {
      console.error('Profile update error:', err);
      showMsg('error', err.response?.data?.message || err.message || 'Failed to update profile');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AdminDashboard>
        <div className="flex justify-center items-center h-64">
          <div className="animate-spin rounded-full h-12 w-12 border-4 border-[#0057FF] border-t-transparent" />
        </div>
      </AdminDashboard>
    );
  }

  const currentAvatar = avatarPreview || resolveAvatarUrl(profile?.avatar);

  return (
    <AdminDashboard>
      <div className="space-y-6">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className="text-3xl font-bold text-[#22223B]">Profile Settings</h1>
          <p className="text-gray-600 flex items-center gap-1 mt-1 text-sm">
            <FiUploadCloud size={14} /> Images upload directly to Cloudinary — no size limit
          </p>
        </motion.div>

        {message && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className={`p-4 rounded-lg flex items-center gap-3 ${
              message.type === 'success'
                ? 'bg-green-100/50 text-green-700 border border-green-300'
                : 'bg-red-100/50 text-red-700 border border-red-300'
            }`}
          >
            {message.type === 'success' ? <FiCheckCircle className="flex-shrink-0" /> : <FiAlertCircle className="flex-shrink-0" />}
            <span>{message.text}</span>
          </motion.div>
        )}

        <motion.form
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          onSubmit={handleSubmit}
          className="bg-white rounded-lg shadow-lg p-8 space-y-8"
        >
          {/* ── Avatar ── */}
          <div className="border-b pb-8">
            <h2 className="text-xl font-bold text-[#22223B] mb-4">Profile Picture</h2>
            <div className="flex items-center gap-6">
              {currentAvatar && (
                <img src={currentAvatar} alt="Profile"
                  className="w-24 h-24 rounded-full object-cover border-4 border-[#0057FF]"
                  onError={(e) => { e.target.src = '/images/placeholder.jpg'; }} />
              )}
              {!currentAvatar && (
                <div className="w-24 h-24 rounded-full bg-gray-200 flex items-center justify-center text-2xl text-gray-500 border-4 border-gray-300">
                  {formData.name?.charAt(0) || '?'}
                </div>
              )}
              <div>
                <input type="file" accept="image/*" onChange={handleAvatarChange} className="hidden" id="avatar" />
                <label htmlFor="avatar"
                  className="px-6 py-2 bg-[#0057FF] text-white rounded-lg hover:shadow-lg transition-all cursor-pointer inline-block">
                  Change Avatar
                </label>
                <p className="text-xs text-gray-500 mt-2">Any size — uploaded directly to Cloudinary</p>
              </div>
            </div>
          </div>

          {/* ── Basic info ── */}
          <div className="border-b pb-8">
            <h2 className="text-xl font-bold text-[#22223B] mb-4">Basic Information</h2>
            <div className="grid md:grid-cols-2 gap-6">
              {[
                { label: 'Name',     name: 'name',     type: 'text',  required: true },
                { label: 'Title',    name: 'title',    type: 'text',  placeholder: 'Full Stack Developer' },
                { label: 'Email',    name: 'email',    type: 'email', required: true },
                { label: 'Phone',    name: 'phone',    type: 'tel' },
                { label: 'Location', name: 'location', type: 'text' },
                { label: 'Website',  name: 'website',  type: 'url' },
              ].map(({ label, name, type, required, placeholder }) => (
                <div key={name}>
                  <label className="block text-sm font-semibold text-[#22223B] mb-2">{label}</label>
                  <input type={type} name={name} value={formData[name]} onChange={handleChange}
                    placeholder={placeholder} required={required}
                    className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
                </div>
              ))}
            </div>
            <div className="mt-4">
              <label className="block text-sm font-semibold text-[#22223B] mb-2">Bio</label>
              <textarea name="bio" value={formData.bio} onChange={handleChange} rows="4"
                className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
            </div>
          </div>

          {/* ── Mission & Stats ── */}
          <div className="border-b pb-8">
            <h2 className="text-xl font-bold text-[#22223B] mb-4">Mission & Stats</h2>
            <textarea name="mission" value={formData.mission} onChange={handleChange} rows="3"
              placeholder="Your mission statement"
              className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF] mb-6" />
            <div className="grid md:grid-cols-3 gap-6">
              {[
                { label: 'Projects Completed', name: 'projectsCompleted' },
                { label: 'Years Experience',   name: 'yearsExperience' },
                { label: 'Clients Satisfied',  name: 'clientsSatisfied' },
              ].map(({ label, name }) => (
                <div key={name}>
                  <label className="block text-sm font-semibold text-[#22223B] mb-2">{label}</label>
                  <input type="number" name={name} value={formData.stats[name]} onChange={handleStats} min="0"
                    className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
                </div>
              ))}
            </div>
          </div>

          {/* ── Availability ── */}
          <div className="border-b pb-8">
            <h2 className="text-xl font-bold text-[#22223B] mb-4">Work Availability</h2>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-semibold text-[#22223B] mb-2">Status</label>
                <select name="workAvailability" value={formData.workAvailability} onChange={handleChange}
                  className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]">
                  {['Available', 'Not Available', 'On Leave', 'Limited Time'].map(o => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#22223B] mb-2">Available Time</label>
                <input type="text" name="availableTime" value={formData.availableTime} onChange={handleChange}
                  placeholder="e.g., Mon–Fri 9AM–6PM"
                  className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
              </div>
            </div>
          </div>

          {/* ── Social Links ── */}
          <div className="border-b pb-8">
            <h2 className="text-xl font-bold text-[#22223B] mb-4">Social Links</h2>
            <div className="grid md:grid-cols-2 gap-6">
              {['twitter', 'github', 'linkedin', 'instagram', 'facebook', 'tiktok'].map(s => (
                <div key={s}>
                  <label className="block text-sm font-semibold text-[#22223B] mb-2 capitalize">{s}</label>
                  <input type="url" name={s} value={formData.socialLinks[s] || ''} onChange={handleSocial}
                    placeholder={`https://${s}.com/yourprofile`}
                    className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
                </div>
              ))}
            </div>
          </div>

          {/* ── Team ── */}
          <div>
            <h2 className="text-xl font-bold text-[#22223B] mb-4">Team Members</h2>

            {/* Add member form */}
            <div className="bg-gray-50 p-6 rounded-lg mb-6">
              <h3 className="font-semibold text-[#22223B] mb-4">Add Team Member</h3>
              <div className="grid md:grid-cols-2 gap-4 mb-4">
                <input type="text" name="name" value={newMember.name} onChange={handleNewMember}
                  placeholder="Name"
                  className="px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
                <input type="text" name="role" value={newMember.role} onChange={handleNewMember}
                  placeholder="Role/Position"
                  className="px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium mb-1 text-gray-700">Avatar image</label>
                  <input type="file" accept="image/*" onChange={handleTempAvatarChange}
                    className="w-full px-4 py-2 border rounded-lg" />
                  {tempAvatarPreview && (
                    <img src={tempAvatarPreview} alt="Preview"
                      className="mt-2 w-14 h-14 rounded-full object-cover" />
                  )}
                </div>
                <textarea name="bio" value={newMember.bio} onChange={handleNewMember}
                  placeholder="Short bio" rows="2"
                  className="md:col-span-2 px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0057FF]" />
              </div>
              <button type="button" onClick={addTeamMember}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-all">
                Add Member
              </button>
            </div>

            {/* Current team */}
            {teamMembers.length > 0 && (
              <div className="space-y-4">
                <h3 className="font-semibold text-[#22223B]">Current Team ({teamMembers.length})</h3>
                {teamMembers.map((member, idx) => {
                  const preview = teamAvatarPreviews[idx] || resolveAvatarUrl(member.avatar);
                  return (
                    <div key={idx} className="bg-gray-50 p-4 rounded-lg flex justify-between items-start gap-4">
                      <div className="flex gap-4 flex-1">
                        {preview ? (
                          <img src={preview} alt={member.name}
                            className="w-12 h-12 rounded-full object-cover flex-shrink-0"
                            onError={(e) => { e.target.style.display='none'; }} />
                        ) : (
                          <div className="w-12 h-12 rounded-full bg-gray-300 flex items-center justify-center text-gray-600 flex-shrink-0">
                            {member.name?.charAt(0)}
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <h4 className="font-semibold text-[#22223B]">{member.name}</h4>
                          <p className="text-sm text-gray-600">{member.role}</p>
                          <p className="text-sm text-gray-500 mt-1">{member.bio}</p>
                          <div className="mt-2">
                            <label className="text-xs text-gray-500">Change avatar:</label>
                            <input type="file" accept="image/*"
                              onChange={(e) => handleTeamAvatarChange(idx, e)}
                              className="mt-1 text-xs w-full" />
                          </div>
                        </div>
                      </div>
                      <button type="button" onClick={() => removeTeamMember(idx)}
                        className="px-3 py-1 bg-red-600 text-white rounded hover:bg-red-700 text-sm flex-shrink-0">
                        Remove
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end pt-6 border-t">
            <button type="submit" disabled={submitting}
              className="px-8 py-3 bg-[#0057FF] text-white rounded-lg hover:shadow-lg transition-all font-semibold disabled:opacity-60 flex items-center gap-2">
              {submitting && <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent" />}
              {submitting ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </motion.form>
      </div>
    </AdminDashboard>
  );
};

export default AdminProfile;
