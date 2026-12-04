import axios from 'axios';

const rawBase = process.env.REACT_APP_API_URL
  || (process.env.NODE_ENV === 'production'
      ? 'https://smarthubzbackend.vercel.app/api'
      : 'http://localhost:5000/api');

export const API_BASE_URL = rawBase.replace(/\/$/, '');

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 20000,
});

// Attach auth token to every request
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
// 1. On 503 (cold-start DB not ready yet) retry once after 1.5 s.
// 2. On 401 clear local auth and redirect to login.
// ---------------------------------------------------------------------------
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { config, response } = error;

    // Retry once on 503, but only if we haven't already retried
    if (response?.status === 503 && !config._retried) {
      config._retried = true;
      await new Promise((r) => setTimeout(r, 1500));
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
  getAll:      (params)              => api.get('/projects', { params }),
  getById:     (projectId)           => api.get(`/projects/${projectId}`),
  getSignature:(folder)              => api.get('/projects/sign-upload', { params: { folder } }),
  create:      (data)                => api.post('/projects', data, { headers: { 'Content-Type': 'application/json' } }),
  createForm:  (formData)            => api.post('/projects', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update:      (projectId, data)     => api.put(`/projects/${projectId}`, data, { headers: { 'Content-Type': 'application/json' } }),
  updateForm:  (projectId, formData) => api.put(`/projects/${projectId}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete:      (projectId)           => api.delete(`/projects/${projectId}`),
};

export const profileAPI = {
  get:          ()         => api.get('/profile'),
  getSignature: (folder)   => api.get('/profile/sign-upload', { params: { folder } }),
  update:       (formData) => api.put('/profile', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  updateJson:   (data)     => api.put('/profile', data, { headers: { 'Content-Type': 'application/json' } }),
};

export const servicesAPI = {
  getAll:  ()                   => api.get('/services'),
  getById: (serviceId)          => api.get(`/services/${serviceId}`),
  create:  (data)               => api.post('/services', data),
  update:  (serviceId, data)    => api.put(`/services/${serviceId}`, data),
  delete:  (serviceId)          => api.delete(`/services/${serviceId}`),
};

export const serviceRequestsAPI = {
  getAll:       (params)      => api.get('/service-requests', { params }),
  getById:      (id)          => api.get(`/service-requests/${id}`),
  create:       (formData)    => api.post('/service-requests', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  updateStatus: (id, payload) => api.put(`/service-requests/${id}/status`, payload),
  delete:       (id)          => api.delete(`/service-requests/${id}`),
};

export default api;
