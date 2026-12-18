import type { MiniAppInvite } from './contracts';
import { button, element } from './dom.js';

export function inviteForm() {
  const form = element('form', 'challenge-form');
  const throughLabel = element('label', 'form-field', 'Last valid day (EAT, optional)');
  const through = element('input');
  through.type = 'date';
  throughLabel.append(through);
  const limitLabel = element('label', 'form-field', 'Maximum uses (optional)');
  const limit = element('input');
  limit.type = 'number';
  limit.min = '1';
  limit.max = '10000';
  limitLabel.append(limit);
  form.append(throughLabel, limitLabel);
  return { form, values: () => ({ through: through.value || null, maxUses: limit.value ? limit.valueAsNumber : null }) };
}

export function inviteCards(invites: MiniAppInvite[], revoke: (id: number) => void) {
  const list = element('div', 'challenge-list');
  for (const invite of invites) {
    const card = element('article', 'reading-summary');
    const expired = invite.expiresAt !== null && Date.parse(invite.expiresAt) <= Date.now();
    const used = invite.maxUses !== null && invite.useCount >= invite.maxUses;
    const state = invite.revokedAt ? 'Revoked' : expired ? 'Expired' : used ? 'Limit reached' : 'Active';
    card.append(element('h3', undefined, `Invite ${invite.id} · ${state}`),
      element('p', 'detail-state', `${invite.useCount}${invite.maxUses ? ` of ${invite.maxUses}` : ''} uses`));
    if (invite.expiresAt) card.append(element('p', 'detail-state', 'Expires ' + new Date(invite.expiresAt).toLocaleString(
      undefined, { timeZone: 'Africa/Addis_Ababa', dateStyle: 'medium', timeStyle: 'short' },
    ) + ' EAT'));
    if (state === 'Active') card.append(button('Revoke link', () => revoke(invite.id), 'back-button'));
    list.append(card);
  }
  if (!invites.length) list.append(element('p', 'notice', 'No invite links yet.'));
  return list;
}
