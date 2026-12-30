# Plume Studio — Office Render Engine (LOT 2)

Microservice Linux isolé pour la compilation haute fidélité **Word → PDF (LibreOffice headless)**, le rendu **HTML/CSS → PDF (WeasyPrint)**, l'extraction avancée **PDF/Word (PyMuPDF + pdfplumber + python-docx)** et la génération de captures PNG **150 DPI (`pdftoppm`)** pour le contrôle visuel IA.

## Polices Linux installées (Secret n°2)
- `fonts-crosextra-carlito` (métrique exacte **Calibri**)
- `fonts-crosextra-caladea` (métrique exacte **Cambria**)
- `fonts-liberation` & `fonts-liberation2` (métrique exacte **Arial / Times New Roman / Courier**)
- `fonts-dejavu-core` & `fonts-noto-core`

## Déploiement (Cloud Run ou conteneur Docker)
Déclenchez le workflow GitHub Actions [deploy-plume-office-engine.yml](../../.github/workflows/deploy-plume-office-engine.yml) (ou déployez sur Google Cloud Run) :

```bash
gcloud run deploy plume-office-engine \
  --source services/plume-office-engine \
  --region europe-west1 \
  --memory 2Gi --cpu 2 --timeout 120 \
  --set-env-vars PLUME_OFFICE_SECRET="<votre_secret_fort>"
```

## Connexion à `studycloud-worker` (Zero-Downtime)
Une fois l'URL HTTPS obtenue, enregistrez les 2 secrets sur Cloudflare :

```bash
npx wrangler secret put PLUME_OFFICE_ENGINE_URL -c worker/wrangler.toml
npx wrangler secret put PLUME_OFFICE_ENGINE_SECRET -c worker/wrangler.toml
```

Dès que `PLUME_OFFICE_ENGINE_URL` est défini, `studycloud-worker` délègue automatiquement la conversion `.docx → .pdf` (`soffice`) et les captures `pdftoppm` à ce service. S'il est absent ou injoignable, le moteur LOT 1 Cloudflare (Chromium Headless Browser Rendering + OOXML Edge) assure automatiquement la continuité sans coupure.
