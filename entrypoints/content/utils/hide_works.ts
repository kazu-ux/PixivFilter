export class HideWorks {
  private static getCardContainer(element: HTMLElement): HTMLElement | null {
    return element.closest('li') ?? element.closest('[class*="col-span"]');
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
      const card = HideWorks.getCardContainer(element);
      if (card) card.style.display = 'none';
    });
  }
}
