/* Sam Stricker — recipes page
   Public recipes are visible to everyone, private ones need a passcode.
   Data: Firebase (Auth + Firestore). While the Firebase config is empty the page runs in
   demo mode: everything is stored in this browser only, demo passcode "demo". */
(function () {
	'use strict';

	// Paste your Firebase web config here (see backend/firebase/README.md). These values are public by design;
	// access is enforced by firestore.rules, not by hiding them.
	const FIREBASE = { apiKey: 'AIzaSyCWXFKWmanzAHoobrF1Iva3Ajwxy35kaj8', projectId: 'recepies-sams-website' };
	const DEMO = !FIREBASE.apiKey;
	const DEMO_PASS = 'demo';

	const LOCK = '<svg class="icon rx-lock" aria-hidden="true"><use href="#rx-lock"></use></svg>';
	const prettyName = (email) => String(email || '').split('@')[0].split(/[._-]+/).map((w) => w.replace(/\d+/g, '')).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
	// Meal order. Custom sections come after these, "Other" last.
	const SECTIONS = ['Starters', 'Soups', 'Mains', 'Sides', 'Breakfast', 'Lunch', 'Desserts', 'Baking'];
	const secRank = (name) => { const i = SECTIONS.findIndex((s) => s.toLowerCase() === String(name).toLowerCase()); return name === 'Other' ? 999 : i < 0 ? 100 : i; };
	const bySection = (a, b) => secRank(a) - secRank(b) || a.localeCompare(b);
	const clampPct = (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? 50 : Math.min(100, Math.max(0, Math.round(Number(v)))));
	const $ = (s, r = document) => r.querySelector(s);
	const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
	const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
	const app = () => $('#app');

	/* ================= ingredient parsing + scaling ================= */
	const UF = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };
	const UFC = Object.keys(UF).join('');
	const NUM = `(?:\\d+[ ]+\\d+\\/\\d+|\\d+\\/\\d+|\\d+[${UFC}]|[${UFC}]|\\d+(?:[.,]\\d+)?)`;
	const QTY_RE = new RegExp(`^(${NUM})(?:\\s*(?:-|–|—|to)\\s*(${NUM}))?`, 'i');
	const UNITS = new Set(('g kg mg ml l dl cl tsp tbsp tablespoon tablespoons teaspoon teaspoons cup cups oz lb lbs pinch pinches dash ' +
		'clove cloves tin tins can cans slice slices stick sticks sprig sprigs piece pieces pack packs packet packets bunch bunches ' +
		'handful handfuls el tl knob head heads stalk stalks jar jars bag bags').split(' '));
	const PLURALISE = new Set(['clove', 'tin', 'can', 'slice', 'stick', 'sprig', 'piece', 'pack', 'packet', 'handful', 'head', 'stalk', 'jar', 'bag', 'cup']);

	function toNum(s) {
		s = s.trim();
		let m;
		if ((m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return +m[1] + m[2] / m[3];
		if ((m = s.match(/^(\d+)\/(\d+)$/))) return m[1] / m[2];
		if ((m = s.match(new RegExp(`^(\\d+)([${UFC}])$`)))) return +m[1] + UF[m[2]];
		if (UF[s]) return UF[s];
		return parseFloat(s.replace(',', '.'));
	}

	/** Returns {header} | {text} | {lo, hi, unit, rest, noScale?}. Only the leading quantity is scaled. */
	function parseIngredient(line) {
		let t = line.trim();
		if (!t) return null;
		let m = t.match(/^#{1,3}\s*(.+)$/);
		if (m) return { header: m[1] };
		if (t.startsWith('=')) return { text: t.slice(1).trim() }; // "= ..." never scales
		m = t.match(QTY_RE);
		if (!m) return { text: t };
		const first = m[1];
		if (/^0\d+$/.test(first)) return { text: t }; // "00 flour"
		let after = t.slice(m[0].length);
		const lo = toNum(first);
		const hi = m[2] ? toNum(m[2]) : null;
		let unit = '';
		const um = after.match(/^\s*([A-Za-zµ]+)\.?(?=\s|$|,)/);
		if (um && UNITS.has(um[1].toLowerCase())) {
			unit = um[1];
			after = after.slice(um[0].length);
		} else if (!/^(\s|\(|$)/.test(after)) {
			return { text: t }; // e.g. "5-minute rice", "3D printer"
		}
		if (!Number.isFinite(lo) || (hi !== null && !Number.isFinite(hi))) return { text: t };
		return { lo, hi, unit, rest: after.replace(/^\s+/, '') };
	}

	const FRACS = [[0, ''], [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞'], [1, '']];

	function fmtNum(n, metric) {
		if (n >= 100 || (metric && n >= 10)) return String(Math.round(n));
		if (metric) return String(Math.round(n * 10) / 10).replace(/\.0$/, '');
		if (n >= 10) return String(Math.round(n * 2) / 2).replace('.5', '½').replace(/\.0$/, '');
		let whole = Math.floor(n);
		const frac = n - whole;
		let best = FRACS[0];
		for (const f of FRACS) if (Math.abs(f[0] - frac) < Math.abs(best[0] - frac)) best = f;
		if (best[0] === 1) { whole += 1; best = FRACS[0]; }
		if (!whole && !best[1]) return '⅛';
		return (whole ? String(whole) : '') + best[1];
	}

	function scaleUnit(n, unit) {
		const u = unit.toLowerCase();
		if (u === 'g' && n >= 1000) return [n / 1000, 'kg'];
		if (u === 'ml' && n >= 1000) return [n / 1000, 'l'];
		return [n, unit];
	}

	function fmtQty(n, unit, top = n) {
		const [v, u] = scaleUnit(n, unit);
		const metric = /^(g|kg|mg|ml|l|dl|cl)$/i.test(u);
		const s = metric && v < 10 ? String(Math.round(v * 100) / 100) : fmtNum(v, metric);
		let unitOut = u;
		const base = u.toLowerCase().replace(/s$/, '');
		if (PLURALISE.has(base)) unitOut = top <= 1.0001 ? u.replace(/s$/i, '') : (/s$/i.test(u) ? u : u + 's');
		return { text: s, unit: unitOut };
	}

	function renderIngredientText(p, factor) {
		const a = fmtQty(p.lo * factor, p.unit, (p.hi ?? p.lo) * factor);
		let out = a.text;
		if (p.hi !== null) out += '–' + fmtQty(p.hi * factor, p.unit).text;
		if (a.unit) out += ' ' + a.unit;
		return `<span class="rx-qty">${esc(out)}</span> ${esc(p.rest)}`;
	}

	function ingredientsHTML(text, factor) {
		let html = '';
		let open = false;
		for (const line of String(text || '').split('\n')) {
			const p = parseIngredient(line);
			if (!p) continue;
			if (p.header) {
				if (open) html += '</ul>';
				html += `<h4 class="rx-group">${esc(p.header)}</h4><ul class="rx-ing">`;
				open = true;
				continue;
			}
			if (!open) { html += '<ul class="rx-ing">'; open = true; }
			const body = p.text !== undefined ? esc(p.text) : renderIngredientText(p, factor);
			html += `<li><label><input type="checkbox"><span>${body}</span></label></li>`;
		}
		return html + (open ? '</ul>' : '');
	}

	function stepsHTML(text) {
		let html = '';
		let n = 0;
		for (const line of String(text || '').split('\n')) {
			const t = line.trim().replace(/^(\d+[.)]|-|\*)\s+/, '');
			if (!t) continue;
			const h = t.match(/^#{1,3}\s*(.+)$/);
			if (h) { html += `<h4 class="rx-group">${esc(h[1])}</h4>`; continue; }
			n += 1;
			html += `<li><label><input type="checkbox"><span><b>${n}</b>${esc(t)}</span></label></li>`;
		}
		return html ? `<ol class="rx-steps">${html}</ol>` : '';
	}

	/* ================= storage / API ================= */
	const LS = (() => { try { localStorage.setItem('_t', '1'); localStorage.removeItem('_t'); return localStorage; } catch { return null; } })();
	const store = {
		get: (k) => { try { return JSON.parse(LS?.getItem(k) ?? 'null'); } catch { return null; } },
		set: (k, v) => { try { LS?.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } }
	};

	const state = {
		all: [], authed: false, pass: '', remember: false,
		scope: 'all', q: '', cat: '', tags: new Set(), sort: 'updated', group: true, allTags: false,
		servings: null, notice: ''
	};

	function getPass() {
		return (LS && LS.getItem('rx-pass')) || sessionStorage.getItem('rx-pass') || '';
	}
	function setPass(p, remember) {
		sessionStorage.removeItem('rx-pass');
		LS?.removeItem('rx-pass');
		if (!p) return;
		(remember && LS ? LS : sessionStorage).setItem('rx-pass', p);
	}

	function normalise(r) {
		return {
			id: String(r.id || ''), title: String(r.title || 'Untitled'),
			visibility: r.visibility === 'private' ? 'private' : 'public',
			category: String(r.category || ''),
			tags: (Array.isArray(r.tags) ? r.tags : String(r.tags || '').split(',')).map((t) => String(t).trim().toLowerCase()).filter(Boolean),
			servings: Number(r.servings) || 4, time: Number(r.time) || 0,
			description: String(r.description || ''), ingredients: String(r.ingredients || ''),
			steps: String(r.steps || ''), notes: String(r.notes || ''), source: String(r.source || ''),
			updated: String(r.updated || ''), image: String(r.image || ''), author: String(r.author || ''),
			imgx: clampPct(r.imgx), imgy: clampPct(r.imgy)
		};
	}

	const DEMO_PRIVATE = [{
		id: 'demo-private-1', title: 'Grandma’s apple crumble', visibility: 'private', category: 'Baking',
		tags: ['dessert', 'family', 'autumn'], servings: 6, time: 60,
		description: 'A private dummy recipe, visible only after unlocking.',
		ingredients: '## Filling\n6 apples\n2 tbsp sugar\n1 tsp cinnamon\n## Crumble\n150 g flour\n100 g cold butter\n80 g brown sugar\n1/2 tsp salt',
		steps: 'Slice the apples and toss with sugar and cinnamon in a baking dish.\nRub butter into flour, sugar and salt until crumbly.\nScatter over the apples and bake at 180 °C for 40 minutes.',
		notes: 'Great with vanilla ice cream.', source: '', updated: '2026-12-20'
	}];

	async function demoStore() {
		let list = store.get('rx-demo-v1');
		if (!list) {
			let pub = [];
			try { pub = await (await fetch('data/recipes.json', { cache: 'no-cache' })).json(); } catch { /* offline */ }
			list = pub.concat(DEMO_PRIVATE);
			store.set('rx-demo-v1', list);
		}
		return list;
	}

	async function api(action, payload = {}) {
		if (DEMO) {
			if (action === 'login') return payload.pass === DEMO_PASS ? { ok: true, token: DEMO_PASS } : { ok: false, error: 'auth' };
			const list = await demoStore();
			const authedNow = payload.pass === DEMO_PASS;
			if (payload.pass && !authedNow) return { ok: false, error: 'auth' };
			if (action === 'list') return { ok: true, authed: authedNow, recipes: list.filter((r) => authedNow || r.visibility === 'public') };
			if (!authedNow) return { ok: false, error: 'auth' };
			if (action === 'prefGet') return { ok: true, prefs: store.get('rx-pref-demo') || { fav: [], rating: {} } };
			if (action === 'prefSave') { store.set('rx-pref-demo', payload.prefs); return { ok: true }; }
			if (action === 'ratingsGet') return { ok: true, uid: 'demo', ratings: store.get('rx-ratings-demo') || [] };
			if (action === 'ratingSet') {
				let rs = (store.get('rx-ratings-demo') || []).filter((x) => !(x.recipe === payload.recipe && x.uid === 'demo'));
				if (payload.value > 0) rs.push({ recipe: payload.recipe, uid: 'demo', value: payload.value });
				store.set('rx-ratings-demo', rs);
				return { ok: true };
			}
			if (action === 'shopGet') return { ok: true, items: store.get('rx-shop-demo') || [] };
			if (action === 'shopSave') { store.set('rx-shop-demo', payload.items); return { ok: true }; }
			if (action === 'save') {
				const rec = normalise(payload.recipe);
				const i = list.findIndex((r) => r.id === rec.id);
				rec.updated = new Date().toISOString();
				if (i < 0) { rec.id = 'loc-' + Date.now().toString(36); list.push(rec); } else list[i] = rec;
				store.set('rx-demo-v1', list);
				return { ok: true, recipe: rec };
			}
			if (action === 'delete') { store.set('rx-demo-v1', list.filter((r) => r.id !== payload.id)); return { ok: true }; }
			return { ok: false, error: 'bad action' };
		}
		return live(action, payload);
	}

	/* ---- Firebase (Auth + Firestore over REST, no SDK) ---- */
	const AUTH = 'https://identitytoolkit.googleapis.com/v1/accounts';
	const FS = () => `https://firestore.googleapis.com/v1/projects/${FIREBASE.projectId}/databases/(default)/documents`;
	let session = { idToken: '', uid: '', exp: 0 };

	async function jfetch(url, opts = {}) {
		const ctl = new AbortController();
		const timer = setTimeout(() => ctl.abort(), 20000);
		try {
			const res = await fetch(url, { ...opts, signal: ctl.signal });
			const body = res.status === 204 ? {} : await res.json().catch(() => ({}));
			return { status: res.status, body };
		} catch {
			return { status: 0, body: {} };
		} finally { clearTimeout(timer); }
	}

	async function login(password, email) {
		const r = await jfetch(`${AUTH}:signInWithPassword?key=${FIREBASE.apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
		if (r.status === 200) {
			session = { idToken: r.body.idToken, uid: r.body.localId, exp: Date.now() + (+r.body.expiresIn - 60) * 1000 };
			return { ok: true, token: r.body.refreshToken, name: r.body.displayName || '' };
		}
		const msg = (r.body.error && r.body.error.message) || '';
		if (/TOO_MANY_ATTEMPTS/.test(msg)) return { ok: false, error: 'locked' };
		if (r.status === 0) return { ok: false, error: 'network' };
		return { ok: false, error: 'auth' };
	}

	async function idToken(refreshToken) {
		if (session.idToken && Date.now() < session.exp) return session.idToken;
		const r = await jfetch(`https://securetoken.googleapis.com/v1/token?key=${FIREBASE.apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}` });
		if (r.status !== 200) return r.status === 0 ? null : '';
		session = { idToken: r.body.id_token, uid: r.body.user_id, exp: Date.now() + (+r.body.expires_in - 60) * 1000 };
		return session.idToken;
	}

	const toFS = (r) => ({ fields: {
		title: { stringValue: r.title }, visibility: { stringValue: r.visibility }, category: { stringValue: r.category },
		tags: { arrayValue: { values: r.tags.map((t) => ({ stringValue: t })) } },
		servings: { doubleValue: r.servings }, time: { integerValue: String(Math.round(r.time)) },
		description: { stringValue: r.description }, ingredients: { stringValue: r.ingredients }, steps: { stringValue: r.steps },
		notes: { stringValue: r.notes }, source: { stringValue: r.source }, updated: { stringValue: r.updated }, image: { stringValue: r.image || '' }, author: { stringValue: r.author || '' },
		imgx: { integerValue: String(clampPct(r.imgx)) }, imgy: { integerValue: String(clampPct(r.imgy)) }
	} });
	const fromFS = (d) => {
		const f = d.fields || {};
		const s = (k) => (f[k] && f[k].stringValue) || '';
		const n = (k) => Number(f[k] && (f[k].doubleValue ?? f[k].integerValue)) || 0;
		return { id: d.name.split('/').pop(), title: s('title'), visibility: s('visibility'), category: s('category'),
			tags: ((f.tags && f.tags.arrayValue && f.tags.arrayValue.values) || []).map((v) => v.stringValue), servings: n('servings'), time: n('time'),
			description: s('description'), ingredients: s('ingredients'), steps: s('steps'), notes: s('notes'), source: s('source'), updated: s('updated'), image: s('image'), author: s('author'), imgx: f.imgx ? n('imgx') : 50, imgy: f.imgy ? n('imgy') : 50 };
	};

	async function live(action, { pass, recipe, id, email, items, prefs, value } = {}) {
		if (action === 'login') return login(pass, email);
		let tok = '';
		if (pass) {
			tok = await idToken(pass);
			if (tok === null) return { ok: false, error: 'network' };
			if (!tok) return { ok: false, error: 'auth' };
		}
		const H = tok ? { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' };
		const fail = (r) => ({ ok: false, error: r.status === 0 ? 'network' : r.status === 401 || r.status === 403 ? 'auth' : `server ${r.status}` });
		if (action === 'list') {
			let docs = [];
			if (tok) {
				let token = '';
				do {
					const r = await jfetch(`${FS()}/recipes?key=${FIREBASE.apiKey}&pageSize=300${token ? '&pageToken=' + encodeURIComponent(token) : ''}`, { headers: H });
					if (r.status !== 200) return fail(r);
					docs = docs.concat(r.body.documents || []);
					token = r.body.nextPageToken || '';
				} while (token);
			} else {
				const r = await jfetch(`${FS()}:runQuery?key=${FIREBASE.apiKey}`, { method: 'POST', headers: H, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'recipes' }], where: { fieldFilter: { field: { fieldPath: 'visibility' }, op: 'EQUAL', value: { stringValue: 'public' } } } } }) });
				if (r.status !== 200) return fail(r);
				docs = (r.body || []).filter((x) => x.document).map((x) => x.document);
			}
			return { ok: true, authed: !!tok, recipes: docs.map(fromFS) };
		}
		if (!tok) return { ok: false, error: 'auth' };
		if (action === 'ratingsGet') {
			if (!session.uid) return { ok: false, error: 'auth' };
			let docs = [];
			let token = '';
			do {
				const r = await jfetch(`${FS()}/ratings?key=${FIREBASE.apiKey}&pageSize=300${token ? '&pageToken=' + encodeURIComponent(token) : ''}`, { headers: H });
				if (r.status !== 200) return fail(r);
				docs = docs.concat(r.body.documents || []);
				token = r.body.nextPageToken || '';
			} while (token);
			return { ok: true, uid: session.uid, ratings: docs.map((d) => { const f = d.fields || {}; return { recipe: (f.recipe && f.recipe.stringValue) || '', uid: (f.uid && f.uid.stringValue) || '', value: Number(f.value && (f.value.integerValue ?? f.value.doubleValue)) || 0 }; }) };
		}
		if (action === 'ratingSet') {
			if (!session.uid) return { ok: false, error: 'auth' };
			const url = `${FS()}/ratings/${encodeURIComponent(recipe + '__' + session.uid)}?key=${FIREBASE.apiKey}`;
			if (value > 0) {
				const r = await jfetch(url, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: { recipe: { stringValue: recipe }, uid: { stringValue: session.uid }, value: { integerValue: String(value) } } }) });
				return r.status === 200 ? { ok: true } : fail(r);
			}
			const r = await jfetch(url, { method: 'DELETE', headers: H });
			return r.status === 200 || r.status === 404 ? { ok: true } : fail(r);
		}
		if (action === 'prefGet' || action === 'prefSave') {
			if (!session.uid) return { ok: false, error: 'auth' };
			const url = `${FS()}/users/${encodeURIComponent(session.uid)}?key=${FIREBASE.apiKey}`;
			if (action === 'prefGet') {
				const r = await jfetch(url, { headers: H });
				if (r.status === 404) return { ok: true, prefs: { fav: [], rating: {} } };
				if (r.status !== 200) return fail(r);
				const f = r.body.fields || {};
				const fav = ((f.fav && f.fav.arrayValue && f.fav.arrayValue.values) || []).map((v) => v.stringValue);
				const rf = (f.rating && f.rating.mapValue && f.rating.mapValue.fields) || {};
				const rating = {};
				Object.keys(rf).forEach((k) => (rating[k] = Number(rf[k].integerValue ?? rf[k].doubleValue) || 0));
				return { ok: true, prefs: { fav, rating } };
			}
			const body = { fields: { fav: { arrayValue: { values: prefs.fav.map((x) => ({ stringValue: x })) } } } };
			const r = await jfetch(url, { method: 'PATCH', headers: H, body: JSON.stringify(body) });
			return r.status === 200 ? { ok: true } : fail(r);
		}
		if (action === 'shopGet') {
			const r = await jfetch(`${FS()}/shopping/main?key=${FIREBASE.apiKey}`, { headers: H });
			if (r.status === 404) return { ok: true, items: [] };
			if (r.status !== 200) return fail(r);
			const vals = (r.body.fields && r.body.fields.items && r.body.fields.items.arrayValue && r.body.fields.items.arrayValue.values) || [];
			return { ok: true, items: vals.map((v) => { const f = v.mapValue.fields || {}; return {
				k: (f.k && f.k.stringValue) || '', q: f.q && f.q.doubleValue !== undefined ? f.q.doubleValue : f.q && f.q.integerValue !== undefined ? Number(f.q.integerValue) : null,
				u: (f.u && f.u.stringValue) || '', n: (f.n && f.n.stringValue) || '', done: !!(f.done && f.done.booleanValue),
				from: ((f.from && f.from.arrayValue && f.from.arrayValue.values) || []).map((x) => x.stringValue) }; }) };
		}
		if (action === 'shopSave') {
			const body = { fields: { items: { arrayValue: { values: items.map((i) => ({ mapValue: { fields: {
				k: { stringValue: i.k }, q: i.q === null ? { nullValue: null } : { doubleValue: i.q }, u: { stringValue: i.u }, n: { stringValue: i.n },
				done: { booleanValue: !!i.done }, from: { arrayValue: { values: i.from.map((x) => ({ stringValue: x })) } } } } })) } } } };
			const r = await jfetch(`${FS()}/shopping/main?key=${FIREBASE.apiKey}`, { method: 'PATCH', headers: H, body: JSON.stringify(body) });
			return r.status === 200 ? { ok: true } : fail(r);
		}
		if (action === 'save') {
			const rec = normalise(recipe);
			rec.id = rec.id || (crypto.randomUUID ? crypto.randomUUID() : 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
			rec.updated = new Date().toISOString();
			const r = await jfetch(`${FS()}/recipes/${encodeURIComponent(rec.id)}?key=${FIREBASE.apiKey}`, { method: 'PATCH', headers: H, body: JSON.stringify(toFS(rec)) });
			return r.status === 200 ? { ok: true, recipe: rec } : fail(r);
		}
		if (action === 'delete') {
			const r = await jfetch(`${FS()}/recipes/${encodeURIComponent(id)}?key=${FIREBASE.apiKey}`, { method: 'DELETE', headers: H });
			return r.status === 200 ? { ok: true } : fail(r);
		}
		return { ok: false, error: 'bad action' };
	}

	function cacheSave() {
		if (DEMO) return;
		store.set('rx-cache-v1', { recipes: state.all.filter((x) => state.remember || x.visibility === 'public').map((x) => ({ ...x, image: '' })) });
	}

	async function refresh() {
		let r = await api('list', { pass: state.pass });
		if (!r.ok && r.error === 'auth') { // stored passcode no longer valid
			state.pass = ''; state.authed = false; setPass('');
			state.notice = 'Sign-in expired, showing public recipes.';
			r = await api('list', {});
		}
		if (r.ok) {
			state.all = r.recipes.map(normalise);
			state.authed = !!r.authed;
			if (!DEMO) cacheSave();
			return true;
		}
		if (r.error === 'locked') state.notice = 'Too many wrong attempts. Try again later.';
		else if (!state.all.length) { // offline fallback: public recipes from the repo
			try { state.all = (await (await fetch('data/recipes.json')).json()).map(normalise); } catch { /* nothing */ }
			state.notice = 'Could not reach the recipe database. Showing saved public recipes.';
		} else state.notice = 'Offline: showing the last saved copy.';
		return false;
	}

	const SAMPLE = [
 {
  "id": "pub-vanilla-ice-cream",
  "title": "Vanilla bean ice cream",
  "visibility": "public",
  "category": "Desserts",
  "tags": [
   "vanilla",
   "dessert",
   "ice cream",
   "make-ahead"
  ],
  "servings": 6,
  "time": 45,
  "description": "Classic custard-style ice cream where real vanilla (and its vanillin) takes centre stage. Sample recipe: replace or delete me.",
  "ingredients": "## Custard\n500 ml double cream\n250 ml whole milk\n1 vanilla pod\n5 egg yolks\n120 g sugar\n1 pinch salt\n## To finish\n1 tsp vanilla extract",
  "steps": "Split the vanilla pod lengthways, scrape out the seeds and add both pod and seeds to the cream and milk. Heat gently until steaming, then leave to infuse for 20 minutes.\nWhisk the egg yolks, sugar and salt until pale.\nReheat the cream, then slowly pour it over the yolks while whisking.\nReturn to the pan and cook on low heat, stirring, until it coats the back of a spoon (about 80 °C). Do not boil.\nStrain, stir in the vanilla extract and chill fully, ideally overnight.\nChurn in an ice cream machine, then freeze for at least 2 hours.",
  "notes": "No machine: freeze in a tub and stir hard every 40 minutes for 3 hours. Vanilla pods give the best flavour; extract alone works in a pinch.",
  "source": "",
  "updated": "2026-12-22"
 }
];

	// First sign-in to an empty database: add the sample recipe once.
	async function seedIfEmpty() {
		if (DEMO || !state.authed || state.all.length || (LS && LS.getItem('rx-seeded'))) return;
		try {
			for (const s of SAMPLE) {
				const r = await api('save', { pass: state.pass, recipe: { ...s, id: '' } });
				if (r.ok) state.all.push(normalise(r.recipe));
				else { state.notice = `Could not add the sample recipe (${r.error}). Check the Firestore rules and that you are signed in.`; return; }
			}
			LS?.setItem('rx-seeded', '1');
		} catch (e) { state.notice = `Could not add the sample recipe: ${e.message}`; }
	}

	/* ================= favourites + ratings (per signed-in user) ================= */
	state.prefs = { fav: [], rating: {} };
	state.favOnly = false;
	state.ratings = []; state.uid = '';
	const isFav = (id) => state.prefs.fav.includes(id);
	function ratingStats(id) {
		const rs = state.ratings.filter((x) => x.recipe === id);
		return { n: rs.length, avg: rs.length ? rs.reduce((s, x) => s + x.value, 0) / rs.length : 0 };
	}
	const scoreHTML = (id) => { const s = ratingStats(id); return s.n ? `${starsHTML(Math.round(s.avg))}<strong>${s.avg.toFixed(1)}</strong><span>overall · ${s.n} rating${s.n > 1 ? 's' : ''}</span>` : '<span>No ratings yet</span>'; };
	const avgText = (id) => { const s = ratingStats(id); return s.n ? `Average ${s.avg.toFixed(1)} from ${s.n} rating${s.n > 1 ? 's' : ''}` : 'No ratings yet'; };
	async function ratingsLoad() {
		if (!state.authed) { state.ratings = []; return; }
		const r = await api('ratingsGet', { pass: state.pass });
		if (!r.ok) return;
		state.ratings = r.ratings; state.uid = r.uid;
		// one-time move of ratings that used to live in the personal record
		const legacy = state.prefs.rating || {};
		for (const id of Object.keys(legacy)) {
			if (legacy[id] > 0 && !state.ratings.some((x) => x.recipe === id && x.uid === state.uid)) {
				await api('ratingSet', { pass: state.pass, recipe: id, value: legacy[id] });
				state.ratings.push({ recipe: id, uid: state.uid, value: legacy[id] });
			}
		}
		state.prefs.rating = {};
		state.ratings.filter((x) => x.uid === state.uid).forEach((x) => (state.prefs.rating[x.recipe] = x.value));
	}
	async function setRating(id, v) {
		state.ratings = state.ratings.filter((x) => !(x.recipe === id && x.uid === state.uid));
		if (v > 0) state.ratings.push({ recipe: id, uid: state.uid, value: v });
		state.prefs.rating[id] = v;
		const r = await api('ratingSet', { pass: state.pass, recipe: id, value: v });
		if (!r.ok) { const el = $('#rx-avg'); if (el) el.textContent = 'Could not save your rating. Check your connection.'; }
	}
	const ratingOf = (id) => state.prefs.rating[id] || 0;
	let prefTimer;
	function prefSave() {
		store.set('rx-pref-cache', state.prefs);
		clearTimeout(prefTimer);
		prefTimer = setTimeout(async () => {
			const r = await api('prefSave', { pass: state.pass, prefs: state.prefs });
			if (!r.ok) { state.notice = 'Could not save your favourites or ratings. Check your connection.'; }
		}, 300);
	}
	async function prefLoad() {
		if (!state.authed) { state.prefs = { fav: [], rating: {} }; return; }
		const cached = store.get('rx-pref-cache');
		if (cached) state.prefs = cached;
		const r = await api('prefGet', { pass: state.pass });
		if (r.ok) { state.prefs = r.prefs; store.set('rx-pref-cache', state.prefs); }
	}
	const starsHTML = (n) => `<span class="rx-stars" role="img" aria-label="${n} out of 5 stars">${[1, 2, 3, 4, 5].map((i) => `<svg class="icon${i <= n ? ' on' : ''}" aria-hidden="true"><use href="#rx-star"></use></svg>`).join('')}</span>`;

	/* ================= shopping list ================= */
	state.shop = [];
	const unitKey = (u) => { const b = u.toLowerCase().replace(/s$/, ''); return b; };
	const shopText = (i) => {
		if (i.q === null) return i.n;
		const f = fmtQty(i.q, i.u);
		return `${f.text}${f.unit ? ' ' + f.unit : ''} ${i.n}`.trim();
	};

	function shopAdd(p, factor, title) {
		let item;
		if (p.text !== undefined) item = { k: 't|' + p.text.toLowerCase(), q: null, u: '', n: p.text, from: [title], done: false };
		else {
			const q = (p.hi ?? p.lo) * factor;
			item = { k: 'q|' + unitKey(p.unit) + '|' + p.rest.toLowerCase(), q, u: p.unit, n: p.rest, from: [title], done: false };
		}
		const ex = state.shop.find((x) => x.k === item.k);
		if (ex) {
			if (ex.q !== null && item.q !== null) ex.q += item.q;
			ex.done = false;
			if (!ex.from.includes(title)) ex.from.push(title);
		} else state.shop.push(item);
	}

	let shopTimer;
	async function shopSave() {
		store.set('rx-shop-cache', state.shop);
		clearTimeout(shopTimer);
		shopTimer = setTimeout(async () => {
			const r = await api('shopSave', { pass: state.pass, items: state.shop });
			const el = $('#rx-shop-status');
			if (el) el.textContent = r.ok ? '' : 'Not saved: check your connection.';
		}, 300);
	}

	async function shopLoad() {
		if (!state.authed) { state.shop = []; return; }
		const cached = store.get('rx-shop-cache');
		if (cached) state.shop = cached;
		const r = await api('shopGet', { pass: state.pass });
		if (r.ok) { state.shop = r.items; store.set('rx-shop-cache', state.shop); }
	}

	function chrome() {
		const a = $('#rx-shop-link');
		if (!a) return;
		a.hidden = !state.authed;
		const n = state.shop.filter((i) => !i.done).length;
		$('.rx-shop-n', a).textContent = n ? String(n) : '';
	}

	function shopExportText() {
		const open = state.shop.filter((i) => !i.done);
		return 'Shopping list\n' + open.map((i) => `- ${shopText(i)}`).join('\n');
	}

	function shopView() {
		document.title = 'Shopping list — Recipes';
		const items = state.shop.slice().sort((a, b) => a.done - b.done);
		app().innerHTML = `${banner()}
		<div class="rx-detail-top"><a class="rx-link" href="#/">← All recipes</a><span class="rx-actions">
			<button type="button" class="rx-btn" data-act="shop-copy">Copy</button>
			${navigator.share ? '<button type="button" class="rx-btn" data-act="shop-share">Share</button>' : ''}
			<button type="button" class="rx-btn" data-act="print">Print</button></span></div>
		<h2 class="rx-shop-title">Shopping list</h2>
		<form class="rx-shop-add" data-form="shop-add"><input name="item" placeholder="Add an item, e.g. 2 lemons" autocomplete="off" required><button class="rx-btn rx-primary" type="submit">Add</button></form>
		${items.length ? `<ul class="rx-ing rx-shoplist">${items.map((i) => `<li><label><input type="checkbox" data-shop-done="${esc(i.k)}"${i.done ? ' checked' : ''}><span>${esc(shopText(i))}${i.from.length ? `<small>${esc(i.from.join(', '))}</small>` : ''}</span></label><button type="button" class="rx-x" data-shop-del="${esc(i.k)}" aria-label="Remove ${esc(i.n)}">×</button></li>`).join('')}</ul>` : '<p class="empty-state">Nothing here yet. Open a recipe and choose “Add to shopping list”.</p>'}
		<p class="rx-shop-foot"><button type="button" class="rx-link" data-act="shop-clear-done">Clear ticked</button> <button type="button" class="rx-link" data-act="shop-clear-all">Clear all</button> <span id="rx-shop-status" class="rx-err"></span></p>`;
		chrome();
	}

	function addDialog(r) {
		const dlg = document.createElement('dialog');
		dlg.className = 'rx-dialog';
		const factor = state.servings / r.servings;
		let rows = '';
		const parsed = [];
		for (const line of r.ingredients.split('\n')) {
			const p = parseIngredient(line);
			if (!p) continue;
			if (p.header) { rows += `<h4 class="rx-group">${esc(p.header)}</h4>`; continue; }
			parsed.push(p);
			const body = p.text !== undefined ? esc(p.text) : renderIngredientText(p, factor);
			rows += `<label class="rx-pick"><input type="checkbox" checked data-i="${parsed.length - 1}"><span>${body}</span></label>`;
		}
		dlg.innerHTML = `<form method="dialog"><h3>Add to shopping list</h3>
			<p class="rx-hint">Untick what you already have at home. Quantities are for ${state.servings} servings.</p>
			<p><button type="button" class="rx-link" data-all="1">Tick all</button> <button type="button" class="rx-link" data-all="0">Untick all</button></p>
			<div class="rx-picklist">${rows}</div>
			<div class="rx-formbar"><button type="button" class="rx-btn" data-cancel>Cancel</button><button type="submit" class="rx-btn rx-primary" value="ok">Add <span class="rx-cnt"></span></button></div></form>`;
		document.body.appendChild(dlg);
		const count = () => { $('.rx-cnt', dlg).textContent = `(${$$('input[data-i]:checked', dlg).length})`; };
		count();
		dlg.addEventListener('change', count);
		dlg.addEventListener('click', (e) => {
			const t = e.target;
			if (t.dataset.all !== undefined) { $$('input[data-i]', dlg).forEach((c) => (c.checked = t.dataset.all === '1')); count(); }
			if (t.hasAttribute('data-cancel') || t === dlg) dlg.close();
		});
		dlg.addEventListener('close', () => {
			if (dlg.returnValue === 'ok') {
				$$('input[data-i]:checked', dlg).forEach((c) => shopAdd(parsed[+c.dataset.i], factor, r.title));
				shopSave(); chrome();
				const b = $('[data-act="shop-add"]');
				if (b) { b.textContent = 'Added ✓'; setTimeout(() => { b.textContent = 'Add to shopping list'; }, 2000); }
			}
			dlg.remove();
		});
		dlg.showModal();
	}

	/* Photo focus: one object-position drives both the list card (16:10) and the recipe banner (16:7). */
	const FRAMES = { card: 16 / 10, banner: 16 / 7 };
	function initFocus() {
		const box = $('.rx-focus');
		if (!box || box.dataset.ready) return;
		box.dataset.ready = '1';
		const img = $('img', box);
		const xin = $('[name=imgx]');
		const yin = $('[name=imgy]');
		const draw = () => {
			const W = img.naturalWidth, H = img.naturalHeight;
			if (!W || !H) return;
			const fx = +xin.value / 100, fy = +yin.value / 100;
			Object.keys(FRAMES).forEach((k) => {
				const A = FRAMES[k];
				const wf = W / H > A ? (A * H) / W : 1;
				const hf = W / H > A ? 1 : W / (A * H);
				const el = $('.rx-fr-' + k, box);
				el.style.width = `${wf * 100}%`; el.style.height = `${hf * 100}%`;
				el.style.left = `${(1 - wf) * fx * 100}%`; el.style.top = `${(1 - hf) * fy * 100}%`;
			});
		};
		const set = (x, y) => {
			xin.value = Math.round(Math.min(100, Math.max(0, x)));
			yin.value = Math.round(Math.min(100, Math.max(0, y)));
			draw();
		};
		const pt = (e) => { const r = img.getBoundingClientRect(); set(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100); };
		box.addEventListener('pointerdown', (e) => { box.setPointerCapture(e.pointerId); pt(e); box.dataset.drag = '1'; });
		box.addEventListener('pointermove', (e) => { if (box.dataset.drag) pt(e); });
		box.addEventListener('pointerup', () => { delete box.dataset.drag; });
		box.addEventListener('keydown', (e) => {
			const d = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key];
			if (d) { e.preventDefault(); set(+xin.value + d[0], +yin.value + d[1]); }
		});
		img.addEventListener('load', draw);
		if (img.complete) draw();
	}

	function importDialog() {
		const dlg = document.createElement('dialog');
		dlg.className = 'rx-dialog';
		dlg.innerHTML = `<form method="dialog"><h3>Import recipes</h3>
			<p class="rx-hint">Paste a JSON list of recipes.</p>
			<textarea rows="10" spellcheck="false" placeholder='[{"title": "...", "visibility": "public"}]' style="width:100%;font:inherit;font-size:.9rem;padding:10px;border:1px solid var(--border-strong);border-radius:10px"></textarea>
			<p class="rx-err" role="alert"></p>
			<div class="rx-formbar"><button type="button" class="rx-btn" data-cancel>Cancel</button><button type="button" class="rx-btn rx-primary" data-go>Import</button></div></form>`;
		document.body.appendChild(dlg);
		dlg.addEventListener('click', async (e) => {
			if (e.target.hasAttribute('data-cancel')) dlg.close();
			if (e.target.hasAttribute('data-go')) {
				const err = $('.rx-err', dlg);
				let list;
				try { list = JSON.parse($('textarea', dlg).value); if (!Array.isArray(list)) list = [list]; } catch { err.textContent = 'That is not valid JSON.'; return; }
				e.target.disabled = true;
				let n = 0;
				for (const rec of list) {
					const r = await api('save', { pass: state.pass, recipe: { ...rec, id: '', author: rec.author || (LS && LS.getItem('rx-name')) || '' } });
					if (!r.ok) { err.textContent = `Stopped after ${n} recipe(s): ${r.error}`; e.target.disabled = false; return; }
					state.all.push(normalise(r.recipe)); n += 1;
				}
				dlg.close(); updateResults();
			}
		});
		dlg.addEventListener('close', () => dlg.remove());
		dlg.showModal();
	}

	function resizeImage(file, max, q) {
		return new Promise((resolve, reject) => {
			const img = new Image();
			const url = URL.createObjectURL(file);
			img.onload = () => {
				const s = Math.min(1, max / Math.max(img.width, img.height));
				const c = document.createElement('canvas');
				c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
				c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
				URL.revokeObjectURL(url);
				resolve(c.toDataURL('image/jpeg', q));
			};
			img.onerror = () => reject(new Error('Could not read that image'));
			img.src = url;
		});
	}

	/* ================= derived data ================= */
	const byId = (id) => state.all.find((r) => r.id === id);
	const scoped = () => state.all.filter((r) => state.scope === 'all' || r.visibility === state.scope);

	function matches(r) {
		if (state.favOnly && state.authed && !isFav(r.id)) return false;
		if (state.cat && (r.category || 'Other') !== state.cat) return false;
		for (const t of state.tags) if (!r.tags.includes(t)) return false;
		const q = state.q.trim().toLowerCase();
		if (!q) return true;
		const hay = [r.title, r.description, r.category, r.tags.join(' '), r.ingredients].join(' ').toLowerCase();
		return q.split(/\s+/).every((w) => hay.includes(w));
	}

	function sorted(list) {
		const s = state.sort === 'rating' && !state.authed ? 'updated' : state.sort;
		return list.slice().sort((a, b) => s === 'rating' ? ratingStats(b.id).avg - ratingStats(a.id).avg || ratingOf(b.id) - ratingOf(a.id) || a.title.localeCompare(b.title) : s === 'title' ? a.title.localeCompare(b.title) : s === 'time' ? (a.time || 1e9) - (b.time || 1e9) || a.title.localeCompare(b.title) : (b.updated || '').localeCompare(a.updated || ''));
	}

	/* ================= views ================= */
	function banner() {
		let h = '';
		if (DEMO) h += `<div class="rx-banner"><strong>Demo mode.</strong> Recipes are stored in this browser only and can be lost. Demo passcode: <code>demo</code>. Connect Firebase in <code>assets/js/recipes.js</code> to save for real.</div>`;
		if (state.notice) h += `<div class="rx-banner rx-warn" role="status">${esc(state.notice)}</div>`;
		return h;
	}

	function listView() {
		document.title = 'Recipes — Sam Stricker';
		const sc = state.scope;
		app().innerHTML = `${banner()}
		<div class="rx-bar">
			<label class="rx-search"><span class="visually-hidden">Search recipes</span>
				<input id="rx-q" type="search" placeholder="Search recipes, ingredients, tags…" value="${esc(state.q)}" autocomplete="off" enterkeyhint="search"></label>
			<label class="rx-select"><span class="visually-hidden">Sort</span>
				<select id="rx-sort"><option value="updated">Newest</option><option value="title">A–Z</option><option value="time">Quickest</option>${state.authed ? '<option value="rating">Top rated</option>' : ''}</select></label>
			${state.authed ? `<button type="button" class="rx-btn" data-act="favonly" aria-pressed="${state.favOnly}"><svg class="icon rx-lock" aria-hidden="true"><use href="#rx-heart"></use></svg>Favourites</button>` : ''}
			<button type="button" class="rx-btn" data-act="group" aria-pressed="${state.group}">Sections</button>
			${state.authed ? '<button type="button" class="rx-btn rx-primary" data-act="new">+ New</button><button type="button" class="rx-btn" data-act="lock">Lock</button>' : `<button type="button" class="rx-btn" data-act="gate">${LOCK}Unlock</button>`}
		</div>
		<div class="rx-scope" role="tablist" aria-label="Collection">
			${['all', 'public', 'private'].map((k) => `<button type="button" role="tab" aria-selected="${sc === k}" data-scope="${k}">${k === 'all' ? 'All' : k === 'public' ? 'Public' : 'Private'}</button>`).join('')}
		</div>
		<div id="rx-filters"></div><div id="rx-results"></div>
		${state.authed ? '<p class="rx-foot"><button type="button" class="rx-link" data-act="import">Import recipes</button></p>' : ''}`;
		$('#rx-sort').value = state.sort;
		updateResults();
	}

	function updateResults() {
		const base = scoped();
		const cats = {};
		const tagCount = {};
		base.forEach((r) => {
			const c = r.category || 'Other';
			cats[c] = (cats[c] || 0) + 1;
			r.tags.forEach((t) => (tagCount[t] = (tagCount[t] || 0) + 1));
		});
		// scope tab labels
		$$('.rx-scope [data-scope]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.scope === state.scope)));
		const catNames = Object.keys(cats).sort(bySection);
		let tagNames = Object.keys(tagCount).sort((a, b) => tagCount[b] - tagCount[a] || a.localeCompare(b));
		const LIMIT = 14;
		const shown = state.allTags ? tagNames : tagNames.filter((t, i) => i < LIMIT || state.tags.has(t));
		$('#rx-filters').innerHTML = `
			${catNames.length > 1 ? `<div class="rx-cats" role="group" aria-label="Sections"><button type="button" class="rx-pill" aria-pressed="${!state.cat}" data-cat="">All sections</button>${catNames.map((c) => `<button type="button" class="rx-pill" aria-pressed="${state.cat === c}" data-cat="${esc(c)}">${esc(c)} <i>${cats[c]}</i></button>`).join('')}</div>` : ''}
			${tagNames.length ? `<div class="rx-tags" role="group" aria-label="Tags">${shown.map((t) => `<button type="button" class="rx-tag" aria-pressed="${state.tags.has(t)}" data-tag="${esc(t)}">#${esc(t)} <i>${tagCount[t]}</i></button>`).join('')}${tagNames.length > LIMIT ? `<button type="button" class="rx-link" data-act="alltags">${state.allTags ? 'Fewer tags' : `All ${tagNames.length} tags`}</button>` : ''}</div>` : ''}`;

		const res = $('#rx-results');
		if (state.scope === 'private' && !state.authed) {
			res.innerHTML = gateHTML();
			return;
		}
		const list = sorted(base.filter(matches));
		const active = state.q || state.cat || state.tags.size;
		let html = `<p class="rx-count">${list.length} recipe${list.length === 1 ? '' : 's'}${active ? ' <button type="button" class="rx-link" data-act="clear">Clear filters</button>' : ''}</p>`;
		if (!list.length && !state.all.length && state.authed) html += '<p class="empty-state">No recipes yet.</p><p><button type="button" class="rx-btn rx-primary" data-act="new">+ New recipe</button></p>';
		else if (!list.length) html += '<p class="empty-state">No recipes match. Try fewer filters.</p>';
		else if (state.group) {
			const groups = {};
			list.forEach((r) => (groups[r.category || 'Other'] = groups[r.category || 'Other'] || []).push(r));
			Object.keys(groups).sort(bySection).forEach((g) => {
				html += `<h2 class="rx-section">${esc(g)}</h2><div class="rx-grid">${groups[g].map(cardHTML).join('')}</div>`;
			});
		} else html += `<div class="rx-grid">${list.map(cardHTML).join('')}</div>`;
		if (state.scope === 'all' && !state.authed) html += '<p class="rx-hint">Private recipes are hidden. <button type="button" class="rx-link" data-act="gate">Unlock</button></p>';
		res.innerHTML = html;
		$$('[data-act="group"]').forEach((b) => b.setAttribute('aria-pressed', String(state.group)));
	}

	function cardHTML(r) {
		const rt = ratingOf(r.id);
		const foot = state.authed ? `<div class="rx-card-foot"><span class="rx-rated">${starsHTML(rt)}${ratingStats(r.id).n ? `<small>${ratingStats(r.id).avg.toFixed(1)} avg · ${ratingStats(r.id).n}</small>` : ''}</span><button type="button" class="rx-fav" data-fav="${esc(r.id)}" aria-pressed="${isFav(r.id)}" aria-label="Favourite ${esc(r.title)}"><svg class="icon" aria-hidden="true"><use href="#rx-heart"></use></svg></button></div>` : '';
		return `<div class="rx-cardwrap${state.authed ? ' has-foot' : ''}"><a class="rx-card" href="#/r/${encodeURIComponent(r.id)}">
			${r.image ? `<img class="rx-card-img" src="${esc(r.image)}" alt="" loading="lazy" style="object-position:${r.imgx}% ${r.imgy}%">` : ''}
			<span class="rx-card-top">${r.visibility === 'private' ? `<span class="rx-badge">${LOCK}Private</span>` : ''}${r.time ? `<span class="rx-meta">${r.time} min</span>` : ''}<span class="rx-meta">${r.servings} serv.</span></span>
			<h3>${esc(r.title)}</h3>
			${r.description ? `<p>${esc(r.description)}</p>` : ''}
			<span class="rx-card-tags">${r.tags.slice(0, 5).map((t) => `<span>#${esc(t)}</span>`).join('')}</span></a>${foot}</div>`;
	}

	function gateHTML() {
		return `<form class="rx-gate" data-form="unlock">
			<span class="rx-gate-icon">${LOCK}</span><h2>Private recipes</h2><p>${DEMO ? 'Demo: any email, passcode <code>demo</code>.' : 'Sign in to see and edit them.'}</p>
			<input type="email" name="email" placeholder="Email" autocomplete="username" autocapitalize="none" value="${esc((LS && LS.getItem('rx-email')) || '')}" required>
			<input type="password" name="pass" placeholder="Password" autocomplete="current-password" required>
			<label class="rx-check"><input type="checkbox" name="remember"> Remember on this device</label>
			<button class="rx-btn rx-primary" type="submit">${LOCK}Unlock</button>
			<p class="rx-err" role="alert"></p></form>`;
	}

	let wake = null;
	async function setWake(on) {
		try {
			if (on && 'wakeLock' in navigator) wake = await navigator.wakeLock.request('screen');
			else if (wake) { await wake.release(); wake = null; }
		} catch { wake = null; }
	}

	function detailView(r) {
		setWake(false);
		document.title = `${r.title} — Recipes`;
		state.servings = r.servings;
		app().innerHTML = `${banner()}
		<article class="rx-detail">
			<div class="rx-detail-top"><a class="rx-link" href="#/">← All recipes</a>
				<span class="rx-actions">
					${state.authed ? '<button type="button" class="rx-btn" data-act="shop-add">Add to shopping list</button>' : ''}
					<button type="button" class="rx-btn" data-act="cook" aria-pressed="false">Cooking mode</button>
					<button type="button" class="rx-btn" data-act="print">Save as PDF</button>
					${state.authed ? `<a class="rx-btn" href="#/edit/${encodeURIComponent(r.id)}">Edit</a>` : ''}</span></div>
			${r.image ? `<img class="rx-hero-img" src="${esc(r.image)}" alt="${esc(r.title)}" style="object-position:${r.imgx}% ${r.imgy}%">` : ''}
			<header><p class="rx-crumbs">${r.visibility === 'private' ? `<span class="rx-badge">${LOCK}Private</span> ` : ''}${esc(r.category || 'Other')}${r.time ? ` · ${r.time} min` : ''}</p>
				<h2>${esc(r.title)}</h2>
				${r.description ? `<p class="rx-desc">${esc(r.description)}</p>` : ''}
				<p class="rx-card-tags">${r.tags.map((t) => `<a href="#/" data-gotag="${esc(t)}">#${esc(t)}</a>`).join('')}</p></header>
			${state.authed ? `<p class="rx-score" id="rx-avg">${scoreHTML(r.id)}</p>` : ''}
			${state.authed ? `<div class="rx-mine"><button type="button" class="rx-btn" data-fav="${esc(r.id)}" aria-pressed="${isFav(r.id)}"><svg class="icon rx-lock" aria-hidden="true"><use href="#rx-heart"></use></svg>Favourite</button>
				<span class="rx-rate" role="group" aria-label="Your rating">${[1, 2, 3, 4, 5].map((i) => `<button type="button" class="rx-star${i <= ratingOf(r.id) ? ' on' : ''}" data-rate="${i}" aria-label="${i} star${i > 1 ? 's' : ''}"><svg class="icon" aria-hidden="true"><use href="#rx-star"></use></svg></button>`).join('')}<button type="button" class="rx-link" data-rate="0">${ratingOf(r.id) ? 'Clear' : '0 / 5'}</button></span></div>` : ''}
			<div class="rx-cols">
				<section class="rx-ings"><div class="rx-scale"><span>Servings</span>
					<button type="button" class="rx-step" data-serv="-1" aria-label="Fewer servings">−</button>
					<input id="rx-serv" type="number" inputmode="decimal" min="0.5" step="0.5" value="${r.servings}" aria-label="Servings">
					<button type="button" class="rx-step" data-serv="1" aria-label="More servings">+</button>
					<button type="button" class="rx-link" data-serv="reset" ${''}>Reset</button></div>
					<h3>Ingredients</h3><div id="rx-ing">${ingredientsHTML(r.ingredients, 1)}</div></section>
				<section class="rx-method"><h3>Method</h3>${stepsHTML(r.steps) || '<p class="empty-state">No steps yet.</p>'}
					${r.notes ? `<div class="rx-notes"><h3>Notes</h3><p>${esc(r.notes).replace(/\n/g, '<br>')}</p></div>` : ''}
					${r.author ? `<p class="rx-src">Added by ${esc(r.author)}</p>` : ''}
					${r.source ? `<p class="rx-src">Source: ${/^https?:\/\//i.test(r.source) ? `<a href="${esc(r.source)}" target="_blank" rel="noopener noreferrer">${esc(r.source)}</a>` : esc(r.source)}</p>` : ''}</section>
			</div></article>`;
		window.scrollTo(0, 0);
	}

	function rescale(r, n) {
		n = Math.max(0.5, Math.round(n * 2) / 2 || r.servings);
		state.servings = n;
		$('#rx-serv').value = n;
		$('#rx-ing').innerHTML = ingredientsHTML(r.ingredients, n / r.servings);
	}

	function formView(r) {
		const isNew = !r;
		r = r || { id: '', title: '', visibility: 'private', category: '', tags: [], servings: 4, time: 30, description: '', ingredients: '', steps: '', notes: '', source: '', updated: '' };
		document.title = (isNew ? 'New recipe' : `Edit ${r.title}`) + ' — Recipes';
		const custom = [...new Set(state.all.map((x) => x.category).filter((c) => c && secRank(c) === 100))].sort();
		const known = SECTIONS.find((s) => s.toLowerCase() === (r.category || '').toLowerCase());
		const cur = !r.category ? '' : known || r.category;
		const opts = ['', ...SECTIONS, ...custom];
		if (cur && !opts.includes(cur)) opts.push(cur);
		const tags = [...new Set(state.all.flatMap((x) => x.tags))].sort();
		app().innerHTML = `${banner()}
		<form class="rx-form" data-form="save" data-id="${esc(r.id)}" data-base="${esc(r.updated)}">
			<div class="rx-detail-top"><a class="rx-link" href="#/${isNew ? '' : 'r/' + encodeURIComponent(r.id)}">← Cancel</a><h2>${isNew ? 'New recipe' : 'Edit recipe'}</h2></div>
			<label>Title<input name="title" required maxlength="200" value="${esc(r.title)}"></label>
			<div class="rx-row">
				<label>Visibility<select name="visibility"><option value="private"${r.visibility === 'private' ? ' selected' : ''}>Private</option><option value="public"${r.visibility === 'public' ? ' selected' : ''}>Public</option></select></label>
				<label>Section<select name="categorySel">${opts.map((o) => `<option value="${esc(o)}"${o === cur ? ' selected' : ''}>${o ? esc(o) : 'No section (Other)'}</option>`).join('')}<option value="__new__">+ New section…</option></select>
					<input name="newcat" maxlength="40" placeholder="Name of the new section" hidden></label>
				<label>Servings<input name="servings" type="number" inputmode="decimal" min="0.5" step="0.5" value="${r.servings}"></label>
				<label>Time (min)<input name="time" type="number" inputmode="numeric" min="0" value="${r.time || ''}"></label>
			</div>
			<div class="rx-imgfield"><span class="rx-label">Photo</span>
				<input type="hidden" name="image" value="${esc(r.image)}">
				<input type="hidden" name="imgx" value="${r.imgx}"><input type="hidden" name="imgy" value="${r.imgy}">
				<div class="rx-imgprev"${r.image ? '' : ' hidden'}>
					<div class="rx-focus" tabindex="0" role="application" aria-label="Choose the focus of the photo. Drag, or use the arrow keys.">
						<img alt="" src="${esc(r.image)}"><span class="rx-fr rx-fr-card"><i>List</i></span><span class="rx-fr rx-fr-banner"><i>Recipe page</i></span>
					</div>
					<p class="rx-hint">Drag on the photo to choose what stays in view. The two outlines show the crop in the list and on the recipe page.</p>
				</div>
				<div class="rx-imgbtns"><label class="rx-btn">Choose photo<input id="rx-file" class="visually-hidden" type="file" accept="image/*"></label>
					<button type="button" class="rx-btn" data-act="img-remove"${r.image ? '' : ' hidden'}>Remove photo</button></div>
				<p class="rx-err" id="rx-img-err"></p></div>
			<label>Short description<input name="description" maxlength="300" value="${esc(r.description)}"></label>
			<label>Tags <small>comma separated</small><input name="tags" value="${esc(r.tags.join(', '))}" autocapitalize="none"></label>
			${tags.length ? `<p class="rx-tagpick">${tags.map((t) => `<button type="button" class="rx-tag" data-pick="${esc(t)}">#${esc(t)}</button>`).join('')}</p>` : ''}
			<label>Ingredients <small>one per line, e.g. “200 g flour”, “1 1/2 tsp salt”. “## Name” starts a group. Start a line with “=” to never scale it.</small>
				<textarea name="ingredients" rows="10" spellcheck="false">${esc(r.ingredients)}</textarea></label>
			<label>Method <small>one step per line</small><textarea name="steps" rows="8">${esc(r.steps)}</textarea></label>
			<label>Notes<textarea name="notes" rows="3">${esc(r.notes)}</textarea></label>
			<label>Added by<input name="author" maxlength="80" value="${esc(r.author || (LS && LS.getItem('rx-name')) || '')}"></label>
			<label>Source <small>link or name</small><input name="source" maxlength="500" value="${esc(r.source)}"></label>
			<p class="rx-err" role="alert"></p>
			<div class="rx-formbar"><button class="rx-btn rx-primary" type="submit">Save recipe</button>
				${isNew ? '' : '<button type="button" class="rx-btn rx-danger" data-act="delete">Delete</button>'}</div>
		</form>`;
		window.scrollTo(0, 0);
		initFocus();
	}

	/* ================= routing ================= */
	function route() {
		setWake(false);
		chrome();
		const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
		const [kind, ...rest] = h.split('/');
		const id = rest.join('/');
		if (kind === 'r' && byId(id)) return detailView(byId(id));
		if (kind === 'list' && state.authed) return shopView();
		if (kind === 'new' && state.authed) return formView(null);
		if (kind === 'edit' && state.authed && byId(id)) return formView(byId(id));
		listView();
	}

	/* ================= events ================= */
	async function unlock(form) {
		const pass = form.pass.value;
		const err = $('.rx-err', form);
		const btn = $('button[type=submit]', form);
		btn.disabled = true; err.textContent = '';
		const email = (form.email.value || '').trim();
		if (!DEMO && LS) LS.setItem('rx-email', email);
		let r = await api('login', { pass, email });
		const token = r.ok ? r.token : '';
		if (r.ok && LS) LS.setItem('rx-name', r.name || prettyName(email));
		if (r.ok) r = await api('list', { pass: token });
		btn.disabled = false;
		if (!r.ok) { err.textContent = r.error === 'locked' ? 'Too many attempts. Try again later.' : r.error === 'auth' ? 'Wrong email or password.' : 'Could not reach the database.'; return; }
		state.pass = token; state.remember = form.remember.checked;
		setPass(token, state.remember);
		state.all = r.recipes.map(normalise); state.authed = true; state.notice = '';
		await seedIfEmpty();
		await shopLoad();
		await prefLoad();
		await ratingsLoad();
		cacheSave();
		route();
	}

	async function save(form) {
		const f = new FormData(form);
		const err = $('.rx-err', form);
		const btn = $('button[type=submit]', form);
		btn.disabled = true; err.textContent = '';
		const rec = Object.fromEntries(f.entries());
		rec.category = rec.categorySel === '__new__' ? String(rec.newcat || '').trim().replace(/^./, (c) => c.toUpperCase()) : rec.categorySel;
		rec.id = form.dataset.id; rec.baseUpdated = form.dataset.base;
		rec.tags = String(rec.tags || '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
		const r = await api('save', { pass: state.pass, recipe: rec });
		btn.disabled = false;
		if (!r.ok) { err.textContent = r.error === 'conflict' ? 'This recipe was changed on another device. Reload the page and re-apply your edit.' : r.error === 'network' ? 'Could not reach the database. Nothing was saved.' : `Not saved: ${r.error}`; return; }
		const nr = normalise(r.recipe);
		const i = state.all.findIndex((x) => x.id === nr.id);
		if (i < 0) state.all.push(nr); else state.all[i] = nr;
		location.hash = `#/r/${encodeURIComponent(nr.id)}`;
	}

	function bind() {
		const root = app();
		let timer;
		root.addEventListener('input', (e) => {
			if (e.target.id === 'rx-q') { clearTimeout(timer); timer = setTimeout(() => { state.q = e.target.value; updateResults(); }, 120); }
			if (e.target.id === 'rx-serv') { const r = byId(decodeURIComponent(location.hash.split('/')[2] || '')); if (r && +e.target.value > 0) { state.servings = +e.target.value; $('#rx-ing').innerHTML = ingredientsHTML(r.ingredients, state.servings / r.servings); } }
		});
		root.addEventListener('change', async (e) => {
			if (e.target.name === 'categorySel') {
				const n = $('[name=newcat]');
				n.hidden = e.target.value !== '__new__';
				if (!n.hidden) n.focus();
			}
			if (e.target.id === 'rx-file' && e.target.files[0]) {
				const err = $('#rx-img-err');
				err.textContent = 'Processing…';
				try {
					let data = await resizeImage(e.target.files[0], 1000, 0.78);
					if (data.length > 700000) data = await resizeImage(e.target.files[0], 800, 0.62);
					if (data.length > 800000) throw new Error('Image is too large even after shrinking. Try a smaller photo.');
					$('[name=image]').value = data;
					$('.rx-imgprev img').src = data;
					$('[name=imgx]').value = 50; $('[name=imgy]').value = 50;
					$('.rx-imgprev').hidden = false;
					initFocus();
					$('[data-act="img-remove"]').hidden = false;
					err.textContent = '';
				} catch (x) { err.textContent = x.message; }
			}
			if (e.target.dataset.shopDone) { const it = state.shop.find((i) => i.k === e.target.dataset.shopDone); if (it) { it.done = e.target.checked; shopSave(); chrome(); } }
			if (e.target.id === 'rx-sort') { state.sort = e.target.value; updateResults(); }
			if (e.target.id === 'rx-serv') { const r = byId(decodeURIComponent(location.hash.split('/')[2] || '')); if (r) rescale(r, +e.target.value); }
		});
		root.addEventListener('submit', (e) => {
			const f = e.target.closest('form');
			if (!f) return;
			e.preventDefault();
			if (f.dataset.form === 'unlock') unlock(f);
			if (f.dataset.form === 'save') save(f);
			if (f.dataset.form === 'shop-add') {
				const text = f.item.value.trim();
				if (text) { shopAdd(parseIngredient(text) || { text }, 1, 'Added by hand'); shopSave(); shopView(); }
			}
		});
		root.addEventListener('click', async (e) => {
			const t = e.target.closest('button, a');
			if (!t) return;
			const d = t.dataset;
			if (d.fav) {
				e.preventDefault();
				const f = state.prefs.fav;
				const i = f.indexOf(d.fav);
				if (i < 0) f.push(d.fav); else f.splice(i, 1);
				t.setAttribute('aria-pressed', String(i < 0));
				prefSave();
				if (state.favOnly && !$('.rx-detail')) updateResults();
			}
			else if (d.rate !== undefined && t.closest('.rx-rate')) {
				const id = decodeURIComponent(location.hash.split('/')[2] || '');
				$$('.rx-star', t.closest('.rx-rate')).forEach((b, i) => b.classList.toggle('on', i < +d.rate));
				$('[data-rate="0"]', t.closest('.rx-rate')).textContent = +d.rate ? 'Clear' : '0 / 5';
				setRating(id, +d.rate).then(() => { const el = $('#rx-avg'); if (el && !/Could not/.test(el.textContent)) el.innerHTML = scoreHTML(id); });
			}
			else if (d.shopDel) { state.shop = state.shop.filter((i) => i.k !== d.shopDel); shopSave(); shopView(); }
			else if (d.scope) { state.scope = d.scope; updateResults(); }
			else if (d.cat !== undefined && t.classList.contains('rx-pill')) { state.cat = d.cat; updateResults(); }
			else if (d.tag && t.classList.contains('rx-tag')) { state.tags.has(d.tag) ? state.tags.delete(d.tag) : state.tags.add(d.tag); updateResults(); }
			else if (d.pick) { const inp = $('[name=tags]'); const cur = inp.value.split(',').map((x) => x.trim()).filter(Boolean); if (!cur.includes(d.pick)) cur.push(d.pick); inp.value = cur.join(', '); }
			else if (d.gotag) { state.tags = new Set([d.gotag]); state.scope = 'all'; state.cat = ''; state.q = ''; }
			else if (d.serv) {
				const r = byId(decodeURIComponent(location.hash.split('/')[2] || ''));
				if (r) rescale(r, d.serv === 'reset' ? r.servings : state.servings + (+d.serv) * (state.servings >= 10 ? 1 : 0.5 * (state.servings < 2 ? 1 : 2)));
			}
			else switch (d.act) {
				case 'favonly': state.favOnly = !state.favOnly; t.setAttribute('aria-pressed', String(state.favOnly)); updateResults(); break;
				case 'alltags': state.allTags = !state.allTags; updateResults(); break;
				case 'clear': state.q = ''; state.cat = ''; state.tags.clear(); listView(); break;
				case 'group': state.group = !state.group; updateResults(); break;
				case 'gate': state.scope = 'private'; listView(); break;
				case 'new': location.hash = '#/new'; break;
				case 'lock': state.authed = false; state.pass = ''; setPass(''); store.set('rx-cache-v1', { recipes: state.all.filter((x) => x.visibility === 'public') }); state.all = state.all.filter((x) => x.visibility === 'public'); state.scope = 'all'; location.hash = '#/'; state.shop = []; state.prefs = { fav: [], rating: {} }; state.ratings = []; state.favOnly = false; chrome(); listView(); break;
				case 'shop-add': { const r = byId(decodeURIComponent(location.hash.split('/')[2] || '')); if (r) addDialog(r); break; }
				case 'shop-copy': { const txt = shopExportText(); try { await navigator.clipboard.writeText(txt); t.textContent = 'Copied ✓'; } catch { prompt('Copy your list:', txt); } break; }
				case 'shop-share': navigator.share({ title: 'Shopping list', text: shopExportText() }).catch(() => {}); break;
				case 'shop-clear-done': state.shop = state.shop.filter((i) => !i.done); shopSave(); shopView(); break;
				case 'shop-clear-all': if (confirm('Clear the whole shopping list?')) { state.shop = []; shopSave(); shopView(); } break;
				case 'img-remove': $('[name=image]').value = ''; $('.rx-imgprev').hidden = true; t.hidden = true; break;
				case 'import': importDialog(); break;
				case 'print': window.print(); break;
				case 'cook': { const on = t.getAttribute('aria-pressed') !== 'true'; t.setAttribute('aria-pressed', String(on)); t.textContent = on ? 'Screen stays on' : 'Cooking mode'; document.body.classList.toggle('rx-cooking', on); setWake(on); break; }
				case 'delete': {
					const f = t.closest('form');
					if (!confirm('Delete this recipe permanently?')) break;
					const r = await api('delete', { pass: state.pass, id: f.dataset.id });
					if (r.ok) { state.all = state.all.filter((x) => x.id !== f.dataset.id); location.hash = '#/'; } else $('.rx-err', f).textContent = `Not deleted: ${r.error}`;
					break;
				}
				default: return;
			}
		});
		document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && $('[data-act="cook"][aria-pressed="true"]')) setWake(true); });
		window.addEventListener('hashchange', () => { document.body.classList.remove('rx-cooking'); route(); });
	}

	/* ================= boot ================= */
	async function init() {
		bind();
		state.pass = getPass();
		state.remember = !!(LS && LS.getItem('rx-pass'));
		const cached = store.get('rx-cache-v1');
		if (cached && cached.recipes) { state.all = cached.recipes.map(normalise); route(); } // instant paint, refresh below
		const ok = await refresh();
		await seedIfEmpty();
		await shopLoad();
		await prefLoad();
		await ratingsLoad();
		if (ok || !cached) route();
		else if (state.notice) route();
	}

	if (typeof module !== 'undefined') module.exports = { parseIngredient, ingredientsHTML, fmtQty };
	else document.addEventListener('DOMContentLoaded', init);
})();
