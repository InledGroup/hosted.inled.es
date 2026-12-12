import { defineMiddleware } from 'astro:middleware';
import { getHostedEnv, isRequestAuthenticated } from './lib/auth';
import {
	ASSETS_BASE,
	decodeSegment,
	getExtension,
	IMAGE_EXTENSIONS,
	IMAGE_MIME,
	recordAssetLoad,
	renderAssetPage,
	resolveReleaseAssetLive,
} from './lib/cdn';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function redirect302(location: string): Response {
	return new Response(null, { status: 302, headers: { Location: location } });
}

/** Comprueba si el nombre corresponde a un archivo real de public/ (servido como asset estático). */
async function publicFileExists(url: URL, name: string): Promise<boolean> {
	try {
		const assets = getHostedEnv().ASSETS;
		if (!assets) return false;
		const target = new URL('/' + name, url.origin);
		const res = await assets.fetch(target.toString());
		const type = res.headers.get('Content-Type') || '';
		// Un 404 de los assets estáticos devuelve text/html: eso no cuenta como archivo real.
		return res.ok && type.indexOf('text/html') !== 0;
	} catch {
		return false;
	}
}

function schedule(locals: App.Locals, promise: Promise<unknown>): void {
	const cfCtx = (locals as { cfContext?: { waitUntil?: (p: Promise<unknown>) => void } }).cfContext;
	if (cfCtx && typeof cfCtx.waitUntil === 'function') {
		cfCtx.waitUntil(promise);
	} else {
		promise.catch(() => {});
	}
}

export const onRequest = defineMiddleware(async (context, next) => {
	const { request, url, locals } = context;
	const pathname = url.pathname;
	const hostedEnv = getHostedEnv();
	const db = hostedEnv.DB;

	// 1. Protección CSRF para mutaciones en /api/*
	if (MUTATING.has(request.method) && pathname.startsWith('/api/')) {
		const origin = request.headers.get('Origin');
		if (origin) {
			try {
				if (new URL(origin).host !== url.host) {
					return new Response(JSON.stringify({ error: 'Invalid origin' }), {
						status: 403,
						headers: { 'Content-Type': 'application/json' },
					});
				}
			} catch {
				return new Response(JSON.stringify({ error: 'Invalid origin' }), {
					status: 403,
					headers: { 'Content-Type': 'application/json' },
				});
			}
		}
	}

	// 2. Rutas protegidas que requieren login de administrador
	const needsAuth =
		pathname === '/stats' ||
		pathname.startsWith('/stats/') ||
		pathname === '/api/stats' ||
		pathname.startsWith('/api/stats/') ||
		(MUTATING.has(request.method) &&
			(pathname.startsWith('/api/folders') || pathname.startsWith('/api/assets')));

	if (needsAuth) {
		const authed = await isRequestAuthenticated(request);
		if (!authed) {
			if (pathname.startsWith('/api/')) {
				return new Response(JSON.stringify({ error: 'No autorizado' }), {
					status: 401,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			return redirect302(new URL(`/login?next=${encodeURIComponent(pathname)}`, url).toString());
		}
	}

	// 3. Página dedicada por asset: /asset/<nombre>
	if (pathname.startsWith('/asset/')) {
		const isEmbed = url.searchParams.has('embed');
		const raw = pathname.slice('/asset/'.length);
		if (!raw) return next();
		const name = decodeSegment(raw);
		if (!name) return next();
		// El índice compilado se queda corto con los assets subidos después del último despliegue,
		// por eso se consulta también el índice publicado en el repo.
		const releaseAsset = await resolveReleaseAssetLive(name);
		if (releaseAsset) {
			const page = renderAssetPage({
				name,
				contentUrl: '/cdn/' + encodeURIComponent(name),
				size: releaseAsset.size,
				embed: isEmbed,
			});
			return new Response(page, {
				status: 200,
				headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
			});
		}
		// Ni release asset ni archivo de public/: se sirve igualmente por /cdn/<nombre>,
		// que resuelve a la release de GitHub, en lugar de un /<nombre> que da 404.
		const publicPath = (await publicFileExists(url, name)) ? '/' + name : '/cdn/' + encodeURIComponent(name);
		const page = renderAssetPage({
			name,
			contentUrl: publicPath,
			size: null,
			embed: isEmbed,
		});
		return new Response(page, {
			status: 200,
			headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
		});
	}

	// 4. Rutas de CDN: /cdn/<nombre>, /preview/<nombre>, /img/<nombre>, o /<nombre-release-asset>
	const isCdn = pathname.startsWith('/cdn/');
	const isPreview = pathname.startsWith('/preview/');
	const isImg = pathname.startsWith('/img/');
	const prefix = isCdn ? '/cdn/' : isPreview ? '/preview/' : isImg ? '/img/' : '/';
	const segment = pathname.slice(prefix.length);

	// No interceptar rutas conocidas de la app Astro
	const isKnownAppRoute =
		!segment ||
		pathname === '/' ||
		pathname === '/login' ||
		pathname === '/stats' ||
		pathname.startsWith('/f/') ||
		pathname.startsWith('/api/') ||
		pathname.startsWith('/_');

	if (!isKnownAppRoute && (isCdn || isPreview || isImg || !segment.includes('/'))) {
		const decoded = decodeSegment(segment);
		if (decoded) {
			const asset = await resolveReleaseAssetLive(decoded);
			if (asset) {
				schedule(locals, recordAssetLoad(db, asset.name, request));

				if (isImg && IMAGE_EXTENSIONS.includes(getExtension(decoded))) {
					const ext = getExtension(decoded);
					const res = await fetch(asset.url, { redirect: 'follow' });
					const body = await res.arrayBuffer();
					return new Response(body, {
						status: res.status,
						headers: {
							'Content-Type': IMAGE_MIME[ext] || asset.contentType || 'application/octet-stream',
							'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(decoded)}`,
							'Cache-Control': 'public, max-age=86400',
						},
					});
				}

				if (/\.svg$/i.test(decoded) && (isPreview || isCdn || pathname === '/' + decoded)) {
					const res = await fetch(asset.url, { redirect: 'follow' });
					const body = await res.arrayBuffer();
					return new Response(body, {
						status: res.status,
						headers: {
							'Content-Type': asset.contentType || 'image/svg+xml',
							'Cache-Control': 'public, max-age=86400',
						},
					});
				}

				return redirect302(asset.url);
			}

			if (isImg) {
				const ext = getExtension(segment);
				schedule(locals, recordAssetLoad(db, decoded, request));
				if (!IMAGE_EXTENSIONS.includes(ext)) return redirect302(ASSETS_BASE + segment);
				const res = await fetch(ASSETS_BASE + segment, { redirect: 'follow' });
				if (!res.ok) return new Response('Asset not found', { status: 404 });
				const body = await res.arrayBuffer();
				return new Response(body, {
					status: 200,
					headers: {
						'Content-Type': IMAGE_MIME[ext] || 'application/octet-stream',
						'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(segment)}`,
						'Cache-Control': 'public, max-age=86400',
					},
				});
			}
			if (isCdn || isPreview) {
				schedule(locals, recordAssetLoad(db, decoded, request));
				return redirect302(ASSETS_BASE + segment);
			}
		}
	}

	return next();
});
