# ==============================================================================
# PLUME STUDIO — MICROSERVICE LINUX OFFICE ENGINE (LOT 2)
# ==============================================================================
# Pipeline professionnel :
#   - LibreOffice Writer headless (`soffice --headless --convert-to pdf`)
#   - Vraies polices Linux métriquement compatibles (Secret n°2 : Carlito=Calibri,
#     Caladea=Cambria, Liberation=Arial/Times/Courier, DejaVu, Noto)
#   - poppler-utils (`pdftoppm -png -r 150`) pour le contrôle visuel QA
#   - Python FastAPI + python-docx + PyMuPDF (fitz) + pdfplumber + WeasyPrint
# ==============================================================================
FROM python:3.12-slim-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080

RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice-writer \
    libreoffice-common \
    poppler-utils \
    fontconfig \
    fonts-crosextra-carlito \
    fonts-crosextra-caladea \
    fonts-liberation \
    fonts-liberation2 \
    fonts-dejavu-core \
    fonts-noto-core \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libgdk-pixbuf-2.0-0 \
    libcairo2 \
    libffi-dev \
    shared-mime-info \
    && fc-cache -fv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

COPY app.py /app/app.py

RUN useradd --create-home --shell /bin/bash plume \
    && chown -R plume:plume /app
USER plume

EXPOSE 8080

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8080", "--workers", "1"]
