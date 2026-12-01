import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Resvg } from '@resvg/resvg-js';
import PDFDocument from 'pdfkit';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'public', 'downloads');
const TMP_DIR = path.join(ROOT, '.tmp_media_build');
const INTRO_IMAGE_PATH = path.join(
  ROOT,
  'src',
  'assets',
  'images',
  'underground_sennheiser_intro_1796143530147.jpg'
);
const LOGO_IMAGE_PATH = path.join(
  ROOT,
  'public',
  'assets',
  'aistudio',
  'logounderatomico2_1b8749d2.jpeg'
);

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

interface SceneSpec {
  id: string;
  tag: string;
  headline: string;
  subline: string;
  highlightButton: string;
  narration: string;
  defaultDurationSec: number;
  renderSvg: (introDataUri: string, logoDataUri: string) => string;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars) {
      if (cur) lines.push(cur);
      cur = w;
    } else {
      cur = (cur + ' ' + w).trim();
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function phoneShell(
  topTag: string,
  headline: string,
  calloutLabel: string,
  subtitle: string,
  innerScreenSvg: string,
  logoDataUri: string
): string {
  const subtitleLines = wrapLines(subtitle, 44).slice(0, 3);
  return `
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280" viewBox="0 0 720 1280">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#121218"/>
      <stop offset="55%" stop-color="#181426"/>
      <stop offset="100%" stop-color="#121218"/>
    </linearGradient>
    <linearGradient id="neonBorder" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#CCFF00"/>
      <stop offset="100%" stop-color="#9D4EDD"/>
    </linearGradient>
    <radialGradient id="violetGlow" cx="20%" cy="15%" r="55%">
      <stop offset="0%" stop-color="#9D4EDD" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#121218" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="limeGlow" cx="85%" cy="85%" r="50%">
      <stop offset="0%" stop-color="#CCFF00" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#121218" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="screenClip">
      <rect x="64" y="182" width="592" height="876" rx="34"/>
    </clipPath>
    <clipPath id="miniLogoClip">
      <circle cx="110" cy="238" r="20"/>
    </clipPath>
  </defs>

  <rect width="720" height="1280" fill="url(#bgGrad)"/>
  <rect width="720" height="1280" fill="url(#violetGlow)"/>
  <rect width="720" height="1280" fill="url(#limeGlow)"/>

  <!-- Top Broadcast Header -->
  <rect x="44" y="34" width="236" height="36" rx="18" fill="#1B1B24" stroke="#9D4EDD" stroke-width="1.5"/>
  <circle cx="66" cy="52" r="6" fill="#CCFF00"/>
  <text x="82" y="58" font-family="DejaVu Sans" font-size="16" font-weight="700" fill="#CCFF00">${escapeXml(topTag)}</text>

  <rect x="462" y="34" width="214" height="36" rx="18" fill="#232330" stroke="#CCFF00" stroke-opacity="0.45" stroke-width="1.5"/>
  <text x="569" y="58" text-anchor="middle" font-family="DejaVu Sans" font-size="15" font-weight="700" fill="#FFFFFF">${escapeXml(calloutLabel)}</text>

  <text x="360" y="122" text-anchor="middle" font-family="DejaVu Sans" font-size="31" font-weight="800" fill="#FFFFFF">${escapeXml(headline)}</text>
  <line x1="220" y1="142" x2="500" y2="142" stroke="url(#neonBorder)" stroke-width="3" stroke-linecap="round"/>

  <!-- Realistic Mobile Phone Frame -->
  <rect x="52" y="168" width="616" height="904" rx="44" fill="#0B0B10" stroke="url(#neonBorder)" stroke-width="4"/>
  <rect x="304" y="190" width="112" height="12" rx="6" fill="#232330"/>

  <!-- Inside Mobile Screen -->
  <g clip-path="url(#screenClip)">
    <rect x="64" y="182" width="592" height="876" fill="#121218"/>

    <!-- Persistent App Mobile Header -->
    <rect x="64" y="206" width="592" height="64" fill="#171722"/>
    <line x1="64" y1="270" x2="656" y2="270" stroke="#9D4EDD" stroke-opacity="0.35" stroke-width="1.5"/>
    <circle cx="110" cy="238" r="22" fill="#121218" stroke="#CCFF00" stroke-width="2.5"/>
    <image href="${logoDataUri}" x="90" y="218" width="40" height="40" clip-path="url(#miniLogoClip)"/>
    <text x="142" y="235" font-family="DejaVu Sans" font-size="18" font-weight="800" fill="#FFFFFF">UNDERGROUND <tspan fill="#CCFF00">DJ</tspan></text>
    <text x="142" y="255" font-family="DejaVu Sans" font-size="12" fill="#C084FC">COMUNIDAD · PRIMEROS PASOS</text>
    <rect x="478" y="222" width="76" height="30" rx="15" fill="#232330" stroke="#9D4EDD" stroke-width="1.2"/>
    <text x="516" y="242" text-anchor="middle" font-family="DejaVu Sans" font-size="12" font-weight="700" fill="#E9D5FF">GOOGLE</text>
    <rect x="562" y="222" width="76" height="30" rx="15" fill="#CCFF00"/>
    <text x="600" y="242" text-anchor="middle" font-family="DejaVu Sans" font-size="12" font-weight="800" fill="#121218">SUBIR</text>

    ${innerScreenSvg}
  </g>

  <!-- Radio Subtitle Bar -->
  <rect x="44" y="1102" width="632" height="138" rx="22" fill="#1B1B24" stroke="#9D4EDD" stroke-opacity="0.55" stroke-width="2"/>
  <rect x="62" y="1116" width="8" height="110" rx="4" fill="#CCFF00"/>
  ${subtitleLines
    .map(
      (line, idx) =>
        `<text x="86" y="${1146 + idx * 32}" font-family="DejaVu Sans" font-size="21" font-weight="600" fill="#F5F5F7">${escapeXml(line)}</text>`
    )
    .join('\n')}
</svg>`;
}

const SCENES: SceneSpec[] = [
  {
    id: '01_intro',
    tag: 'EN DIRECTO · RADIO CABINA',
    headline: 'UNDERGROUND DJ COMMUNITY',
    subline: '¡Sube el volumen! Llega Underground DJ Community: tu cabina profesional en el móvil para trackear sesiones y pinchar desde cero.',
    highlightButton: 'INTRO OFICIAL',
    narration:
      '¡Muy buenas familia de la música electrónica! Sube el volumen porque estás entrando en Underground DJ Community: tu cabina profesional en el móvil para descubrir los temas de cualquier sesión y dar tus primeros pasos pinchando como un auténtico deejay.',
    defaultDurationSec: 8,
    renderSvg: (introDataUri) => `
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280" viewBox="0 0 720 1280">
  <defs>
    <radialGradient id="introBg" cx="50%" cy="42%" r="60%">
      <stop offset="0%" stop-color="#27193D"/>
      <stop offset="55%" stop-color="#14131D"/>
      <stop offset="100%" stop-color="#0C0C12"/>
    </radialGradient>
    <linearGradient id="accentGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#9D4EDD"/>
      <stop offset="100%" stop-color="#CCFF00"/>
    </linearGradient>
    <clipPath id="heroArtClip">
      <rect x="60" y="210" width="600" height="600" rx="46"/>
    </clipPath>
  </defs>

  <rect width="720" height="1280" fill="url(#introBg)"/>

  <!-- Decorative Radio Frequency Rings -->
  <circle cx="360" cy="510" r="345" fill="none" stroke="#9D4EDD" stroke-opacity="0.25" stroke-width="2" stroke-dasharray="10 12"/>
  <circle cx="360" cy="510" r="325" fill="none" stroke="#CCFF00" stroke-opacity="0.28" stroke-width="2"/>

  <!-- Top ON AIR Badge -->
  <rect x="210" y="72" width="300" height="44" rx="22" fill="#1B1B24" stroke="#CCFF00" stroke-width="2"/>
  <circle cx="242" cy="94" r="7" fill="#CCFF00"/>
  <text x="372" y="101" text-anchor="middle" font-family="DejaVu Sans" font-size="18" font-weight="800" fill="#FFFFFF">ON AIR · PRESENTACIÓN</text>

  <!-- Generated Underground Logo + Sennheiser Headphones Artwork -->
  <rect x="56" y="206" width="608" height="608" rx="50" fill="none" stroke="url(#accentGrad)" stroke-width="5"/>
  <image href="${introDataUri}" x="60" y="210" width="600" height="600" clip-path="url(#heroArtClip)" preserveAspectRatio="xMidYMid slice"/>

  <!-- Brand Lockup -->
  <text x="360" y="892" text-anchor="middle" font-family="DejaVu Sans" font-size="46" font-weight="800" fill="#FFFFFF">UNDERGROUND</text>
  <text x="360" y="948" text-anchor="middle" font-family="DejaVu Sans" font-size="38" font-weight="800" fill="#CCFF00">DJ <tspan fill="#C084FC">COMMUNITY</tspan></text>
  <rect x="190" y="974" width="340" height="5" rx="2.5" fill="url(#accentGrad)"/>
  <text x="360" y="1028" text-anchor="middle" font-family="DejaVu Sans" font-size="22" font-weight="600" fill="#D4D4D8">TUS PRIMEROS PASOS EN CABINA</text>

  <!-- Equalizer Bars -->
  ${Array.from({ length: 24 }, (_, i) => {
    const h = 18 + ((i * 23) % 58);
    const x = 96 + i * 22;
    const fill = i % 2 === 0 ? '#CCFF00' : '#9D4EDD';
    return `<rect x="${x}" y="${1175 - h}" width="12" height="${h}" rx="6" fill="${fill}" fill-opacity="0.85"/>`;
  }).join('\n')}
</svg>`,
  },
  {
    id: '02_trackear',
    tag: 'PASO 1 · TRACKEO PRO',
    headline: 'TRACKEA CUALQUIER SESIÓN',
    subline: 'Pega un enlace de YouTube, SoundCloud o Mixcloud, o sube tu sesión MP3 o WAV de más de 130 MB sin límite.',
    highlightButton: 'SUBIR AUDIO / ENLACE',
    narration:
      '¿Escuchaste un temazo en una sesión y necesitas saber cuál es? Mira la pantalla: arriba tienes dos pestañas. En Enlace de sesión pegas cualquier link de YouTube, SoundCloud, Mixcloud, Instagram o TikTok. Y en Subir audio directo subes tus propias sesiones en MP3 o WAV sin límite de megas, con reconocimiento acústico tipo Shazam que analiza minuto a minuto.',
    defaultDurationSec: 11,
    renderSvg: (_intro, logoDataUri) =>
      phoneShell(
        'PASO 1 · TRACKEO PRO',
        'TRACKEA CUALQUIER SESIÓN',
        'ENLACE O MP3 130MB+',
        'Pega un enlace o pulsa «Subir audio directo» para identificar cada tema con huella acústica.',
        `
        <text x="90" y="318" font-family="DejaVu Sans" font-size="23" font-weight="800" fill="#FFFFFF">DESGLOSA Y MEZCLA</text>
        <text x="90" y="344" font-family="DejaVu Sans" font-size="14" fill="#A1A1AA">YouTube · SoundCloud · Mixcloud · MP3/WAV sin límite</text>

        <!-- Mode Tabs with Highlight Ring -->
        <rect x="86" y="366" width="548" height="58" rx="29" fill="#1B1B24" stroke="#9D4EDD" stroke-width="2"/>
        <rect x="92" y="372" width="260" height="46" rx="23" fill="#232330"/>
        <text x="222" y="401" text-anchor="middle" font-family="DejaVu Sans" font-size="16" font-weight="700" fill="#E4E4E7">Enlace de sesión</text>
        <rect x="358" y="372" width="270" height="46" rx="23" fill="#9D4EDD"/>
        <text x="493" y="401" text-anchor="middle" font-family="DejaVu Sans" font-size="16" font-weight="800" fill="#FFFFFF">Subir audio directo</text>

        <!-- Glowing Spotlight on Upload Tab -->
        <rect x="350" y="364" width="286" height="62" rx="31" fill="none" stroke="#CCFF00" stroke-width="4" stroke-dasharray="10 6"/>

        <!-- URL Input Box -->
        <rect x="86" y="454" width="548" height="68" rx="20" fill="#1B1B24" stroke="#9D4EDD" stroke-opacity="0.55" stroke-width="2"/>
        <text x="110" y="494" font-family="DejaVu Sans" font-size="16" fill="#A1A1AA">https://youtube.com/watch?v=boiler-room-set...</text>
        <rect x="466" y="466" width="156" height="44" rx="22" fill="#CCFF00"/>
        <text x="544" y="494" text-anchor="middle" font-family="DejaVu Sans" font-size="15" font-weight="800" fill="#121218">ANALIZAR</text>

        <!-- Unlimited Audio Upload Dropzone -->
        <rect x="86" y="548" width="548" height="236" rx="24" fill="#1B1B24" stroke="#CCFF00" stroke-width="3" stroke-dasharray="12 8"/>
        <circle cx="360" cy="618" r="34" fill="#9D4EDD" fill-opacity="0.25" stroke="#CCFF00" stroke-width="2.5"/>
        <text x="360" y="627" text-anchor="middle" font-family="DejaVu Sans" font-size="26" font-weight="800" fill="#CCFF00">MP3</text>
        <text x="360" y="684" text-anchor="middle" font-family="DejaVu Sans" font-size="20" font-weight="800" fill="#FFFFFF">SUBE TU SESIÓN SIN LÍMITE DE MB</text>
        <text x="360" y="714" text-anchor="middle" font-family="DejaVu Sans" font-size="15" fill="#C084FC">Escaneo acústico real tipo Shazam (ACRCloud / AudD)</text>
        <rect x="210" y="734" width="300" height="32" rx="16" fill="#232330" stroke="#CCFF00" stroke-opacity="0.5"/>
        <text x="360" y="755" text-anchor="middle" font-family="DejaVu Sans" font-size="13" font-weight="700" fill="#CCFF00">Ejemplo: mi_sesion_club.mp3 (135 MB)</text>

        <!-- Progress Simulation -->
        <rect x="86" y="814" width="548" height="92" rx="18" fill="#1B1B24" stroke="#9D4EDD" stroke-opacity="0.4"/>
        <text x="110" y="846" font-family="DejaVu Sans" font-size="15" font-weight="700" fill="#FFFFFF">Escaneando tramos cada 2 minutos…</text>
        <text x="580" y="846" text-anchor="end" font-family="DejaVu Sans" font-size="16" font-weight="800" fill="#CCFF00">86%</text>
        <rect x="110" y="864" width="500" height="16" rx="8" fill="#232330"/>
        <rect x="110" y="864" width="430" height="16" rx="8" fill="#CCFF00"/>

        <!-- Spotlight Callout Banner -->
        <rect x="108" y="942" width="504" height="72" rx="18" fill="#9D4EDD"/>
        <text x="360" y="974" text-anchor="middle" font-family="DejaVu Sans" font-size="18" font-weight="800" fill="#FFFFFF">PULSA AQUÍ PARA SUBIR O PEGAR ENLACE</text>
        <text x="360" y="998" text-anchor="middle" font-family="DejaVu Sans" font-size="14" fill="#E9D5FF">Detecta artista, título, BPM, escala y enlaces reales</text>
        `,
        logoDataUri
      ),
  },
  {
    id: '03_tracklist_google',
    tag: 'PASO 2 · TRACKLIST Y NUBE',
    headline: 'DESGLOSE + GUARDAR CON GOOGLE',
    subline: 'Guarda tus trackeos con tu cuenta Google y carga cada tema directo al Deck A o Deck B para practicar.',
    highlightButton: 'DECK A / DECK B / GOOGLE',
    narration:
      'En segundos la app te entrega el tracklist completo: minuto exacto, artista, título, BPM y escala musical, además de enlaces directos a Spotify, YouTube y Beatport. Pulsa Guardar con Google para conservar todos tus trackeos en la nube. Y lo mejor: junto a cada canción tienes los botones Deck A y Deck B para mandar esos temas directo a los platos y aprender la mezcla del deejay.',
    defaultDurationSec: 12,
    renderSvg: (_intro, logoDataUri) =>
      phoneShell(
        'PASO 2 · TRACKLIST Y NUBE',
        'DESGLOSE + GUARDAR CON GOOGLE',
        'CARGA A LOS PLATOS',
        'Guarda tu trackeo con Google y pulsa «A» o «B» en cualquier tema para practicar su mezcla.',
        `
        <!-- Save with Google Highlight -->
        <rect x="86" y="294" width="548" height="78" rx="18" fill="#1B1B24" stroke="#CCFF00" stroke-width="3"/>
        <text x="108" y="328" font-family="DejaVu Sans" font-size="17" font-weight="800" fill="#FFFFFF">Sesión Trackeada · 14 temas</text>
        <text x="108" y="352" font-family="DejaVu Sans" font-size="13" fill="#C084FC">Media 128 BPM · Escala 8A (La menor)</text>
        <rect x="424" y="311" width="194" height="44" rx="22" fill="#CCFF00"/>
        <text x="521" y="339" text-anchor="middle" font-family="DejaVu Sans" font-size="14" font-weight="800" fill="#121218">GUARDAR (GOOGLE)</text>

        <!-- Tracklist Rows -->
        ${[
          { time: '00:00', artist: 'Bicep', title: 'Glue (Original Mix)', bpm: '130 BPM', key: '8A · Am', active: 'A' },
          { time: '04:32', artist: 'Fred again..', title: 'Delilah (pull me out)', bpm: '132 BPM', key: '8A · Am', active: 'B' },
          { time: '09:15', artist: 'Peggy Gou', title: 'Starry Night (Edit)', bpm: '128 BPM', key: '9A · Em', active: '' },
          { time: '14:04', artist: 'Disclosure', title: 'Latch (Club Mix)', bpm: '126 BPM', key: '7A · Dm', active: '' },
        ]
          .map((t, idx) => {
            const y = 398 + idx * 124;
            return `
            <rect x="86" y="${y}" width="548" height="108" rx="18" fill="#1B1B24" stroke="${idx < 2 ? '#9D4EDD' : '#2E2E42'}" stroke-width="${idx < 2 ? '2.5' : '1.5'}"/>
            <rect x="102" y="${y + 16}" width="72" height="28" rx="8" fill="#232330"/>
            <text x="138" y="${y + 35}" text-anchor="middle" font-family="DejaVu Sans" font-size="14" font-weight="800" fill="#CCFF00">${t.time}</text>
            <text x="188" y="${y + 36}" font-family="DejaVu Sans" font-size="18" font-weight="800" fill="#FFFFFF">${escapeXml(t.artist)} - ${escapeXml(t.title)}</text>
            <text x="188" y="${y + 62}" font-family="DejaVu Sans" font-size="14" font-weight="700" fill="#C084FC">${t.bpm}   ·   ${t.key}</text>
            <text x="188" y="${y + 88}" font-family="DejaVu Sans" font-size="12" fill="#A1A1AA">Spotify  ·  YouTube  ·  Beatport</text>

            <!-- Deck A & B Buttons -->
            <rect x="498" y="${y + 56}" width="56" height="36" rx="10" fill="${t.active === 'A' ? '#CCFF00' : '#232330'}" stroke="#CCFF00" stroke-width="2"/>
            <text x="526" y="${y + 80}" text-anchor="middle" font-family="DejaVu Sans" font-size="15" font-weight="800" fill="${t.active === 'A' ? '#121218' : '#CCFF00'}">A</text>
            <rect x="564" y="${y + 56}" width="56" height="36" rx="10" fill="${t.active === 'B' ? '#9D4EDD' : '#232330'}" stroke="#C084FC" stroke-width="2"/>
            <text x="592" y="${y + 80}" text-anchor="middle" font-family="DejaVu Sans" font-size="15" font-weight="800" fill="#FFFFFF">B</text>
            `;
          })
          .join('\n')}

        <!-- Spotlight Circle Around Deck A/B buttons -->
        <rect x="488" y="446" width="142" height="184" rx="18" fill="none" stroke="#CCFF00" stroke-width="4" stroke-dasharray="10 6"/>
        <rect x="108" y="930" width="504" height="84" rx="18" fill="#232330" stroke="#CCFF00" stroke-width="2"/>
        <text x="360" y="964" text-anchor="middle" font-family="DejaVu Sans" font-size="17" font-weight="800" fill="#CCFF00">TOCA «A» Y «B» PARA CARGAR LOS TEMAS</text>
        <text x="360" y="992" text-anchor="middle" font-family="DejaVu Sans" font-size="14" fill="#E4E4E7">Y practica exactamente la transición del DJ original</text>
        `,
        logoDataUri
      ),
  },
  {
    id: '04_cabina_platos',
    tag: 'PASO 3 · CABINA UNDERGROUND',
    headline: 'PLATOS TECHNICS O PIONEER',
    subline: 'Elige entre platos de vinilo o Pioneer CDJ-3000. Debajo de cada deck ves siempre el nombre, los BPM y la escala.',
    highlightButton: 'TECHNICS / PIONEER',
    narration:
      'Bienvenido a la Cabina Underground. Todo está a la misma altura como en djay Pro: los dos platos a los lados y el mezclador en el centro. Arriba puedes cambiar con un toque entre Platos Technics de vinilo o Mesa Pioneer último modelo. Y fíjate debajo de cada plato: siempre ves el nombre del tema, sus BPM y su escala musical para no perderte nunca.',
    defaultDurationSec: 12,
    renderSvg: (_intro, logoDataUri) =>
      phoneShell(
        'PASO 3 · CABINA UNDERGROUND',
        'PLATOS TECHNICS O PIONEER',
        'SELECTOR DE CABINA',
        'Cambia entre Vinilo Technics o Pioneer CDJ-3000 y revisa Nombre, BPM y Escala bajo cada deck.',
        `
        <!-- Mode Switch Highlight -->
        <rect x="128" y="290" width="464" height="54" rx="27" fill="#1B1B24" stroke="#CCFF00" stroke-width="3.5"/>
        <rect x="136" y="297" width="224" height="40" rx="20" fill="#CCFF00"/>
        <text x="248" y="323" text-anchor="middle" font-family="DejaVu Sans" font-size="15" font-weight="800" fill="#121218">PLATOS TECHNICS</text>
        <rect x="364" y="297" width="220" height="40" rx="20" fill="#9D4EDD"/>
        <text x="474" y="323" text-anchor="middle" font-family="DejaVu Sans" font-size="15" font-weight="800" fill="#FFFFFF">PIONEER CDJ-3000</text>

        <!-- Dual Platter Deck Layout -->
        <rect x="82" y="370" width="556" height="390" rx="24" fill="#171722" stroke="#9D4EDD" stroke-opacity="0.5" stroke-width="2"/>

        <!-- Deck A Platter -->
        <circle cx="204" cy="516" r="100" fill="#0B0B10" stroke="#CCFF00" stroke-width="4"/>
        <circle cx="204" cy="516" r="76" fill="none" stroke="#2D2D3D" stroke-width="2"/>
        <circle cx="204" cy="516" r="52" fill="none" stroke="#2D2D3D" stroke-width="2"/>
        <circle cx="204" cy="516" r="30" fill="#CCFF00"/>
        <text x="204" y="523" text-anchor="middle" font-family="DejaVu Sans" font-size="20" font-weight="800" fill="#121218">A</text>

        <!-- Center Mixer -->
        <rect x="320" y="396" width="80" height="240" rx="14" fill="#121218" stroke="#2E2E42" stroke-width="1.5"/>
        <circle cx="342" cy="432" r="12" fill="#232330" stroke="#CCFF00" stroke-width="2"/>
        <circle cx="378" cy="432" r="12" fill="#232330" stroke="#C084FC" stroke-width="2"/>
        <circle cx="342" cy="474" r="12" fill="#232330" stroke="#CCFF00" stroke-width="2"/>
        <circle cx="378" cy="474" r="12" fill="#232330" stroke="#C084FC" stroke-width="2"/>
        <rect x="336" y="514" width="12" height="96" rx="6" fill="#232330"/>
        <rect x="336" y="544" width="12" height="66" rx="6" fill="#CCFF00"/>
        <rect x="372" y="514" width="12" height="96" rx="6" fill="#232330"/>
        <rect x="372" y="564" width="12" height="46" rx="6" fill="#9D4EDD"/>

        <!-- Deck B Platter -->
        <circle cx="516" cy="516" r="100" fill="#0B0B10" stroke="#C084FC" stroke-width="4"/>
        <circle cx="516" cy="516" r="76" fill="none" stroke="#2D2D3D" stroke-width="2"/>
        <circle cx="516" cy="516" r="52" fill="none" stroke="#2D2D3D" stroke-width="2"/>
        <circle cx="516" cy="516" r="30" fill="#9D4EDD"/>
        <text x="516" y="523" text-anchor="middle" font-family="DejaVu Sans" font-size="20" font-weight="800" fill="#FFFFFF">B</text>

        <!-- Track Name + BPM + Scale Readout UNDER each deck (Highlighted!) -->
        <rect x="96" y="648" width="246" height="96" rx="16" fill="#121218" stroke="#CCFF00" stroke-width="3"/>
        <text x="112" y="676" font-family="DejaVu Sans" font-size="15" font-weight="800" fill="#FFFFFF">Bicep - Glue</text>
        <text x="112" y="704" font-family="DejaVu Sans" font-size="16" font-weight="800" fill="#CCFF00">130.0 BPM</text>
        <text x="112" y="728" font-family="DejaVu Sans" font-size="13" font-weight="700" fill="#D4D4D8">Escala: Am · La menor (8A)</text>

        <rect x="378" y="648" width="246" height="96" rx="16" fill="#121218" stroke="#C084FC" stroke-width="3"/>
        <text x="394" y="676" font-family="DejaVu Sans" font-size="15" font-weight="800" fill="#FFFFFF">Fred again.. - Delilah</text>
        <text x="394" y="704" font-family="DejaVu Sans" font-size="16" font-weight="800" fill="#C084FC">132.0 BPM</text>
        <text x="394" y="728" font-family="DejaVu Sans" font-size="13" font-weight="700" fill="#D4D4D8">Escala: Am · La menor (8A)</text>

        <!-- Harmonic Compatibility Callout -->
        <rect x="96" y="794" width="528" height="100" rx="20" fill="#1B1B24" stroke="#CCFF00" stroke-opacity="0.65" stroke-width="2"/>
        <text x="360" y="832" text-anchor="middle" font-family="DejaVu Sans" font-size="19" font-weight="800" fill="#CCFF00">MEZCLA ARMÓNICA PERFECTA (8A → 8A)</text>
        <text x="360" y="866" text-anchor="middle" font-family="DejaVu Sans" font-size="15" fill="#E4E4E7">Nombre + BPM + Escala siempre visibles bajo cada plato</text>

        <rect x="130" y="924" width="460" height="78" rx="18" fill="#9D4EDD"/>
        <text x="360" y="960" text-anchor="middle" font-family="DejaVu Sans" font-size="18" font-weight="800" fill="#FFFFFF">TODO EN LA MISMA PANTALLA</text>
        <text x="360" y="986" text-anchor="middle" font-family="DejaVu Sans" font-size="14" fill="#E9D5FF">Sin hacer scroll · Igual que una cabina real</text>
        `,
        logoDataUri
      ),
  },
  {
    id: '05_play_sync_cue',
    tag: 'PASO 4 · TU PRIMERA MEZCLA',
    headline: 'BOTONES PLAY, SYNC Y CUE',
    subline: 'Si nunca has pinchado: dale a PLAY en Deck A y pulsa SYNC en Deck B para igualar los BPM automáticamente.',
    highlightButton: 'PLAY · SYNC · CUE',
    narration:
      '¿Nunca has pinchado antes? Tranquilo, te lo pongo facilísimo. Paso uno: pulsa el botón verde PLAY en el Deck A para que suene tu primer tema. Paso dos: pulsa el botón SYNC en el Deck B. Al instante la cabina iguala los BPM de las dos canciones para que los bombos vayan clavados al mismo ritmo. Y con el botón CUE vuelves siempre al punto exacto de salida.',
    defaultDurationSec: 12,
    renderSvg: (_intro, logoDataUri) =>
      phoneShell(
        'PASO 4 · TU PRIMERA MEZCLA',
        'BOTONES PLAY, SYNC Y CUE',
        'IGUALA EL RITMO',
        '1) PLAY en Deck A  ·  2) Pulsa SYNC en Deck B para clavar los BPM automáticamente.',
        `
        <!-- Deck A Controls Card -->
        <rect x="86" y="302" width="548" height="202" rx="22" fill="#1B1B24" stroke="#CCFF00" stroke-width="2.5"/>
        <text x="112" y="340" font-family="DejaVu Sans" font-size="18" font-weight="800" fill="#CCFF00">1. DECK A — SONANDO EN PISTA</text>
        <text x="112" y="366" font-family="DejaVu Sans" font-size="15" fill="#FFFFFF">Bicep - Glue · 130.0 BPM · Am</text>

        <!-- Big PLAY Button Highlighted -->
        <rect x="112" y="392" width="154" height="82" rx="18" fill="#CCFF00"/>
        <text x="189" y="442" text-anchor="middle" font-family="DejaVu Sans" font-size="26" font-weight="800" fill="#121218">▶ PLAY</text>
        <rect x="104" y="384" width="170" height="98" rx="22" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-dasharray="9 6"/>

        <rect x="292" y="400" width="126" height="66" rx="16" fill="#232330" stroke="#9D4EDD" stroke-width="2"/>
        <text x="355" y="440" text-anchor="middle" font-family="DejaVu Sans" font-size="20" font-weight="800" fill="#E9D5FF">CUE</text>

        <rect x="434" y="400" width="174" height="66" rx="16" fill="#121218" stroke="#CCFF00" stroke-opacity="0.4"/>
        <text x="521" y="430" text-anchor="middle" font-family="DejaVu Sans" font-size="14" fill="#A1A1AA">PITCH TEMPO</text>
        <text x="521" y="454" text-anchor="middle" font-family="DejaVu Sans" font-size="18" font-weight="800" fill="#CCFF00">130.0 BPM</text>

        <!-- Deck B Controls Card with SYNC Spotlight -->
        <rect x="86" y="534" width="548" height="226" rx="22" fill="#1B1B24" stroke="#9D4EDD" stroke-width="3"/>
        <text x="112" y="572" font-family="DejaVu Sans" font-size="18" font-weight="800" fill="#C084FC">2. DECK B — LISTO PARA ENTRAR</text>
        <text x="112" y="598" font-family="DejaVu Sans" font-size="15" fill="#FFFFFF">Fred again.. - Delilah · Sincronizado a 130.0 BPM</text>

        <!-- Big SYNC Button Spotlight -->
        <rect x="112" y="628" width="196" height="96" rx="20" fill="#CCFF00"/>
        <text x="210" y="672" text-anchor="middle" font-family="DejaVu Sans" font-size="28" font-weight="800" fill="#121218">SYNC</text>
        <text x="210" y="704" text-anchor="middle" font-family="DejaVu Sans" font-size="14" font-weight="800" fill="#121218">BPM CLAVADO</text>
        <rect x="102" y="618" width="216" height="116" rx="26" fill="none" stroke="#9D4EDD" stroke-width="5" stroke-dasharray="10 6"/>

        <rect x="334" y="636" width="132" height="80" rx="16" fill="#9D4EDD"/>
        <text x="400" y="684" text-anchor="middle" font-family="DejaVu Sans" font-size="22" font-weight="800" fill="#FFFFFF">CUE</text>

        <rect x="480" y="636" width="130" height="80" rx="16" fill="#232330" stroke="#C084FC" stroke-width="2"/>
        <text x="545" y="684" text-anchor="middle" font-family="DejaVu Sans" font-size="20" font-weight="800" fill="#FFFFFF">LOOP 4</text>

        <!-- Beginner Explanation Box -->
        <rect x="86" y="792" width="548" height="214" rx="22" fill="#171722" stroke="#CCFF00" stroke-opacity="0.45" stroke-width="2"/>
        <text x="360" y="836" text-anchor="middle" font-family="DejaVu Sans" font-size="20" font-weight="800" fill="#CCFF00">¿QUÉ HACE EL BOTÓN SYNC?</text>
        <text x="360" y="874" text-anchor="middle" font-family="DejaVu Sans" font-size="17" fill="#FFFFFF">Iguala automáticamente la velocidad de los</text>
        <text x="360" y="904" text-anchor="middle" font-family="DejaVu Sans" font-size="17" fill="#FFFFFF">dos discos para que nunca se descuadren.</text>
        <rect x="150" y="932" width="420" height="48" rx="24" fill="#9D4EDD"/>
        <text x="360" y="962" text-anchor="middle" font-family="DejaVu Sans" font-size="16" font-weight="800" fill="#FFFFFF">ASÍ PUEDES MEZCLAR DESDE EL DÍA UNO</text>
        `,
        logoDataUri
      ),
  },
  {
    id: '06_marca_soltar',
    tag: 'PASO 5 · MODO PROFESOR',
    headline: 'LA MARCA «SOLTAR» PERFECTA',
    subline: 'La cabina marca sobre la onda el segundo exacto donde debes pulsar PLAY en el Deck B para clavar la mezcla.',
    highlightButton: 'MARCA SOLTAR',
    narration:
      'Y aquí viene la magia de Underground DJ Community para aprender a mezclar. Sobre la forma de onda del tema que está sonando verás una línea luminosa verde con la etiqueta SOLTAR. Además el asistente Mix Coach te hace la cuenta atrás. En cuanto el cabezal llega a la marca SOLTAR, pulsas PLAY en el Deck B… ¡y boom! Las dos canciones entran a frase perfecta.',
    defaultDurationSec: 12,
    renderSvg: (_intro, logoDataUri) =>
      phoneShell(
        'PASO 5 · MODO PROFESOR',
        'LA MARCA «SOLTAR» PERFECTA',
        'GUÍA MIX COACH',
        'Sigue la barra de onda: cuando llegue a la marca verde «SOLTAR», lanza el Deck B.',
        `
        <!-- Mix Coach Live Step Banner -->
        <rect x="86" y="298" width="548" height="128" rx="22" fill="#241738" stroke="#CCFF00" stroke-width="3"/>
        <rect x="108" y="316" width="166" height="30" rx="15" fill="#CCFF00"/>
        <text x="191" y="336" text-anchor="middle" font-family="DejaVu Sans" font-size="13" font-weight="800" fill="#121218">COACH EN DIRECTO</text>
        <text x="108" y="378" font-family="DejaVu Sans" font-size="22" font-weight="800" fill="#FFFFFF">¡AHORA! PULSA PLAY EN DECK B</text>
        <text x="108" y="408" font-family="DejaVu Sans" font-size="15" fill="#E9D5FF">Frase exacta detectada · Compás 64 · Mezcla al 100%</text>

        <!-- Waveform with SOLTAR Marker -->
        <rect x="86" y="454" width="548" height="236" rx="22" fill="#0F0F16" stroke="#9D4EDD" stroke-width="2"/>
        <text x="110" y="488" font-family="DejaVu Sans" font-size="14" font-weight="700" fill="#A1A1AA">ONDA DECK A — Bicep · Glue</text>

        <!-- Waveform bars -->
        ${Array.from({ length: 34 }, (_, i) => {
          const x = 108 + i * 15;
          const h = 24 + ((i * 29 + 11) % 72);
          const color = i < 20 ? '#CCFF00' : '#9D4EDD';
          return `<rect x="${x}" y="${580 - h / 2}" width="9" height="${h}" rx="4" fill="${color}" fill-opacity="${i < 20 ? '0.95' : '0.65'}"/>`;
        }).join('\n')}

        <!-- Vertical SOLTAR Marker Line & Big Badge -->
        <line x1="408" y1="498" x2="408" y2="668" stroke="#CCFF00" stroke-width="5"/>
        <rect x="336" y="492" width="144" height="42" rx="21" fill="#CCFF00"/>
        <text x="408" y="519" text-anchor="middle" font-family="DejaVu Sans" font-size="19" font-weight="800" fill="#121218">▼ SOLTAR</text>
        <circle cx="408" cy="580" r="34" fill="none" stroke="#CCFF00" stroke-width="4" stroke-dasharray="8 5"/>

        <!-- Action Prompt Button -->
        <rect x="128" y="724" width="464" height="106" rx="24" fill="#9D4EDD" stroke="#CCFF00" stroke-width="4"/>
        <text x="360" y="772" text-anchor="middle" font-family="DejaVu Sans" font-size="28" font-weight="800" fill="#FFFFFF">▶ LANZAR DECK B AQUÍ</text>
        <text x="360" y="806" text-anchor="middle" font-family="DejaVu Sans" font-size="16" font-weight="700" fill="#CCFF00">PUNTUACIÓN DE TIMING: ¡CLAVADA 98%!</text>

        <!-- Step Summary -->
        <rect x="86" y="862" width="548" height="156" rx="20" fill="#1B1B24" stroke="#9D4EDD" stroke-opacity="0.4"/>
        <text x="112" y="900" font-family="DejaVu Sans" font-size="17" font-weight="800" fill="#CCFF00">PRACTICA LAS VECES QUE QUIERAS:</text>
        <text x="112" y="934" font-family="DejaVu Sans" font-size="15" fill="#E4E4E7">• Botón «Probar mezcla»: salta 15s antes del punto SOLTAR</text>
        <text x="112" y="964" font-family="DejaVu Sans" font-size="15" fill="#E4E4E7">• Sin miedo a equivocarte: vuelve a pulsar y repite</text>
        <text x="112" y="994" font-family="DejaVu Sans" font-size="15" fill="#E4E4E7">• Aprende el oído y el tempo real del club</text>
        `,
        logoDataUri
      ),
  },
  {
    id: '07_crossfader_horizontal',
    tag: 'PASO 6 · MEZCLA Y MÓVIL',
    headline: 'CROSSFADER, EQ LOW Y HORIZONTAL',
    subline: 'Cambia los graves con el botón LOW, desliza el Crossfader al centro y gira la cabina a pantalla horizontal.',
    highlightButton: 'CROSSFADER + HORIZONTAL',
    narration:
      'Para que tu mezcla suene limpia como en una discoteca, usa el mando LOW de graves: baja los graves del tema que entra y haz el cambio suave en el golpe. Luego desliza el Crossfader del centro hacia el Deck B hasta completar la transición. ¿Estás en iPhone o Android? Pulsa Cabina Horizontal arriba y disfruta la mesa completa a lo ancho de tu pantalla.',
    defaultDurationSec: 12,
    renderSvg: (_intro, logoDataUri) =>
      phoneShell(
        'PASO 6 · MEZCLA Y MÓVIL',
        'CROSSFADER, EQ LOW Y HORIZONTAL',
        'BASS SWAP + PANTALLA',
        'Haz el cambio de graves en EQ LOW, desliza el Crossfader y abre Cabina Horizontal en móvil.',
        `
        <!-- EQ Low Bass Swap Section -->
        <rect x="86" y="298" width="548" height="220" rx="22" fill="#1B1B24" stroke="#9D4EDD" stroke-width="2.5"/>
        <text x="112" y="334" font-family="DejaVu Sans" font-size="18" font-weight="800" fill="#C084FC">1. INTERCAMBIO DE GRAVES (EQ LOW)</text>

        <circle cx="218" cy="422" r="48" fill="#121218" stroke="#CCFF00" stroke-width="5"/>
        <line x1="218" y1="422" x2="188" y2="394" stroke="#CCFF00" stroke-width="5" stroke-linecap="round"/>
        <text x="218" y="494" text-anchor="middle" font-family="DejaVu Sans" font-size="15" font-weight="800" fill="#CCFF00">LOW A (BAJAR)</text>

        <text x="360" y="432" text-anchor="middle" font-family="DejaVu Sans" font-size="30" font-weight="800" fill="#FFFFFF">⇄</text>

        <circle cx="502" cy="422" r="48" fill="#121218" stroke="#C084FC" stroke-width="5"/>
        <line x1="502" y1="422" x2="532" y2="394" stroke="#C084FC" stroke-width="5" stroke-linecap="round"/>
        <text x="502" y="494" text-anchor="middle" font-family="DejaVu Sans" font-size="15" font-weight="800" fill="#C084FC">LOW B (SUBIR)</text>

        <!-- Crossfader Section -->
        <rect x="86" y="544" width="548" height="176" rx="22" fill="#1B1B24" stroke="#CCFF00" stroke-width="3"/>
        <text x="112" y="582" font-family="DejaVu Sans" font-size="18" font-weight="800" fill="#CCFF00">2. CROSSFADER CENTRAL (A ➔ B)</text>
        <text x="118" y="646" font-family="DejaVu Sans" font-size="22" font-weight="800" fill="#CCFF00">A</text>
        <rect x="156" y="628" width="408" height="20" rx="10" fill="#0B0B10" stroke="#9D4EDD" stroke-width="1.5"/>
        <rect x="336" y="604" width="48" height="68" rx="12" fill="#CCFF00" stroke="#121218" stroke-width="3"/>
        <line x1="360" y1="616" x2="360" y2="660" stroke="#121218" stroke-width="4"/>
        <text x="602" y="646" text-anchor="end" font-family="DejaVu Sans" font-size="22" font-weight="800" fill="#C084FC">B</text>
        <text x="360" y="698" text-anchor="middle" font-family="DejaVu Sans" font-size="14" fill="#D4D4D8">En el centro suenan ambos temas · Desliza a B para cerrar</text>

        <!-- Horizontal Mode Button Highlight -->
        <rect x="86" y="746" width="548" height="266" rx="22" fill="#171722" stroke="#C084FC" stroke-width="2.5"/>
        <rect x="136" y="778" width="448" height="68" rx="34" fill="#9D4EDD" stroke="#CCFF00" stroke-width="3.5"/>
        <text x="360" y="820" text-anchor="middle" font-family="DejaVu Sans" font-size="21" font-weight="800" fill="#FFFFFF">⛶ ABRIR CABINA HORIZONTAL</text>
        <text x="360" y="886" text-anchor="middle" font-family="DejaVu Sans" font-size="17" font-weight="700" fill="#CCFF00">DISEÑADA PARA IPHONE Y ANDROID</text>
        <text x="360" y="920" text-anchor="middle" font-family="DejaVu Sans" font-size="15" fill="#E4E4E7">Gira tu móvil en apaisado y pincha con los</text>
        <text x="360" y="948" text-anchor="middle" font-family="DejaVu Sans" font-size="15" fill="#E4E4E7">platos a pantalla completa como un profesional.</text>
        `,
        logoDataUri
      ),
  },
  {
    id: '08_cierre',
    tag: 'COMUNIDAD UNDERGROUND',
    headline: 'INSTALA, REGÍSTRATE Y PINCHA',
    subline: 'Entra con Google para guardar tus sesiones, instala la app en tu móvil y forma parte de Underground DJ Community.',
    highlightButton: '¡NOS VEMOS EN CABINA!',
    narration:
      'Así de fácil es empezar hoy mismo. Instala la app en tu pantalla de inicio con el icono de Underground, regístrate con Google para guardar todos tus trackeos en la nube y descárgate la guía en PDF siempre que quieras repasar. ¡Sube tus cascos, dale al play y nos vemos en cabina en Underground DJ Community!',
    defaultDurationSec: 10,
    renderSvg: (introDataUri) => `
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280" viewBox="0 0 720 1280">
  <defs>
    <radialGradient id="outroBg" cx="50%" cy="38%" r="60%">
      <stop offset="0%" stop-color="#281840"/>
      <stop offset="60%" stop-color="#14131E"/>
      <stop offset="100%" stop-color="#0C0C12"/>
    </radialGradient>
    <clipPath id="outroClip">
      <rect x="150" y="130" width="420" height="420" rx="44"/>
    </clipPath>
  </defs>
  <rect width="720" height="1280" fill="url(#outroBg)"/>

  <rect x="144" y="124" width="432" height="432" rx="48" fill="none" stroke="#CCFF00" stroke-width="4"/>
  <image href="${introDataUri}" x="150" y="130" width="420" height="420" clip-path="url(#outroClip)" preserveAspectRatio="xMidYMid slice"/>

  <text x="360" y="636" text-anchor="middle" font-family="DejaVu Sans" font-size="40" font-weight="800" fill="#FFFFFF">UNDERGROUND <tspan fill="#CCFF00">DJ</tspan></text>
  <text x="360" y="684" text-anchor="middle" font-family="DejaVu Sans" font-size="30" font-weight="800" fill="#C084FC">COMMUNITY</text>

  <!-- 3 Final Action Cards -->
  <rect x="74" y="736" width="572" height="84" rx="22" fill="#1B1B24" stroke="#CCFF00" stroke-width="2.5"/>
  <text x="360" y="772" text-anchor="middle" font-family="DejaVu Sans" font-size="20" font-weight="800" fill="#CCFF00">1. ENTRA CON GOOGLE</text>
  <text x="360" y="802" text-anchor="middle" font-family="DejaVu Sans" font-size="15" fill="#E4E4E7">Guarda todos tus trackeos en la nube para siempre</text>

  <rect x="74" y="842" width="572" height="84" rx="22" fill="#1B1B24" stroke="#9D4EDD" stroke-width="2.5"/>
  <text x="360" y="878" text-anchor="middle" font-family="DejaVu Sans" font-size="20" font-weight="800" fill="#C084FC">2. INSTALA LA APP EN TU MÓVIL</text>
  <text x="360" y="908" text-anchor="middle" font-family="DejaVu Sans" font-size="15" fill="#E4E4E7">iPhone y Android · Icono oficial Underground</text>

  <rect x="74" y="948" width="572" height="84" rx="22" fill="#1B1B24" stroke="#CCFF00" stroke-opacity="0.6" stroke-width="2"/>
  <text x="360" y="984" text-anchor="middle" font-family="DejaVu Sans" font-size="20" font-weight="800" fill="#FFFFFF">3. DESCARGA LA GUÍA PDF</text>
  <text x="360" y="1014" text-anchor="middle" font-family="DejaVu Sans" font-size="15" fill="#E4E4E7">Todos los botones y trucos de mezcla siempre a mano</text>

  <rect x="140" y="1088" width="440" height="72" rx="36" fill="#CCFF00"/>
  <text x="360" y="1132" text-anchor="middle" font-family="DejaVu Sans" font-size="24" font-weight="800" fill="#121218">¡NOS VEMOS EN CABINA!</text>
</svg>`,
  },
];

function generateClubGrooveWav(durationSec: number, outPath: string) {
  const sampleRate = 24000;
  const totalSamples = Math.ceil(durationSec * sampleRate);
  const pcm = Buffer.alloc(totalSamples * 2);
  const bpm = 126;
  const beatDur = 60 / bpm;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatPos = (t % beatDur) / beatDur;
    const barPos = (t % (beatDur * 4)) / (beatDur * 4);

    // Warm punchy deep-house kick on every beat
    const kickEnv = Math.exp(-beatPos * 14);
    const kickFreq = 48 + 95 * Math.exp(-beatPos * 26);
    const kick = Math.sin(2 * Math.PI * kickFreq * beatPos * beatDur) * kickEnv * 0.32;

    // Offbeat soft hi-hat shimmer
    const offPos = ((t + beatDur * 0.5) % beatDur) / beatDur;
    const hatEnv = Math.exp(-offPos * 35);
    const hatNoise = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const hat = hatNoise * hatEnv * 0.045;

    // Deep underground Am7 chord pad (A2, C3, E3, G3)
    const padEnv = 0.75 + 0.25 * Math.sin(2 * Math.PI * barPos);
    const chord =
      (Math.sin(2 * Math.PI * 110 * t) * 0.35 +
        Math.sin(2 * Math.PI * 130.81 * t) * 0.25 +
        Math.sin(2 * Math.PI * 164.81 * t) * 0.22 +
        Math.sin(2 * Math.PI * 196.0 * t) * 0.18) *
      padEnv *
      0.11;

    // Subtle fade in/out
    const fadeIn = Math.min(1, t / 1.5);
    const fadeOut = Math.min(1, Math.max(0, (durationSec - t) / 2.0));
    const sample = (kick + hat + chord) * fadeIn * fadeOut;
    const s16 = Math.max(-32767, Math.min(32767, Math.round(sample * 32767)));
    pcm.writeInt16LE(s16, i * 2);
  }

  // Write RIFF WAV header
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);

  fs.writeFileSync(outPath, Buffer.concat([header, pcm]));
}

async function fetchRadioVoiceWav(text: string, outPath: string): Promise<number | null> {
  try {
    const res = await fetch('http://127.0.0.1:3000/api/tutorial-voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        voiceName: 'Fenrir',
        style:
          'Charismatic Spanish FM electronic music radio DJ announcer, warm energetic broadcast voice, crisp pacing, exciting club intro tone',
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      console.warn(`TTS HTTP ${res.status}: ${errText.slice(0, 180)}`);
      return null;
    }
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    if (buf.length < 1000) return null;
    fs.writeFileSync(outPath, buf);

    // Compute duration from WAV header (bytes 28-32 = byteRate, 40-44 = dataSize)
    const byteRate = buf.readUInt32LE(28) || 48000;
    const dataSize = Math.max(0, buf.length - 44);
    const dur = dataSize / byteRate;
    return Number.isFinite(dur) && dur > 1 ? dur : null;
  } catch (err) {
    console.warn('TTS request failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

function buildPdfGuide(): Promise<void> {
  return new Promise((resolve, reject) => {
    const outPdf = path.join(OUT_DIR, 'underground-dj-guia.pdf');
    const doc = new PDFDocument({
      size: 'A4',
      margin: 44,
      info: {
        Title: 'Underground DJ Community — Guía Oficial de Cabina y Trackeo',
        Author: 'Underground DJ Community',
        Subject: 'Manual completo paso a paso para trackear sesiones DJ y aprender a pinchar desde cero',
      },
    });
    const stream = fs.createWriteStream(outPdf);
    doc.pipe(stream);

    const BG = '#121218';
    const SURFACE = '#1B1B24';
    const VIOLET = '#9D4EDD';
    const VIOLET_LIGHT = '#C084FC';
    const LIME = '#CCFF00';
    const TEXT = '#F4F4F5';
    const MUTED = '#B4B4C2';

    const paintPageBg = () => {
      doc.rect(0, 0, doc.page.width, doc.page.height).fill(BG);
      doc.rect(0, 0, doc.page.width, 6).fill(LIME);
      doc.rect(0, 6, doc.page.width, 3).fill(VIOLET);
    };

    const pageFooter = (pageNum: number) => {
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor(MUTED)
        .text(
          `UNDERGROUND DJ COMMUNITY · Tus primeros pasos en cabina   |   Página ${pageNum} de 4`,
          44,
          doc.page.height - 32,
          { width: doc.page.width - 88, align: 'center' }
        );
    };

    // === PAGE 1: COVER ===
    paintPageBg();
    doc
      .roundedRect(156, 48, 284, 28, 14)
      .fillAndStroke(SURFACE, LIME);
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(LIME)
      .text('GUÍA OFICIAL INTERACTIVA · EDICIÓN CLUB', 156, 57, {
        width: 284,
        align: 'center',
      });

    if (fs.existsSync(INTRO_IMAGE_PATH)) {
      doc
        .roundedRect(142, 96, 312, 312, 24)
        .lineWidth(3)
        .strokeColor(VIOLET)
        .stroke();
      doc.image(INTRO_IMAGE_PATH, 148, 102, { width: 300, height: 300 });
    }

    doc
      .font('Helvetica-Bold')
      .fontSize(34)
      .fillColor(TEXT)
      .text('UNDERGROUND DJ', 44, 434, { align: 'center', width: doc.page.width - 88 });
    doc
      .font('Helvetica-Bold')
      .fontSize(26)
      .fillColor(LIME)
      .text('COMMUNITY', 44, 474, { align: 'center', width: doc.page.width - 88 });
    doc
      .font('Helvetica')
      .fontSize(13)
      .fillColor(VIOLET_LIGHT)
      .text('Trackea cualquier sesión DJ y aprende a pinchar paso a paso desde cero', 44, 512, {
        align: 'center',
        width: doc.page.width - 88,
      });

    const highlights = [
      '1. Trackeo por enlace (YouTube, SoundCloud, Mixcloud, Instagram y TikTok) o subiendo sesiones MP3/WAV sin límite de megas.',
      '2. Reconocimiento acústico tipo Shazam (ACRCloud / AudD) con enlaces directos a Spotify, YouTube y Beatport.',
      '3. Cabina DJ dual estilo djay PRO: elige entre platos Technics SL-1210 o Pioneer CDJ-3000/DJM-A9.',
      '4. Asistente Mix Coach con marca luminosa SOLTAR para aprender tu primera mezcla sin experiencia previa.',
      '5. Cuenta Google para guardar tus trackeos en la nube + Cabina Horizontal para iPhone y Android.',
    ];

    doc.roundedRect(44, 558, doc.page.width - 88, 224, 14).fillAndStroke(SURFACE, VIOLET);
    doc
      .font('Helvetica-Bold')
      .fontSize(12)
      .fillColor(LIME)
      .text('QUÉ PUEDES HACER CON ESTA APP', 64, 574);

    let yPos = 598;
    for (const h of highlights) {
      doc.font('Helvetica').fontSize(10.5).fillColor(TEXT).text(h, 64, yPos, {
        width: doc.page.width - 128,
        lineGap: 3,
      });
      yPos += 34;
    }
    pageFooter(1);

    // === PAGE 2: TRACKEO DE SESIONES ===
    doc.addPage();
    paintPageBg();
    doc
      .font('Helvetica-Bold')
      .fontSize(22)
      .fillColor(LIME)
      .text('1. CÓMO TRACKEAR CUALQUIER SESIÓN', 44, 46);
    doc
      .font('Helvetica')
      .fontSize(11)
      .fillColor(MUTED)
      .text(
        'Descubre exactamente qué canciones pincha un DJ minuto a minuto y prepara tus propios sets.',
        44,
        76
      );

    const trackBlocks = [
      {
        title: 'A) Pegar un enlace de sesión (Pestaña «Enlace de sesión»)',
        body: 'Copia la URL de cualquier set de YouTube, SoundCloud, Mixcloud, Instagram, TikTok o 1001Tracklists y pégala en el buscador principal. Si el vídeo tiene capítulos oficiales o tracklist en la descripción, la app los extrae al instante y los enriquece con BPM reales, clave Camelot, escala musical y notas técnicas de mezcla.',
      },
      {
        title: 'B) Subir sesiones propias sin límite de megas (Pestaña «Subir audio directo»)',
        body: '¿Tienes una sesión grabada de 130 MB, 200 MB o 2 horas en MP3, WAV, M4A o FLAC? Sube el archivo directamente: el motor inteligente divide el audio en fragmentos seguros de menos de 480 KB sin bloquear el navegador ni superar límites de servidor, analizando cada ~2 minutos de sesión.',
      },
      {
        title: 'C) Reconocimiento acústico real tipo Shazam (ACRCloud / AudD)',
        body: 'Al conectar ACRCloud o AudD en tu despliegue de Vercel, cada fragmento de audio se compara por huella acústica contra millones de referencias discográficas reales, devolviendo artista, título exacto, sello, año y enlaces directos para escuchar o comprar el tema en Spotify, YouTube y Beatport.',
      },
      {
        title: 'D) Pasar el Tracklist a la Cabina y Exportar',
        body: 'Cada canción detectada incluye los botones «A» y «B» para cargarla de inmediato en el Deck A o el Deck B de la cabina, además de botones para añadirla a «Mi Crate» y exportar toda la sesión en formato .CUE (Rekordbox / Serato / Traktor) o texto plano.',
      },
    ];

    let y2 = 112;
    for (const block of trackBlocks) {
      doc.roundedRect(44, y2, doc.page.width - 88, 146, 12).fillAndStroke(SURFACE, VIOLET);
      doc.font('Helvetica-Bold').fontSize(12.5).fillColor(LIME).text(block.title, 62, y2 + 16, {
        width: doc.page.width - 124,
      });
      doc.font('Helvetica').fontSize(10.5).fillColor(TEXT).text(block.body, 62, y2 + 42, {
        width: doc.page.width - 124,
        lineGap: 4,
      });
      y2 += 164;
    }
    pageFooter(2);

    // === PAGE 3: CÓMO PINCHAR DESDE CERO ===
    doc.addPage();
    paintPageBg();
    doc
      .font('Helvetica-Bold')
      .fontSize(22)
      .fillColor(LIME)
      .text('2. CÓMO PINCHAR DESDE CERO EN CABINA', 44, 46);
    doc
      .font('Helvetica')
      .fontSize(11)
      .fillColor(MUTED)
      .text(
        'Guía para principiantes absolutos: sigue estos 6 pasos y clavarás tu primera mezcla.',
        44,
        76
      );

    const steps = [
      [
        'PASO 1 · Elige tu Cabina (Technics o Pioneer)',
        'Arriba de la cabina puedes alternar entre Platos de Vinilo Technics SL-1210 o reproductores Pioneer CDJ-3000 con mesa DJM-A9. Todo queda a la misma altura para controlar ambos discos y el volumen central en una sola pantalla.',
      ],
      [
        'PASO 2 · Carga dos temas y mira Nombre, BPM y Escala',
        'Desde el Tracklist pulsa «A» en un tema y «B» en el siguiente. Justo debajo de cada plato verás siempre el nombre del track, los BPM exactos y su escala musical (ej. 8A · La menor) para comprobar si combinan armónicamente.',
      ],
      [
        'PASO 3 · Pulsa PLAY en Deck A y SYNC en Deck B',
        'Dale a PLAY en el Deck A para que suene la canción principal. Después pulsa el botón SYNC en el Deck B: la cabina igualará automáticamente la velocidad (BPM) de ambos temas para que los bombos vayan sincronizados.',
      ],
      [
        'PASO 4 · Sigue la marca «SOLTAR» del Mix Coach',
        'Mira la forma de onda superior: verás una marca luminosa verde etiquetada «SOLTAR». También puedes pulsar «Probar mezcla» para saltar 15 segundos antes. En cuanto el cursor llegue a SOLTAR, pulsa PLAY en el Deck B.',
      ],
      [
        'PASO 5 · Intercambio de Graves (EQ LOW / Bass Swap)',
        'Antes de subir el Deck B, gira su potenciómetro LOW un poco hacia la izquierda para que no choquen dos bombos a la vez. Cuando lleves 8 o 16 tiempos juntos, sube el LOW del Deck B mientras bajas el LOW del Deck A.',
      ],
      [
        'PASO 6 · Desliza el Crossfader central y cierra la mezcla',
        'Mueve el deslizador central (Crossfader) suavemente del lado A hacia el centro (donde suenan ambos temas) y finalmente hacia el lado B cuando termine el Deck A. ¡Acabas de hacer tu primera mezcla limpia!',
      ],
    ];

    let y3 = 108;
    for (const [heading, desc] of steps) {
      doc.roundedRect(44, y3, doc.page.width - 88, 102, 10).fillAndStroke(SURFACE, '#2E2E42');
      doc.rect(44, y3, 5, 102).fill(LIME);
      doc.font('Helvetica-Bold').fontSize(11.5).fillColor(VIOLET_LIGHT).text(heading, 62, y3 + 12, {
        width: doc.page.width - 122,
      });
      doc.font('Helvetica').fontSize(10).fillColor(TEXT).text(desc, 62, y3 + 32, {
        width: doc.page.width - 122,
        lineGap: 3,
      });
      y3 += 114;
    }
    pageFooter(3);

    // === PAGE 4: GOOGLE CLOUD + HORIZONTAL + PWA ===
    doc.addPage();
    paintPageBg();
    doc
      .font('Helvetica-Bold')
      .fontSize(22)
      .fillColor(LIME)
      .text('3. CUENTA GOOGLE, MÓVIL Y CABINA HORIZONTAL', 44, 46);

    const finalBlocks = [
      {
        title: 'Registro con Google y Trackeos en la Nube',
        body: 'Pulsa «Entrar con Google» o «Guardar trackeo» para vincular tu cuenta. Todas las sesiones que trackees quedarán guardadas de forma segura en tu perfil personal, listas para reabrirse desde cualquier móvil, tablet u ordenador y cargarse en la cabina con un solo clic.',
      },
      {
        title: 'Modo Cabina Horizontal en iPhone y Android',
        body: 'Al pulsar el botón «Cabina Horizontal» en la barra superior, la consola se expande a pantalla completa en formato panorámico. Si tu móvil tiene bloqueado el giro automático, la app ofrece rotación asistida para que manejes los dos platos, los faders y el crossfader cómodamente con los dos pulgares.',
      },
      {
        title: 'Instalar como App Nativa (Icono Underground)',
        body: 'En Android (Chrome): pulsa el botón «Instalar App» de la barra superior o el menú del navegador -> «Instalar aplicación». En iPhone (Safari): pulsa el icono Compartir (cuadrado con flecha hacia arriba) y selecciona «Añadir a pantalla de inicio». Tendrás el acceso directo con el logo de Underground.',
      },
      {
        title: 'Consejos rápidos para sonar mejor cada día',
        body: '• Empieza mezclando temas con menos de 4 BPM de diferencia y escalas compatibles (misma letra/número Camelot o adyacentes).\n• Usa el botón LOOP (4 u 8 beats) para alargar una intro si necesitas más tiempo para encajar la mezcla.\n• Guarda tus hallazgos favoritos en «Mi Crate» y construye tu primera sesión completa.',
      },
    ];

    let y4 = 96;
    for (const b of finalBlocks) {
      doc.roundedRect(44, y4, doc.page.width - 88, 152, 12).fillAndStroke(SURFACE, VIOLET);
      doc.font('Helvetica-Bold').fontSize(12.5).fillColor(LIME).text(b.title, 62, y4 + 16, {
        width: doc.page.width - 124,
      });
      doc.font('Helvetica').fontSize(10.5).fillColor(TEXT).text(b.body, 62, y4 + 42, {
        width: doc.page.width - 124,
        lineGap: 4,
      });
      y4 += 168;
    }

    pageFooter(4);
    doc.end();
    stream.on('finish', resolve);
    stream.on('error', reject);
  });
}

async function main() {
  console.log('1) Generating official PDF guide...');
  await buildPdfGuide();
  console.log('   -> Saved public/downloads/underground-dj-guia.pdf');

  console.log('2) Rendering 9:16 mobile tutorial frames + radio voiceover...');
  const introDataUri = `data:image/jpeg;base64,${fs.readFileSync(INTRO_IMAGE_PATH).toString('base64')}`;
  const logoDataUri = `data:image/jpeg;base64,${fs.readFileSync(LOGO_IMAGE_PATH).toString('base64')}`;

  const clipPaths: string[] = [];
  let totalDur = 0;

  for (const scene of SCENES) {
    const svg = scene.renderSvg(introDataUri, logoDataUri);
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: 720 },
      font: { loadSystemFonts: true },
    });
    const pngPath = path.join(TMP_DIR, `${scene.id}.png`);
    fs.writeFileSync(pngPath, resvg.render().asPng());

    const voiceWav = path.join(TMP_DIR, `${scene.id}_voice.wav`);
    const ttsDur = await fetchRadioVoiceWav(scene.narration, voiceWav);
    const sceneDur = ttsDur ? Math.max(scene.defaultDurationSec, Math.ceil(ttsDur + 1.2)) : scene.defaultDurationSec;
    totalDur += sceneDur;

    const clipPath = path.join(TMP_DIR, `${scene.id}.mp4`);
    if (ttsDur && fs.existsSync(voiceWav)) {
      console.log(`   -> Scene ${scene.id}: TTS radio voice OK (${ttsDur.toFixed(1)}s -> clip ${sceneDur}s)`);
      // Create video segment with smooth subtle zoom/fade + voiceover
      execFileSync('ffmpeg', [
        '-y',
        '-loop', '1',
        '-i', pngPath,
        '-i', voiceWav,
        '-t', String(sceneDur),
        '-vf', `scale=720:1280,fade=t=in:st=0:d=0.35,fade=t=out:st=${Math.max(0.5, sceneDur - 0.35)}:d=0.35,format=yuv420p`,
        '-af', `apad=whole_dur=${sceneDur}`,
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', '22',
        '-r', '25',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-ar', '24000',
        '-ac', '1',
        '-shortest',
        clipPath,
      ], { stdio: 'pipe' });
    } else {
      console.log(`   -> Scene ${scene.id}: Silent voice track fallback (${sceneDur}s, will mix with club groove bed)`);
      execFileSync('ffmpeg', [
        '-y',
        '-loop', '1',
        '-i', pngPath,
        '-f', 'lavfi',
        '-i', 'anullsrc=r=24000:cl=mono',
        '-t', String(sceneDur),
        '-vf', `scale=720:1280,fade=t=in:st=0:d=0.35,fade=t=out:st=${Math.max(0.5, sceneDur - 0.35)}:d=0.35,format=yuv420p`,
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', '22',
        '-r', '25',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-shortest',
        clipPath,
      ], { stdio: 'pipe' });
    }
    clipPaths.push(clipPath);
  }

  console.log('3) Concatenating scenes and mixing 126 BPM deep-house radio bed...');
  const concatList = path.join(TMP_DIR, 'concat.txt');
  fs.writeFileSync(
    concatList,
    clipPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
  );

  const stitchedMp4 = path.join(TMP_DIR, 'stitched.mp4');
  execFileSync('ffmpeg', [
    '-y',
    '-f', 'concat',
    '-safe', '0',
    '-i', concatList,
    '-c', 'copy',
    stitchedMp4,
  ], { stdio: 'pipe' });

  const bedWav = path.join(TMP_DIR, 'club_bed.wav');
  generateClubGrooveWav(totalDur + 2, bedWav);

  const finalMp4 = path.join(OUT_DIR, 'underground-dj-tutorial.mp4');
  execFileSync('ffmpeg', [
    '-y',
    '-i', stitchedMp4,
    '-i', bedWav,
    '-filter_complex', '[0:a]volume=1.15[v];[1:a]volume=0.28[b];[v][b]amix=inputs=2:duration=first:dropout_transition=2[aout]',
    '-map', '0:v',
    '-map', '[aout]',
    '-c:v', 'copy',
    '-c:a', 'aac',
    '-b:a', '160k',
    '-movflags', '+faststart',
    finalMp4,
  ], { stdio: 'pipe' });

  // Clean up tmp folder
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  const stats = fs.statSync(finalMp4);
  const pdfStats = fs.statSync(path.join(OUT_DIR, 'underground-dj-guia.pdf'));
  console.log(`DONE! Video: ${(stats.size / 1024 / 1024).toFixed(2)} MB | PDF: ${(pdfStats.size / 1024).toFixed(1)} KB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
