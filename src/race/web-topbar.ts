const modes = [
 ['watch', 'Watch'],
 ['strategy', 'Strategy lab'],
 ['replay', 'Historical races'],
 ['drive', 'Drive'],
] as const;

export function webTopbar(active: typeof modes[number][0], status = '') {
 return `<header class="mode-topbar">
  <a class="mode-topbar-brand" href="/"><span class="mode-topbar-mark" aria-hidden="true"></span><span>MCP <b>Grand Prix</b></span></a>
  <nav aria-label="Race modes">${modes.map(([mode, label]) =>
   `<a href="/?${mode}"${active === mode ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
  ${status}
 </header>`;
}
