import {createElement as h} from 'react';
import {createRoot} from 'react-dom/client';
import {Glass} from 'glisse';

for (const surface of document.querySelectorAll('[data-workspace-lens]')) {
  createRoot(surface).render(h(Glass, {variant:'regular', className:'workspace-lens', 'aria-hidden':true}));
}
