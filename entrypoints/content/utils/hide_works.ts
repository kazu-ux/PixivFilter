export function getCardContainer(element: Element): HTMLElement | null {
  const card = element.closest('li') ?? element.closest('[class*="col-span"]');
  return card instanceof HTMLElement ? card : null;
}

export function forEachMatch(root: Document | Element, selector: string, visit: (element: Element) => void) {
  if (root instanceof Element && root.matches(selector)) visit(root);
  root.querySelectorAll(selector).forEach(visit);
}

export class HideWorks {
  static inRoot(root: Document | Element, userIds: ReadonlySet<string>, tags: ReadonlySet<string>) {
    if (userIds.size) {
      forEachMatch(root, '[data-pf-user-id]', (card) => {
        if (card instanceof HTMLElement && userIds.has(card.getAttribute('data-pf-user-id')!)) {
          card.style.display = 'none';
        }
      });
    }
    if (tags.size) {
      forEachMatch(root, '[data-tag-name]', (element) => {
        if (!tags.has(element.getAttribute('data-tag-name')!)) return;
        const card = getCardContainer(element);
        if (card) card.style.display = 'none';
      });
    }
  }

  static user(userId: string) {
    const cards = document.querySelectorAll<HTMLElement>(
      `[data-pf-user-id="${CSS.escape(userId)}"]`
    );
    cards.forEach((card) => {
      card.style.display = 'none';
    });
  }

  static tag(tagName: string) {
    const works: NodeListOf<HTMLElement> = document.querySelectorAll(
      `[data-tag-name="${CSS.escape(tagName)}"]`
    );

    works.forEach((element) => {
      const card = getCardContainer(element);
      if (card) card.style.display = 'none';
    });
  }
}
