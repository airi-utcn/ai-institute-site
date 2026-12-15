'use client';

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FaChevronLeft, FaChevronRight, FaTimes, FaExpand } from 'react-icons/fa';

export default function GallerySlideshow({ images = [], alt = 'Gallery image' }) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const lightboxRef = useRef(null);
  const closeButtonRef = useRef(null);
  const previouslyFocusedRef = useRef(null);
  const navigationRef = useRef({ goNext: () => {}, goPrev: () => {} });

  const items = useMemo(
    () =>
      (Array.isArray(images) ? images : [])
        .map((image) => (typeof image === 'string' ? { url: image } : image))
        .filter((image) => image?.url),
    [images]
  );

  const goTo = useCallback((index) => {
    if (items.length === 0) return;
    setCurrentIndex((items.length + index) % items.length);
  }, [items.length]);

  const goNext = useCallback(() => goTo(currentIndex + 1), [currentIndex, goTo]);
  const goPrev = useCallback(() => goTo(currentIndex - 1), [currentIndex, goTo]);

  navigationRef.current = { goNext, goPrev };

  useEffect(() => {
    if (!isLightboxOpen) return undefined;

    previouslyFocusedRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsLightboxOpen(false);
        return;
      }
      if (event.key === 'ArrowLeft') {
        navigationRef.current.goPrev();
        return;
      }
      if (event.key === 'ArrowRight') {
        navigationRef.current.goNext();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = lightboxRef.current?.querySelectorAll(
        'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocusedRef.current instanceof HTMLElement) {
        previouslyFocusedRef.current.focus();
      }
    };
  }, [isLightboxOpen]);

  if (items.length === 0) return null;

  return (
    <div className="w-full">
      {/* Main Slideshow */}
      <div className="relative group print:hidden">
        <div className="relative aspect-video bg-gray-100 dark:bg-gray-900 rounded-2xl overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.img
              key={currentIndex}
              src={items[currentIndex].url}
              srcSet={items[currentIndex].srcSet || undefined}
              sizes="(max-width: 1024px) 100vw, 1000px"
              alt={items[currentIndex].alt || items[currentIndex].alternativeText || `${alt} ${currentIndex + 1}`}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              transition={{ duration: 0.3 }}
              className="w-full h-full object-contain cursor-pointer"
              onClick={() => setIsLightboxOpen(true)}
              loading="lazy"
              decoding="async"
            />
          </AnimatePresence>

          {/* Expand button */}
          <button
            type="button"
            onClick={() => setIsLightboxOpen(true)}
            className="absolute top-4 right-4 p-2 rounded-full bg-black/40 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity hover:bg-black/60"
            aria-label="Open fullscreen"
          >
            <FaExpand className="w-4 h-4" aria-hidden="true" />
          </button>

          {/* Navigation arrows */}
          {items.length > 1 && (
            <>
              <button
                type="button"
                onClick={goPrev}
                className="absolute left-3 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/40 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity hover:bg-black/60"
                aria-label="Previous image"
              >
                <FaChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={goNext}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/40 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity hover:bg-black/60"
                aria-label="Next image"
              >
                <FaChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </>
          )}

          {/* Counter */}
          {items.length > 1 && (
            <div
              className="absolute bottom-4 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/50 text-white text-sm"
              aria-live="polite"
              aria-atomic="true"
            >
              {currentIndex + 1} / {items.length}
            </div>
          )}
        </div>
        {items[currentIndex].caption && (
          <p className="px-3 py-2 text-sm text-center text-gray-500 dark:text-gray-400 bg-white dark:bg-gray-950/50">
            {items[currentIndex].caption}
          </p>
        )}

        {/* Thumbnails */}
        {items.length > 1 && (
          <div className="mt-4 flex gap-2 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-gray-300 dark:scrollbar-thumb-gray-700">
            {items.map((item, index) => (
              <button
                key={`thumb-${index}`}
                type="button"
                onClick={() => setCurrentIndex(index)}
                aria-label={`View image ${index + 1}${item.caption ? `: ${item.caption}` : ''}`}
                aria-current={index === currentIndex ? 'true' : undefined}
                className={`flex-shrink-0 w-20 h-14 rounded-lg overflow-hidden border-2 transition-all ${
                  index === currentIndex
                    ? 'border-blue-500 ring-2 ring-blue-500/30'
                    : 'border-transparent opacity-60 hover:opacity-100 focus-visible:opacity-100'
                }`}
              >
                <img
                  src={item.url}
                  srcSet={item.srcSet || undefined}
                  sizes="80px"
                  alt=""
                  className="w-full h-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Print Gallery: displays all gallery images in a clean grid for PDF/print export */}
      <div className={`hidden print:grid ${items.length === 1 ? 'print:grid-cols-1 max-w-md mx-auto' : 'print:grid-cols-2'} print:gap-4 print:my-4 print-gallery-grid`}>
        {items.map((src, index) => (
          <figure
            key={`print-thumb-${index}`}
            className="print-gallery-item rounded-lg border border-gray-200 p-2 break-inside-avoid"
          >
            <img
              src={src.url || src}
              srcSet={src.srcSet || undefined}
              sizes="(max-width: 768px) 100vw, 50vw"
              alt={`${alt} ${index + 1}`}
              className="w-full h-44 object-cover rounded"
              loading="lazy"
              decoding="async"
            />
            {items.length > 1 && (
              <figcaption className="text-[10pt] text-gray-500 mt-1 text-center font-medium">
                Photo {index + 1}
              </figcaption>
            )}
          </figure>
        ))}
      </div>

      {/* Lightbox */}
      <AnimatePresence>
        {isLightboxOpen && (
          <motion.div
            ref={lightboxRef}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center"
            onClick={() => setIsLightboxOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Image lightbox"
          >
            {/* Close button */}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={() => setIsLightboxOpen(false)}
              className="absolute top-6 right-6 p-3 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors z-10"
              aria-label="Close lightbox"
            >
              <FaTimes className="w-5 h-5" aria-hidden="true" />
            </button>

            {/* Main image */}
            <motion.div
              className="relative max-w-[90vw] max-h-[90vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <AnimatePresence mode="wait">
                <motion.img
                  key={currentIndex}
                  src={items[currentIndex].url}
                  srcSet={items[currentIndex].srcSet || undefined}
                  sizes="90vw"
                  alt={items[currentIndex].alt || items[currentIndex].alternativeText || `${alt} ${currentIndex + 1}`}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ duration: 0.2 }}
                  className="max-w-full max-h-[90vh] object-contain rounded-lg"
                />
              </AnimatePresence>
            </motion.div>

            {/* Navigation */}
            {items.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); goPrev(); }}
                  className="absolute left-6 top-1/2 -translate-y-1/2 p-4 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
                  aria-label="Previous image"
                >
                  <FaChevronLeft className="w-6 h-6" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); goNext(); }}
                  className="absolute right-6 top-1/2 -translate-y-1/2 p-4 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
                  aria-label="Next image"
                >
                  <FaChevronRight className="w-6 h-6" aria-hidden="true" />
                </button>
              </>
            )}

            {/* Counter */}
            {items.length > 1 && (
              <div
                className="absolute bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-white/10 text-white text-sm"
                aria-live="polite"
                aria-atomic="true"
              >
                {currentIndex + 1} / {items.length}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
