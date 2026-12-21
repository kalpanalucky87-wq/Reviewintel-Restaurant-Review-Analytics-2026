import gsap from 'gsap';

export function prefersReducedMotion() {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function resetVisibility(targets) {
  if (!targets) return;
  const list = Array.isArray(targets) ? targets : [targets];
  for (const el of list) {
    if (el && el.style) {
      el.style.opacity = '1';
      el.style.transform = '';
    }
  }
}

/**
 * Animate the floating liquid highlight pill behind the active sidebar item.
 * Kills any running tween before starting a new one.
 */
export function animateSidebarPill(pillEl, navEl, activeId, prevPosRef) {
  if (!pillEl || !navEl) return;

  try {
    const targetBtn = navEl.querySelector(`[data-nav-id="${activeId}"]`);
    if (!targetBtn) {
      gsap.killTweensOf(pillEl);
      gsap.set(pillEl, { opacity: 0 });
      return;
    }

    const nextTop = targetBtn.offsetTop;
    const nextHeight = targetBtn.offsetHeight;

    gsap.killTweensOf(pillEl);

    if (prefersReducedMotion() || !prevPosRef || prevPosRef.current == null) {
      gsap.set(pillEl, {
        top: nextTop,
        height: nextHeight,
        opacity: 1,
      });
      if (prevPosRef) {
        prevPosRef.current = { top: nextTop, height: nextHeight };
      }
      return;
    }

    const prevTop = prevPosRef.current.top;
    const prevHeight = prevPosRef.current.height;
    const delta = nextTop - prevTop;

    if (Math.abs(delta) < 1 && Math.abs(nextHeight - prevHeight) < 1) {
      gsap.set(pillEl, { top: nextTop, height: nextHeight, opacity: 1 });
      return;
    }

    const stretch = Math.min(24, Math.max(8, Math.abs(delta) * 0.28));
    const goingDown = delta > 0;

    const tl = gsap.timeline({
      onComplete: () => {
        if (prevPosRef) {
          prevPosRef.current = { top: nextTop, height: nextHeight };
        }
      },
    });

    tl.to(pillEl, {
      opacity: 1,
      top: goingDown
        ? prevTop + Math.min(delta * 0.35, 16)
        : Math.max(0, nextTop - stretch * 0.35),
      height: Math.max(prevHeight, nextHeight) + stretch,
      duration: 0.16,
      ease: 'power2.out',
    }).to(pillEl, {
      top: nextTop,
      height: nextHeight,
      duration: 0.32,
      ease: 'power3.out',
    });

    prevPosRef.current = { top: nextTop, height: nextHeight };
  } catch {
    // Fallback: position pill synchronously without animation
    try {
      const targetBtn = navEl.querySelector(`[data-nav-id="${activeId}"]`);
      if (targetBtn) {
        pillEl.style.top = `${targetBtn.offsetTop}px`;
        pillEl.style.height = `${targetBtn.offsetHeight}px`;
        pillEl.style.opacity = '1';
      }
    } catch {
      // ignore
    }
  }
}

/**
 * Fade out & slide up old page content before swapping route or refreshing.
 */
export function animatePageOut(containerEl) {
  if (!containerEl) return Promise.resolve();
  try {
    gsap.killTweensOf(containerEl);
    if (prefersReducedMotion()) {
      resetVisibility(containerEl);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      gsap.to(containerEl, {
        opacity: 0,
        y: -10,
        duration: 0.25,
        ease: 'power2.in',
        onComplete: resolve,
      });
    });
  } catch {
    resetVisibility(containerEl);
    return Promise.resolve();
  }
}

/**
 * Fade in & slide up new page content from 16px.
 */
export function animatePageIn(containerEl) {
  if (!containerEl) return;
  try {
    gsap.killTweensOf(containerEl);
    if (prefersReducedMotion()) {
      resetVisibility(containerEl);
      return;
    }
    gsap.fromTo(
      containerEl,
      { opacity: 0, y: 16 },
      {
        opacity: 1,
        y: 0,
        duration: 0.4,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      }
    );
  } catch {
    resetVisibility(containerEl);
  }
}

/**
 * Stagger cards, KPI tiles, and charts inside the active page container.
 * Content remains visible if GSAP fails or reduced motion is enabled.
 */
export function animateCardsStagger(containerEl) {
  if (!containerEl) return;
  let nodes = [];
  try {
    if (prefersReducedMotion()) return;
    nodes = Array.from(
      containerEl.querySelectorAll('.ri-card, .ri-hero, .recharts-wrapper')
    ).slice(0, 18);

    if (nodes.length === 0) return;

    gsap.killTweensOf(nodes);
    gsap.fromTo(
      nodes,
      { opacity: 0, y: 14 },
      {
        opacity: 1,
        y: 0,
        duration: 0.38,
        stagger: 0.07,
        ease: 'power3.out',
        overwrite: 'auto',
        clearProps: 'transform,opacity',
      }
    );
  } catch {
    resetVisibility(nodes);
  }
}
