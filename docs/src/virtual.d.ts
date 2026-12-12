declare module 'virtual:snippets' {
  /** docs/src/snippets.ts as Shiki tokens, made by scripts/docs.mjs: per line, [text, color] pairs. */
  const snippets: { title: string; lines: [string, string | undefined][][] }[];
  export default snippets;
}
