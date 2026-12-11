const lenses = [...document.querySelectorAll('[data-workspace-lens]')];
const regularGlass = matchMedia('(prefers-reduced-transparency: no-preference) and (prefers-contrast: no-preference)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const body = document.body;
let scheduled = false;
const visible = new Set();

function enhance() {
  if (scheduled || !regularGlass.matches || reducedMotion.matches || body.classList.contains('clear-mode')) return;
  if (!visible.size || document.readyState !== 'complete') return;
  scheduled = true;
  const load = () => {
    // CSS supplies the same layout and readable surfaces while this decoration loads.
    import('./glisse.mjs?v=1').catch(() => {});
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(load);
  else window.setTimeout(load, 250);
}

const appearance = new MutationObserver(enhance);
appearance.observe(body,{attributes:true,attributeFilter:['class']});
const viewport = new IntersectionObserver(entries=>{
  for (const entry of entries) {
    if (entry.isIntersecting && entry.intersectionRatio > 0) visible.add(entry.target);
    else visible.delete(entry.target);
  }
  enhance();
});
for (const lens of lenses) viewport.observe(lens);
regularGlass.addEventListener('change',enhance);
reducedMotion.addEventListener('change',enhance);
if (document.readyState === 'complete') enhance();
else window.addEventListener('load',enhance,{once:true});
