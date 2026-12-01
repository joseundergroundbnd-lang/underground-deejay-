# Underground DJ Community — Cabina DJ & Extractor de Tracklists (PWA)

Aplicación web progresiva (PWA) instalable en **iPhone** y **Android** con el icono oficial de **Underground**:

- **Subida de sesiones SIN límite de megas** (MP3, WAV, M4A, OGG, AAC, FLAC de 130 MB, 500 MB o +1 GB): segmentación inteligente en bloques ligeros `< 480 KB` cada ~2 minutos sin saturar memoria.
- **Reconocimiento musical tipo Shazam (ACRCloud / AudD)** + enriquecimiento de BPM, clave Camelot, escala musical y guía de mezcla.
- **Cabina DJ estilo djay PRO** en una sola pantalla (selector entre platos **Technics SL-1210** y **Pioneer CDJ-3000 + DJM-A9**).
- **Modo Horizontal a pantalla completa** para móvil (con rotación automática si el teléfono está en vertical).
- **Guía de mezcla para principiantes** con marcador `SOLTAR`, BPM, clave Camelot + escala musical y `SYNC`.

---

## Pasos explícitos una vez lo subas a GitHub (solo pinchar enlaces)

### Paso 1 — Conseguir tu clave gratuita de Gemini (1 minuto)
1. Pincha aquí 👉 **[Crear clave en Google AI Studio](https://aistudio.google.com/apikey)**
2. Inicia sesión con tu cuenta de Google.
3. Pulsa **Create API key** → elige cualquier proyecto (o crea uno) → **Copiar** la clave que empieza por `AIza...`. *(Guárdala para el Paso 2).*

### Paso 2 — Publicar la app gratis en Vercel (1 minuto)
1. Pincha aquí 👉 **[Importar repositorio en Vercel](https://vercel.com/new)**
2. Entra con **Continue with GitHub**.
3. Busca tu repositorio de **Underground** en la lista y pulsa el botón **Import**.
4. Antes de desplegar, abre el desplegable **Environment Variables** y rellena:
   - **Key**: `GEMINI_API_KEY`
   - **Value**: *(pega tu clave `AIza...` del Paso 1)*
   - Pulsa **Add**.
5. Pulsa **Deploy** y espera ~45 segundos.
6. Cuando termine, pulsa el enlace que te da Vercel (algo como `https://tu-proyecto.vercel.app`) o entra siempre desde 👉 **[Panel de proyectos de Vercel](https://vercel.com/dashboard)**.

### Paso 2B — Activar reconocimiento exacto tipo Shazam para tus sesiones MP3/WAV (Recomendado)
Para reconocer temas instrumentales de techno/house/club de tus sesiones subidas con precisión real (como Shazam o TrackID.net), activa **una** de estas dos opciones gratuitas en **Vercel → tu proyecto → Settings → Environment Variables** y luego pulsa **Redeploy**:

- **Opción A — ACRCloud (recomendada para música electrónica y club)**:
  1. Entra en 👉 **[Consola ACRCloud](https://console.acrcloud.com/)** y crea cuenta gratuita.
  2. Crea un proyecto de tipo **Audio & Video Recognition** con el bucket **ACRCloud Music**.
  3. Copia tus 3 valores en Vercel Environment Variables:
     - `ACRCLOUD_HOST` (ej. `identify-eu-west-1.acrcloud.com`)
     - `ACRCLOUD_ACCESS_KEY`
     - `ACRCLOUD_ACCESS_SECRET`

- **Opción B — AudD (1 sola variable)**:
  1. Entra en 👉 **[Panel AudD](https://dashboard.audd.io/)** y copia tu API token.
  2. Añádelo en Vercel Environment Variables como:
     - `AUDD_API_KEY`

### Paso 3 — Descargarla en tu iPhone o Android con el icono de Underground
Abre tu enlace `https://tu-proyecto.vercel.app` desde el móvil:

- **En iPhone / iPad (Safari)**:
  1. Toca el botón **Compartir** (cuadrado con flecha arriba).
  2. Baja y pulsa **Añadir a pantalla de inicio** → **Añadir**.
  3. Abre el icono de **Underground** y pulsa **Horizontal** para pinchar a pantalla completa.

- **En Android (Chrome)**:
  1. Pulsa el botón **Instalar App** en la barra superior (o el menú `⋮` → **Instalar aplicación**).
  2. Se instalará directamente con el icono de **Underground**.

---

## Desarrollo local

```bash
npm install
cp .env.example .env
# Pega tu GEMINI_API_KEY (y opcionalmente ACRCLOUD_* o AUDD_API_KEY) dentro de .env
npm run dev
```
