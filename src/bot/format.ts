// Message text formatters for bot responses.

export function formatBirr(amount: number): string {
  return `${amount} ETB`;
}

export function welcomeText(name: string): string {
  return (
    `👋 Hello ${name}!\n\n` +
    `Welcome to *Lanbeb Bot* — track reading challenges, commit to daily reading goals, and hold each other accountable with penalty tracking.\n\n` +
    `Choose an option below to get started:`
  );
}

export function mainMenuText(): string {
  return `📖 *Lanbeb Main Menu*\n\nSelect an action:`;
}
