export function readAudioPreference(key: string) {
 try { return localStorage.getItem(key); } catch { return null; }
}

export function saveAudioPreference(key: string, value: string) {
 try { localStorage.setItem(key, value); } catch { /* Storage may be disabled in an embedded view. */ }
}

export function bindMusicToggle(button: HTMLButtonElement, change: (enabled: boolean) => void) {
 const paint = (enabled: boolean) => {
  button.setAttribute('aria-pressed', String(enabled));
  if (button.textContent !== 'Music') button.textContent = 'Music';
  change(enabled);
 };
 paint(readAudioPreference('jev-music') !== '0');
 button.onclick = () => {
  const enabled = button.getAttribute('aria-pressed') !== 'true';
  saveAudioPreference('jev-music', enabled ? '1' : '0');
  paint(enabled);
 };
 return () => { button.onclick = null; };
}
