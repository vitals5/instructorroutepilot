-- Außenauftritt-Umbenennung auf „Fahrschulen RoutePilot“ (nur nutzersichtbare Texte; interne Domains/E-Mails bleiben unberührt)
UPDATE legal_documents
   SET content_markdown = REPLACE(content_markdown, 'InstructorRoutePilot', 'Fahrschulen RoutePilot'),
       updated_at = NOW()
 WHERE content_markdown LIKE '%InstructorRoutePilot%';

UPDATE smtp_settings
   SET smtp_from_name = 'Fahrschulen RoutePilot',
       updated_at = NOW()
 WHERE smtp_from_name = 'InstructorRoutePilot';
