/**
 * TalentOpsAI — Sylva GSAP Motion Engine
 * Coordinated entrance, indicator spring slides, and metric bar growth.
 * Automatically degrades cleanly when prefers-reduced-motion is active.
 */

import { useEffect } from 'react';
import gsap from 'gsap';

export function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Coordinates smooth route/page entrance with marker underline draw and KPI stagger.
 */
export function useSylvaPageMotion(containerRef, deps = []) {
  useEffect(() => {
    const el = containerRef?.current;
    if (!el || prefersReducedMotion()) return undefined;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { opacity: 0, y: 10 },
        { opacity: 1, y: 0, duration: 0.34, ease: 'power3.out', clearProps: 'transform,opacity' }
      );

      const marks = el.querySelectorAll('.sylva-phead__mark');
      if (marks.length) {
        gsap.fromTo(
          marks,
          { scaleX: 0 },
          { scaleX: 1, duration: 0.48, delay: 0.12, ease: 'power3.out', clearProps: 'transform' }
        );
      }

      const staggers = el.querySelectorAll('[data-sylva-stagger]');
      if (staggers.length) {
        gsap.fromTo(
          staggers,
          { opacity: 0, y: 12, scale: 0.985 },
          {
            opacity: 1,
            y: 0,
            scale: 1,
            duration: 0.38,
            stagger: 0.045,
            delay: 0.04,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
          }
        );
      }
    }, el);

    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * Animates vertical/horizontal progress bars cleanly on mount or dataset updates.
 */
export function useBarReveal(containerRef, selector = '[data-sylva-bar]', deps = []) {
  useEffect(() => {
    const el = containerRef?.current;
    if (!el || prefersReducedMotion()) return undefined;

    const ctx = gsap.context(() => {
      const bars = el.querySelectorAll(selector);
      if (!bars.length) return;
      bars.forEach((bar) => {
        const axis = bar.dataset.sylvaAxis === 'y' ? 'scaleY' : 'scaleX';
        gsap.fromTo(
          bar,
          { [axis]: 0 },
          { [axis]: 1, duration: 0.52, ease: 'power3.out', stagger: 0.03, clearProps: 'transform' }
        );
      });
    }, el);

    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * Slides a pill thumb indicator seamlessly over the active button inside a container.
 */
export function useSlidingThumb(containerRef, thumbRef, activeSelector = '.is-active', deps = []) {
  useEffect(() => {
    const container = containerRef?.current;
    const thumb = thumbRef?.current;
    if (!container || !thumb) return;

    const active = container.querySelector(activeSelector);
    if (!active) {
      thumb.style.opacity = '0';
      return;
    }

    const cRect = container.getBoundingClientRect();
    const aRect = active.getBoundingClientRect();
    const x = aRect.left - cRect.left;
    const y = aRect.top - cRect.top;

    if (prefersReducedMotion()) {
      thumb.style.opacity = '1';
      thumb.style.width = `${aRect.width}px`;
      thumb.style.height = `${aRect.height}px`;
      thumb.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      return;
    }

    gsap.to(thumb, {
      opacity: 1,
      x,
      y,
      width: aRect.width,
      height: aRect.height,
      duration: 0.38,
      ease: 'back.out(1.35)',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
