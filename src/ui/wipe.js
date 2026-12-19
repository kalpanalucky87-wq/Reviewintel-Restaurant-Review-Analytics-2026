let isWiping = false;

function prefersReducedMotion() {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

/**
 * Circular theme wipe transition expanding from the center of `origin`.
 * Falls back to immediate `change()` if View Transitions are unsupported or reduced motion is enabled.
 */
export async function wipe(origin, change) {
  if (typeof change !== 'function') return;
  if (isWiping) return;

  if (
    typeof document === 'undefined' ||
    typeof document.startViewTransition !== 'function' ||
    prefersReducedMotion()
  ) {
    change();
    return;
  }

  let x = window.innerWidth / 2;
  let y = window.innerHeight / 2;
  if (origin && typeof origin.getBoundingClientRect === 'function') {
    const rect = origin.getBoundingClientRect();
    x = rect.left + rect.width / 2;
    y = rect.top + rect.height / 2;
  }

  const radius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );

  isWiping = true;
  try {
    const transition = document.startViewTransition(() => {
      change();
    });

    await transition.ready;

    const anim = document.documentElement.animate(
      {
        clipPath: [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${radius}px at ${x}px ${y}px)`,
        ],
      },
      {
        duration: 620,
        easing: 'cubic-bezier(.65,0,.35,1)',
        pseudoElement: '::view-transition-new(root)',
      }
    );

    await Promise.allSettled([transition.finished, anim.finished]);
  } catch {
    // Ensure theme change still applies if view transition aborts
  } finally {
    isWiping = false;
  }
}
