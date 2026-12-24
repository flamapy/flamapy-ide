// Where the names of the features are in the text of a UVL model.

export interface NameUse {
  /** Without quotes. That of a feature of an imported model has its prefix: `engine.Electric`. */
  name: string;
  /** In the text, with its quotes, and without the prefix. */
  start: number;
  end: number;
  declaration: boolean;
}

export interface UvlNames {
  uses: NameUse[];
  /** The lines of the block of constraints: where each one is and the features that it has. */
  constraints: Array<{ start: number; end: number; features: Set<string> }>;
  imports: Import[];
  /** The names of the constraints that nothing declares: attributes, or mistakes. */
  unknown: NameUse[];
  /** The lines of the block of features, in order: the features and the groups. */
  lines: TreeLine[];
}

export interface TreeLine {
  /** Of the feature. Undefined in the line of a group. */
  feature?: string;
  /** 'mandatory', 'optional'… or '[1..2]'. Undefined in the line of a feature. */
  group?: string;
  /** Columns before it. A line is inside of the last one that has fewer. */
  indent: number;
  start: number;
  end: number;
  /** Where the name of the feature, or the word of the group, is. */
  nameStart: number;
  nameEnd: number;
}

/** `parts.engine as e`: the features of parts/engine.uvl, with e. before their names. */
export interface Import {
  prefix: string;
  /** Relative to the folder of the model that imports it. */
  file: string;
  start: number;
  end: number;
}

const TOKEN = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'[^'\n]*'|"[^"\n]*"|[\p{L}_][\p{L}\p{N}_]*|\d+(?:\.\d+)?|\n|[^\s]/gu;
const GROUPS = new Set(['mandatory', 'optional', 'alternative', 'or']);
const TYPES = new Set(['Boolean', 'Integer', 'Real', 'String']);
const SECTIONS = new Set(['namespace', 'imports', 'include', 'features', 'constraints']);
const KEYWORDS = new Set([...GROUPS, ...TYPES, ...SECTIONS, 'cardinality', 'as', 'true', 'false', 'constraint', 'sum', 'avg', 'len', 'floor', 'ceil']);

export function uvlNames(text: string): UvlNames {
  const uses: NameUse[] = [];
  const candidates: NameUse[] = [];
  const constraints: UvlNames['constraints'] = [];
  const imports: Import[] = [];
  const lines: TreeLine[] = [];
  let section = '';
  let line: RegExpExecArray[] = [];
  let depth = 0;

  const isName = (token: string) => token.startsWith('"') || /^[\p{L}_]/u.test(token);
  const use = (token: RegExpExecArray, declaration: boolean): NameUse => ({
    name: token[0].replace(/^"|"$/g, ''), start: token.index, end: token.index + token[0].length, declaration,
  });
  const plain = (token: RegExpExecArray) => token[0].replace(/^"|"$/g, '');
  /** The names that start at a token. */
  const chain = (tokens: RegExpExecArray[], from: number, declaration: boolean): NameUse[] => {
    const parts = [tokens[from]!];
    for (let i = from + 1; tokens[i]?.[0] === '.' && tokens[i + 1] && isName(tokens[i + 1]![0]); i += 2) parts.push(tokens[i + 1]!);
    const nameTo = (count: number) => parts.slice(0, count).map(plain).join('.');
    // Of the longest prefix: with `a` and `a.b`, a.b.C is of the second.
    const prefix = Math.max(0, ...imports.map((other) => other.prefix.split('.').length)
      .filter((length) => length < parts.length && imports.some((other) => other.prefix === nameTo(length))));
    // In Feature.attribute only the first is a feature.
    if (prefix === 0) return [use(parts[0]!, declaration)];
    // Without the other file, engine.Electric.Price may be an attribute or a feature.
    return parts.slice(prefix).map((part, i) => ({ ...use(part, declaration), name: nameTo(prefix + i + 1) }))
      .filter((_, i, all) => !declaration || i === all.length - 1);
  };
  /** The names of a formula. */
  const formula = (tokens: RegExpExecArray[]): NameUse[] => tokens.flatMap((token, i) =>
    (isName(token[0]) && !KEYWORDS.has(token[0]) && tokens[i - 1]?.[0] !== '.' ? chain(tokens, i, false) : []));

  const columnOf = (at: number) => at - (text.lastIndexOf('\n', at - 1) + 1);

  const endLine = () => {
    const [first] = line;
    if (first) {
      const alone = line.length === 1;
      const indented = first.index > 0 && text[first.index - 1] !== '\n';
      if (!indented && SECTIONS.has(first[0])) {
        section = first[0];
      } else if (section === 'imports') {
        const as = line.findIndex(([token]) => token === 'as');
        const path = line.slice(0, as < 0 ? undefined : as).map(plain).filter((part) => part !== '.');
        const alias = as < 0 ? undefined : line[as + 1];
        const last = line[line.length - 1]!;
        // Only names: the file cannot be outside of the folder.
        if (path.length > 0 && path.every((part) => /^[^./\\]+$/.test(part))) {
          imports.push({
            prefix: alias ? plain(alias) : path.join('.'), file: `${path.join('/')}.uvl`, start: first.index, end: last.index + last[0].length,
          });
        }
      } else if (section === 'constraints') {
        const names = formula(line);
        const last = line[line.length - 1]!;
        candidates.push(...names);
        constraints.push({ start: first.index, end: last.index + last[0].length, features: new Set(names.map(({ name }) => name)) });
      } else if (section === 'features' && (first[0] === '[' || (alone && GROUPS.has(first[0])))) {
        const end = line[line.length - 1]!.index + line[line.length - 1]![0].length;
        lines.push({ group: text.slice(first.index, end), indent: columnOf(first.index), start: first.index, end, nameStart: first.index, nameEnd: end });
      } else if (section === 'features') {
        const at = TYPES.has(first[0]) && line[1] && isName(line[1][0]) ? 1 : 0;
        if (isName(line[at]![0])) {
          const [name] = chain(line, at, true);
          const last = line[line.length - 1]!;
          uses.push(name!);
          lines.push({
            feature: name!.name, indent: columnOf(first.index), start: first.index, end: last.index + last[0].length, nameStart: line[at]!.index, nameEnd: name!.end,
          });
        }
        // The constraints in the attributes: {constraint A => B, constraints [A, B]}
        let open = 0;
        for (let i = at + 1; i < line.length; i++) {
          if (!/^constraints?$/.test(line[i]![0]) || !['{', ','].includes(line[i - 1]![0])) continue;
          const start = i + 1;
          for (i = start; i < line.length; i++) {
            const token = line[i]![0];
            if ('([{'.includes(token)) open += 1;
            else if (open > 0 && ')]}'.includes(token)) open -= 1;
            else if (open === 0 && (token === ',' || token === '}')) break;
          }
          candidates.push(...formula(line.slice(start, i)));
          i -= 1;
        }
      }
    }
    line = [];
  };

  for (const token of text.matchAll(TOKEN)) {
    const value = token[0];
    if (value.startsWith('//') || value.startsWith('/*')) continue;
    if (value === '\n') {
      if (depth === 0) endLine();
      continue;
    }
    if (value === '{') depth += 1;
    if (value === '}') depth = Math.max(0, depth - 1);
    line.push(token);
  }
  endLine();

  // What is not declared is something else: an attribute, or a feature of an imported model.
  const declared = new Set(uses.map(({ name }) => name));
  const isKnown = (name: string) => declared.has(name) || importOf(imports, name) !== undefined;
  uses.push(...candidates.filter(({ name }) => isKnown(name)));
  for (const constraint of constraints) constraint.features = new Set([...constraint.features].filter(isKnown));
  const unknown = candidates.filter(({ name }) => !isKnown(name));
  return { uses: uses.sort((a, b) => a.start - b.start), constraints, imports, unknown, lines };
}

/** The import that a name comes from. */
export function importOf(imports: Import[], name: string): Import | undefined {
  return imports.filter(({ prefix }) => name.startsWith(`${prefix}.`)).sort((a, b) => b.prefix.length - a.prefix.length)[0];
}

/** How a name is written in UVL. */
export function uvlName(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !KEYWORDS.has(name) ? name : `"${name}"`;
}

/** What is wrong with a name for a feature. */
export function nameProblem(name: string): string | undefined {
  if (!name.trim() || name !== name.trim()) return 'A name cannot be empty, nor start or end with spaces.';
  return /["'.\n\r]/.test(name) ? 'A name cannot have quotes or dots.' : undefined;
}
