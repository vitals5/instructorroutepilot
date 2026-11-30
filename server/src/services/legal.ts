import type pg from 'pg';
import { getPool } from '../db.js';
import type { UserRole } from '../types.js';
import { hashIpForConsent } from './crypto.js';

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
  updatedAt: string | null;
  isCustomized: boolean;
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
      'Betreiber von InstructorRoutePilot (Bitte im Admin-Bereich vervollständigen)',
    company: process.env.LEGAL_OPERATOR_COMPANY?.trim() || 'InstructorRoutePilot',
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
      'Betreiber von InstructorRoutePilot',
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
**InstructorRoutePilot** ist eine Web-, PWA- und Desktop-Software zur Touren-, Fahrzeug- und Ausbildungsplanung für Fahrschulen.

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
Für die Verifizierung neuer Fahrlehrer-Registrierungen (Double-Opt-In), Sicherheits-Hinweismails und Einladungslinks werden E-Mails über den vom Administrator konfigurierten SMTP-Dienst versendet.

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
      return `# AGB & Nutzungsbedingungen (Hinweis: vor kommerziellem Start juristisch prüfen lassen)

## 1. Geltungsbereich & Anbieter
Diese Nutzungsbedingungen regeln die Nutzung der Plattform **InstructorRoutePilot**, betrieben von:
${op.company ? `${op.company} (${op.name})` : op.name}, ${op.street}, ${op.postalCode} ${op.city}.

## 2. Leistungsbeschreibung
InstructorRoutePilot stellt Fahrschulen und Fahrlehrern Funktionen zur Terminplanung, Fuhrparkdisposition, Ausbildungsdokumentation, KI-gestützten Routenvorschlägen und einem Schüler-Portal zur Verfügung. KI-Planungsvorschläge stellen unverbindliche Dispositionshilfen dar und müssen vom Fahrlehrer vor Durchführung fachlich geprüft werden.

## 3. Registrierung, Verifizierung & Kontosicherheit
- Die offene Registrierung ist Fahrlehrern und Fahrschulbetrieben vorbehalten und erfordert eine vorherige E-Mail-Verifizierung (Double-Opt-In) sowie die Annahme dieser Bedingungen und des AVV.
- Fahrschüler erhalten Zugang ausschließlich über persönliche Einmal-Einladungslinks ihres Fahrlehrers.
- Zugangsdaten (Passwörter mit mindestens 10 Zeichen) sind vertraulich zu behandeln.

## 4. Pflichten des Fahrlehrers (Datenschutz gegenüber Fahrschülern)
Der Fahrlehrer bzw. die Fahrschule ist für die Rechtmäßigkeit der Erhebung und Eingabe von Fahrschülerdaten (Art. 6 DSGVO) verantwortlich und verpflichtet sich, Einladungslinks und Kontozugriffe sorgfältig zu prüfen.

## 5. Verfügbarkeit & Haftung
Der Betreiber bemüht sich um einen sicheren und möglichst unterbrechungsfreien Betrieb einschließlich regelmäßiger Datenbank-Sicherungen. Für routing-, karten- oder KI-basierte Planungsvorschläge wird keine Gewähr für konkrete Fahrzeiten oder behördliche Anerkennung im Einzelfall übernommen.

## 6. Laufzeit & Kontolöschung
Fahrlehrer können ihr Konto jederzeit im Einstellungsbereich über die Funktion zur unwiderruflichen Kontolöschung beenden. Dabei werden alle zugehörigen Daten kaskadierend gelöscht.`;

    case 'dpa_avv':
      return `# Vertrag zur Auftragsverarbeitung (AVV gemäß Art. 28 DSGVO)

*(Hinweis: Mustertext zur technischen Einbindung — vor dem kommerziellen Wirkbetrieb juristisch prüfen lassen.)*

## 1. Vertragsparteien & Gegenstand
Dieser Auftragsverarbeitungsvertrag (AVV) konkretisiert die Verpflichtungen zum Datenschutz zwischen:
- **Auftragnehmer (Auftragsverarbeiter):** ${op.company ? `${op.company} (${op.name})` : op.name}, ${op.street}, ${op.postalCode} ${op.city} (${op.email})
- **Auftraggeber (Verantwortlicher):** Der bei InstructorRoutePilot registrierte Fahrlehrer / die jeweilige Fahrschule

**Gegenstand & Dauer:** Betrieb und Bereitstellung der SaaS-Anwendung **InstructorRoutePilot** zur Fahrschul-Disposition, Terminplanung und Kommunikation mit Fahrschülern für die Dauer der Kontonutzung.

## 2. Art, Zweck & Kategorien betroffener Personen und Daten
- **Zweck:** Digitale Planung, Terminkoordination, Ausbildungsfortschritt und Routenoptimierung.
- **Betroffene Personen:** Fahrschüler sowie ggf. angestellte/beteiligte Fahrlehrer.
- **Datenkategorien:** Stammdaten (Name, E-Mail, Telefon), Wohn- und Abholadressen inkl. Geokoordinaten, Verfügbarkeiten, Führerscheinklasse, Stundenstände (Allgemein & Sonderfahrten) und Terminhistorie.

## 3. Weisungsgebundenheit & Vertraulichkeit
Der Auftragsverarbeiter verarbeitet personenbezogene Daten ausschließlich im Rahmen der vertraglichen Leistungen und dokumentierten Weisungen des Auftraggebers. Alle eingesetzten Systeme und Personen unterliegen der Vertraulichkeit.

## 4. Technische und organisatorische Maßnahmen (TOMs, Art. 32 DSGVO)
- **Transport- und Speichersicherheit:** Durchgängige TLS-Verschlüsselung (HTTPS), Passwort-Hashing mit **Argon2id**, verschlüsselte Speicherung von API- und SMTP-Zugangsdaten mittels **AES-256-GCM**.
- **Zugriffs- und Missbrauchsschutz:** Mandantengetrennte Datenbankabfragen (` + '`instructor_id`' + `), kurzlebige JWTs (15 Min.), rotierende Refresh-Tokens mit Replay-Erkennung, Rate-Limits, Brute-Force-Lockout und anonymisierte Audit-Logs.
- **Datensparsame KI-Anbindung:** Server-seitige Pseudonymisierung (` + '`S#, F#, X#, H1`' + `) vor jeder Übermittlung an OpenRouter-Sprachmodelle.
- **Datensicherung & Recovery:** Konsistente PostgreSQL-Dumps (` + '`chmod 700/600`' + `), regelmäßige Test-Restores sowie isolierte Wiederherstellungsmechanismen.

## 5. Genehmigte Unterauftragsverarbeiter
Der Auftraggeber genehmigt den Einsatz folgender Infrastruktur-Unterauftragnehmer:
1. **Hetzner Online GmbH (Deutschland):** Hosting der EU-Server-Infrastruktur und PostgreSQL-Datenbank.
2. **Cloudflare, Inc.:** DNS, Web Application Firewall (WAF) und verschlüsselter Tunnel zwischen Edge und EU-Server.
3. **OpenRouter:** Bereitstellung der KI-Optimierungsmodelle (ausschließlich auf Basis pseudonymisierter Planungsdaten).
4. **SMTP-Maildienst:** Übermittlung transaktionaler Bestätigungs- und Einladungs-E-Mails.

## 6. Unterstützung bei Betroffenenrechten & Löschung
InstructorRoutePilot stellt technische Werkzeuge zur Erfüllung von Betroffenenrechten bereit: **JSON-Datenexport (Art. 20 DSGVO)** für Fahrlehrer und Fahrschüler, Einzel-Löschung sowie **Anonymisierung** von Fahrschülern, konfigurierbare Aufbewahrungsfristen und **kaskadierende Gesamtlöschung (Art. 17 DSGVO)** des Fahrlehrer-Kontos.`;
  }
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
        contentMarkdown: row.content_markdown,
        updatedAt:
          row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
        isCustomized: true,
      };
    }
    return {
      docType,
      title: LEGAL_DOC_TITLES[docType],
      version: DEFAULT_LEGAL_DOC_VERSION,
      contentMarkdown: buildDefaultLegalMarkdown(docType, operator),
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
}): string {
  const acceptedBlock = params.acceptedConsent
    ? `- **Status:** Elektronisch abgeschlossen & protokolliert\n- **Akzeptierte Version:** ${params.acceptedConsent.documentVersion}\n- **Zeitstempel (UTC/ISO):** ${params.acceptedConsent.acceptedAt}\n- **Protokoll-ID:** ${params.acceptedConsent.id}`
    : `- **Status:** Noch nicht auf aktuelle Version (${params.dpaDocument.version}) bestätigt`;

  const header = `## Vertragsnachweis (Art. 28 DSGVO) – Auftraggeber-Ausfertigung

- **Auftraggeber (Verantwortlicher):** ${params.instructor.fullName} (${params.instructor.email})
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
): Promise<{
  consents: UserConsentDto[];
  currentVersions: Record<LegalDocType, string>;
  pendingConsents: PendingConsentItem[];
  personalizedDpa: string | null;
}> {
  const [{ operator, documents }, consentsRes] = await Promise.all([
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
  if (role === 'instructor') {
    const requiredPairs: Array<{ consentType: ConsentType; docType: LegalDocType }> = [
      { consentType: 'terms', docType: 'terms' },
      { consentType: 'privacy', docType: 'privacy' },
      { consentType: 'dpa_avv', docType: 'dpa_avv' },
    ];
    for (const pair of requiredPairs) {
      const latest = latestByType.get(pair.consentType);
      const reqVer = currentVersions[pair.docType];
      // Only prompt re-consent if the user already has prior consents (upgraded versions) OR has accepted older version
      // Wait: if an existing legacy instructor predates 007 and has never accepted any version, prompting once at next login ensures every active instructor also completes AVV/Terms!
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
  const personalizedDpa =
    role === 'instructor'
      ? buildPersonalizedDpaMarkdown({
          dpaDocument: dpaDoc,
          operator,
          instructor: { id: userId, fullName: userInfo.fullName, email: userInfo.email },
          acceptedConsent: latestDpa,
        })
      : null;

  return {
    consents,
    currentVersions,
    pendingConsents,
    personalizedDpa,
  };
}
