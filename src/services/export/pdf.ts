/**
 * PDF generado en el servidor con DejaVu Sans embebida (latín extendido, griego, cirílico), sin recursos
 * externos. Los caracteres que la fuente no tiene (p. ej. chino o emoji) se sustituyen por "?" y se avisa.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont, type PDFPage } from "pdf-lib";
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
  return Array.from(text.normalize("NFC"), (c) => {
    if (/[\s\u0000-\u001f\u007f]/.test(c)) return " ";
    return has(c.codePointAt(0)!) ? c : "?";
  }).join("");
}

const [WIDTH, HEIGHT, MARGIN] = [595, 842, 50] as const;

class Writer {
  private page!: PDFPage;
  private y = 0;
  replaced = false;
  private glyphs: Set<number>;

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

  text(raw: string, options: { size?: number; bold?: boolean } = {}) {
    const size = options.size ?? 10;
    const font = options.bold ? this.bold : this.font;
    const clean = toRenderable(raw, (c) => this.glyphs.has(c));
    if (clean.includes("?") && !raw.includes("?")) this.replaced = true;
    const fits = (s: string) => font.widthOfTextAtSize(s, size) <= WIDTH - 2 * MARGIN;
    const lines: string[] = [];
    let line = "";
    for (let word of clean.split(" ")) {
      const joined = line ? line + " " + word : word;
      if (fits(joined)) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      // palabras más anchas que la página (URL, nombres sin espacios) se cortan
      while (!fits(word)) {
        let cut = word.length - 1;
        while (cut > 1 && !fits(word.slice(0, cut))) cut -= 1;
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      line = word;
    }
    lines.push(line);
    for (const out of lines) {
      if (this.y < MARGIN + size) this.newPage();
      this.page.drawText(out, { x: MARGIN, y: this.y - size, size, font });
      this.y -= size * 1.4;
    }
  }
}

type Messages = typeof messages;
const key = (value: string) => value.replaceAll(".", "_");
const lookup = (table: object, value: string) => (table as Record<string, string>)[key(value)] ?? value;
const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");

export async function renderDossierPdf(model: DossierModel, m: Messages): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const [regular, bold] = await loadFonts();
  const doc = new Writer(pdf, await pdf.embedFont(regular, { subset: true }), await pdf.embedFont(bold, { subset: true }));
  const t = m.dossier;
  const heading = (title: string) => {
    doc.gap();
    doc.text(title, { size: 12, bold: true });
  };

  doc.text(m.export.draft_label, { size: 16, bold: true });
  doc.text(m.app.title, { size: 12 });
  doc.gap();
  doc.text(m.export.disclaimer, { bold: true });
  doc.text(fill(t.as_of, { date: model.on_date }));

  heading(t.chronology);
  doc.text(t.chronology_note, { size: 8 });
  if (model.chronology.length === 0) doc.text(m.history.empty);
  const index = new Map(model.chronology.map((r, i) => [r.id, i + 1]));
  model.chronology.forEach((r, i) => {
    doc.gap(4);
    doc.text(
      (i + 1) + ". " + r.employer_name + " · " + lookup(m.history.values, r.entry_type) + " · " + r.quantity + " " + lookup(m.history.values, r.unit),
      { bold: true },
    );
    doc.text(fill(t.dates, { from: r.accrual_start, to: r.accrual_end, settlement: r.settlement_date, recorded: r.recorded_at.slice(0, 10) }));
    doc.text(m.history.filters.verification + ": " + lookup(m.history.values, r.verification_status));
    if (r.parent_entry_id) doc.text(fill(t.corrects, { number: String(index.get(r.parent_entry_id) ?? "?") }));
  });
  if (model.excluded_proposed > 0) doc.text(fill(t.excluded, { count: String(model.excluded_proposed) }));

  heading(m.guidance.interpretation);
  for (const c of model.conclusions) {
    doc.gap(4);
    doc.text(lookup(m.guidance.status, c.status), { bold: true });
    doc.text(lookup(m.guidance.messages, c.message_key));
    doc.text(m.guidance.evidence + ": " + lookup(m.guidance.evidenceStatus, c.evidence_status));
    doc.text(fill(m.guidance.effective, { date: c.effective_date }));
    for (const a of c.assumptions) {
      doc.text("- " + (a.startsWith("source:") ? a.slice("source:".length) : lookup(m.guidance.assumptionText, a)), { size: 9 });
    }
    if (c.employer_modalities) {
      doc.text(m.guidance.modalityTitle + ":");
      for (const e of c.employer_modalities) doc.text("- " + e.employer_name + ": " + lookup(m.guidance.modality, e.modality), { size: 9 });
    }
    if (c.legal_review_pending) doc.text(m.guidance.review_pending);
  }

  heading(m.guidance.pending);
  for (const item of model.pending) doc.text("- " + lookup(m.guidance.items, item));

  heading(t.references);
  for (const ref of model.references) {
    doc.text(ref.source_ref + " · " + fill(m.guidance.consulted, { date: ref.consulted_on }));
    doc.text(ref.source_url, { size: 9 });
  }

  // La carta va en alemán (idioma del destinatario en Basilea), sea cual sea el idioma de la interfaz.
  for (const letter of model.letters) {
    doc.newPage();
    doc.text(t.letter_note, { size: 8 });
    doc.text("ENTWURF – nicht versendet", { bold: true });
    doc.gap(20);
    for (const line of ["[Ihr Name]", "[Ihre Adresse]", "[PLZ Ort]"]) doc.text(line);
    doc.gap(20);
    doc.text(letter.employer_name);
    doc.text("[Adresse des Arbeitgebers]");
    doc.gap(20);
    doc.text("[Ort], [Datum]");
    doc.gap(20);
    doc.text("Bitte um Arbeitgeberbescheinigung", { bold: true, size: 12 });
    doc.gap();
    doc.text("Sehr geehrte Damen und Herren");
    doc.gap();
    doc.text("Ich bitte Sie um die Ausstellung einer Arbeitgeberbescheinigung für den Zeitraum vom " + swiss(letter.from) + " bis " + swiss(letter.to) + ".");
    doc.gap(4);
    doc.text("Bitte senden Sie mir die Bescheinigung an die oben genannte Adresse. Vielen Dank für Ihre Unterstützung.");
    doc.gap(20);
    doc.text("Freundliche Grüsse");
    doc.gap(40);
    doc.text("[Unterschrift]");
  }
  if (doc.replaced) {
    doc.gap(20);
    doc.text(t.replaced_characters, { size: 8 });
  }
  return pdf.save();
}

const swiss = (iso: string) => iso.split("-").reverse().join(".");
