import releaseAssetsData from '../../public/release-assets.json';

export const ASSETS_BASE = 'https://github.com/InledGroup/hosted.inled.es/releases/download/assets/';

export const ALIASES: Record<string, string> = {
	'aparienciawinerror copia.png': 'aparienciawinerror.copia.png',
	'codexbar for gnome.png': 'codexbar.for.gnome.png',
	'Google_Chrome_icon_(February_2022).svg': 'Google_Chrome_icon_.February_2022.svg',
	'ies-rafael-puga-ramon-orientacion-puga-website-\u2010-Inled-Group.gif':
		'ies-rafael-puga-ramon-orientacion-puga-website-.-Inled-Group.gif',
	'imhuman copia.png': 'imhuman.copia.png',
	'start-omnibox-inled.es-gif-\u2010-Hecho-con-Clipchamp.gif':
		'start-omnibox-inled.es-gif-.-Hecho-con-Clipchamp.gif',
};

export interface ReleaseAsset {
	name: string;
	url: string;
	contentType: string;
	size: number;
	uploadedAt?: string;
}

export const byName = new Map<string, ReleaseAsset>();
for (const a of (releaseAssetsData as { assets: Array<{ name: string; url: string; content_type: string; size: number; uploaded_at?: string }> }).assets) {
	byName.set(a.name, {
		name: a.name,
		url: a.url,
		contentType: a.content_type,
		size: a.size,
		uploadedAt: a.uploaded_at,
	});
}

export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.ico'];
export const IMAGE_MIME: Record<string, string> = {
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.png': 'image/png',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.svg': 'image/svg+xml',
	'.bmp': 'image/bmp',
	'.ico': 'image/vnd.microsoft.icon',
};
export const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm', '.mkv', '.avi'];
export const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.ogg', '.flac', '.m4a'];

export function getExtension(name: string): string {
	const idx = name.lastIndexOf('.');
	return idx === -1 ? '' : name.substring(idx).toLowerCase();
}

export function formatBytes(bytes?: number | null): string {
	if (!bytes && bytes !== 0) return '';
	if (bytes === 0) return '0 Bytes';
	const k = 1024;
	const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
	const i = Math.floor(Math.log(bytes) / Math.log(k));
	return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
}

export function decodeSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		return segment;
	}
}

export function resolveReleaseAsset(decoded: string): ReleaseAsset | null {
	return byName.get(decoded) || byName.get(ALIASES[decoded]) || null;
}

/**
 * Índice de assets publicado en el repo (lo actualiza la acción "Sync Release Assets Index").
 * Se consulta en caliente cuando el asset no está en el índice compilado, es decir, cuando se
 * subió después del último despliegue: así /asset/<nombre> y /cdn/<nombre> funcionan sin esperar
 * a un build nuevo.
 */
const LIVE_INDEX_URL =
	'https://raw.githubusercontent.com/InledGroup/hosted.inled.es/main/public/release-assets.json';

let liveIndex: { map: Map<string, ReleaseAsset>; expiresAt: number } | null = null;
const LIVE_INDEX_TTL = 60_000;

function fromRawAssets(raw: unknown): Map<string, ReleaseAsset> | null {
	const list = (raw as { assets?: unknown })?.assets;
	if (!Array.isArray(list)) return null;
	const map = new Map<string, ReleaseAsset>();
	for (const a of list as Array<{ name?: string; url?: string; content_type?: string; size?: number; uploaded_at?: string }>) {
		if (!a || typeof a.name !== 'string' || typeof a.url !== 'string') continue;
		map.set(a.name, {
			name: a.name,
			url: a.url,
			contentType: a.content_type || 'application/octet-stream',
			size: typeof a.size === 'number' ? a.size : 0,
			uploadedAt: a.uploaded_at,
		});
	}
	return map;
}

export async function resolveReleaseAssetLive(decoded: string): Promise<ReleaseAsset | null> {
	const local = resolveReleaseAsset(decoded);
	if (local) return local;

	const now = Date.now();
	if (!liveIndex || liveIndex.expiresAt <= now) {
		try {
			const res = await fetch(LIVE_INDEX_URL, {
				headers: { 'User-Agent': 'hosted.inled.es', Accept: 'application/json' },
			});
			if (res.ok) {
				const map = fromRawAssets(await res.json());
				if (map) liveIndex = { map, expiresAt: now + LIVE_INDEX_TTL };
			}
		} catch {
			// sin red: se sigue con el índice compilado
		}
	}

	const alias = ALIASES[decoded] || decoded;
	return liveIndex?.map.get(alias) || liveIndex?.map.get(decoded) || null;
}

const BOT_REGEX =
	/googlebot|adsbot|mediapartners|bingbot|yandex|baiduspider|duckduckbot|slurp|applebot|facebookexternalhit|whatsapp|telegrambot|twitterbot|discordbot|slackbot|linkedinbot|pinterest|redditbot|ahrefsbot|semrushbot|petalbot|bytespider|gptbot|chatgpt-user|claudebot|perplexitybot|anthropic-ai|ccbot|ia_archiver|uptimerobot|pingdom|curl\/|wget\/|python-requests|python-urllib|go-http-client|node-fetch|axios\/|undici|okhttp|scrapy|playwright|puppeteer|selenium|cypress|webdriver|headlesschrome|phantomjs|postmanruntime|lighthouse|pagespeed|gtmetrix|\bbot\b|\bcrawler\b|\bspider\b/i;

export function isBotRequest(request: Request): boolean {
	const ua = request.headers.get('User-Agent') || '';
	if (!ua.trim()) return true;
	if (BOT_REGEX.test(ua)) return true;
	const cf = (request as Request & { cf?: { verifiedBotCategory?: string; botManagement?: { score?: number; verifiedBot?: boolean } } }).cf;
	if (cf?.verifiedBotCategory || cf?.botManagement?.verifiedBot) return true;
	if (typeof cf?.botManagement?.score === 'number' && cf.botManagement.score > 0 && cf.botManagement.score < 30) return true;
	return false;
}

function parseRefererInfo(request: Request): { host: string; url: string | null } {
	const raw = request.headers.get('Referer') || '';
	if (!raw) return { host: 'direct', url: null };
	try {
		const u = new URL(raw);
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return { host: 'direct', url: null };
		const host = u.hostname.toLowerCase().replace(/^www\./, '') || 'direct';
		const cleanUrl = `${u.origin}${u.pathname}`.slice(0, 300);
		return { host, url: cleanUrl };
	} catch {
		return { host: 'direct', url: null };
	}
}

/**
 * Registra una carga de asset de forma anónima y agregada (sin IP, sin cookies).
 * Pensado para ejecutarse dentro de ctx.waitUntil().
 */
export async function recordAssetLoad(db: D1Database | undefined, assetName: string, request: Request): Promise<void> {
	if (!db || !assetName) return;
	if (request.method === 'HEAD' || isBotRequest(request)) return;
	try {
		const ref = parseRefererInfo(request);
		const selfHost = new URL(request.url).hostname.toLowerCase().replace(/^www\./, '');
		// No contar previsualizaciones/miniaturas cargadas dentro del propio hosted.inled.es
		if (ref.host === selfHost || ref.host === 'hosted.inled.es') return;

		const now = Math.floor(Date.now() / 1000);
		const day = new Date(now * 1000).toISOString().slice(0, 10);
		const isBot = 0;
		const cf = (request as Request & { cf?: { country?: string } }).cf;
		const country = (cf?.country || '').toUpperCase().slice(0, 8);

		const stmts = [
			db
				.prepare(
					`INSERT INTO asset_stats (asset_name, total_loads, human_loads, bot_loads, last_loaded_at)
					 VALUES (?, 1, ?, ?, ?)
					 ON CONFLICT(asset_name) DO UPDATE SET
					   total_loads = total_loads + 1,
					   human_loads = human_loads + excluded.human_loads,
					   bot_loads = bot_loads + excluded.bot_loads,
					   last_loaded_at = excluded.last_loaded_at`
				)
				.bind(assetName, isBot ? 0 : 1, isBot ? 1 : 0, now),
			db
				.prepare(
					`INSERT INTO asset_daily_stats (day, asset_name, referer_host, country, is_bot, loads)
					 VALUES (?, ?, ?, ?, ?, 1)
					 ON CONFLICT(day, asset_name, referer_host, country, is_bot) DO UPDATE SET
					   loads = loads + 1`
				)
				.bind(day, assetName, ref.host, country, isBot),
		];

		if (ref.url && ref.host !== 'direct') {
			stmts.push(
				db
					.prepare(
						`INSERT INTO asset_referers (day, asset_name, referer_url, is_bot, loads)
						 VALUES (?, ?, ?, ?, 1)
						 ON CONFLICT(day, asset_name, referer_url, is_bot) DO UPDATE SET
						   loads = loads + 1`
					)
					.bind(day, assetName, ref.url, isBot)
			);
		}

		await db.batch(stmts);
	} catch (err) {
		console.error('recordAssetLoad error:', err);
	}
}

function esc(str: string): string {
	return String(str)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function jsonSafe(str: string): string {
	return esc(str).replace(/\\/g, '\\\\').replace(/`/g, '\\`');
}

function getFileIcon(extension: string): string {
	const icons: Record<string, string> = {
		'.pdf': 'fa-file-pdf',
		'.txt': 'fa-file-alt',
		'.zip': 'fa-file-archive',
		'.rar': 'fa-file-archive',
		'.7z': 'fa-file-archive',
		'.tar': 'fa-file-archive',
		'.gz': 'fa-file-archive',
		'.mp4': 'fa-file-video',
		'.mov': 'fa-file-video',
		'.mp3': 'fa-file-audio',
		'.wav': 'fa-file-audio',
		'.doc': 'fa-file-word',
		'.docx': 'fa-file-word',
		'.xls': 'fa-file-excel',
		'.xlsx': 'fa-file-excel',
		'.ppt': 'fa-file-powerpoint',
		'.pptx': 'fa-file-powerpoint',
		'.js': 'fa-file-code',
		'.ts': 'fa-file-code',
		'.html': 'fa-file-code',
		'.css': 'fa-file-code',
		'.json': 'fa-file-code',
	};
	return icons[extension] || 'fa-file';
}

export function renderAssetPage({
	name,
	contentUrl,
	size,
	embed = false,
}: {
	name: string;
	contentUrl: string;
	size?: number | null;
	embed?: boolean;
}): string {
	const ext = getExtension(name);
	const isImage = IMAGE_EXTENSIONS.includes(ext);
	const isVideo = VIDEO_EXTENSIONS.includes(ext);
	const isAudio = AUDIO_EXTENSIONS.includes(ext);
	const sizeLabel = size ? formatBytes(size) : '';

	const loadingState = `
    <div class="preview-state" data-state="loading"><div class="spinner"></div></div>
    <div class="preview-state hidden" data-state="error"><i class="fas fa-exclamation-triangle"></i><span>Failed to load</span></div>`;

	let previewHtml;
	if (isImage) {
		previewHtml = `<div class="preview-media preview-image preview-load">${loadingState}<img src="${contentUrl}" alt="${esc(name)}" onload="previewLoaded(this)" onerror="previewError(this)" /></div>`;
	} else if (isVideo) {
		previewHtml = `<div class="preview-media preview-load preview-load-video">${loadingState}<video src="${contentUrl}" controls preload="metadata" onloadeddata="previewLoaded(this)" onerror="previewError(this)"></video></div>`;
	} else if (isAudio) {
		previewHtml = `<div class="preview-media preview-audio preview-load">${loadingState}<audio src="${contentUrl}" controls onloadeddata="previewLoaded(this)" onerror="previewError(this)"></audio></div>`;
	} else {
		previewHtml = `<div class="preview-icon"><i class="fas ${getFileIcon(ext)}"></i></div>`;
	}

	const pageUrl = `https://hosted.inled.es/asset/${encodeURIComponent(name)}`;
	const typeLabel = ext ? ext.slice(1).toUpperCase() : 'FILE';

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="description" content="Download, share and preview this asset hosted on hosted.inled.es">
<title>${esc(name)} · Hostify</title>
<link rel="icon" type="image/png" href="/hostify.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">
<style>
:root{--bg:#f8fafc;--card:#ffffff;--border:#e2e8f0;--foreground:#0f172a;--muted:#64748b;--muted-2:#94a3b8;--accent:#f1f5f9;--primary:#0f172a;--primary-hover:#1e293b;}
*{margin:0;padding:0;box-sizing:border-box;}
body{font-family:'Inter',system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--foreground);line-height:1.6;min-height:100vh;}
a{text-decoration:none;color:inherit;}
.container{max-width:880px;margin:0 auto;padding:1.5rem 1rem 3rem;}
.header{background:#fff;border-bottom:1px solid var(--border);padding:1rem 1.5rem;display:flex;align-items:center;justify-content:space-between;}
.brand{display:flex;align-items:center;gap:.625rem;font-weight:800;color:var(--foreground);}
.brand img{width:30px;height:30px;border-radius:8px;}
.back{display:inline-flex;align-items:center;gap:.4rem;font-size:.8125rem;font-weight:600;color:var(--muted);padding:.5rem .75rem;border-radius:.5rem;border:1px solid var(--border);background:#fff;transition:all .15s ease;}
.back:hover{background:var(--accent);color:var(--foreground);}
.card{background:var(--card);border:1px solid var(--border);border-radius:1rem;box-shadow:0 1px 2px rgba(0,0,0,.04);overflow:hidden;margin-top:1.5rem;}
.preview-media{width:100%;background:#fff;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:center;overflow:hidden;}
.preview-media img{max-width:100%;max-height:480px;object-fit:contain;display:block;margin:0 auto;}
.preview-image{min-height:260px;padding:1.5rem;}
.preview-media video{width:100%;max-height:480px;display:block;background:#000;}
.preview-audio{padding:2.5rem 1.5rem;}
.preview-audio audio{width:100%;max-width:520px;}
.preview-icon{padding:3.5rem 1.5rem;text-align:center;font-size:4rem;color:var(--muted-2);background:#fff;border-bottom:1px solid var(--border);}
.preview-load{position:relative;}
.preview-load img,.preview-load video,.preview-load audio{opacity:0;transition:opacity .25s ease;}
.preview-load.is-loaded img,.preview-load.is-loaded video,.preview-load.is-loaded audio{opacity:1;}
.preview-load.is-error img,.preview-load.is-error video,.preview-load.is-error audio{opacity:0;}
.preview-load-video{min-height:240px;background:#0f172a;}
.preview-state{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.5rem;color:var(--muted);font-size:.8125rem;pointer-events:none;background:var(--bg);}
.preview-load-video .preview-state{background:#0f172a;color:#94a3b8;}
.preview-state.hidden{display:none;}
.preview-state i{font-size:1.75rem;color:var(--muted-2);}
.spinner{width:28px;height:28px;border:2.5px solid var(--border);border-top-color:var(--primary);border-radius:50%;animation:spin .8s linear infinite;}
.preview-load-video .spinner{border-color:rgba(255,255,255,.15);border-top-color:#fff;}
@keyframes spin{to{transform:rotate(360deg);}}
.body{padding:1.5rem;}
.title{font-size:1.25rem;font-weight:700;word-break:break-word;margin-bottom:.5rem;}
.meta{display:flex;flex-wrap:wrap;gap:.5rem;margin-bottom:1.25rem;}
.pill{display:inline-flex;align-items:center;gap:.35rem;font-size:.75rem;font-weight:600;color:var(--muted);background:var(--accent);padding:.25rem .625rem;border-radius:9999px;}
.actions{display:flex;flex-wrap:wrap;gap:.625rem;}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.45rem;padding:.65rem 1.1rem;border-radius:.5rem;font-size:.875rem;font-weight:600;cursor:pointer;border:1px solid var(--border);background:#fff;color:var(--foreground);font-family:inherit;transition:all .15s ease;}
.btn:hover{background:var(--accent);}
.btn-primary{background:var(--primary);color:#fff;border-color:var(--primary);}
.btn-primary:hover{background:var(--primary-hover);}
.toast{position:fixed;bottom:1.25rem;right:1.25rem;background:var(--foreground);color:#fff;padding:.65rem 1rem;border-radius:.5rem;font-size:.8125rem;font-weight:500;opacity:0;transform:translateY(8px);transition:all .2s ease;pointer-events:none;}
.toast.show{opacity:1;transform:translateY(0);}
body.embed{background:transparent;min-height:0;}
body.embed .container{max-width:none;padding:0;}
body.embed .card{margin-top:0;border-radius:.75rem;box-shadow:none;}
body.embed .preview-image{min-height:180px;padding:1rem;}
body.embed .preview-media img,body.embed .preview-media video{max-height:360px;}
body.embed .body{padding:1rem 1.25rem;}
body.embed .title{font-size:1rem;}
@media (max-width:600px){.header{padding:.875rem 1rem;}.body{padding:1.125rem;}.actions .btn{flex:1 1 calc(50% - .32rem);}}
</style>
</head>
<body${embed ? ' class="embed"' : ''}>
${embed ? '' : `<header class="header">
  <a href="/" class="brand"><img src="/hostify.png" alt="Hostify"><span>Hostify</span></a>
  <a href="/" class="back"><i class="fas fa-arrow-left"></i> All files</a>
</header>`}
<main class="container">
  <div class="card">
    ${previewHtml}
    <div class="body">
      <h1 class="title">${esc(name)}</h1>
      <div class="meta">
        <span class="pill"><i class="fas fa-file"></i> ${esc(typeLabel)}</span>
        ${sizeLabel ? `<span class="pill"><i class="fas fa-weight-hanging"></i> ${esc(sizeLabel)}</span>` : ''}
      </div>
      <div class="actions">
        <a href="${contentUrl}" download="${esc(name)}" class="btn btn-primary"><i class="fas fa-download"></i> Download</a>
        <button type="button" class="btn" id="copyUrl"><i class="fas fa-link"></i> Copy URL</button>
        <button type="button" class="btn" id="shareBtn"><i class="fas fa-share-alt"></i> Share</button>
        <button type="button" class="btn" id="copyAsset"><i class="fas fa-copy"></i> Copy asset</button>
      </div>
    </div>
  </div>
</main>
<div class="toast" id="toast"></div>
<script>
function previewLoaded(el){
  var box=el.closest('.preview-load');
  if(!box)return;
  box.classList.add('is-loaded');
  var l=box.querySelector('[data-state="loading"]');
  if(l)l.classList.add('hidden');
}
function previewError(el){
  var box=el.closest('.preview-load');
  if(!box)return;
  box.classList.add('is-error');
  var l=box.querySelector('[data-state="loading"]');
  if(l)l.classList.add('hidden');
  var err=box.querySelector('[data-state="error"]');
  if(err)err.classList.remove('hidden');
}
(function(){
  var name=\`${jsonSafe(name)}\`;
  var contentUrl=\`${jsonSafe(contentUrl)}\`;
  var pageUrl=\`${jsonSafe(pageUrl)}\`;
  var isImage=${isImage};
  var toastEl=document.getElementById('toast');
  var timer;
  function showToast(msg){
    toastEl.textContent=msg;
    toastEl.classList.add('show');
    clearTimeout(timer);
    timer=setTimeout(function(){toastEl.classList.remove('show');},2200);
  }
  function absUrl(u){return new URL(u,location.origin).href;}
  document.getElementById('copyUrl').addEventListener('click',function(){
    navigator.clipboard.writeText(absUrl(contentUrl)).then(function(){showToast('URL copied');});
  });
  document.getElementById('shareBtn').addEventListener('click',function(){
    if(navigator.share){
      navigator.share({title:name,url:pageUrl}).catch(function(){});
    }else{
      navigator.clipboard.writeText(pageUrl).then(function(){showToast('Share link copied');});
    }
  });
  document.getElementById('copyAsset').addEventListener('click',async function(){
    if(isImage&&navigator.clipboard&&window.ClipboardItem){
      try{
        var res=await fetch(contentUrl);
        var blob=await res.blob();
        var itemType=blob.type.startsWith('image/')&&blob.type!=='image/svg+xml'?blob.type:'image/png';
        if(blob.type!==itemType){
          var bmp=await createImageBitmap(blob);
          var c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
          c.getContext('2d').drawImage(bmp,0,0);
          blob=await new Promise(function(r){c.toBlob(r,'image/png');});
        }
        await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
        showToast('Image copied to clipboard');
        return;
      }catch(e){}
    }
    navigator.clipboard.writeText(absUrl(contentUrl)).then(function(){showToast('Direct URL copied');});
  });
})();
</script>
</body>
</html>`;
}
