// The page shell (client/index.html) refers to /app.css and /app.js; the build replaces them
// with the names of the built files, which change with their content.

export interface BuiltAssets {
  css: string;
  js: string;
}

const replaceOnce = (html: string, from: string, to: string): string => {
  const parts = html.split(from);
  if (parts.length !== 2) throw new Error(`client/index.html must contain ${from} exactly once`);
  return parts.join(to);
};

export function renderIndex(template: string, { css, js }: BuiltAssets): string {
  return replaceOnce(replaceOnce(template, 'href="/app.css"', `href="${css}"`), 'src="/app.js"', `src="${js}"`);
}
