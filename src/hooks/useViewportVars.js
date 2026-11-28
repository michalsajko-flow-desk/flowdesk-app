import { useEffect } from 'react';

// iOS Safari keeps the layout viewport when the keyboard opens, so a fixed full-screen
// panel would end up under the keyboard. We expose the *visual* viewport as CSS vars
// (--vvh height, --vvtop offset) and size the mobile panel by them.
export function useViewportVars() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const root = document.documentElement;
    const apply = () => {
      root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
      root.style.setProperty('--vvtop', `${Math.round(vv.offsetTop)}px`);
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => { vv.removeEventListener('resize', apply); vv.removeEventListener('scroll', apply); };
  }, []);
}
