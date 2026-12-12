// P1 loader + small helpers shared by every page.
export async function loadContent(url = new URL('../content/content.json', import.meta.url)) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`content.json: HTTP ${r.status}`);
  return r.json();
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const linkOf = (C, key) => C.links[key] || key;

export const deptById = (C, id) => C.depts.find(d => d.id === id);

export const cardsFor = (C, { dept, industry } = {}) => C.cards.filter(c =>
  (!dept || c.dept === dept) &&
  (!industry || c.industries.includes(industry) || c.industries.includes('All industries')));
