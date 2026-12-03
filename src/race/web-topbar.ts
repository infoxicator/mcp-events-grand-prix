const modes = [
 ['race', '/', 'Race'],
 ['watch', '/?watch', 'Watch'],
 ['strategy', '/?strategy', 'Strategy lab'],
 ['replay', '/?replay', 'Historical races'],
] as const;

export function webTopbar(active: typeof modes[number][0], status = '') {
 return `<header class="mode-topbar">
  <a class="mode-topbar-brand" href="/"><span class="mode-topbar-mark" aria-hidden="true"></span><span>MCP <b>Grand Prix</b></span></a>
  <nav aria-label="Race modes">${modes.map(([mode, href, label]) =>
   `<a href="${href}"${active === mode ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
  ${status}
 </header>`;
}

export function connectionNeedsAttention(status: string) {
 return status !== 'CONNECTING' && status !== 'CONNECTED' && status !== 'RACE FINISHED';
}
