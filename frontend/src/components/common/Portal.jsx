import { useEffect, useState } from 'react';
import ReactDOM from 'react-dom';

/**
 * Portal component mounts its children into a DOM node outside the root hierarchy.
 * This completely prevents CSS clipping, stacking context issues, and overflow problems
 * caused by parent containers.
 */
function Portal({ children, rootId = 'portal-root' }) {
  const [element, setElement] = useState(null);

  useEffect(() => {
    let el = document.getElementById(rootId);
    let created = false;
    
    if (!el) {
      el = document.createElement('div');
      el.id = rootId;
      // Ensure the portal root doesn't interfere with z-index unexpectedly, though children will dictate this
      el.style.position = 'relative';
      el.style.zIndex = '9999';
      document.body.appendChild(el);
      created = true;
    }
    
    setElement(el);

    return () => {
      if (created && el.parentNode) {
        el.parentNode.removeChild(el);
      }
    };
  }, [rootId]);

  if (!element) return null;
  
  return ReactDOM.createPortal(children, element);
}

export default Portal;
