import { useState, useEffect } from 'react';

/**
 * useReducedMotion — tracks the user's OS reduced-motion preference.
 *
 * Returns `true` when the user has requested reduced motion, `false` otherwise.
 * Components use this to conditionally disable or simplify animations.
 *
 * @example
 *   const reducedMotion = useReducedMotion();
 *   const transition = reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 300 };
 */
export function useReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!mq) return;

    const handler = (event) => setReducedMotion(event.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  return reducedMotion;
}

/**
 * useMotionConfig — returns framer-motion compatible config objects
 * that respect the user's reduced-motion OS preference.
 *
 * @example
 *   const { fadeIn, springEnter } = useMotionConfig();
 *   <motion.div {...fadeIn} />
 */
export function useMotionConfig() {
  const reducedMotion = useReducedMotion();

  if (reducedMotion) {
    return {
      fadeIn:      { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.001 } },
      fadeOut:     { initial: { opacity: 1 }, animate: { opacity: 0 }, transition: { duration: 0.001 } },
      slideUp:     { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.001 } },
      slideDown:   { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.001 } },
      slideLeft:   { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.001 } },
      scaleIn:     { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.001 } },
      springEnter: { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.001 } },
      pageTransition: {
        initial:    { opacity: 0 },
        animate:    { opacity: 1 },
        exit:       { opacity: 0 },
        transition: { duration: 0.001 },
      },
    };
  }

  return {
    fadeIn: {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: 0.2, ease: [0.16, 1, 0.3, 1] },
    },
    fadeOut: {
      initial: { opacity: 1 },
      animate: { opacity: 0 },
      transition: { duration: 0.15, ease: [0.4, 0, 1, 1] },
    },
    slideUp: {
      initial: { opacity: 0, y: 16 },
      animate: { opacity: 1, y: 0 },
      exit:    { opacity: 0, y: 8 },
      transition: { duration: 0.25, ease: [0.16, 1, 0.3, 1] },
    },
    slideDown: {
      initial: { opacity: 0, y: -16 },
      animate: { opacity: 1, y: 0 },
      exit:    { opacity: 0, y: -8 },
      transition: { duration: 0.25, ease: [0.16, 1, 0.3, 1] },
    },
    slideLeft: {
      initial: { opacity: 0, x: 24 },
      animate: { opacity: 1, x: 0 },
      exit:    { opacity: 0, x: 12 },
      transition: { duration: 0.28, ease: [0.16, 1, 0.3, 1] },
    },
    scaleIn: {
      initial: { opacity: 0, scale: 0.94 },
      animate: { opacity: 1, scale: 1 },
      exit:    { opacity: 0, scale: 0.97 },
      transition: { duration: 0.22, ease: [0.16, 1, 0.3, 1] },
    },
    springEnter: {
      initial: { opacity: 0, scale: 0.9, y: 20 },
      animate: { opacity: 1, scale: 1,   y: 0  },
      exit:    { opacity: 0, scale: 0.95, y: 10 },
      transition: { type: 'spring', stiffness: 320, damping: 28 },
    },
    pageTransition: {
      initial:    { opacity: 0, y: 8 },
      animate:    { opacity: 1, y: 0 },
      exit:       { opacity: 0, y: -4 },
      transition: { duration: 0.22, ease: [0.16, 1, 0.3, 1] },
    },
  };
}

export default useReducedMotion;
