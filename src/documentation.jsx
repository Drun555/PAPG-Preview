import { useLayoutEffect, useRef, useState } from 'react';

const home = 'LUA_CLOCKFACES.md';

export function Documentation({dialog, pages}) {
  const body = useRef(null);
  const [route, setRoute] = useState({page: home});
  const visited = useRef([]);

  function scrollToAnchor(anchor) {
    const target = body.current.querySelector('#' + CSS.escape(anchor));
    target?.scrollIntoView({block: 'start'});
  }

  useLayoutEffect(() => {
    const article = body.current.querySelector('article');
    for (const heading of article.querySelectorAll('h1,h2,h3')) {
      heading.id = heading.textContent.toLowerCase().trim().replace(/\s+/g, '-');
    }
    for (const table of article.querySelectorAll('table')) {
      const wrapper = document.createElement('div');
      wrapper.className = 'doc-table';
      table.replaceWith(wrapper);
      wrapper.append(table);
    }
    if (route.anchor) scrollToAnchor(route.anchor);
    else body.current.scrollTop = route.scroll ?? 0;
  }, [route]);

  function followLink(event) {
    const href = event.target.closest('a')?.getAttribute('href');
    if (!href) return;
    if (href.startsWith('#')) {
      event.preventDefault();
      scrollToAnchor(href.slice(1));
      return;
    }
    if (!href.startsWith('?view=documentation')) return;
    event.preventDefault();
    const [query, anchor] = href.split('#');
    const page = new URLSearchParams(query).get('page');
    if (!Object.hasOwn(pages, page)) return;
    visited.current.push({page: route.page, scroll: body.current.scrollTop});
    setRoute({page, anchor});
  }

  return <dialog ref={dialog} className="preview-docs" aria-labelledby="preview-docs-title">
    <div className="preview-docs-bar">
      <strong id="preview-docs-title">Documentation</strong>
      {visited.current.length > 0 && <button type="button" onClick={() => setRoute(visited.current.pop())}>Back</button>}
      <button type="button" autoFocus onClick={() => dialog.current.close()}>Close</button>
    </div>
    <div className="preview-docs-body" ref={body} onClick={followLink}>
      <article key={route.page} className="documentation" dangerouslySetInnerHTML={{__html: pages[route.page]}} />
    </div>
  </dialog>;
}
