/* Sam Stricker — site behaviour
   - header state + mobile menu
   - scroll reveal
   - email reveal
   - renders publications (data/publications.json) and posts (data/posts.json)
*/
(function () {
	'use strict';

	const ICONS = 'assets/icons.svg';
	const ME = /stricker/i;
	const TYPE_LABEL = { journal: 'Journal', conference: 'Conference', preprint: 'Preprint', other: 'Other' };
	const SOURCE_LABEL = { linkedin: 'LinkedIn', news: 'News', blog: 'Blog' };

	/* ---------- helpers ---------- */
	const $ = (sel, root = document) => root.querySelector(sel);
	const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

	function esc(value) {
		return String(value ?? '')
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');
	}

	function safeUrl(url) {
		if (!url) return '';
		try {
			const u = new URL(url, location.href);
			return ['http:', 'https:'].includes(u.protocol) ? u.href : '';
		} catch {
			return '';
		}
	}

	function icon(name, cls = 'icon') {
		return `<svg class="${cls}" aria-hidden="true"><use href="${ICONS}#${name}"></use></svg>`;
	}

	function formatDate(iso) {
		if (!iso) return '';
		const d = new Date(iso + (iso.length === 10 ? 'T00:00:00' : ''));
		if (Number.isNaN(d.getTime())) return iso;
		return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
	}

	async function loadJSON(path) {
		const res = await fetch(path, { cache: 'no-cache' });
		if (!res.ok) throw new Error(`${path}: ${res.status}`);
		return res.json();
	}

	function sortByDate(items) {
		return items.slice().sort((a, b) => {
			const da = a.date || `${a.year || 0}-12-31`;
			const db = b.date || `${b.year || 0}-12-31`;
			return db.localeCompare(da);
		});
	}

	/* ---------- header / nav ---------- */
	function initHeader() {
		const header = $('.site-header');
		if (!header) return;
		const toggle = $('.nav-toggle', header);
		const nav = $('.main-nav', header);

		const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 12);
		onScroll();
		window.addEventListener('scroll', onScroll, { passive: true });

		if (!toggle || !nav) return;
		const setOpen = (open) => {
			header.classList.toggle('menu-open', open);
			toggle.setAttribute('aria-expanded', String(open));
			toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
		};
		toggle.addEventListener('click', () => setOpen(!header.classList.contains('menu-open')));
		nav.addEventListener('click', (e) => {
			if (e.target.closest('a')) setOpen(false);
		});
		document.addEventListener('keydown', (e) => {
			if (e.key === 'Escape' && header.classList.contains('menu-open')) {
				setOpen(false);
				toggle.focus();
			}
		});
		window.matchMedia('(min-width: 861px)').addEventListener('change', (e) => {
			if (e.matches) setOpen(false);
		});
	}

	/* ---------- reveal on scroll ---------- */
	let revealObserver;
	function observeReveals(root = document) {
		const items = $$('.reveal:not(.is-visible)', root);
		if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			items.forEach((el) => el.classList.add('is-visible'));
			return;
		}
		revealObserver =
			revealObserver ||
			new IntersectionObserver(
				(entries) => {
					entries.forEach((entry) => {
						if (entry.isIntersecting) {
							entry.target.classList.add('is-visible');
							revealObserver.unobserve(entry.target);
						}
					});
				},
				{ rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
			);
		items.forEach((el) => revealObserver.observe(el));
	}

	/* ---------- email reveal ---------- */
	function initEmail() {
		$$('[data-email]').forEach((btn) => {
			const label = $('[data-email-label]', btn);
			btn.addEventListener('click', async () => {
				const email = ['samuel.stricker25', 'imperial.ac.uk'].join('@');
				if (btn.dataset.revealed === 'true') {
					try {
						await navigator.clipboard.writeText(email);
						if (label) label.textContent = 'Copied to clipboard';
						setTimeout(() => label && (label.textContent = email), 1600);
					} catch {
						window.location.href = `mailto:${email}`;
					}
					return;
				}
				btn.dataset.revealed = 'true';
				if (label) label.textContent = email;
				btn.setAttribute('aria-label', `Copy email address ${email}`);
			});
		});
	}

	/* ---------- publications ---------- */
	function formatAuthors(authors) {
		const list = Array.isArray(authors) ? authors : String(authors || '').split(/\s*,\s*/);
		return list
			.filter(Boolean)
			.map((a) => (ME.test(a) ? `<span class="me">${esc(a)}</span>` : esc(a)))
			.join(', ');
	}

	function pubCard(p, i = 0) {
		const url = safeUrl(p.url || (p.doi ? `https://doi.org/${p.doi}` : ''));
		const type = TYPE_LABEL[p.type] ? p.type : 'other';
		const title = url
			? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(p.title)}</a>`
			: esc(p.title);
		const venue = [p.venue, p.year].filter(Boolean).join(' · ');
		// Published papers that started on arXiv etc. keep a small link to the preprint.
		const preprintUrl = p.type !== 'preprint' && safeUrl(p.preprint_url || (p.preprint_doi ? `https://doi.org/${p.preprint_doi}` : ''));
		const preprint = preprintUrl
			? `${venue ? ' · ' : ''}<a class="pub-preprint" href="${esc(preprintUrl)}" target="_blank" rel="noopener noreferrer">Preprint</a>`
			: '';
		const cites =
			p.citations > 0 ? `<span class="chip chip-neutral">${p.citations} citation${p.citations === 1 ? '' : 's'}</span>` : '';
		const abstract = p.abstract
			? `<details><summary>Abstract ${icon('chevron-down')}</summary><p class="abstract">${esc(p.abstract)}</p></details>`
			: '';
		const action = url
			? `<a class="icon-btn" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="Open paper: ${esc(p.title)}">${icon('external')}</a>`
			: '';
		return `
			<article class="pub reveal" style="--delay:${Math.min(i, 6) * 60}ms" data-type="${type}">
				<div class="pub-year" aria-hidden="true">${esc(p.year || '')}</div>
				<div>
					<div class="pub-meta">
						<span class="chip chip-${type}">${TYPE_LABEL[type]}</span>
						${cites}
					</div>
					<h3>${title}</h3>
					<p class="pub-authors">${formatAuthors(p.authors)}</p>
					${venue || preprint ? `<p class="pub-venue">${esc(venue)}${preprint}</p>` : ''}
					${abstract}
				</div>
				<div class="pub-actions">${action}</div>
			</article>`;
	}

	async function renderLatestPubs(el) {
		try {
			const data = await loadJSON('data/publications.json');
			const pubs = sortByDate((data.publications || []).filter((p) => !p.hidden)).slice(0, Number(el.dataset.limit) || 3);
			el.innerHTML = pubs.length
				? pubs.map(pubCard).join('')
				: `<p class="empty-state">Publications are on their way.</p>`;
			observeReveals(el);
		} catch (err) {
			console.error(err);
			el.innerHTML = `<p class="empty-state">Unable to load publications right now.</p>`;
		}
	}

	async function renderPublicationsPage(el) {
		let pubs = [];
		try {
			const data = await loadJSON('data/publications.json');
			pubs = sortByDate((data.publications || []).filter((p) => !p.hidden));
		} catch (err) {
			console.error(err);
			el.innerHTML = `<p class="empty-state">Unable to load publications right now.</p>`;
			return;
		}

		const search = $('#pub-search');
		const filterWrap = $('#pub-filters');
		const countEl = $('#pub-count');
		let active = 'all';

		// counts per type
		const counts = pubs.reduce((acc, p) => ((acc[p.type] = (acc[p.type] || 0) + 1), acc), {});
		$$('.filter-btn', filterWrap).forEach((btn) => {
			const t = btn.dataset.filter;
			const n = t === 'all' ? pubs.length : counts[t] || 0;
			if (t !== 'all' && n === 0) btn.hidden = true;
			btn.insertAdjacentHTML('beforeend', `<span class="count">${n}</span>`);
		});

		function draw() {
			const q = (search?.value || '').trim().toLowerCase();
			const visible = pubs.filter((p) => {
				if (active !== 'all' && p.type !== active) return false;
				if (!q) return true;
				const authors = Array.isArray(p.authors) ? p.authors.join(' ') : p.authors;
				return [p.title, authors, p.venue, p.abstract, p.year].join(' ').toLowerCase().includes(q);
			});

			if (countEl) countEl.textContent = `${visible.length} of ${pubs.length} publication${pubs.length === 1 ? '' : 's'}`;

			if (!visible.length) {
				el.innerHTML = `<p class="empty-state">${pubs.length ? 'No publications match your search.' : 'Publications are on their way.'}</p>`;
				return;
			}

			const groups = new Map();
			visible.forEach((p) => {
				const y = p.year || 'Undated';
				if (!groups.has(y)) groups.set(y, []);
				groups.get(y).push(p);
			});
			el.innerHTML = Array.from(groups.entries())
				.map(
					([year, items]) => `
					<section class="year-group" aria-label="${esc(year)}">
						<h2 class="year-label">${esc(year)}</h2>
						<div class="pub-list">${items.map(pubCard).join('')}</div>
					</section>`
				)
				.join('');
			observeReveals(el);
		}

		filterWrap?.addEventListener('click', (e) => {
			const btn = e.target.closest('.filter-btn');
			if (!btn) return;
			active = btn.dataset.filter;
			$$('.filter-btn', filterWrap).forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
			draw();
		});
		let t;
		search?.addEventListener('input', () => {
			clearTimeout(t);
			t = setTimeout(draw, 120);
		});
		draw();
	}

	/* ---------- posts / blog ---------- */
	function postCard(p, i = 0) {
		const url = safeUrl(p.url);
		const img = p.image && !/^[a-z]+:/i.test(p.image) ? p.image : safeUrl(p.image);
		const source = SOURCE_LABEL[p.source] ? p.source : 'blog';
		const sourceIcon = source === 'linkedin' ? icon('linkedin', 'icon') : icon('news', 'icon');
		const media = img
			? `<div class="post-media"><img src="${esc(img)}" alt="" loading="lazy" decoding="async" onerror="this.parentElement.remove()"></div>`
			: '';
		const linkLabel = source === 'linkedin' ? 'View on LinkedIn' : 'Read article';
		const long = (p.text || '').length > 280;
		return `
			<article class="post reveal" style="--delay:${Math.min(i, 6) * 70}ms">
				${media}
				<div class="post-body">
					<div class="post-meta">
						<span class="chip chip-${source}">${SOURCE_LABEL[source]}</span>
						<time datetime="${esc(p.date)}">${esc(formatDate(p.date))}</time>
					</div>
					${p.title ? `<h3>${esc(p.title)}</h3>` : ''}
					${p.text ? `<p class="post-text">${esc(p.text)}</p>` : ''}
					<div class="post-footer">
						${long ? `<button type="button" class="read-more" aria-expanded="false">Read more</button>` : '<span></span>'}
						${url ? `<a class="text-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${sourceIcon}<span>${linkLabel}</span></a>` : ''}
					</div>
				</div>
			</article>`;
	}

	function bindReadMore(root) {
		root.addEventListener('click', (e) => {
			const btn = e.target.closest('.read-more');
			if (!btn) return;
			const card = btn.closest('.post');
			const open = card.classList.toggle('expanded');
			btn.textContent = open ? 'Show less' : 'Read more';
			btn.setAttribute('aria-expanded', String(open));
		});
	}

	async function renderPosts(el) {
		try {
			const data = await loadJSON('data/posts.json');
			let posts = sortByDate((data.posts || []).filter((p) => !p.hidden));
			const limit = Number(el.dataset.limit);
			if (limit) posts = posts.slice(0, limit);
			el.innerHTML = posts.length ? posts.map(postCard).join('') : `<p class="empty-state">No posts yet — check back soon.</p>`;
			bindReadMore(el);
			observeReveals(el);
		} catch (err) {
			console.error(err);
			el.innerHTML = `<p class="empty-state">Unable to load posts right now.</p>`;
		}
	}


	/* ---------- Easter egg: click a molecule or reactor ---------- */
	const EGGS = {
		caffeine: {
			kind: 'Molecule',
			title: 'Caffeine',
			sub: 'C₈H₁₀N₄O₂ · 1,3,7-trimethylxanthine',
			text: 'The world’s favourite stimulant. It blocks adenosine receptors in your brain, the ones that make you feel tired, which is why coffee keeps you going.',
			fact: 'Plants make caffeine as a natural pesticide, yet bees are drawn back to flowers with caffeine-laced nectar.'
		},
		theobromine: {
			kind: 'Molecule',
			title: 'Theobromine',
			sub: 'C₇H₈N₄O₂ · 3,7-dimethylxanthine',
			text: 'The signature molecule of chocolate and caffeine’s gentler cousin: one methyl group fewer. It gives a milder, longer-lasting lift.',
			fact: 'It contains no bromine at all. The name comes from Theobroma, the cacao genus, meaning “food of the gods”. Dogs break it down very slowly, which is why chocolate is toxic to them.'
		},
		vanillin: {
			kind: 'Molecule',
			title: 'Vanillin',
			sub: 'C₈H₈O₃ · 4-hydroxy-3-methoxybenzaldehyde',
			text: 'The main flavour and aroma compound of vanilla, found in ice cream, baking and perfumes.',
			fact: 'Less than 1% of the world’s vanillin comes from vanilla beans. Most is made synthetically, some of it from lignin in wood pulp.',
			link: { href: 'recipes.html', label: 'Psst… the recipes are over here →' }
		},
		paracetamol: {
			kind: 'Molecule',
			title: 'Paracetamol',
			sub: 'C₈H₉NO₂ · acetaminophen',
			text: 'One of the most widely used medicines for pain and fever, and on the WHO list of essential medicines.',
			fact: 'It was first made in the 1870s, yet exactly how it relieves pain is still not fully understood.'
		},
		aspirin: {
			kind: 'Molecule',
			title: 'Aspirin',
			sub: 'C₉H₈O₄ · acetylsalicylic acid',
			text: 'Blocks the COX enzymes that make inflammatory signals. It is used for pain and fever and, at low doses, to help prevent heart attacks.',
			fact: 'People chewed willow bark, a natural source of a related compound, for thousands of years before Bayer made aspirin in 1897.'
		},
		limonene: {
			kind: 'Molecule',
			title: 'Limonene',
			sub: 'C₁₀H₁₆ · a terpene from citrus peel',
			text: 'The fresh smell when you peel an orange. It is used in cleaning products, cosmetics and as a natural solvent.',
			fact: 'Its two mirror-image forms smell different: one of oranges, the other more like pine and turpentine.'
		},
		dopamine: {
			kind: 'Molecule',
			title: 'Dopamine',
			sub: 'C₈H₁₁NO₂ · a neurotransmitter',
			text: 'Your brain’s motivation and reward messenger. It also helps control movement.',
			fact: 'Dopamine itself cannot cross the blood–brain barrier, so people with Parkinson’s take its precursor, L-DOPA, instead.'
		},
		cinnamaldehyde: {
			kind: 'Molecule',
			title: 'Cinnamaldehyde',
			sub: 'C₉H₈O · the taste of cinnamon',
			text: 'Gives cinnamon its warm flavour and smell, and is used in food, gum and fragrances.',
			fact: 'It makes up most of cinnamon bark oil, often around 90%.'
		},
		'citric acid': {
			kind: 'Molecule',
			title: 'Citric acid',
			sub: 'C₆H₈O₇ · E330',
			text: 'The sour taste of lemons and limes, and one of the most common food additives. Your cells also run on the citric acid cycle.',
			fact: 'Almost all of it is made by a mould, Aspergillus niger, grown in huge fermenters: a bioprocess you have probably eaten.'
		},
		ibuprofen: {
			kind: 'Molecule',
			title: 'Ibuprofen',
			sub: 'C₁₃H₁₈O₂ · an anti-inflammatory painkiller',
			text: 'Reduces pain, fever and inflammation by blocking the enzymes that make inflammatory signals.',
			fact: 'Its co-inventor, Stewart Adams, reportedly tested an early dose on his own hangover before giving a speech.'
		},
		menthol: {
			kind: 'Molecule',
			title: 'Menthol',
			sub: 'C₁₀H₂₀O · from peppermint oil',
			text: 'The fresh, cooling feeling in mint, toothpaste and cough drops.',
			fact: 'It doesn’t actually lower the temperature: it switches on the same nerve receptors that sense cold.'
		},
		'stirred tank reactor': {
			kind: 'Reactor',
			title: 'Stirred tank reactor',
			sub: 'The workhorse of the chemical industry',
			text: 'An impeller keeps everything well mixed, a cooling jacket carries away heat, and baffles stop the liquid from just spinning around.',
			fact: 'In the ideal model the tank is perfectly mixed, so what flows out is exactly what is inside. Real tanks only get close.'
		},
		bioreactor: {
			kind: 'Reactor',
			title: 'Bioreactor',
			sub: 'Where cells do the chemistry',
			text: 'Living cells make medicines such as antibodies and vaccines. Air is bubbled in through a sparger, while temperature, pH and oxygen are tightly controlled.',
			fact: 'Most therapeutic proteins come from CHO cells, which were originally taken from a Chinese hamster in 1957. Industrial bioreactors can hold up to 20,000 litres.'
		},
		'shake flask': {
			kind: 'Lab classic',
			title: 'Shake flask',
			sub: 'An Erlenmeyer flask on an orbital shaker',
			text: 'Usually the first step of a bioprocess: cells grow on the bench before moving up to a bioreactor.',
			fact: 'Emil Erlenmeyer designed the conical flask in 1860. For good oxygen transfer you fill it only 10–20% full.'
		}
	};

	function initEggs() {
		const targets = $$('svg.molecule, svg.art');
		if (!targets.length) return;
		let card = null;
		let current = null;

		function closeCard() {
			if (!card) return;
			card.parentNode.removeChild(card);
			card = null;
			if (current) current.setAttribute('aria-expanded', 'false');
			current = null;
		}

		function openCard(svg) {
			const info = EGGS[svg.dataset.egg];
			if (!info) return;
			if (current === svg) {
				closeCard();
				return;
			}
			closeCard();
			current = svg;
			svg.setAttribute('aria-expanded', 'true');
			card = document.createElement('div');
			card.className = 'egg-card';
			card.id = 'egg-card';
			card.setAttribute('role', 'dialog');
			card.setAttribute('aria-label', info.title);
			card.innerHTML = `
				<button type="button" class="egg-close" aria-label="Close">${icon('close')}</button>
				<span class="egg-kind">${esc(info.kind)}</span>
				<h3>${esc(info.title)}</h3>
				<p class="egg-sub">${esc(info.sub)}</p>
				<p>${esc(info.text)}</p>
				<p class="egg-fact"><strong>Fun fact</strong>${esc(info.fact)}</p>
				${info.link && !location.pathname.endsWith('/' + info.link.href) ? `<a class="egg-link" href="${esc(info.link.href)}">${esc(info.link.label)}</a>` : ''}`;
			document.body.appendChild(card);
			const r = svg.getBoundingClientRect();
			const w = card.offsetWidth;
			const h = card.offsetHeight;
			const gap = 10;
			const viewH = document.documentElement.clientHeight;
			const docH = document.documentElement.scrollHeight;
			const headerH = $('.site-header')?.offsetHeight || 0;
			const left = Math.min(Math.max(12, r.left + r.width / 2 - w / 2), document.documentElement.clientWidth - w - 12);
			// Open below by default; flip above when it would run off the screen or the page
			// and there is more room above.
			const spaceBelow = Math.min(viewH - r.bottom, docH - (r.bottom + window.scrollY)) - gap;
			const spaceAbove = r.top - headerH - gap;
			const above = h > spaceBelow && spaceAbove > spaceBelow;
			card.classList.toggle('is-above', above);
			card.style.left = `${left + window.scrollX}px`;
			card.style.top = above
				? `${Math.max(window.scrollY + headerH + 8, r.top + window.scrollY - gap - h)}px`
				: `${r.bottom + window.scrollY + gap}px`;
			card.style.setProperty('--arrow-x', `${Math.min(Math.max(20, r.left + r.width / 2 - left), w - 20)}px`);
			$('.egg-close', card).addEventListener('click', () => {
				closeCard();
				svg.focus();
			});
			requestAnimationFrame(() => card && card.classList.add('is-open'));
		}

		targets.forEach((svg) => {
			const texts = svg.querySelectorAll('text');
			const name = (texts[texts.length - 1]?.textContent || '').toLowerCase();
			const key = Object.keys(EGGS).find((k) => name.startsWith(k));
			if (!key) return;
			svg.dataset.egg = key;
			svg.classList.add('egg');
			svg.setAttribute('tabindex', '0');
			svg.setAttribute('role', 'button');
			svg.setAttribute('aria-label', `About ${EGGS[key].title}`);
			svg.setAttribute('aria-expanded', 'false');
			svg.setAttribute('aria-controls', 'egg-card');
			svg.closest('[aria-hidden="true"]')?.removeAttribute('aria-hidden');
			svg.addEventListener('click', (e) => {
				e.stopPropagation();
				openCard(svg);
			});
			svg.addEventListener('keydown', (e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					openCard(svg);
				}
			});
		});

		document.addEventListener('click', (e) => {
			if (card && !card.contains(e.target)) closeCard();
		});
		document.addEventListener('keydown', (e) => {
			if (e.key === 'Escape' && card) {
				const svg = current;
				closeCard();
				if (svg) svg.focus();
			}
		});
		window.addEventListener('resize', closeCard);
	}

	/* ---------- boot ---------- */
	document.addEventListener('DOMContentLoaded', () => {
		initHeader();
		initEmail();
		initEggs();
		observeReveals();
		$$('[data-year]').forEach((el) => (el.textContent = new Date().getFullYear()));
		// Logo tile number = my age, counted by year (28 in 2026), so it updates itself every January.
		$$('.brand-mark small').forEach((el) => (el.textContent = new Date().getFullYear() - 1998));

		const latestPubs = $('#latest-pubs');
		if (latestPubs) renderLatestPubs(latestPubs);
		const pubList = $('#pub-list');
		if (pubList) renderPublicationsPage(pubList);
		$$('[data-posts]').forEach(renderPosts);
	});
})();
