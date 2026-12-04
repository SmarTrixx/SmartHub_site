import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import portfolioItems from '../data/portfolio';
import { motion } from 'framer-motion';
import { FiArrowLeft, FiArrowRight, FiCheckCircle, FiExternalLink, FiTwitter, FiFacebook, FiLinkedin } from 'react-icons/fi';
import { projectsAPI } from '../services/api';

/**
 * Resolve a project image URL.
 * Cloudinary / absolute URLs → as-is
 * data: base64 (old records) → as-is
 * /uploads/ (old local dev) → prepend backend base
 */
const resolveImageUrl = (url, fallback = '/android-chrome-512x512.png') => {
  if (!url) return fallback;
  if (url.startsWith('http') || url.startsWith('data:')) return url;
  if (url.startsWith('/uploads/')) {
    const base = (process.env.REACT_APP_API_URL || 'http://localhost:5000/api').replace('/api', '');
    return `${base}${url}`;
  }
  return fallback;
};

const ProjectDetail = () => {
  const { projectId } = useParams();
  const [project, setProject] = useState(null);
  const [relatedProjects, setRelatedProjects] = useState([]);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    document.body.style.overflow = 'auto';
    let cancelled = false;

    const loadProject = async () => {
      setIsLoading(true);
      try {
        const { data } = await projectsAPI.getById(projectId);
        if (cancelled) return;

        setProject(data);

        if (data.tags?.length > 0) {
          try {
            const tagParam = data.tags[0];
            const relRes = await projectsAPI.getAll({ tag: tagParam, limit: 4 });
            const related = (relRes.data?.projects || [])
              .filter((p) => p.id !== data.id)
              .slice(0, 3);
            if (!cancelled) setRelatedProjects(related);
          } catch {
            // Related projects are non-critical — silently skip
          }
        }
      } catch (err) {
        if (cancelled) return;

        const staticProject = portfolioItems.find((p) => p.id === projectId);
        if (staticProject) {
          setProject(staticProject);
          const related = portfolioItems
            .filter((p) => p.id !== staticProject.id && p.tags?.some((t) => staticProject.tags?.includes(t)))
            .slice(0, 3);
          setRelatedProjects(related);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadProject();
    return () => {
      cancelled = true;
      document.body.style.overflow = 'auto';
    };
  }, [projectId]); // navigate is stable — not needed in deps

  const handlePrevImage = () =>
    setCurrentImageIndex((i) => (i === 0 ? project.images.length - 1 : i - 1));

  const handleNextImage = () =>
    setCurrentImageIndex((i) => (i === project.images.length - 1 ? 0 : i + 1));

  if (isLoading) {
    return (
      <div className="relative min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-16 w-16 border-4 border-[#0057FF] border-t-transparent" />
      </div>
    );
  }

  if (!project) return null;

  const images = project.images?.length ? project.images : [project.image].filter(Boolean);

  return (
    <div className="relative min-h-screen">
      {/* Background */}
      <div
        className="fixed inset-0 z-0 bg-cover bg-center opacity-10"
        style={{ backgroundImage: "url('/images/bg1.jpg')" }}
        aria-hidden="true"
      >
        <div className="absolute inset-0 bg-gradient-to-br from-[#0057FF]/60 via-white/30 to-cyan-200/60" />
      </div>

      <div className="relative z-10 max-w-6xl mx-auto px-4 py-8">
        {/* Back Button */}
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
          <Link
            to="/portfolio"
            className="inline-flex items-center gap-2 mb-8 text-[#0057FF] hover:text-cyan-600 font-semibold transition-colors"
          >
            <FiArrowLeft size={20} />
            Back to Portfolio
          </Link>
        </motion.div>

        {/* Main Card */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="rounded-[2.5rem] bg-white/40 backdrop-blur-xl shadow-2xl border border-white/30 p-6 md:p-12 overflow-hidden"
        >
          {/* Title & Meta */}
          <div className="mb-12">
            <motion.h1
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.1 }}
              className="text-4xl md:text-5xl font-extrabold mb-4 text-[#22223B]"
            >
              {project.title}
            </motion.h1>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.4, delay: 0.2 }}
              className="flex flex-wrap gap-2 mb-6"
            >
              {(project.tags || []).map((tag, i) => (
                <span
                  key={i}
                  className="px-4 py-2 bg-gradient-to-r from-[#0057FF] to-cyan-600 text-white rounded-full text-sm font-semibold"
                >
                  {tag}
                </span>
              ))}
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.4, delay: 0.25 }}
              className="flex flex-wrap items-center gap-4 md:gap-8 text-gray-700"
            >
              <div><span className="font-semibold text-[#22223B]">Client:</span> {project.client}</div>
              <div><span className="font-semibold text-[#22223B]">Year:</span> {project.year}</div>

              {/* Live site link — shown only when a URL is stored on the project */}
              {project.link && project.link.startsWith('http') && (
                <a
                  href={project.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-full transition-all shadow hover:shadow-md"
                >
                  <FiExternalLink size={15} />
                  Visit Live Site
                </a>
              )}
            </motion.div>
          </div>

          {/* Image Gallery */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="mb-12"
          >
            <div className="relative rounded-2xl overflow-hidden shadow-xl mb-4 bg-gray-100">
              <img
                src={resolveImageUrl(images[currentImageIndex])}
                alt={`${project.title} — view ${currentImageIndex + 1}`}
                className="w-full h-auto object-contain"
                onError={(e) => { e.target.src = '/android-chrome-512x512.png'; }}
              />

              {images.length > 1 && (
                <>
                  <button
                    onClick={handlePrevImage}
                    className="absolute left-4 top-1/2 -translate-y-1/2 bg-white/80 hover:bg-white text-[#0057FF] p-3 rounded-full transition-all shadow-lg z-20"
                    aria-label="Previous image"
                  >
                    <FiArrowLeft size={24} />
                  </button>
                  <button
                    onClick={handleNextImage}
                    className="absolute right-4 top-1/2 -translate-y-1/2 bg-white/80 hover:bg-white text-[#0057FF] p-3 rounded-full transition-all shadow-lg z-20"
                    aria-label="Next image"
                  >
                    <FiArrowRight size={24} />
                  </button>
                  <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-black/50 backdrop-blur-sm text-white px-4 py-2 rounded-full text-sm font-semibold">
                    {currentImageIndex + 1} / {images.length}
                  </div>
                </>
              )}
            </div>

            {images.length > 1 && (
              <div className="flex gap-2 justify-center">
                {images.map((_, i) => (
                  <button
                    key={i}
                    onClick={() => setCurrentImageIndex(i)}
                    className={`h-3 rounded-full transition-all ${i === currentImageIndex ? 'bg-[#0057FF] w-8' : 'w-3 bg-gray-400 hover:bg-gray-500'}`}
                    aria-label={`Go to image ${i + 1}`}
                  />
                ))}
              </div>
            )}
          </motion.div>

          {/* Content Grid */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.4 }}
            className="grid md:grid-cols-2 gap-12 mb-12"
          >
            <div>
              <h2 className="text-2xl font-bold text-[#22223B] mb-4">Project Overview</h2>
              <p className="text-gray-700 leading-relaxed mb-8">{project.fullDescription}</p>
            </div>
            <div>
              <div className="mb-8">
                <h3 className="text-xl font-bold text-[#22223B] mb-3 flex items-center gap-2">
                  <span className="w-2 h-2 bg-[#0057FF] rounded-full" />
                  Challenge
                </h3>
                <p className="text-gray-700 leading-relaxed">{project.challenge}</p>
              </div>
              <div>
                <h3 className="text-xl font-bold text-[#22223B] mb-3 flex items-center gap-2">
                  <FiCheckCircle className="text-cyan-600" size={20} />
                  Solution
                </h3>
                <p className="text-gray-700 leading-relaxed">{project.solution}</p>
              </div>
            </div>
          </motion.div>

          {/* Tools */}
          {project.tools?.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.5 }}
              className="mb-12 pb-12 border-b border-white/30"
            >
              <h2 className="text-2xl font-bold text-[#22223B] mb-6">Tools & Technologies</h2>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {project.tools.map((tool, i) => (
                  <div
                    key={i}
                    className="bg-gradient-to-br from-[#0057FF]/10 to-cyan-600/10 border border-[#0057FF]/30 rounded-xl p-4 text-center hover:shadow-lg transition-shadow"
                  >
                    <p className="font-semibold text-[#22223B]">{tool}</p>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {/* CTA */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.6 }}
            className="text-center mb-12"
          >
            <p className="text-gray-700 text-lg mb-6">Interested in a similar project? Let's bring your ideas to life!</p>
            <Link
              to="/services"
              className="inline-flex items-center gap-2 px-8 py-4 bg-gradient-to-r from-[#0057FF] to-cyan-600 text-white font-bold rounded-full hover:shadow-lg transition-all hover:scale-105"
            >
              Start Your Project <FiArrowRight size={20} />
            </Link>
          </motion.div>

          {/* Related Projects */}
          {relatedProjects.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.7 }}
              className="border-t border-white/30 pt-12"
            >
              <h2 className="text-2xl font-bold text-[#22223B] mb-8">Related Projects</h2>
              <div className="grid md:grid-cols-3 gap-6">
                {relatedProjects.map((rel) => (
                  <motion.div key={rel.id} whileHover={{ scale: 1.05 }} className="group cursor-pointer">
                    <Link to={`/portfolio/${rel.id}`}>
                      <div className="relative rounded-2xl overflow-hidden mb-4 h-64 shadow-lg">
                        <img
                          src={resolveImageUrl(rel.image)}
                          alt={rel.title}
                          className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                          onError={(e) => { e.target.src = '/android-chrome-512x512.png'; }}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-4">
                          <span className="text-white font-bold flex items-center gap-2">
                            View Project <FiArrowRight size={18} />
                          </span>
                        </div>
                      </div>
                      <h3 className="font-bold text-[#22223B] group-hover:text-[#0057FF] transition-colors mb-2">{rel.title}</h3>
                      <p className="text-sm text-gray-600 mb-3 line-clamp-2">{rel.desc}</p>
                      <div className="flex flex-wrap gap-1">
                        {(rel.tags || []).slice(0, 2).map((tag, i) => (
                          <span key={i} className="text-xs bg-[#0057FF]/20 text-[#0057FF] px-2 py-1 rounded">{tag}</span>
                        ))}
                      </div>
                    </Link>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          )}
        </motion.div>

        {/* Share */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.8 }}
          className="text-center mt-12"
        >
          <p className="text-gray-700 font-semibold mb-4">Share this project</p>
          <div className="flex justify-center gap-4">
            <a
              href={`https://twitter.com/intent/tweet?text=Check%20out%20this%20project:%20${encodeURIComponent(project.title)}`}
              target="_blank" rel="noopener noreferrer"
              className="p-3 bg-white/40 hover:bg-white/60 text-[#0057FF] rounded-full transition-all shadow-lg hover:shadow-xl"
              aria-label="Share on Twitter"
            >
              <FiTwitter size={20} />
            </a>
            <a
              href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(window.location.href)}`}
              target="_blank" rel="noopener noreferrer"
              className="p-3 bg-white/40 hover:bg-white/60 text-[#0057FF] rounded-full transition-all shadow-lg hover:shadow-xl"
              aria-label="Share on Facebook"
            >
              <FiFacebook size={20} />
            </a>
            <a
              href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(window.location.href)}`}
              target="_blank" rel="noopener noreferrer"
              className="p-3 bg-white/40 hover:bg-white/60 text-[#0057FF] rounded-full transition-all shadow-lg hover:shadow-xl"
              aria-label="Share on LinkedIn"
            >
              <FiLinkedin size={20} />
            </a>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

export default ProjectDetail;
