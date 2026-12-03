import { mountEditor as mount } from './app.js';

export function mountEditor(root, options) {
  return mount(root, {...options, documentation: DOC_PAGES});
}
