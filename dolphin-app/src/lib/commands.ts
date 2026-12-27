/** What has every word of the query in it, what is called so first. */
export function findCommands<Command extends { label: string; words: string }>(
  commands: Command[],
  query: string,
): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const startsWord = (text: string, word: string) => ` ${text.toLowerCase()}`.includes(` ${word}`);
  const found = commands.filter(({ label, words: others }) =>
    words.every((word) => startsWord(label, word) || startsWord(others, word)),
  );
  const isNamed = ({ label }: Command) => words.every((word) => startsWord(label, word));
  return [...found.filter(isNamed), ...found.filter((command) => !isNamed(command))];
}
