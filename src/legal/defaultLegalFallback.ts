import type { LegalDocumentDto, LegalOperatorConfigDto } from '../types/api';

export const FALLBACK_OPERATOR_CONFIG: LegalOperatorConfigDto = {
  name: 'Betreiber von InstructorRoutePilot',
  company: 'InstructorRoutePilot',
  street: 'Angaben werden geladen…',
  postalCode: '',
  city: '',
  country: 'Deutschland',
  email: 'datenschutz@vs-net.uk',
  phone: '',
  vatId: '',
  responsiblePerson: 'Betreiber von InstructorRoutePilot',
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
- **Name / Unternehmen:** InstructorRoutePilot (Betreiberdaten werden über die Backend-API geladen bzw. im Admin-Bereich gepflegt)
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
InstructorRoutePilot setzt **keine Tracking-, Analyse- oder Werbe-Cookies** ein. Technisch erforderlich im LocalStorage sind ausschließlich Sitzungstoken (\`irp_auth_token_v1\`, \`irp_refresh_token_v1\`) sowie Ihre Einwilligungsentscheidung (\`irp_consent_v1\`).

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

## 1. Leistungsbeschreibung
InstructorRoutePilot unterstützt Fahrschulen und Fahrlehrer bei Terminplanung, Fuhrparkdisposition, Ausbildungsdokumentation und einem Fahrschüler-Portal. KI-Planungsvorschläge stellen unverbindliche Dispositionshilfen dar.

## 2. Registrierung & Sicherheit
Fahrlehrer bestätigen bei Registrierung E-Mail-Adresse, AGB, Datenschutzerklärung und den AVV (Art. 28 DSGVO). Fahrschüler registrieren sich ausschließlich über persönliche Einmal-Einladungslinks.`,
  },
  {
    docType: 'dpa_avv',
    title: 'Auftragsverarbeitungsvertrag (AVV nach Art. 28 DSGVO)',
    version: '1.0',
    updatedAt: null,
    isCustomized: false,
    contentMarkdown: `# Vertrag zur Auftragsverarbeitung (AVV gemäß Art. 28 DSGVO)

Zwischen dem Betreiber von InstructorRoutePilot (Auftragsverarbeiter) und dem registrierten Fahrlehrer bzw. der Fahrschule (Verantwortlicher) gilt dieser Auftragsverarbeitungsvertrag für den Betrieb der Fahrschul-Dispositionsplattform gemäß Art. 28 DSGVO.`,
  },
];
