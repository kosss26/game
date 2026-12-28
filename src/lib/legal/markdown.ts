/**
 * Minimal Markdown renderer for the legal documents: headings, paragraphs, bullet lists,
 * **bold**, [text](url) links and bare https:// links. Input is escaped first, so the
 * output is safe to inject as HTML. No client JavaScript is involved.
 */
export type LegalBlock =
  | { kind: "h1" | "h2" | "h3"; text: string }
  | { kind: "p"; text: string }
  | { kind: "ul"; items: string[] };

export function parseLegalMarkdown(md: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  let para: string[] = [];
  let list: string[] | null = null;
  const flushPara = () => { if (para.length) { blocks.push({ kind: "p", text: para.join(" ") }); para = []; } };
  const flushList = () => { if (list) { blocks.push({ kind: "ul", items: list }); list = null; } };
  for (const raw of md.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) { flushPara(); flushList(); continue; }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) { flushPara(); flushList(); blocks.push({ kind: ("h" + h[1].length) as "h1" | "h2" | "h3", text: h[2] }); continue; }
    if (line.startsWith("- ")) { flushPara(); (list ||= []).push(line.slice(2)); continue; }
    if (list && raw.startsWith("  ")) { list[list.length - 1] += " " + line; continue; }
    flushList();
    para.push(line);
  }
  flushPara(); flushList();
  return blocks;
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function safeHref(href: string): string | null {
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  if (/^https:\/\//.test(href) || /^mailto:[^\s"]+@[^\s"]+$/.test(href)) return href;
  return null;
}

function anchor(href: string, label: string): string {
  const safe = safeHref(href);
  if (!safe) return label;
  const external = safe.startsWith("https://") && !safe.startsWith("https://midnt.ru");
  return `<a href="${safe}"${external ? ' target="_blank" rel="noopener noreferrer"' : ""}>${label}</a>`;
}

export function renderInline(text: string): string {
  let s = escapeHtml(text);
  const slots: string[] = [];
  const keep = (html: string) => { slots.push(html); return `\u0000${slots.length - 1}\u0000`; };
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => keep(anchor(href, label)));
  s = s.replace(/https:\/\/[^\s<]*[^\s<.,;:)]/g, (url) => keep(anchor(url, url)));
  s = s.replace(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, (_m, mail: string) => keep(`<a href="mailto:${mail}">${mail}</a>`));
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => slots[Number(i)]);
}

export function renderLegalMarkdown(md: string): string {
  return parseLegalMarkdown(md).map((b) => {
    if (b.kind === "ul") return `<ul>${b.items.map((i) => `<li>${renderInline(i)}</li>`).join("")}</ul>`;
    return `<${b.kind}>${renderInline(b.text)}</${b.kind}>`;
  }).join("\n");
}
