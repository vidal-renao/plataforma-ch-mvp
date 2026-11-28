/**
 * PDF generado en el servidor con DejaVu Sans embebida (latín extendido, griego, cirílico), sin recursos
 * externos. Los caracteres que la fuente no tiene (p. ej. chino o emoji) se sustituyen por "?" y se avisa.
 * Maquetación por bloques: cada título, tarjeta, fila y total reserva su altura antes de dibujarse.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import type { DossierModel } from "@/domain/export/model";
import type messages from "../../../messages/de.json";

const FONT_DIR = ["node_modules", "dejavu-fonts-ttf", "ttf"];
let fonts: Promise<[Buffer, Buffer]> | undefined;
const loadFonts = () =>
  (fonts ??= Promise.all([
    readFile(path.join(process.cwd(), ...FONT_DIR, "DejaVuSans.ttf")),
    readFile(path.join(process.cwd(), ...FONT_DIR, "DejaVuSans-Bold.ttf")),
  ]));

/** Sin esta comprobación, un carácter ausente sería un recuadro vacío y sin aviso. */
export function toRenderable(text: string, has: (codePoint: number) => boolean): string {
  // fuera controles invisibles (anchura cero, bidi): dos nombres distintos no deben verse iguales
  return Array.from(text.normalize("NFC").replace(/\p{Cf}/gu, ""), (c) => {
    if (/[\s\u0000-\u001f\u007f]/.test(c)) return " ";
    return has(c.codePointAt(0)!) ? c : "?";
  }).join("");
}

const WIDTH = 595;
const HEIGHT = 842;
const MARGIN = 48;
/** Por debajo solo va el pie de página. */
const BOTTOM = 62;
const CONTENT = WIDTH - 2 * MARGIN;
const PADDING = 8;
const HEADING = 24;
/** Ningún campo legítimo se acerca: el texto libre más largo no puede bloquear la maquetación. */
const MAX_TEXT = 600;

const INK = rgb(0.1, 0.12, 0.16);
const MUTED = rgb(0.38, 0.42, 0.48);
const LINE = rgb(0.82, 0.84, 0.87);
const SHADE = rgb(0.955, 0.962, 0.972);
const HEAD = rgb(0.9, 0.915, 0.935);
const ACCENT = rgb(0.72, 0.08, 0.1);

interface Style {
  size?: number;
  bold?: boolean;
  color?: RGB;
}
interface Item extends Style {
  text: string;
}
interface Column {
  width: number;
  right?: boolean;
}

const leading = (style: Style) => (style.size ?? 10) * 1.4;

class Writer {
  private page!: PDFPage;
  private y = 0;
  replaced = false;
  private glyphs: Set<number>;
  /** Título que aún no se ha dibujado: va a la misma página que el bloque que le sigue. */
  private pending: string | null = null;

  constructor(
    private pdf: PDFDocument,
    private font: PDFFont,
    private bold: PDFFont,
  ) {
    // solo lo que cubren las dos fuentes
    const regular = new Set(font.getCharacterSet());
    this.glyphs = new Set(bold.getCharacterSet().filter((c) => regular.has(c)));
    this.newPage();
  }

  newPage() {
    this.page = this.pdf.addPage([WIDTH, HEIGHT]);
    this.y = HEIGHT - MARGIN;
  }

  gap(points = 10) {
    this.y -= points;
  }

  /** Salta de página si el bloque (con su título pendiente) no cabe entero. */
  ensure(height: number): boolean {
    const title = this.pending;
    this.pending = null;
    const broke = this.y - height - (title ? HEADING : 0) < BOTTOM;
    if (broke) this.newPage();
    if (title) this.drawHeading(title);
    return broke;
  }

  private face = (style: Style) => (style.bold ? this.bold : this.font);

  private wrap(input: string, width: number, style: Style): string[] {
    const raw = input.length > MAX_TEXT ? `${input.slice(0, MAX_TEXT)}…` : input;
    const size = style.size ?? 10;
    const font = this.face(style);
    const clean = toRenderable(raw, (c) => this.glyphs.has(c));
    if (clean.includes("?") && !raw.includes("?")) this.replaced = true;
    const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width;
    const lines: string[] = [];
    let line = "";
    for (let word of clean.split(" ")) {
      const joined = line ? line + " " + word : word;
      if (fits(joined)) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      // palabras más anchas que la columna (URL, nombres sin espacios) se cortan
      while (!fits(word) && word.length > 1) {
        // búsqueda binaria del prefijo que cabe
        let low = 1;
        let high = word.length - 1;
        while (low < high) {
          const middle = Math.ceil((low + high) / 2);
          if (fits(word.slice(0, middle))) low = middle;
          else high = middle - 1;
        }
        lines.push(word.slice(0, low));
        word = word.slice(low);
      }
      line = word;
    }
    lines.push(line);
    return lines;
  }

  private draw(text: string, x: number, style: Style) {
    const size = style.size ?? 10;
    this.page.drawText(text, { x, y: this.y - size, size, font: this.face(style), color: style.color ?? INK });
  }

  private expand(items: readonly Item[], width: number) {
    return items.flatMap((item) => this.wrap(item.text, width, item).map((text) => ({ ...item, text })));
  }

  text(raw: string, style: Style = {}) {
    for (const line of this.wrap(raw, CONTENT, style)) {
      this.ensure(leading(style));
      this.draw(line, MARGIN, style);
      this.y -= leading(style);
    }
  }

  /** Título de sección con regla; se dibuja junto al siguiente bloque, nunca solo al pie. */
  heading(title: string) {
    if (this.pending) this.ensure(0);
    this.gap(16);
    this.pending = title;
  }

  private drawHeading(title: string) {
    this.page.drawRectangle({ x: MARGIN, y: this.y - 13, width: 3, height: 13, color: ACCENT });
    this.draw(title, MARGIN + 10, { size: 12, bold: true });
    this.y -= 18;
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: WIDTH - MARGIN, y: this.y }, thickness: 0.7, color: LINE });
    this.y -= 6;
  }

  /** Bloque con fondo y borde que no se parte entre páginas (salvo que sea más alto que una). */
  card(items: readonly Item[], { fill = SHADE, border = LINE }: { fill?: RGB; border?: RGB } = {}) {
    const lines = this.expand(items, CONTENT - 2 * PADDING);
    const height = lines.reduce((sum, l) => sum + leading(l), 2 * PADDING);
    const boxed = height <= HEIGHT - MARGIN - BOTTOM;
    if (boxed) {
      this.ensure(height);
      this.page.drawRectangle({ x: MARGIN, y: this.y - height, width: CONTENT, height, color: fill, borderColor: border, borderWidth: 0.8 });
      this.y -= PADDING;
    }
    for (const line of lines) {
      if (!boxed) this.ensure(leading(line));
      this.draw(line.text, MARGIN + PADDING, line);
      this.y -= leading(line);
    }
    if (boxed) this.y -= PADDING;
    this.gap(6);
  }

  /**
   * Tabla con cabecera repetida en cada página. `title` y la primera fila van juntos, y la última fila no
   * se separa de los totales (`footer`).
   */
  table(title: Item[], columns: readonly Column[], header: string[], rows: readonly Item[][], footer: readonly Item[][]) {
    const SIZE = 7.5;
    const measure = (cells: readonly Item[]) => {
      const parts = cells.map((cell, i) =>
        cell.text.split("\n").flatMap((t) => this.wrap(t, columns[i]!.width - 8, { size: SIZE, ...cell })),
      );
      return { parts, height: Math.max(...parts.map((p) => p.length)) * SIZE * 1.4 + 6 };
    };
    const paint = (cells: readonly Item[], fill?: RGB) => {
      const { parts, height } = measure(cells);
      if (fill) this.page.drawRectangle({ x: MARGIN, y: this.y - height, width: CONTENT, height, color: fill });
      const top = this.y;
      let x = MARGIN;
      parts.forEach((lines, i) => {
        const column = columns[i]!;
        const style = { size: SIZE, ...cells[i]! };
        this.y = top - 3;
        for (const line of lines) {
          const offset = column.right ? column.width - 4 - this.face(style).widthOfTextAtSize(line, style.size) : 4;
          this.draw(line, x + offset, style);
          this.y -= style.size * 1.4;
        }
        x += column.width;
      });
      this.y = top - height;
      this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: WIDTH - MARGIN, y: this.y }, thickness: 0.4, color: LINE });
    };
    const head: Item[] = header.map((text) => ({ text, bold: true }));
    const titles = this.expand(title, CONTENT);
    const titleHeight = titles.reduce((sum, l) => sum + leading(l), 4);
    const footerHeight = footer.reduce((sum, cells) => sum + measure(cells).height, 0);
    const rowHeight = (i: number) => (rows[i] ? measure(rows[i]).height : 0) + (i >= rows.length - 1 ? footerHeight : 0);

    this.gap(8);
    this.ensure(titleHeight + measure(head).height + rowHeight(0));
    for (const line of titles) {
      this.draw(line.text, MARGIN, line);
      this.y -= leading(line);
    }
    this.gap(4);
    paint(head, HEAD);
    rows.forEach((cells, i) => {
      if (this.ensure(rowHeight(i))) paint(head, HEAD);
      paint(cells, i % 2 ? SHADE : undefined);
    });
    footer.forEach((cells) => paint(cells, HEAD));
  }

  /** Cabecera institucional de la primera página. */
  banner(title: string, subtitle: string, meta: string) {
    const height = 74;
    this.page.drawRectangle({ x: 0, y: HEIGHT - 8, width: WIDTH, height: 8, color: ACCENT });
    this.draw(this.wrap(title, CONTENT, { size: 17, bold: true })[0]!, MARGIN, { size: 17, bold: true });
    this.y -= 26;
    this.draw(this.wrap(subtitle, CONTENT, { size: 10 })[0]!, MARGIN, { size: 10, color: MUTED });
    this.y -= 16;
    this.draw(this.wrap(meta, CONTENT, { size: 9 })[0]!, MARGIN, { size: 9, color: MUTED });
    this.y = HEIGHT - MARGIN - height;
    this.page.drawLine({ start: { x: MARGIN, y: this.y + 8 }, end: { x: WIDTH - MARGIN, y: this.y + 8 }, thickness: 1.2, color: INK });
  }

  /** Segunda pasada: solo ahora se conoce el total de páginas. */
  numberPages(label: (page: number, total: number) => string) {
    const pages = this.pdf.getPages();
    pages.forEach((page, i) => {
      const text = toRenderable(label(i + 1, pages.length), (c) => this.glyphs.has(c));
      page.drawText(text, { x: WIDTH - MARGIN - this.font.widthOfTextAtSize(text, 8), y: 32, size: 8, font: this.font, color: MUTED });
    });
  }
}

type Messages = typeof messages;
const key = (value: string) => value.replaceAll(".", "_");
const lookup = (table: object, value: string) => (table as Record<string, string>)[key(value)] ?? value;
const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
const swiss = (iso: string) => iso.slice(0, 10).split("-").reverse().join(".");
const money = (n: number | null) =>
  n === null ? "–" : n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, "'");

const COLUMNS: Column[] = [
  { width: 22 },
  { width: 108 },
  { width: 58 },
  { width: 58 },
  { width: 143 },
  { width: 55, right: true },
  { width: 55, right: true },
];

/** "Calle 1, 4000 Ciudad" en líneas de carta. */
const addressLines = (address: string) => address.split(",").map((part) => part.trim()).filter(Boolean);

export async function renderDossierPdf(model: DossierModel, m: Messages): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const [regular, bold] = await loadFonts();
  const doc = new Writer(pdf, await pdf.embedFont(regular, { subset: true }), await pdf.embedFont(bold, { subset: true }));
  const t = m.dossier;
  const { applicant } = model;
  const place = [applicant.postal_code, applicant.city].filter(Boolean).join(" ");
  const value = (v: string) => lookup(m.history.values, v);

  doc.banner(m.export.draft_label, m.app.title, fill(t.as_of, { date: swiss(model.on_date) }));
  doc.card([{ text: m.export.disclaimer, bold: true, size: 9 }], { fill: rgb(1, 0.97, 0.88), border: rgb(0.85, 0.65, 0.2) });
  const person = [applicant.name, applicant.address, place].filter((v): v is string => !!v);
  if (person.length) doc.card([{ text: t.applicant, size: 8, color: MUTED }, ...person.map((text) => ({ text, size: 10 }))]);

  doc.heading(t.chronology);
  doc.text(t.chronology_note, { size: 8, color: MUTED });
  if (model.chronology.length === 0) doc.text(m.history.empty);
  const index = new Map(model.chronology.map((r, i) => [r.id, i + 1]));
  const header = ["#", t.columns.accrual, t.columns.settlement, t.columns.recorded, t.columns.concept, t.columns.quantity, "CHF"];
  for (const employer of model.employers) {
    const title: Item[] = [
      { text: [employer.employer_name, employer.employer_address].filter(Boolean).join(" · "), bold: true, size: 10 },
    ];
    const rows = employer.rows.map((r): Item[] =>
      [
        String(index.get(r.id)),
        `${swiss(r.accrual_start)} – ${swiss(r.accrual_end)}`,
        swiss(r.settlement_date),
        swiss(r.recorded_at),
        [
          value(r.entry_type),
          value(r.verification_status),
          ...(r.parent_entry_id ? [fill(t.corrects, { number: String(index.get(r.parent_entry_id) ?? "?") })] : []),
        ].join("\n"),
        `${r.quantity} ${value(r.unit)}`,
        money(r.amount_chf),
      ].map((text) => ({ text })),
    );
    // un total por concepto y unidad: las categorías no se suman entre sí
    const totals = employer.totals.map((total): Item[] =>
      ["", t.total, "", "", value(total.entry_type), `${total.quantity} ${value(total.unit)}`, money(total.amount_chf)].map(
        (text) => ({ text, bold: true }),
      ),
    );
    doc.table(title, COLUMNS, header, rows, totals);
  }
  if (model.excluded_proposed > 0) {
    doc.gap(6);
    doc.text(fill(t.excluded, { count: String(model.excluded_proposed) }), { size: 9, color: MUTED });
  }

  doc.heading(m.guidance.interpretation);
  for (const c of model.conclusions) {
    doc.card([
      { text: lookup(m.guidance.status, c.status), bold: true },
      { text: lookup(m.guidance.messages, c.message_key) },
      { text: m.guidance.evidence + ": " + lookup(m.guidance.evidenceStatus, c.evidence_status), size: 9 },
      { text: fill(m.guidance.effective, { date: swiss(c.effective_date) }), size: 9 },
      ...c.assumptions.map((a) => ({
        text: "- " + (a.startsWith("source:") ? a.slice("source:".length) : lookup(m.guidance.assumptionText, a)),
        size: 8.5,
        color: MUTED,
      })),
      ...(c.employer_modalities
        ? [
            { text: m.guidance.modalityTitle + ":", size: 9 },
            ...c.employer_modalities.map((e) => ({ text: `- ${e.employer_name}: ${lookup(m.guidance.modality, e.modality)}`, size: 9 })),
          ]
        : []),
      ...(c.legal_review_pending ? [{ text: m.guidance.review_pending, size: 9, bold: true }] : []),
    ]);
  }

  doc.heading(m.guidance.pending);
  if (model.pending.length) doc.card(model.pending.map((item) => ({ text: "- " + lookup(m.guidance.items, item), size: 9 })));

  doc.heading(t.references);
  for (const ref of model.references) {
    doc.card([
      { text: `${ref.source_ref} · ${fill(m.guidance.consulted, { date: swiss(ref.consulted_on) })}`, size: 9, bold: true },
      { text: ref.source_url, size: 8, color: MUTED },
    ]);
  }
  doc.ensure(0);
  if (doc.replaced) {
    doc.gap(8);
    doc.text(t.replaced_characters, { size: 8 });
  }

  // La carta va en alemán (idioma del destinatario en Basilea), sea cual sea el idioma de la interfaz.
  // Lo que no consta queda como hueco visible: nunca se inventa.
  for (const letter of model.letters) {
    doc.newPage();
    doc.card([{ text: t.letter_note, size: 8, color: MUTED }, { text: "ENTWURF – nicht versendet", bold: true, size: 9 }]);
    doc.gap(14);
    for (const line of [applicant.name ?? "[Ihr Name]", applicant.address ?? "[Ihre Adresse]", place || "[PLZ Ort]"]) doc.text(line);
    doc.gap(30);
    const recipient = letter.employer_address ? addressLines(letter.employer_address) : ["[Adresse des Arbeitgebers]"];
    for (const line of [letter.employer_name, ...recipient]) doc.text(line);
    doc.gap(30);
    doc.text(`${applicant.city ?? "[Ort]"}, ${swiss(model.today)}`);
    doc.gap(24);
    doc.text("Bitte um Arbeitgeberbescheinigung", { bold: true, size: 12 });
    doc.gap();
    doc.text("Sehr geehrte Damen und Herren");
    doc.gap();
    doc.text(`Ich bitte Sie um die Ausstellung einer Arbeitgeberbescheinigung für den Zeitraum vom ${swiss(letter.from)} bis ${swiss(letter.to)}.`);
    doc.gap(4);
    doc.text("Bitte senden Sie mir die Bescheinigung an die oben genannte Adresse. Vielen Dank für Ihre Unterstützung.");
    // despedida y firma no se separan
    doc.gap(20);
    doc.ensure(90);
    doc.text("Freundliche Grüsse");
    doc.gap(40);
    doc.text(applicant.name ?? "[Unterschrift]");
  }

  doc.numberPages((page, total) => fill(t.page, { page: String(page), total: String(total) }));
  return pdf.save();
}
