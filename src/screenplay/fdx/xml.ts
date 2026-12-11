/**
 * Just enough XML for Final Draft files: elements, attributes, text, CDATA and the five
 * named entities plus numeric ones. Declarations, comments, processing instructions and
 * DOCTYPEs are skipped. Pure: no DOM, so it runs in tests and workers alike.
 */

export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}

export type XmlNode = XmlElement | string;

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] === '#') {
      const code =
        ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED[ref] ?? whole;
  });
}

const NAME = /[A-Za-z_:][\w.:-]*/y;
const ATTR = /\s*([A-Za-z_:][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;

/** Parses a document and returns its root element. Throws on malformed XML. */
export function parseXml(source: string): XmlElement {
  const text = source.replace(/^\uFEFF/, '');
  const root: XmlElement = { name: '', attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  let i = 0;

  const fail = (what: string): never => {
    const line = text.slice(0, i).split('\n').length;
    throw new Error(`Not valid XML (line ${line}): ${what}.`);
  };
  const skipPast = (end: string) => {
    const at = text.indexOf(end, i);
    if (at < 0) fail(`no closing ${end}`);
    const from = i;
    i = at + end.length;
    return text.slice(from, at);
  };

  while (i < text.length) {
    const lt = text.indexOf('<', i);
    const end = lt < 0 ? text.length : lt;
    if (end > i) {
      const raw = text.slice(i, end);
      if (stack.length > 1) stack.at(-1)!.children.push(decode(raw));
      else if (raw.trim()) fail('text outside the root element');
      i = end;
      continue;
    }
    if (text.startsWith('<!--', i)) {
      i += 4;
      skipPast('-->');
    } else if (text.startsWith('<![CDATA[', i)) {
      i += 9;
      const data = skipPast(']]>');
      if (stack.length > 1) stack.at(-1)!.children.push(data);
    } else if (text.startsWith('<?', i)) {
      i += 2;
      skipPast('?>');
    } else if (text.startsWith('<!', i)) {
      // DOCTYPE, possibly with an internal subset in brackets.
      const bracket = text.indexOf('[', i);
      const close = text.indexOf('>', i);
      if (bracket >= 0 && bracket < close) {
        i = bracket;
        skipPast(']');
      }
      skipPast('>');
    } else if (text[i + 1] === '/') {
      i += 2;
      NAME.lastIndex = i;
      const name = NAME.exec(text)?.[0] ?? fail('a closing tag without a name');
      i += name.length;
      skipPast('>');
      const open = stack.pop();
      if (!open || open === root || open.name !== name) fail(`</${name}> closes nothing open`);
    } else {
      i += 1;
      NAME.lastIndex = i;
      const name = NAME.exec(text)?.[0] ?? fail('a tag without a name');
      i += name.length;
      const element: XmlElement = { name, attrs: {}, children: [] };
      for (;;) {
        ATTR.lastIndex = i;
        const attr = ATTR.exec(text);
        if (!attr) break;
        element.attrs[attr[1]!] = decode(attr[2] ?? attr[3] ?? '');
        i = ATTR.lastIndex;
      }
      while (/\s/.test(text[i] ?? '')) i++;
      const parent = stack.at(-1)!;
      if (parent === root && root.children.length) fail('a second root element');
      parent.children.push(element);
      if (text.startsWith('/>', i)) i += 2;
      else if (text[i] === '>') {
        i += 1;
        stack.push(element);
      } else fail(`<${name}> is not closed`);
    }
  }
  if (stack.length > 1) fail(`<${stack.at(-1)!.name}> is never closed`);
  const top = root.children[0];
  if (!top || typeof top === 'string') return fail('no root element');
  return top;
}

/** Child elements, optionally only those with this name. */
export function childElements(element: XmlElement, name?: string): XmlElement[] {
  return element.children.filter(
    (c): c is XmlElement => typeof c !== 'string' && (name === undefined || c.name === name),
  );
}

export function childElement(element: XmlElement, name: string): XmlElement | undefined {
  return childElements(element, name)[0];
}

/** All the text inside an element, nested elements included. */
export function textOf(node: XmlNode): string {
  return typeof node === 'string' ? node : node.children.map(textOf).join('');
}

/** Characters XML 1.0 doesn't allow at all, even escaped: controls other than tab and newlines. */
function allowed(c: string): boolean {
  const code = c.charCodeAt(0);
  if (code < 0x20) return code === 0x09 || code === 0x0a || code === 0x0d;
  return code !== 0xfffe && code !== 0xffff;
}

/** Escapes text for an element's content or an attribute value (in double quotes). */
export function escapeXml(text: string): string {
  return [...text]
    .filter(allowed)
    .join('')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
