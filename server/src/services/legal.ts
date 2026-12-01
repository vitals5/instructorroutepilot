import type pg from 'pg';
import { getPool } from '../db.js';
import type { UserRole } from '../types.js';
import { hashIpForConsent } from './crypto.js';
import { isSchoolAdminRole, isSchoolStaffRole } from './roles.js';
import { loadDrivingSchool } from './workspace.js';

export type LegalDocType = 'imprint' | 'privacy' | 'terms' | 'dpa_avv';
export type ConsentType = 'terms' | 'privacy' | 'dpa_avv' | 'student_notice';

export const ALL_LEGAL_DOC_TYPES: readonly LegalDocType[] = [
  'imprint',
  'privacy',
  'terms',
  'dpa_avv',
] as const;

export const LEGAL_DOC_TITLES: Record<LegalDocType, string> = {
  imprint: 'Impressum (§ 5 DDG)',
  privacy: 'Datenschutzerklärung (DSGVO / TDDDG)',
  terms: 'AGB & Nutzungsbedingungen',
  dpa_avv: 'Auftragsverarbeitungsvertrag (AVV nach Art. 28 DSGVO)',
};

export interface LegalOperatorConfig {
  name: string;
  company: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  email: string;
  phone: string;
  vatId: string;
  responsiblePerson: string;
  supervisoryAuthority: string;
  updatedAt: string | null;
}

export interface LegalDocumentDto {
  docType: LegalDocType;
  title: string;
  version: string;
  contentMarkdown: string;
  templateMarkdown?: string;
  updatedAt: string | null;
  isCustomized: boolean;
}

export const LEGAL_TEMPLATE_PLACEHOLDERS: ReadonlyArray<{
  token: string;
  description: string;
}> = [
  { token: '{{BETREIBER_NAME}}', description: 'Name / Vertretungsberechtigter' },
  { token: '{{BETREIBER_FIRMA}}', description: 'Firma / Projektbezeichnung' },
  { token: '{{BETREIBER_STRASSE}}', description: 'Straße & Hausnummer' },
  { token: '{{BETREIBER_PLZ}}', description: 'Postleitzahl' },
  { token: '{{BETREIBER_ORT}}', description: 'Ort (auch Gerichtsstand)' },
  { token: '{{BETREIBER_LAND}}', description: 'Land' },
  { token: '{{BETREIBER_ANSCHRIFT}}', description: 'Straße, PLZ Ort kombiniert' },
  { token: '{{BETREIBER_EMAIL}}', description: 'Kontakt-E-Mail' },
  { token: '{{BETREIBER_TELEFON}}', description: 'Telefonnummer' },
  { token: '{{BETREIBER_UST_ID}}', description: 'USt-IdNr. (falls vorhanden)' },
  { token: '{{BETREIBER_VERANTWORTLICHER}}', description: 'Verantwortlicher (§ 18 MStV / DSGVO)' },
  { token: '{{AUFSICHTSBEHOERDE}}', description: 'Zuständige Datenschutz-Aufsichtsbehörde' },
];

export function applyOperatorPlaceholders(markdown: string, op: LegalOperatorConfig): string {
  const fullAddress = `${op.street}, ${`${op.postalCode} ${op.city}`.trim()}`.replace(/^,\s*|,\s*$/g, '');
  const replacements: Record<string, string> = {
    '{{BETREIBER_NAME}}': op.name,
    '{{BETREIBER_FIRMA}}': op.company || op.name,
    '{{BETREIBER_STRASSE}}': op.street,
    '{{BETREIBER_PLZ}}': op.postalCode,
    '{{BETREIBER_ORT}}': op.city,
    '{{BETREIBER_LAND}}': op.country,
    '{{BETREIBER_ANSCHRIFT}}': fullAddress,
    '{{BETREIBER_EMAIL}}': op.email,
    '{{BETREIBER_TELEFON}}': op.phone,
    '{{BETREIBER_UST_ID}}': op.vatId,
    '{{BETREIBER_VERANTWORTLICHER}}': op.responsiblePerson || op.name,
    '{{AUFSICHTSBEHOERDE}}': op.supervisoryAuthority,
  };

  let out = markdown;
  for (const [token, value] of Object.entries(replacements)) {
    out = out.split(token).join(value);
  }
  return out;
}

export interface UserConsentDto {
  id: string;
  userId: string;
  consentType: ConsentType;
  documentVersion: string;
  acceptedAt: string;
  ipHash: string | null;
}

export interface PendingConsentItem {
  consentType: ConsentType;
  docType: LegalDocType;
  title: string;
  requiredVersion: string;
  acceptedVersion: string | null;
}

const KEY_LEGAL_OPERATOR = 'legal_operator_config';
export const DEFAULT_LEGAL_DOC_VERSION = '1.0';

function readOperatorEnvDefaults(): LegalOperatorConfig {
  return {
    name:
      process.env.LEGAL_OPERATOR_NAME?.trim() ||
      'Betreiber von Fahrschulen RoutePilot (Bitte im Admin-Bereich vervollständigen)',
    company: process.env.LEGAL_OPERATOR_COMPANY?.trim() || 'Fahrschulen RoutePilot',
    street:
      process.env.LEGAL_OPERATOR_STREET?.trim() || 'Musterstraße 1 (ladungsfähige Anschrift eintragen)',
    postalCode: process.env.LEGAL_OPERATOR_POSTAL_CODE?.trim() || '80331',
    city: process.env.LEGAL_OPERATOR_CITY?.trim() || 'München',
    country: process.env.LEGAL_OPERATOR_COUNTRY?.trim() || 'Deutschland',
    email:
      process.env.LEGAL_OPERATOR_EMAIL?.trim() ||
      process.env.ADMIN_EMAIL?.trim() ||
      'datenschutz@vs-net.uk',
    phone: process.env.LEGAL_OPERATOR_PHONE?.trim() || '+49 (0) 000 000000',
    vatId: process.env.LEGAL_OPERATOR_VAT_ID?.trim() || '',
    responsiblePerson:
      process.env.LEGAL_RESPONSIBLE_PERSON?.trim() ||
      process.env.LEGAL_OPERATOR_NAME?.trim() ||
      'Betreiber von Fahrschulen RoutePilot',
    supervisoryAuthority:
      process.env.LEGAL_SUPERVISORY_AUTHORITY?.trim() ||
      'Bayerisches Landesamt für Datenschutzaufsicht (BayLDA), Promenade 18, 91522 Ansbach',
    updatedAt: null,
  };
}

export async function getLegalOperatorConfig(
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<LegalOperatorConfig> {
  const defaults = readOperatorEnvDefaults();
  const res = await db.query<{ value_text: string | null; updated_at: Date | string }>(
    'SELECT value_text, updated_at FROM system_settings WHERE key = $1',
    [KEY_LEGAL_OPERATOR],
  );
  const row = res.rows[0];
  if (!row?.value_text) {
    return defaults;
  }

  try {
    const parsed = JSON.parse(row.value_text) as Partial<LegalOperatorConfig>;
    return {
      name: parsed.name?.trim() || defaults.name,
      company: parsed.company?.trim() ?? defaults.company,
      street: parsed.street?.trim() || defaults.street,
      postalCode: parsed.postalCode?.trim() || defaults.postalCode,
      city: parsed.city?.trim() || defaults.city,
      country: parsed.country?.trim() || defaults.country,
      email: parsed.email?.trim() || defaults.email,
      phone: parsed.phone?.trim() ?? defaults.phone,
      vatId: parsed.vatId?.trim() ?? defaults.vatId,
      responsiblePerson:
        parsed.responsiblePerson?.trim() || parsed.name?.trim() || defaults.responsiblePerson,
      supervisoryAuthority:
        parsed.supervisoryAuthority?.trim() || defaults.supervisoryAuthority,
      updatedAt:
        row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
    };
  } catch {
    return defaults;
  }
}

export async function updateLegalOperatorConfig(
  input: Partial<Omit<LegalOperatorConfig, 'updatedAt'>>,
  adminUserId: string,
): Promise<LegalOperatorConfig> {
  const current = await getLegalOperatorConfig();
  const next: Omit<LegalOperatorConfig, 'updatedAt'> = {
    name: input.name !== undefined ? input.name.trim() || current.name : current.name,
    company: input.company !== undefined ? input.company.trim() : current.company,
    street: input.street !== undefined ? input.street.trim() || current.street : current.street,
    postalCode:
      input.postalCode !== undefined ? input.postalCode.trim() || current.postalCode : current.postalCode,
    city: input.city !== undefined ? input.city.trim() || current.city : current.city,
    country:
      input.country !== undefined ? input.country.trim() || current.country : current.country,
    email: input.email !== undefined ? input.email.trim() || current.email : current.email,
    phone: input.phone !== undefined ? input.phone.trim() : current.phone,
    vatId: input.vatId !== undefined ? input.vatId.trim() : current.vatId,
    responsiblePerson:
      input.responsiblePerson !== undefined
        ? input.responsiblePerson.trim()
        : current.responsiblePerson,
    supervisoryAuthority:
      input.supervisoryAuthority !== undefined
        ? input.supervisoryAuthority.trim() || current.supervisoryAuthority
        : current.supervisoryAuthority,
  };

  await getPool().query(
    `INSERT INTO system_settings (key, value_text, updated_at, updated_by)
     VALUES ($1, $2, NOW(), $3)
     ON CONFLICT (key) DO UPDATE
       SET value_text = EXCLUDED.value_text,
           updated_at = NOW(),
           updated_by = EXCLUDED.updated_by`,
    [KEY_LEGAL_OPERATOR, JSON.stringify(next), adminUserId],
  );

  return getLegalOperatorConfig();
}

function formatOperatorBlock(op: LegalOperatorConfig): string {
  const lines = [
    `**${op.company ? `${op.company} – ` : ''}${op.name}**`,
    op.street,
    `${op.postalCode} ${op.city}`.trim(),
    op.country,
    '',
    `- E-Mail: ${op.email}`,
  ];
  if (op.phone) {
    lines.push(`- Telefon: ${op.phone}`);
  }
  if (op.vatId) {
    lines.push(`- USt-IdNr.: ${op.vatId}`);
  }
  return lines.join('\n');
}

export function buildDefaultLegalMarkdown(
  docType: LegalDocType,
  op: LegalOperatorConfig,
): string {
  const operatorBlock = formatOperatorBlock(op);

  switch (docType) {
    case 'imprint':
      return `# Impressum (Angaben gemäß § 5 DDG)

${operatorBlock}

## Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV
${op.responsiblePerson || op.name}
${op.street}, ${op.postalCode} ${op.city}

## Zweck der Plattform
**Fahrschulen RoutePilot** ist eine Web-, PWA- und Desktop-Software zur Touren-, Fahrzeug- und Ausbildungsplanung für Fahrschulen.

## EU-Streitschlichtung / Verbraucherstreitbeilegung
Wir sind nicht verpflichtet und grundsätzlich nicht bereit, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen, da sich das Angebot primär an Fahrschulen und Fahrlehrer richtet.`;

    case 'privacy':
      return `# Datenschutzerklärung (DSGVO & TDDDG)

## 1. Verantwortlicher
${operatorBlock}

Bei Fragen zum Datenschutz sowie zur Ausübung Ihrer Betroffenenrechte wenden Sie sich bitte an: **${op.email}**.

## 2. Hosting, Übermittlung & technische Infrastruktur
- **Frontend (GitHub Pages):** Die statische Oberfläche der Web-App wird über GitHub Pages (GitHub Inc. / Microsoft) bereitgestellt. Dabei werden technisch bedingt Verbindungsdaten (IP-Adresse, Zeitstempel, Browser-Metadaten) durch GitHub verarbeitet.
- **CDN, DNS, WAF & Tunnel (Cloudflare):** Der HTTPS-Datenverkehr zur API wird über Cloudflare (DNS, Web Application Firewall und Cloudflare Tunnel) abgesichert.
- **API & PostgreSQL-Datenbank (Hetzner EU-Server, Deutschland):** Sämtliche Anwendungsdaten, Konten, Termine, Filialen, Fahrzeuge und Backups werden in einer PostgreSQL-Datenbank auf einem Server in Deutschland gespeichert.

## 3. Verarbeitete Datenkategorien & Rechtsgrundlagen
- **Fahrlehrer-Kontodaten:** Name, E-Mail-Adresse, Argon2id-Passwort-Hash, optionaler Wohnort (` + '`H1`' + `), Filialen, Arbeitszeiten, Feiertagsbundesland und Fahrzeugpool (Art. 6 Abs. 1 lit. b DSGVO – Vertragserfüllung).
- **Fahrschüler-Daten (im Auftrag des jeweiligen Fahrlehrers):** Name, E-Mail-Adresse, Abhol-/Wohnadressen inkl. Koordinaten, wöchentliche Zeitfenster, Führerscheinklasse, Stundenstände und geplante Fahrten (Art. 6 Abs. 1 lit. b / Art. 28 DSGVO).
- **Sicherheits- & Audit-Logs:** Gekürzte/anonymisierte IP-Adressen (` + '`x.y.z.0`' + `), kryptografische E-Mail-/IP-Hashes, Login-/Rate-Limit-/Lockout-Ereignisse sowie protokollierte Einwilligungen (` + '`user_consents`' + `) auf Grundlage von Art. 6 Abs. 1 lit. f bzw. lit. c DSGVO.

## 4. KI-Fahrtenplanung über OpenRouter (Pseudonymisierung)
Wenn ein Fahrlehrer den KI-Planer startet, entfernt das EU-Backend vor dem API-Aufruf an OpenRouter sämtliche Klarnamen, E-Mail-Adressen und Hausnummern. Schüler werden durch anonyme Kürzel (` + '`S1, S2, …`' + `), Filialen durch (` + '`F1, F2, …`' + `), Sonderorte durch (` + '`X1, …`' + `) und der Fahrlehrer-Wohnort durch (` + '`H1`' + `) ersetzt. Erst nach Rückkehr der Antwort werden die Kürzel auf dem EU-Server wieder zugeordnet.

## 5. Transaktionaler E-Mail-Versand (SMTP)
Für die Verifizierung neuer Fahrlehrer-Registrierungen (Double-Opt-In), Sicherheits-Hinweismails und Einladungslinks werden E-Mails über den vom Administrator konfigurierten SMTP-Dienst versendet (Standard-Maildienstleister: **STRATO AG**, Otto-Ostrowski-Straße 7, 10249 Berlin, Deutschland; bei abweichender Konfiguration im Admin-Bereich der jeweils hinterlegte SMTP-Anbieter).

## 6. Speichertechniken (TDDDG) & optionale Drittanbieter-Dienste
- **Technisch notwendige Speicherung (§ 25 Abs. 2 Nr. 2 TDDDG):** Für Anmeldung, Sitzungssicherheit, lokal gewählte Speicherpräferenzen und PWA-Funktionalität nutzt die App ausschließlich technisch notwendige Einträge im LocalStorage (` + '`irp_auth_token_v1`' + `, ` + '`irp_refresh_token_v1`' + `, ` + '`irp_consent_v1`' + `). Es werden keine Werbe- oder Tracking-Cookies eingesetzt.
- **Optionale externe Dienste (Opt-In vor Laden):**
  - **Externe Karten & Straßenrouting (OpenStreetMap-Kacheln & OSRM):** Werden erst nach ausdrücklicher Zustimmung im Browser geladen.
  - **Bot-Schutz (Cloudflare Turnstile):** Wird – sofern serverseitig aktiviert – erst nach Einwilligung nachgeladen.
Sie können Ihre Auswahl jederzeit über den Link **„Cookie- & Speicher-Einstellungen“** im Footer widerrufen oder anpassen.

## 7. Speicherdauer & automatische Bereinigung
- Unbestätigte Fahrlehrer-Registrierungen werden nach **48 Stunden** automatisch gelöscht.
- Abgelaufene Refresh-Tokens werden bereinigt; Audit- und Einwilligungsnachweise verbleiben zur Erfüllung gesetzlicher Rechenschaftspflichten (Art. 5 Abs. 2, Art. 6 Abs. 1 lit. c DSGVO).
- Fahrlehrer können Fahrschüler direkt löschen, anonymisieren oder eine automatische Aufbewahrungsfrist festlegen sowie ihr eigenes Konto samt aller Daten restlos löschen.

## 8. Ihre Rechte als betroffene Person
Sie haben jederzeit das Recht auf **Auskunft** (Art. 15 DSGVO), **Berichtigung** (Art. 16 DSGVO), **Löschung** (Art. 17 DSGVO), **Einschränkung der Verarbeitung** (Art. 18 DSGVO), **Datenübertragbarkeit** (Art. 20 DSGVO – direkter JSON-Export im Profil) sowie **Widerspruch** (Art. 21 DSGVO).
Zudem steht Ihnen ein Beschwerderecht bei der zuständigen Datenschutz-Aufsichtsbehörde zu:
**${op.supervisoryAuthority}**.`;

    case 'terms':
      return `# AGB & Nutzungsbedingungen

## 1. Geltungsbereich, Vertragspartner & Zielgruppe
1. Diese Nutzungsbedingungen regeln die Nutzung der Web- und Desktop-Anwendung **Fahrschulen RoutePilot** (nachfolgend „Plattform“), betrieben von:
   **{{BETREIBER_NAME}}**, {{BETREIBER_STRASSE}}, {{BETREIBER_PLZ}} {{BETREIBER_ORT}}, E-Mail: {{BETREIBER_EMAIL}} (nachfolgend „Betreiber“).
2. Die Plattform richtet sich primär an Fahrschulen und selbstständige Fahrlehrer als Unternehmer im Sinne des § 14 BGB (nachfolgend „Fahrlehrer“) sowie an von diesen eingeladene Fahrschüler (nachfolgend „Fahrschüler“).
3. Abweichende Geschäftsbedingungen von Fahrlehrern oder Fahrschulbetrieben finden keine Anwendung, es sei denn, der Betreiber stimmt ihrer Geltung ausdrücklich schriftlich zu.

## 2. Leistungsbeschreibung & Testbetrieb
1. Fahrschulen RoutePilot bietet Fahrlehrern Werkzeuge zur Termin- und Routenplanung, Fuhrparkdisposition, Dokumentation von Ausbildungs- und Sonderfahrten, KI-gestützte Planungsvorschläge sowie ein Zugangsportal für Fahrschüler zur Übermittlung von Zeitfenstern.
2. **Unverbindlichkeit von KI-Vorschlägen:** KI-generierte Routen- und Terminvorschläge stellen ausschließlich unverbindliche Dispositionshilfen dar. Sie ersetzen nicht die fachliche und rechtliche Prüfung durch den Fahrlehrer. Die Verantwortung für die Einhaltung der gesetzlichen Ausbildungsvorschriften (insbesondere FahrschAusbO, StVO, Sonderfahrten- und B197-Anforderungen) sowie der Verkehrssicherheit liegt ausschließlich beim Fahrlehrer bzw. der Fahrschule.
3. **Unentgeltliche Bereitstellung / Weiterentwicklung:** Soweit die Plattform im Rahmen einer Entwicklungs- oder Testphase unentgeltlich zur Verfügung gestellt wird, besteht kein Rechtsanspruch auf einen bestimmten Funktionsumfang, unbegrenzte KI-Planungsläufe oder eine dauerhaft kostenfreie Nutzung. Eine spätere Einführung kostenpflichtiger Tarife erfolgt niemals automatisch, sondern nur nach gesonderter Information und ausdrücklicher Buchung durch den Fahrlehrer.

## 3. Registrierung, Verifizierung & Kontosicherheit
1. Die eigenständige Registrierung als Fahrlehrer erfordert eine wahrheitsgemäße Angabe der Bestandsdaten, eine erfolgreiche E-Mail-Verifizierung (Double-Opt-In), die Zustimmung zu diesen Nutzungsbedingungen sowie den Abschluss des Vertrags zur Auftragsverarbeitung (AVV gemäß Art. 28 DSGVO).
2. Fahrschüler erhalten Zugang ausschließlich über persönliche Einmal-Einladungslinks ihres jeweiligen Fahrlehrers und müssen vor Aktivierung ihres Kontos die Datenschutzhinweise sowie diese Nutzungsbedingungen (soweit für Fahrschüler einschlägig) akzeptieren.
3. Zugangsdaten (Passwörter mit mindestens 10 Zeichen) sind geheim zu halten und vor dem Zugriff unbefugter Dritter zu schützen. Eine Weitergabe von Konten an Dritte ist unzulässig. Bei Verdacht auf Missbrauch ist der Betreiber unverzüglich zu informieren.
4. Der Betreiber ist berechtigt, Konten vorübergehend zu sperren, wenn konkrete Anhaltspunkte für einen Sicherheitsverstoß, automatisierte Missbrauchsversuche oder einen Verstoß gegen diese Bedingungen vorliegen.

## 4. Pflichten der Nutzer & Datenschutz
1. **Verantwortlichkeit des Fahrlehrers:** Im Verhältnis zu seinen Fahrschülern ist der Fahrlehrer bzw. die Fahrschule datenschutzrechtlich Verantwortlicher im Sinne des Art. 4 Nr. 7 DSGVO. Der Fahrlehrer verpflichtet sich, Fahrschülerdaten nur auf Basis einer gültigen Rechtsgrundlage (Art. 6 DSGVO) zu verarbeiten und seine Fahrschüler transparent gemäß Art. 13/14 DSGVO über die Nutzung der Plattform zu informieren.
2. **Keine sensiblen Gesundheitsdaten:** In Freitextfeldern der Plattform dürfen keine besonderen Kategorien personenbezogener Daten im Sinne des Art. 9 DSGVO (z. B. medizinische Diagnosen oder Gesundheitsdaten) gespeichert werden.
3. **Pflichten der Fahrschüler:** Fahrschüler verpflichten sich, nur zutreffende Zeitfenster und Abholorte einzutragen und die Plattform nicht missbräuchlich zu nutzen.

## 5. Verfügbarkeit, Datensicherung & Haftung
1. Der Betreiber bemüht sich um eine hohe Verfügbarkeit und einen sicheren Betrieb der Plattform einschließlich regelmäßiger automatisierter Datenbank-Sicherungen auf Servern innerhalb der Europäischen Union. Wartungsarbeiten, Sicherheitsupdates oder Störungen externer Infrastruktur- und KI-Dienstleister können jedoch zu vorübergehenden Unterbrechungen führen. Fahrlehrern wird empfohlen, wichtige Ausbildungsstände zusätzlich regelmäßig über die Export-Funktion lokal zu sichern.
2. **Haftungsbeschränkung:**
   - Der Betreiber haftet unbeschränkt für Vorsatz und grobe Fahrlässigkeit sowie für Schäden aus der Verletzung des Lebens, des Körpers oder der Gesundheit.
   - Während einer unentgeltlichen Bereitstellung richtet sich die Haftung im Übrigen nach den gesetzlichen Vorschriften zur unentgeltlichen Überlassung (§§ 521, 599 BGB).
   - Im Übrigen haftet der Betreiber bei leichter Fahrlässigkeit nur bei Verletzung einer wesentlichen Vertragspflicht (Kardinalpflicht), deren Erfüllung die ordnungsgemäße Durchführung des Vertrags überhaupt erst ermöglicht und auf deren Einhaltung der Nutzer regelmäßig vertrauen darf; in diesem Fall ist die Haftung auf den vertragstypischen, vorhersehbaren Schaden begrenzt.
   - Für die inhaltliche Richtigkeit, zeitliche Realisierbarkeit oder behördliche Anerkennung von KI-gestützten Routen- und Planungsvorschlägen übernimmt der Betreiber im Rahmen der vorstehenden Regelungen keine Gewähr.

## 6. Laufzeit, Kündigung & Kontolöschung
1. Das Nutzungsverhältnis läuft auf unbestimmte Zeit.
2. **Kündigung durch Nutzer:** Fahrlehrer und Fahrschüler können ihr Konto jederzeit ohne Einhaltung einer Frist im Einstellungsbereich über die Funktion zur unwiderruflichen Kontolöschung beenden. Mit der Löschung eines Fahrlehrer-Kontos werden alle zugehörigen Stammdaten, Fahrzeuge, Termine und verknüpften Fahrschüler-Zugänge kaskadierend gelöscht.
3. **Kündigung durch den Betreiber:** Der Betreiber kann unentgeltliche Nutzungsverhältnisse ordentlich mit einer Frist von 14 Tagen in Textform (per E-Mail) kündigen. Das Recht beider Parteien zur außerordentlichen Kündigung aus wichtigem Grund bleibt unberührt.

## 7. Änderungen der Nutzungsbedingungen & Schlussbestimmungen
1. Der Betreiber behält sich vor, diese Nutzungsbedingungen anzupassen, soweit dies aus rechtlichen, technischen oder sicherheitsrelevanten Gründen erforderlich ist. Über Änderungen werden Nutzer rechtzeitig per E-Mail oder beim Login informiert; sofern Änderungen nicht ausschließlich rechtlich vorteilhaft oder rein redaktionell sind, wird eine ausdrückliche Zustimmung eingeholt.
2. Es gilt das Recht der Bundesrepublik Deutschland unter Ausschluss des UN-Kaufrechts. Gegenüber Verbrauchern gilt diese Rechtswahl nur insoweit, als nicht der gewährte Schutz durch zwingende Bestimmungen des Rechts des Staates, in dem der Verbraucher seinen gewöhnlichen Aufenthalt hat, entzogen wird.
3. Ist der Nutzer Kaufmann, juristische Person des öffentlichen Rechts oder öffentlich-rechtliches Sondervermögen, ist ausschließlicher Gerichtsstand für alle Streitigkeiten aus diesem Vertragsverhältnis {{BETREIBER_ORT}}.
4. Sollten einzelne Bestimmungen dieser Nutzungsbedingungen unwirksam sein oder werden, bleibt die Wirksamkeit der übrigen Bestimmungen unberührt.`;

    case 'dpa_avv':
      return `# Vertrag zur Auftragsverarbeitung (AVV gemäß Art. 28 DSGVO)

## 1. Vertragsparteien, Gegenstand & Dauer
1. Dieser Vertrag zur Auftragsverarbeitung (nachfolgend „AVV“) konkretisiert die datenschutzrechtlichen Verpflichtungen der Vertragsparteien im Rahmen der Nutzung der Plattform **Fahrschulen RoutePilot**:
   - **Auftragnehmer (Auftragsverarbeiter):** {{BETREIBER_NAME}}, {{BETREIBER_STRASSE}}, {{BETREIBER_PLZ}} {{BETREIBER_ORT}}, E-Mail: {{BETREIBER_EMAIL}}
   - **Auftraggeber (Verantwortlicher):** Der bei Fahrschulen RoutePilot registrierte Fahrlehrer bzw. der vertretene Fahrschulbetrieb.
2. **Gegenstand & Dauer:** Gegenstand des Auftrags ist die Bereitstellung und der technische Betrieb der SaaS- und Desktop-Anwendung **Fahrschulen RoutePilot** zur Fahrschul-Disposition, Terminplanung, Ausbildungsdokumentation und Kommunikation mit Fahrschülern. Die Laufzeit dieses AVV entspricht der Dauer des Hauptnutzungsverhältnisses und endet mit der vollständigen Löschung der beim Auftragnehmer gespeicherten personenbezogenen Daten.

## 2. Art, Zweck & Kategorien betroffener Personen und Daten
1. **Art und Zweck der Verarbeitung:** Erhebung, Speicherung, Strukturierung, Übermittlung und Bereitstellung von Planungs- und Ausbildungsdaten im Rahmen der digitalen Fahrschulverwaltung sowie der KI-gestützten Routen- und Terminoptimierung.
2. **Kategorien betroffener Personen:** Fahrschüler des Auftraggebers sowie ggf. angestellte oder beteiligte Fahrlehrer und Ansprechpartner der Fahrschule.
3. **Kategorien personenbezogener Daten:**
   - Stammdaten und Kontaktdaten (Name, E-Mail-Adresse, ggf. Telefonnummer),
   - Wohn-, Abhol- und Zieladressen einschließlich abgeleiteter Geokoordinaten,
   - Zeitliche Verfügbarkeiten, Urlaube und Terminhistorie,
   - Ausbildungsbezogene Daten (angestrebte Führerscheinklasse, absolvierte und geplante Fahrstunden sowie Sonderfahrten, zugewiesene Fahrzeuge).
   - Besondere Kategorien personenbezogener Daten gemäß Art. 9 DSGVO sind nicht Gegenstand der Verarbeitung und dürfen vom Auftraggeber nicht in die Plattform eingegeben werden.

## 3. Weisungsgebundenheit & Vertraulichkeit
1. Der Auftragnehmer verarbeitet personenbezogene Daten ausschließlich im Rahmen der vertraglichen Vereinbarungen und nach dokumentierten Weisungen des Auftraggebers (insbesondere durch die Nutzung der bereitgestellten Programmfunktionen), sofern er nicht nach dem Recht der Union oder der Mitgliedstaaten zu einer anderen Verarbeitung verpflichtet ist.
2. Ist der Auftragnehmer der Auffassung, dass eine Weisung des Auftraggebers gegen die DSGVO oder andere Datenschutzvorschriften verstößt, weist er den Auftraggeber unverzüglich darauf hin.
3. Der Auftragnehmer gewährleistet, dass alle mit der Verarbeitung befassten Personen und Administratoren zur Vertraulichkeit verpflichtet sind und über die geltenden Datenschutzvorschriften belehrt wurden.

## 4. Technische und organisatorische Maßnahmen (TOMs, Art. 32 DSGVO)
Der Auftragnehmer setzt insbesondere folgende technische und organisatorische Maßnahmen zum Schutz der Daten um:
1. **Transport- und Speichersicherheit:** Durchgängige TLS-Verschlüsselung (HTTPS) sämtlicher Datenübertragungen, Passwort-Hashing mittels **Argon2id** sowie verschlüsselte Speicherung sensibler Zugangsdaten (API- und SMTP-Schlüssel) mittels **AES-256-GCM**.
2. **Zugriffs- und Mandantentrennung:** Strikte logische Mandantentrennung auf Datenbank- und API-Ebene (` + '`instructor_id`' + `), rollenbasierte Zugriffskontrolle, kurzlebige Access-Tokens (JWT, 15 Minuten), rotierende Refresh-Tokens mit Replay-Erkennung, IP- und E-Mail-basiertes Rate-Limiting, Account-Lockout bei Fehlversuchen sowie datensparsame Sicherheits-Logs.
3. **Datensparsame KI-Anbindung (Pseudonymisierung):** Vor jeder Übermittlung an externe KI-Optimierungsmodelle werden personenbezogene Identifikatoren serverseitig pseudonymisiert (` + '`S#`, `F#`, `X#`, `H1`' + `), sodass keine Klarnamen an den KI-Dienstleister übertragen werden.
4. **Verfügbarkeit & Wiederherstellbarkeit:** Betrieb der primären Datenbank auf Servern in Deutschland, regelmäßige verschlüsselte/zugriffsgeschützte PostgreSQL-Sicherungen (` + '`chmod 700/600`' + `), dokumentierte Wiederherstellungsprozesse sowie regelmäßige Integritätsprüfungen.

## 5. Genehmigte Unterauftragsverarbeiter & Drittlandübermittlung
1. Der Auftraggeber erteilt seine allgemeine Genehmigung zum Einsatz folgender Unterauftragsverarbeiter:
   1. **Hetzner Online GmbH (Deutschland):** Hosting der EU-Server-Infrastruktur und der PostgreSQL-Datenbank.
   2. **Cloudflare, Inc. (USA / EU-Edge):** DNS-Dienst, Web Application Firewall (WAF) und verschlüsseltes Tunneling zwischen Edge und EU-Server.
   3. **OpenRouter (USA / globale Modell-Provider):** Bereitstellung der KI-Optimierungsmodelle ausschließlich auf Basis serverseitig pseudonymisierter Planungsdaten (mit aktivierter Zero-Data-Retention-Richtlinie, soweit technisch unterstützt).
   4. **STRATO AG (Deutschland):** Übermittlung transaktionaler Registrierungs-, Verifizierungs-, Sicherheits- und Einladungs-E-Mails (SMTP-Maildienst; bei abweichender Konfiguration im Admin-Bereich der jeweils hinterlegte SMTP-Anbieter).
2. Soweit Unterauftragsverarbeiter in Drittländern außerhalb der EU/des EWR ansässig sind (insbesondere USA), stellt der Auftragnehmer ein angemessenes Datenschutzniveau gemäß Art. 44 ff. DSGVO sicher (insbesondere durch Zertifizierung unter dem EU-US Data Privacy Framework und/oder den Abschluss von EU-Standardvertragsklauseln).
3. Über jede beabsichtigte Änderung in Bezug auf die Hinzuziehung oder Ersetzung von Unterauftragsverarbeitern informiert der Auftragnehmer den Auftraggeber mindestens 14 Tage im Voraus per E-Mail. Der Auftraggeber kann der Änderung innerhalb dieser Frist aus wichtigem datenschutzrechtlichem Grund widersprechen. Erfolgt ein Widerspruch, sind beide Parteien zur außerordentlichen Kündigung des Nutzungsverhältnisses berechtigt.
4. Der Auftragnehmer verpflichtet alle Unterauftragsverarbeiter vertraglich auf dieselben Datenschutzpflichten, die in diesem AVV festgelegt sind (Art. 28 Abs. 4 DSGVO).

## 6. Unterstützungspflichten & Meldung von Datenschutzverletzungen
1. Der Auftragnehmer unterstützt den Auftraggeber unter Berücksichtigung der Art der Verarbeitung und der ihm zur Verfügung stehenden Informationen bei der Einhaltung der in Art. 32 bis 36 DSGVO genannten Pflichten (Datensicherheit, Meldung von Datenschutzverletzungen, Datenschutz-Folgenabschätzungen).
2. Wird dem Auftragnehmer eine Verletzung des Schutzes personenbezogener Daten im Zusammenhang mit Daten des Auftraggebers bekannt, meldet er diese dem Auftraggeber **unverzüglich** (in der Regel innerhalb von 24 Stunden nach Bekanntwerden) in Textform und stellt alle verfügbaren Informationen zur Art der Verletzung, den betroffenen Datensätzen und ergriffenen Abhilfemaßnahmen bereit.

## 7. Kontroll- und Nachweispflichten (Art. 28 Abs. 3 lit. h DSGVO)
1. Der Auftragnehmer weist dem Auftraggeber die Einhaltung der in diesem AVV niedergelegten Pflichten auf Anfrage durch geeignete Nachweise (z. B. Dokumentation der TOMs, Sicherheitsberichte oder Zertifizierungen der eingesetzten Rechenzentren) nach.
2. Sollten im Einzelfall darüber hinausgehende Prüfungen oder Inspektionen durch den Auftraggeber oder einen von ihm beauftragten, zur Verschwiegenheit verpflichteten Prüfer erforderlich sein, erfolgen diese nach angemessener Vorankündigung (mindestens 14 Tage) während der üblichen Geschäftszeiten und ohne Störung des Betriebsablaufs.

## 8. Betroffenenrechte & Löschung nach Vertragsende
1. Fahrschulen RoutePilot stellt dem Auftraggeber technische Werkzeuge zur Erfüllung von Betroffenenrechten zur Verfügung, insbesondere **JSON-Datenexport (Art. 20 DSGVO)**, Berichtigung, Einzel-Löschung sowie **Anonymisierung** von Fahrschülern, konfigurierbare Aufbewahrungsfristen und eine **kaskadierende Gesamtlöschung (Art. 17 DSGVO)** des Fahrlehrer-Kontos.
2. Nach Beendigung des Nutzungsverhältnisses oder auf Weisung des Auftraggebers löscht der Auftragnehmer sämtliche im Auftrag verarbeiteten personenbezogenen Daten unwiderruflich, sofern nicht nach Unionsrecht oder deutschem Recht eine gesetzliche Aufbewahrungspflicht besteht. In automatisierten Datenbanksicherungen verbleibende Restdaten werden bis zu ihrer turnusmäßigen Überschreibung im Rahmen des Backup-Rotationszyklus (maximal 30 Tage) gegen unbefugten Zugriff gesichert und nicht mehr aktiv verarbeitet.`;
  }
}

export function buildDefaultLegalTemplate(docType: LegalDocType, op?: LegalOperatorConfig): string {
  if (docType === 'terms' || docType === 'dpa_avv') {
    return buildDefaultLegalMarkdown(docType, op ?? readOperatorEnvDefaults());
  }
  return buildDefaultLegalMarkdown(docType, op ?? readOperatorEnvDefaults());
}

export async function getAllLegalDocuments(
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<{ operator: LegalOperatorConfig; documents: LegalDocumentDto[] }> {
  const operator = await getLegalOperatorConfig(db);
  const res = await db.query<{
    doc_type: LegalDocType;
    version: string;
    content_markdown: string;
    updated_at: Date | string;
  }>('SELECT doc_type, version, content_markdown, updated_at FROM legal_documents');

  const storedMap = new Map(res.rows.map((r) => [r.doc_type, r]));
  const documents: LegalDocumentDto[] = ALL_LEGAL_DOC_TYPES.map((docType) => {
    const row = storedMap.get(docType);
    if (row) {
      return {
        docType,
        title: LEGAL_DOC_TITLES[docType],
        version: row.version,
        templateMarkdown: row.content_markdown,
        contentMarkdown: applyOperatorPlaceholders(row.content_markdown, operator),
        updatedAt:
          row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
        isCustomized: true,
      };
    }
    const rawTemplate = buildDefaultLegalTemplate(docType, operator);
    return {
      docType,
      title: LEGAL_DOC_TITLES[docType],
      version: DEFAULT_LEGAL_DOC_VERSION,
      templateMarkdown: rawTemplate,
      contentMarkdown: applyOperatorPlaceholders(rawTemplate, operator),
      updatedAt: operator.updatedAt,
      isCustomized: false,
    };
  });

  return { operator, documents };
}

export async function getLegalDocument(
  docType: LegalDocType,
  db: pg.Pool | pg.PoolClient = getPool(),
): Promise<{ operator: LegalOperatorConfig; document: LegalDocumentDto }> {
  const all = await getAllLegalDocuments(db);
  const document = all.documents.find((d) => d.docType === docType)!;
  return { operator: all.operator, document };
}

export async function updateLegalDocument(
  docType: LegalDocType,
  input: { version: string; contentMarkdown?: string; resetToDefault?: boolean },
  adminUserId: string,
): Promise<LegalDocumentDto> {
  const cleanVersion = input.version.trim() || DEFAULT_LEGAL_DOC_VERSION;

  if (input.resetToDefault) {
    await getPool().query('DELETE FROM legal_documents WHERE doc_type = $1', [docType]);
    const res = await getLegalDocument(docType);
    return res.document;
  }

  const content = (input.contentMarkdown ?? '').trim();
  if (!content) {
    throw new Error('Dokumentinhalt darf nicht leer sein.');
  }

  await getPool().query(
    `INSERT INTO legal_documents (doc_type, version, content_markdown, updated_at, updated_by)
     VALUES ($1, $2, $3, NOW(), $4)
     ON CONFLICT (doc_type) DO UPDATE
       SET version = EXCLUDED.version,
           content_markdown = EXCLUDED.content_markdown,
           updated_at = NOW(),
           updated_by = EXCLUDED.updated_by`,
    [docType, cleanVersion, content, adminUserId],
  );

  const res = await getLegalDocument(docType);
  return res.document;
}

export async function recordUserConsents(
  db: pg.Pool | pg.PoolClient,
  userId: string,
  items: Array<{ consentType: ConsentType; documentVersion: string }>,
  clientIp: string,
): Promise<void> {
  if (items.length === 0) return;
  const ipHash = hashIpForConsent(clientIp);
  for (const item of items) {
    await db.query(
      `INSERT INTO user_consents (user_id, consent_type, document_version, ip_hash)
       VALUES ($1, $2, $3, $4)`,
      [userId, item.consentType, item.documentVersion, ipHash],
    );
  }
}

export function buildPersonalizedDpaMarkdown(params: {
  dpaDocument: LegalDocumentDto;
  operator: LegalOperatorConfig;
  instructor: { id: string; fullName: string; email: string };
  acceptedConsent: UserConsentDto | null;
  school?: { id: string; name: string; address: string; dpaAcceptedAt: string | null; dpaVersion: string | null } | null;
}): string {
  const effectiveVersion = params.school?.dpaVersion ?? params.acceptedConsent?.documentVersion ?? null;
  const effectiveAcceptedAt = params.school?.dpaAcceptedAt ?? params.acceptedConsent?.acceptedAt ?? null;
  const acceptedBlock = effectiveAcceptedAt
    ? `- **Status:** Elektronisch abgeschlossen & protokolliert (Fahrschul-Ebene)\n- **Akzeptierte Version:** ${effectiveVersion ?? params.dpaDocument.version}\n- **Zeitstempel (UTC/ISO):** ${effectiveAcceptedAt}${
        params.acceptedConsent ? `\n- **Protokoll-ID:** ${params.acceptedConsent.id}` : ''
      }`
    : `- **Status:** Noch nicht auf aktuelle Version (${params.dpaDocument.version}) bestätigt`;

  const schoolLine = params.school
    ? `- **Fahrschule (Verantwortlicher):** ${params.school.name}${params.school.address ? `, ${params.school.address}` : ''}\n- **Ansprechpartner / Account:** ${params.instructor.fullName} (${params.instructor.email})`
    : `- **Auftraggeber (Verantwortlicher):** ${params.instructor.fullName} (${params.instructor.email})`;

  const header = `## Vertragsnachweis (Art. 28 DSGVO) – Auftraggeber-Ausfertigung

${schoolLine}
- **Auftragsverarbeiter:** ${params.operator.company ? `${params.operator.company} (${params.operator.name})` : params.operator.name}, ${params.operator.street}, ${params.operator.postalCode} ${params.operator.city}
${acceptedBlock}

---

`;
  return `${header}${params.dpaDocument.contentMarkdown}`;
}

export async function getUserConsentsAndStatus(
  userId: string,
  role: UserRole,
  userInfo: { fullName: string; email: string },
  db: pg.Pool | pg.PoolClient = getPool(),
  schoolId?: string | null,
): Promise<{
  consents: UserConsentDto[];
  currentVersions: Record<LegalDocType, string>;
  pendingConsents: PendingConsentItem[];
  personalizedDpa: string | null;
}> {
  let effectiveSchoolId = schoolId ?? null;
  if (!effectiveSchoolId && isSchoolStaffRole(role)) {
    const schRes = await db
      .query<{ school_id: string | null }>('SELECT school_id FROM users WHERE id = $1', [userId])
      .catch(() => ({ rows: [] as Array<{ school_id: string | null }> }));
    effectiveSchoolId = schRes.rows[0]?.school_id ?? null;
  }

  const [{ operator, documents }, consentsRes, school] = await Promise.all([
    getAllLegalDocuments(db),
    db.query<{
      id: string;
      user_id: string;
      consent_type: ConsentType;
      document_version: string;
      accepted_at: Date | string;
      ip_hash: string | null;
    }>(
      `SELECT id, user_id, consent_type, document_version, accepted_at, ip_hash
       FROM user_consents
       WHERE user_id = $1
       ORDER BY accepted_at DESC`,
      [userId],
    ),
    effectiveSchoolId ? loadDrivingSchool(effectiveSchoolId, db) : Promise.resolve(null),
  ]);

  const consents: UserConsentDto[] = consentsRes.rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    consentType: r.consent_type,
    documentVersion: r.document_version,
    acceptedAt:
      r.accepted_at instanceof Date ? r.accepted_at.toISOString() : String(r.accepted_at),
    ipHash: r.ip_hash,
  }));

  const currentVersions = documents.reduce(
    (acc, d) => {
      acc[d.docType] = d.version;
      return acc;
    },
    {} as Record<LegalDocType, string>,
  );

  const latestByType = new Map<ConsentType, UserConsentDto>();
  for (const c of consents) {
    if (!latestByType.has(c.consentType)) {
      latestByType.set(c.consentType, c);
    }
  }

  const pendingConsents: PendingConsentItem[] = [];
  if (isSchoolStaffRole(role)) {
    // school_admin manages school-wide DPA/AVV; legacy standalone instructor without school row also keeps DPA check
    const requireDpa = isSchoolAdminRole(role) || (!school && role === 'instructor');
    const requiredPairs: Array<{ consentType: ConsentType; docType: LegalDocType }> = [
      { consentType: 'terms', docType: 'terms' },
      { consentType: 'privacy', docType: 'privacy' },
      ...(requireDpa ? [{ consentType: 'dpa_avv' as ConsentType, docType: 'dpa_avv' as LegalDocType }] : []),
    ];
    for (const pair of requiredPairs) {
      const reqVer = currentVersions[pair.docType];
      if (pair.consentType === 'dpa_avv' && school) {
        const schoolDpaOk = Boolean(school.dpaAcceptedAt) && school.dpaVersion === reqVer;
        const userDpa = latestByType.get('dpa_avv');
        const userDpaOk = userDpa?.documentVersion === reqVer;
        if (!schoolDpaOk && !userDpaOk) {
          pendingConsents.push({
            consentType: 'dpa_avv',
            docType: 'dpa_avv',
            title: LEGAL_DOC_TITLES.dpa_avv,
            requiredVersion: reqVer,
            acceptedVersion: school.dpaVersion ?? userDpa?.documentVersion ?? null,
          });
        }
        continue;
      }

      const latest = latestByType.get(pair.consentType);
      if (!latest || latest.documentVersion !== reqVer) {
        pendingConsents.push({
          consentType: pair.consentType,
          docType: pair.docType,
          title: LEGAL_DOC_TITLES[pair.docType],
          requiredVersion: reqVer,
          acceptedVersion: latest?.documentVersion ?? null,
        });
      }
    }
  }

  const dpaDoc = documents.find((d) => d.docType === 'dpa_avv')!;
  const latestDpa = latestByType.get('dpa_avv') ?? null;
  const personalizedDpa = isSchoolStaffRole(role)
    ? buildPersonalizedDpaMarkdown({
        dpaDocument: dpaDoc,
        operator,
        instructor: { id: userId, fullName: userInfo.fullName, email: userInfo.email },
        acceptedConsent: latestDpa,
        school,
      })
    : null;

  return {
    consents,
    currentVersions,
    pendingConsents,
    personalizedDpa,
  };
}
