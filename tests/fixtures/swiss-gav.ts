/**
 * Maquetaciones de nóminas, contratos y carta de despido de agencias de trabajo temporal suizas. TODO es
 * ficticio (empresas, calles, código postal 9999, importes, fechas, referencias y frases): solo se reproduce
 * la estructura de columnas y las etiquetas que lee el parser.
 */
import type { Row } from "./swiss-pdf";

const TABLE_AGENCY = "Beispiel Stellenbüro GmbH";
const FOOTER: Row = `${TABLE_AGENCY} | Beispielweg 1 | CH-9999 Musterdorf`;
const RECIPIENT: Row[] = ["Herrn", "Muster Person", "Musterweg 1", "9999 Musterdorf"];

export const TABLE_PAYSLIP: Row[] = [
  ...RECIPIENT,
  "Lohnabrechnung Februar 2024",
  "Musterdorf, 08.03.2024",
  ["Bezeichnung", "Basis", "Ansatz", "Betrag", "Summe"],
  "Woche(n) 6*,7*",
  ["Basislohn Muster", "100.00", "50.00", "20.00", "1'000.00"],
  ["Ferien Muster", "10.00", "50.00", "1.50", "(75.00)"],
  ["Feiertage Muster", "3.00", "50.00", "0.50", "25.00"],
  ["13. Monatslohn Muster", "8.00", "50.00", "1.50", "75.00"],
  ["Total AHV-pflichtige Lohnsumme", "1'100.00"],
  ["Total Stunden", "50.00"],
  ["AHV-,IV-,EO-Abzug", "1'100.00", "5.00", "-55.00", "-55.00"],
  ["Spesen Vorschuss Bank", "100.00", "1.00", "-10.00", "-10.00"],
  ["Verpflegungsspesen pro Tag", "100.00", "5.00", "10.00", "50.00"],
  ["Auszahlung Ferienguthaben (netto)", "1.00", "250.00", "250.00"],
  ["à Konto DTA (22.02.2024)", "100.00", "1.00", "-500.00", "-500.00"],
  ["1 ) Ferienguthaben", "75.00"],
  ["Total Rückbehalt kumulierte Lohnarten", "-75.00"],
  ["Lohnsaldo", "100.00"],
  FOOTER,
];

const WEEKLY_HEAD = (month: string, issued: string): Row[] => [
  "Muster Temporär AG",
  "Mustergasse 2 9999 Musterdorf",
  ...RECIPIENT,
  `Lohnabrechnung ${month}`,
  `Musterdorf, ${issued}`,
  ["Bezeichnung", "Anzahl/Basis", "Betrag", "Total"],
];

export const WEEKLY_PAYSLIP: Row[] = [
  ...WEEKLY_HEAD("September 2025", "07.10.2025"),
  "Wo. 25/37: 08.09.2025 - 14.09.2025",
  "Kategorie: Muster",
  ["Normalstunden", "8.00", "30.00", "240.00"],
  ["13. Monatslohn 8.00%", "8.00", "2.50", "20.00"],
  ["3.00% Feiertagsentschädigung", "8.00", "1.00", "8.00"],
  ["10.00% Ferienentschädigung", "8.00", "3.00", "24.00"],
  ["Verpflegungsspesen", "2.00", "10.00", "20.00"],
  ["Baustellenzulage (Steuerpflichtig)", "3.00", "4.00", "12.00"],
  "Wo. 25/39: 22.09.2025 - 28.09.2025",
  ["Normalstunden", "40.00", "30.00", "1200.00"],
  ["10.00% Ferienentschädigung", "40.00", "3.00", "120.00"],
  ["Krankentaggeld", "4.00", "120.00", "480.00"],
  "09.09.2025 - 14.09.2025",
  ["Rückbehalt Ferienguthaben", "-144.00"],
  ["Bruttolohn", "2000.00"],
  ["AHV-Beitrag", "1500.00", "5.0000%", "-75.00"],
  ["KTG Muster", "1500.00", "1.0000%", "-15.00"],
  ["Auszahlung", "1600.00"],
  "Total gearbeiteten Stunden in dieser Periode: 48.00",
];

export const WEEKLY_PAYOUT: Row[] = [
  ...WEEKLY_HEAD("April 2026", "12.05.2026"),
  ["Auszahlung Ferienguthaben", "10.00", "150.00", "1500.00"],
  ["Unfall-Taggeld", "19.00", "150.00", "2850.00"],
  "07.04.2026 - 25.04.2026",
  ["Akonto Bank", "1.00", "2850.00", "-2850.00"],
  "14.04.2026",
  "Das aktuelle Ferienguthaben beträgt: CHF -1500.00",
];

export const WEEKLY_CONTRACT: Row[] = [
  "Muster Temporär AG",
  "Mustergasse 2 9999 Musterdorf",
  ["Einsatzvertrag Nr.: 900001", "Arbeitnehmer/in"],
  "Arbeitgeber/in",
  ["Muster Temporär AG", "Herr"],
  ["Mustergasse 2", "Muster Person"],
  "9999 Musterdorf",
  "Dieser Einsatzvertrag ergänzt den Rahmenarbeitsvertrag.",
  ["Einsatzfirma:", "Muster Bau AG"],
  ["Einsatzbeginn:", "11.08.2026"],
  ["Vorgesehene Einsatzdauer:", "Unbefristet"],
  "Befristete und unbefristete Einsätze sind wie folgt kündbar:",
  "Kündigungsfrist gemäss Vertrag",
];

export const TABLE_CONTRACT: Row[] = [
  "Arbeitsvertrag 900002",
  ["zwischen", TABLE_AGENCY],
  ["", "Beispielweg 1"],
  ["", "9999 Musterdorf"],
  ["und", "Muster Person"],
  ["Einsatzbetrieb", "Beispiel Elektro AG, Musterstrasse 15, CH-9999 Musterdorf,"],
  ["Einsatz ab", "12.08.2024"],
  ["Einsatzdauer", "Zunächst 90 Tage, danach unbefristet"],
  ["Basislohn Muster", "CHF", "20.00"],
  "Ergänzend gilt der Rahmenarbeitsvertrag.",
  "Musterdorf,12.08.2024",
  FOOTER,
];

export const KUENDIGUNG: Row[] = [
  ...RECIPIENT,
  "Musterdorf, 10.02.2025",
  "Kündigung",
  "Guten Tag",
  "Hiermit beenden wir das Arbeitsverhältnis per",
  "Freitag, den 14.02.2025",
  "Freundliche Grüsse",
  FOOTER,
];
