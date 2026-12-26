/** A word that fades in where it stands. See `global.css`. */
export function FreshWord({ children }: { children: string }) {
  return <span className="fresh-word">{children}</span>;
}
