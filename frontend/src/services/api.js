import axios from 'axios';

const rawBase = process.env.REACT_APP_API_URL
  || (process.env.NODE_ENV === 'production'
      ? 'https://smarthubzbackend.vercel.app/api'
      : 'http://localhost:5000/api');

export const API_BASE_URL = rawBase.replace(/\/$/, '');

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 30000, // 30 s — Atlas free tier can take up to 15 s on cold start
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
// Retry logic for transient failures:
//   - 503  → DB still connecting on cold start
//   - ECONNABORTED / timeout → Lambda took too long to wake
//   - ECONNRESET / network error → edge hiccup
//
// Strategy: up to 3 retries, exponential backoff: 2s → 4s → 8s
// ---------------------------------------------------------------------------
const RETRY_DELAYS = [2000, 4000, 8000]; // ms between attempts

const isRetryable = (error) => {
  const status = error.response?.status;
  if (status === 503) return true;
  if (status === 502) return true; // Vercel gateway timeout
  if (!error.response) return true; // network / timeout — no response at all
  return false;
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { config, response } = error;

    // Never retry non-idempotent writes (POST/PUT/DELETE mutate data)
    const method = config?.method?.toUpperCase();
    const isSafe = method === 'GET' || method === 'HEAD';

    const attempt = config._retryCount || 0;

    if (isSafe && isRetryable(error) && attempt < RETRY_DELAYS.length) {
      config._retryCount = attempt + 1;
      const delay = RETRY_DELAYS[attempt];
      console.warn(
        `[api] ${method} ${config.url} failed (attempt ${attempt + 1}/${RETRY_DELAYS.length + 1}) — retrying in ${delay}ms…`,
        response?.status ?? error.code ?? error.message
      );
      await new Promise((r) => setTimeout(r, delay));
      return api(config);
    }

    if (response?.status === 401) {
      localStorage.removeItem('adminToken');
      localStorage.removeItem('adminUser');
      window.location.href = '/admin/login';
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
  getAll:       (params)              => api.get('/projects', { params }),
  getById:      (projectId)           => api.get(`/projects/${projectId}`),
  getSignature: (folder)              => api.get('/projects/sign-upload', { params: { folder } }),
  create:       (data)                => api.post('/projects', data, { headers: { 'Content-Type': 'application/json' } }),
  createForm:   (formData)            => api.post('/projects', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update:       (projectId, data)     => api.put(`/projects/${projectId}`, data, { headers: { 'Content-Type': 'application/json' } }),
  updateForm:   (projectId, formData) => api.put(`/projects/${projectId}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete:       (projectId)           => api.delete(`/projects/${projectId}`),
};

export const profileAPI = {
  get:          ()         => api.get('/profile'),
  getSignature: (folder)   => api.get('/profile/sign-upload', { params: { folder } }),
  update:       (formData) => api.put('/profile', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  updateJson:   (data)     => api.put('/profile', data, { headers: { 'Content-Type': 'application/json' } }),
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
  create:       (formData)    => api.post('/service-requests', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  updateStatus: (id, payload) => api.put(`/service-requests/${id}/status`, payload),
  delete:       (id)          => api.delete(`/service-requests/${id}`),
};

export default api;
