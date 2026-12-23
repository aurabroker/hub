<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';
	import type { LayoutServerData } from './$types';

	let { data, children }: { data: LayoutServerData; children: Snippet } = $props();

	const nav = [
		{
			label: 'Generalne',
			items: [
				{ href: '/', title: 'Pulpit', icon: '▦' },
				{ href: '/duplicates', title: 'Duplikaty', icon: '⧉' }
			]
		},
		{
			label: 'Klienci',
			items: [
				{ href: '/signups', title: 'Zapisy dzienne', icon: '⋮' },
				{ href: '/clients', title: 'Baza Klientów', icon: '⌸' },
				{ href: '/clients/kategorie', title: 'Wysyłka wg kategorii', icon: '⊞' }
			]
		},
		{
			label: 'Wysyłka',
			items: [
				{ href: '/send', title: 'WYŚLIJ EMAIL', icon: '✉' },
				{ href: '/email-editor', title: 'EDYTOR E-MAIL', icon: '✎' },
				{ href: '/campaigns', title: 'Kampanie', icon: '⇶' },
				{ href: '/sms-export', title: 'EKSPORT SMS (CSV)', icon: '⇩' },
				{ href: '/messages', title: 'Historia wysyłek', icon: '≣' }
			]
		},
		{
			label: 'Analityka',
			items: [
				{ href: '/analityka', title: 'Ruch na stronach', icon: '◔' },
				{ href: '/google-ads', title: 'Google Ads', icon: '◎' }
			]
		},
		{
			label: 'Konfiguracja',
			items: [
				{ href: '/library', title: 'Biblioteka załączników', icon: '⎘' },
				{ href: '/media', title: 'Media (grafiki do maili)', icon: '▣' },
				{ href: '/categories', title: 'Kategorie', icon: '☰' },
				{ href: '/utm', title: 'UTM — generator', icon: '⚯' },
				{ href: '/utm/utrata', title: 'UTM — Utrata', icon: '⇢' },
				{ href: '/utm/auraconsulting', title: 'UTM — Aura Consulting', icon: '⇢' },
				{ href: '/utm/raport', title: 'UTM — raport', icon: '◈' }
			]
		}
	];

	const allHrefs = nav.flatMap((s) => s.items.map((i) => i.href));
	function matchesHref(href: string): boolean {
		const p = page.url.pathname;
		if (href === '/') return p === '/';
		return p === href || p.startsWith(href + '/');
	}
	function isActive(href: string): boolean {
		// Aktywny jest tylko najgłębszy pasujący wpis (np. /clients/kategorie wygrywa z /clients).
		if (!matchesHref(href)) return false;
		return !allHrefs.some((h) => h !== href && h.length > href.length && matchesHref(h));
	}

	let menuOpen = $state(false);
	// Zamknij wysuwane menu po każdej zmianie trasy (nawigacja na mobile).
	$effect(() => {
		page.url.pathname;
		menuOpen = false;
	});

	let theme = $state('light');
	$effect(() => {
		theme = document.documentElement.dataset.theme ?? 'light';
	});
	function toggleTheme() {
		theme = theme === 'dark' ? 'light' : 'dark';
		document.documentElement.dataset.theme = theme;
		localStorage.setItem('theme', theme);
	}
</script>

{#if data.userEmail}
	<div class="app-container">
		<button
			class="sidebar-overlay"
			class:show={menuOpen}
			type="button"
			aria-label="Zamknij menu"
			onclick={() => (menuOpen = false)}
		></button>
		<aside class="sidebar" class:open={menuOpen}>
			<a class="brand" href="/" style="margin-bottom: var(--space-1)">Aura<span>HUB</span></a>
			<div
				class="faint mono"
				style="font-size: 0.7rem; padding: 0 var(--space-2); margin-bottom: var(--space-6)"
				title="Zbudowano: {new Date(__APP_BUILT_AT__).toLocaleString('pl-PL')}"
			>
				v{__APP_VERSION__} · {__APP_COMMIT__}
			</div>
			{#each nav as section (section.label)}
				<div class="nav-section">
					<div class="nav-label">{section.label}</div>
					{#each section.items as item (item.href)}
						<a
								class="nav-item"
								class:active={isActive(item.href)}
								href={item.href}
								onclick={() => (menuOpen = false)}
							>
							<span aria-hidden="true">{item.icon}</span>
							{item.title}
						</a>
					{/each}
				</div>
			{/each}
		</aside>
		<div class="main-content">
			<header class="topbar">
				<div class="topbar-left">
					<button
						class="hamburger"
						type="button"
						aria-label="Menu"
						aria-expanded={menuOpen}
						onclick={() => (menuOpen = !menuOpen)}
					>☰</button>
					<div class="topbar-user">Zalogowano jako: <strong>{data.userEmail}</strong></div>
				</div>
				<div style="display: flex; gap: var(--space-2); align-items: center">
					<button
						class="btn btn-ghost"
						type="button"
						onclick={toggleTheme}
						title="Przełącz motyw jasny/ciemny"
					>
						{theme === 'dark' ? '☀️' : '🌙'}
					</button>
					<form method="POST" action="/logout">
						<button class="btn btn-ghost" type="submit">Wyloguj</button>
					</form>
				</div>
			</header>
			<main class="content-area">
				{@render children()}
			</main>
		</div>
	</div>
{:else}
	{@render children()}
{/if}
