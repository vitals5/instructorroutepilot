import type { LegalDocumentDto, LegalOperatorConfigDto } from '../types/api';

export const FALLBACK_OPERATOR_CONFIG: LegalOperatorConfigDto = {
  name: 'Betreiber von Fahrschulen RoutePilot',
  company: 'Fahrschulen RoutePilot',
  street: 'Angaben werden geladen…',
  postalCode: '',
  city: '',
  country: 'Deutschland',
  email: 'datenschutz@vs-net.uk',
  phone: '',
  vatId: '',
  responsiblePerson: 'Betreiber von Fahrschulen RoutePilot',
  supervisoryAuthority:
    'Bayerisches Landesamt für Datenschutzaufsicht (BayLDA), Promenade 18, 91522 Ansbach',
  updatedAt: null,
};

export const FALLBACK_LEGAL_DOCUMENTS: LegalDocumentDto[] = [
  {
    docType: 'imprint',
    title: 'Impressum (§ 5 DDG)',
    version: '1.0',
    updatedAt: null,
    isCustomized: false,
    contentMarkdown: `# Impressum (Angaben gemäß § 5 DDG)

## Anbieter / Betreiber
- **Name / Unternehmen:** Fahrschulen RoutePilot (Betreiberdaten werden über die Backend-API geladen bzw. im Admin-Bereich gepflegt)
- **E-Mail:** datenschutz@vs-net.uk

## Hinweis zur Nutzung
Bei Nichterreichbarkeit des API-Servers stellt diese Ansicht die Mindestinformationen bereit. Sobald die Verbindung zu \`https://instructorroutepilot-api.vs-net.uk\` besteht, werden die im Admin-Bereich gepflegten Pflichtangaben (§ 5 DDG) automatisch geladen.`,
  },
  {
    docType: 'privacy',
    title: 'Datenschutzerklärung (DSGVO / TDDDG)',
    version: '1.0',
    updatedAt: null,
    isCustomized: false,
    contentMarkdown: `# Datenschutzerklärung (DSGVO & TDDDG)

## 1. Grundsätze & Speichermechanismen (§ 25 TDDDG)
Fahrschulen RoutePilot setzt **keine Tracking-, Analyse- oder Werbe-Cookies** ein. Technisch erforderlich im LocalStorage sind ausschließlich Sitzungstoken (\`irp_auth_token_v1\`, \`irp_refresh_token_v1\`) sowie Ihre Einwilligungsentscheidung (\`irp_consent_v1\`).

Optionale Drittanbieter-Dienste (**OpenStreetMap / OSRM** für interaktive Karten/Routen sowie **Cloudflare Turnstile** zur Sicherheitsprüfung) werden erst nach ausdrücklicher Einwilligung im Banner oder über „Cookie- / Speicher-Einstellungen“ geladen.

## 2. Verarbeitungszwecke, Infrastruktur & Rechtsgrundlagen
- **Frontend:** Statische Bereitstellung über **GitHub Pages**.
- **Edge & Tunnel:** **Cloudflare** (DNS, WAF, verschlüsselter Tunnel).
- **EU-Backend & Datenbank:** **Hetzner Online GmbH (Deutschland)** mit PostgreSQL-Datenbank.
- **KI-Tourenplanung:** Server-seitiger Proxy zu **OpenRouter** mit vorheriger Pseudonymisierung aller Klarnamen und Adressen.
- **E-Mail-Verifizierung:** Verschlüsselt konfigurierter SMTP-Server zur Kontoverifizierung und Einladungszustellung.

## 3. Betroffenenrechte (Art. 15–21, 77 DSGVO)
Sie haben jederzeit das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit (JSON-Export in den Einstellungen) sowie Beschwerde bei der zuständigen Datenschutz-Aufsichtsbehörde (z. B. **BayLDA**, Promenade 18, 91522 Ansbach).`,
  },
  {
    docType: 'terms',
    title: 'AGB & Nutzungsbedingungen',
    version: '1.0',
    updatedAt: null,
    isCustomized: false,
    contentMarkdown: `# AGB & Nutzungsbedingungen

## 1. Geltungsbereich, Vertragspartner & Zielgruppe
1. Diese Nutzungsbedingungen regeln die Nutzung der Web- und Desktop-Anwendung **Fahrschulen RoutePilot** (Betreiberdaten werden über die Backend-API geladen bzw. im Admin-Bereich gepflegt).
2. Die Plattform richtet sich primär an Fahrschulen und selbstständige Fahrlehrer (§ 14 BGB) sowie an von diesen eingeladene Fahrschüler.

## 2. Leistungsbeschreibung & Testbetrieb
1. Fahrschulen RoutePilot bietet Werkzeuge zur Termin- und Routenplanung, Fuhrparkdisposition, Ausbildungsdokumentation, KI-Planungsvorschläge sowie ein Fahrschüler-Portal.
2. KI-generierte Routen- und Terminvorschläge stellen ausschließlich unverbindliche Dispositionshilfen dar; die fachliche und rechtliche Verantwortung liegt beim Fahrlehrer.

## 3. Registrierung, Verifizierung & Kontosicherheit
1. Fahrlehrer bestätigen bei Registrierung E-Mail-Adresse (Double-Opt-In), AGB, Datenschutzerklärung und den AVV (Art. 28 DSGVO).
2. Fahrschüler registrieren sich ausschließlich über persönliche Einmal-Einladungslinks und bestätigen vor Aktivierung Datenschutzhinweise und Nutzungsbedingungen.

## 4. Kontolöschung & Recht
Fahrlehrer und Fahrschüler können ihr Konto jederzeit im Einstellungsbereich unwiderruflich löschen. Es gilt deutsches Recht.`,
  },
  {
    docType: 'dpa_avv',
    title: 'Auftragsverarbeitungsvertrag (AVV nach Art. 28 DSGVO)',
    version: '1.0',
    updatedAt: null,
    isCustomized: false,
    contentMarkdown: `# Vertrag zur Auftragsverarbeitung (AVV gemäß Art. 28 DSGVO)

## 1. Vertragsparteien & Gegenstand
Dieser Auftragsverarbeitungsvertrag (AVV) konkretisiert die datenschutzrechtlichen Verpflichtungen zwischen dem Betreiber von Fahrschulen RoutePilot (Auftragsverarbeiter) und dem registrierten Fahrlehrer bzw. Fahrschulbetrieb (Verantwortlicher) beim Betrieb der Plattform.

## 2. TOMs, Unterauftragsverarbeiter & Löschung
- **Sicherheit (Art. 32 DSGVO):** TLS, Argon2id, AES-256-GCM, Mandantentrennung, serverseitige KI-Pseudonymisierung (\`S#\`, \`F#\`, \`X#\`, \`H1\`), EU-Datenbank (Hetzner Deutschland).
- **Unterauftragsverarbeiter:** Hetzner Online GmbH, Cloudflare, Inc., OpenRouter (pseudonymisiert), STRATO AG (Deutschland, SMTP-Maildienst).
- **Betroffenenrechte:** JSON-Datenexport (Art. 20 DSGVO), Schüler-Anonymisierung, Aufbewahrungsfristen und kaskadierende Kontolöschung (Art. 17 DSGVO).`,
  },
];
