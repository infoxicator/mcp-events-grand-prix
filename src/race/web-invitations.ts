import {copyField} from '../clipboard';
import {invitationCode, parseInvitation, playerURL} from './invitation';
import type {RoomLinks, Team} from './types';
import {httpLink} from './web-links';

export const joinInvitationDisclosure = `<details class="web-setup-disclosure">
 <summary>Join by invitation</summary>
 <form class="web-join-form">
  <label for="join-input">Race invitation</label>
  <div class="web-setup-input-row">
   <input id="join-input" placeholder="Paste invitation" autocomplete="off" maxlength="2048" aria-describedby="join-error" required>
   <button type="submit">Join race</button>
  </div>
  <p id="join-error" class="web-setup-error" role="alert"></p>
 </form>
</details>`;

export function bindJoinInvitation(root: HTMLElement, origin: string, drive = false) {
 const form = root.querySelector<HTMLFormElement>('.web-join-form')!;
 const input = form.querySelector('input')!;
 const error = form.querySelector<HTMLElement>('[role="alert"]')!;
 const submit = form.querySelector('button')!;
 input.oninput = () => {
  input.removeAttribute('aria-invalid');
  error.textContent = '';
 };
 form.onsubmit = event => {
  event.preventDefault();
  if (submit.disabled) return;
  try {
   const invitation = parseInvitation(input.value, origin);
   submit.disabled = true;
   location.assign(playerURL(origin,{...invitation,drive:drive||invitation.drive?true:undefined}));
  } catch (reason) {
   input.setAttribute('aria-invalid', 'true');
   error.textContent = reason instanceof Error ? reason.message : 'Invalid invitation.';
   input.focus();
  }
 };
}

export function renderInvitations(container: HTMLElement, links: RoomLinks, origin: string, teams: readonly Team[], view?: 'drive' | 'watch') {
 const rows = document.createDocumentFragment();
 function addCopyRow(label: string, value: string, copyLabel: string, href?: string) {
  const row = document.createElement('div');
  row.className = 'web-invitation-row';
  const heading = document.createElement(href ? 'a' : 'span');
  const field = document.createElement('input');
  if (heading instanceof HTMLAnchorElement) {
   heading.href = href!;
   heading.target = '_blank';
   heading.rel = 'noopener';
  }
  heading.textContent = label;
  field.setAttribute('aria-label', label);
  field.readOnly = true;
  field.value = value;
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = copyLabel;
  copy.onclick = async () => {
   if (await copyField(copy, field, 'Copied', 'Link selected. Copy it to share.', () => field.isConnected)) copy.focus();
  };
  const controls = document.createElement('div');
  controls.className = 'web-setup-input-row';
  controls.append(field, copy);
  row.append(heading, controls);
  rows.append(row);
 }
 for (const team of teams) {
  if (!links[team]) continue;
  const url = httpLink(links[team], origin);
  const token = url && new URLSearchParams(url.hash.slice(1)).get('token');
  if (!url || !token) continue;
  const value = view ? playerURL(origin,{room:links.room,team,credential:token,[view]:true}) : invitationCode(links.room,team,token);
  addCopyRow(`Team ${team.toUpperCase()} invitation`,value,`Copy ${team.toUpperCase()} invitation`);
 }
 const spectator = httpLink(links.spectator, origin);
 if (spectator) addCopyRow('Spectator link', spectator.href, 'Copy link', spectator.href);
 container.replaceChildren(rows);
}
