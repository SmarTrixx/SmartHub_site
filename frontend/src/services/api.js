import axios from 'axios';

const configuredBase = process.env.REACT_APP_API_URL;
const fallbackBase = process.env.NODE_ENV === 'production'
  ? 'https://smarthubzbackend.vercel.app/api'
  : 'http://localhost:5000/api';

const normalizeApiBase = (base) => {
  const trimmed = (base || fallbackBase).replace(/\/+$/, '');
  return /\/api$/i.test(trimmed) ? trimmed : `${trimmed}/api`;
};

export const API_BASE_URL = normalizeApiBase(configuredBase);

export const getAssetUrl = (path) => {
  if (!path) return '';
  if (/^https?:\/\//i.test(path) || /^data:/i.test(path) || /^blob:/i.test(path)) return path;
  const origin = API_BASE_URL.replace(/\/api$/i, '');
  return `${origin}${path.startsWith('/') ? '' : '/'}${path}`;
};

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 30000,
});

// ---------------------------------------------------------------------------
// Request interceptor — attach auth token
// ---------------------------------------------------------------------------
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('adminToken');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  },
  (error) => Promise.reject(error)
);

// ---------------------------------------------------------------------------
// Response interceptor
// ---------------------------------------------------------------------------
const RETRY_DELAYS = [2000, 4000, 8000];

const isRetryable = (error) => {
  const status = error.response?.status;
  if (status === 503 || status === 502) return true;
  if (!error.response) return true;
  return false;
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { config, response } = error;
    const method = config?.method?.toUpperCase();
    const isSafe = method === 'GET' || method === 'HEAD';
    const attempt = config._retryCount || 0;

    if (isSafe && isRetryable(error) && attempt < RETRY_DELAYS.length) {
      config._retryCount = attempt + 1;
      const delay = RETRY_DELAYS[attempt];
      await new Promise((resolve) => setTimeout(resolve, delay));
      return api(config);
    }

    if (response?.status === 401) {
      localStorage.removeItem('adminToken');
      localStorage.removeItem('adminUser');
      if (!window.location.pathname.startsWith('/admin/login')) {
        window.location.href = '/admin/login';
      }
    }

    return Promise.reject(error);
  }
);

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------
export const authAPI = {
  login:    (credentials) => api.post('/auth/login', credentials),
  register: (userData)    => api.post('/auth/register', userData),
  verify:   ()            => api.get('/auth/verify'),
  logout:   ()            => api.post('/auth/logout'),
};

export const projectsAPI = {
  getAll:       (params)          => api.get('/projects', { params }),
  getById:      (projectId)       => api.get(`/projects/${projectId}`),
  getByIdAdmin: (projectId)       => api.get(`/projects/admin/${projectId}`),
  getSignature: (folder)          => api.get('/projects/sign-upload', { params: { folder } }),
  analyzeImage: (imageUrl)        => api.post('/projects/analyze-image', { imageUrl }),
  create:       (data)            => api.post('/projects', data),
  createForm:   (formData)        => api.post('/projects', formData),
  update:       (projectId, data) => api.put(`/projects/${projectId}`, data),
  updateForm:   (projectId, fd)   => api.put(`/projects/${projectId}`, fd),
  delete:       (projectId)       => api.delete(`/projects/${projectId}`),
};

export const profileAPI = {
  get:          ()         => api.get('/profile'),
  getSignature: (folder)   => api.get('/profile/sign-upload', { params: { folder } }),
  update:       (formData) => api.put('/profile', formData),
  updateJson:   (data)     => api.put('/profile', data),
};

export const servicesAPI = {
  getAll:  ()                => api.get('/services'),
  getById: (id)              => api.get(`/services/${id}`),
  create:  (data)            => api.post('/services', data),
  update:  (id, data)        => api.put(`/services/${id}`, data),
  delete:  (id)              => api.delete(`/services/${id}`),
};

export const serviceRequestsAPI = {
  getAll:       (params)      => api.get('/service-requests', { params }),
  getById:      (id)          => api.get(`/service-requests/${id}`),
  create:       (formData)    => api.post('/service-requests', formData),
  updateStatus: (id, payload) => api.put(`/service-requests/${id}/status`, payload),
  delete:       (id)          => api.delete(`/service-requests/${id}`),
};

export const contactAPI = {
  send: (data) => api.post('/contact', data),
};

export const chatAPI = {
  send: (messages) => api.post('/chat', { messages }),
};

export const adminSettingsAPI = {
  get:          () => api.get('/admin/settings'),
  emailStatus:  () => api.get('/admin/settings/email-status'),
};

export { api };
export default api;
